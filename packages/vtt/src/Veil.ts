import { AlphaFilter, BlurFilter, Container, Filter, GlProgram, Graphics, Matrix, RenderTexture, Sprite, Texture, type Renderer } from "pixi.js";
import { bytesOf } from "./shared/fog";
import { GLOW_STEP, type Looked } from "./shared/look";
import type { Seen } from "./shared/vision";

/** What's in sight and the light are drawn at half the screen's size: they're soft anyway. */
const HALF = 0.5;
/** How light a place is where nothing gives light: by day, at dusk, in the dark. */
const AMBIENT = { day: [1, 1, 1], dusk: [0.46, 0.49, 0.6], dark: [0, 0, 0] } as const;
/** How bright the edge of bright light is, and of dim, against its middle. */
const [BRIGHT_EDGE, DIM_EDGE] = [0.86, 0.26];

const vertex = `
in vec2 aPosition;
out vec2 vTextureCoord;
out vec2 vScreen;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
void main(void) {
  vec2 p = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  p.x = p.x * (2.0 / uOutputTexture.x) - 1.0;
  p.y = p.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  gl_Position = vec4(p, 0.0, 1.0);
  vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
  vScreen = aPosition;
}`;
// The map times its light, where it's in sight; grey where eyes see in the dark; dim where it's remembered.
const fragment = `
in vec2 vTextureCoord;
in vec2 vScreen;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uLit;
uniform sampler2D uEyes;
uniform vec3 uAmbient;
uniform float uMemory;
void main(void) {
  vec4 c = texture(uTexture, vTextureCoord);
  vec3 e = texture(uEyes, vScreen).rgb;
  vec3 l = uAmbient + texture(uLit, vScreen).rgb;
  float dark = 1.0 - step(0.01, uAmbient.r);
  // Dim light is bright to eyes like these; darkness is dim, and without colour.
  l = max(l, vec3(e.g * 0.92 * (1.0 - dark)));
  l = min(l, vec3(1.12));
  float lum = clamp(max(l.r, max(l.g, l.b)), 0.0, 1.0);
  float grey = dot(c.rgb, vec3(0.3, 0.59, 0.11));
  vec3 night = grey * vec3(0.56, 0.62, 0.72) * e.g * dark * (1.0 - lum);
  vec3 seen = c.rgb * l + night;
  // A light of whole colour dyes what it falls on, by day too: a red one makes green grass red, not black.
  vec3 g = texture(uLit, vScreen).rgb;
  float most = max(g.r, max(g.g, g.b));
  float least = min(g.r, min(g.g, g.b));
  float pure = most > 0.02 ? smoothstep(0.6, 0.95, (most - least) / most) : 0.0;
  vec3 dyed = (grey * 1.5 + 0.05) * (g / max(most, 0.02)) * max(most, lum);
  seen = mix(seen, dyed, pure * 0.88 * smoothstep(0.0, 0.45, most));
  vec3 past = c.rgb * 0.4 * e.b * uMemory;
  finalColor = vec4(mix(past, seen, e.r), c.a);
}`;

/** A disc, soft at its rim: how far eyes see in the dark. */
const DISC = 256;
let disc: Texture | undefined;
function discTexture(): Texture {
  if (disc) return disc;
  const canvas = new OffscreenCanvas(DISC, DISC);
  const c = canvas.getContext("2d")!;
  const g = c.createRadialGradient(DISC / 2, DISC / 2, 0, DISC / 2, DISC / 2, DISC / 2 - 1);
  g.addColorStop(0, "#fff");
  g.addColorStop(0.9, "rgba(255,255,255,0.85)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = g;
  c.fillRect(0, 0, DISC, DISC);
  return (disc = Texture.from(canvas as unknown as HTMLCanvasElement));
}

/** What a player's eyes make of the map: light, dark, and black where they don't see. A filter over the map. */
export class Veil {
  readonly filter: Filter;
  private readonly sight = new Container();
  private readonly known = new Sprite();
  private readonly areas = new Graphics();
  private readonly night = new Graphics();
  /** Where darkness is nothing to one's eyes: as if lit, to them alone. */
  private readonly truth = new Graphics();
  /** Those that see over something low, each by themselves: what one can't see behind it, another may. */
  private readonly over = new Container();
  private readonly overTruth = new Container();
  private readonly lamps = new Container();
  private readonly soft = [new BlurFilter({ strength: 2.5, quality: 3 }), new BlurFilter({ strength: 3, quality: 3 })] as const;
  private readonly eyesRoot = new Container();
  private readonly litRoot = new Container();
  private eyes = RenderTexture.create({ width: 4, height: 4 });
  private lit = RenderTexture.create({ width: 4, height: 4 });
  private flames: { sprite: Sprite; effect: "flame" | "pulse"; phase: number }[] = [];

  constructor() {
    for (const c of [this.known, this.areas, this.night, this.truth]) c.blendMode = "add";
    this.known.tint = 0x0000ff;
    this.sight.addChild(this.known, this.areas, this.night, this.over);
    this.sight.filters = [this.soft[0]];
    this.eyesRoot.addChild(this.sight);
    this.lamps.filters = [this.soft[1]];
    // Over the lamps: what a filter gives back covers what's under it.
    this.litRoot.addChild(this.lamps, this.truth, this.overTruth);
    this.filter = new Filter({
      glProgram: GlProgram.from({ vertex, fragment, name: "sight" }),
      resources: { uLit: this.lit.source, uEyes: this.eyes.source, sightUniforms: { uAmbient: { value: new Float32Array([1, 1, 1]), type: "vec3<f32>" }, uMemory: { value: 0, type: "f32" } } },
      resolution: "inherit",
    });
  }
  private get uniforms(): { uAmbient: Float32Array; uMemory: number } {
    return (this.filter.resources as { sightUniforms: { uniforms: { uAmbient: Float32Array; uMemory: number } } }).sightUniforms.uniforms;
  }
  /** Whether something in it moves by itself. */
  get moving(): boolean {
    return this.flames.length > 0;
  }
  set(look: Looked, seen: Seen | undefined) {
    this.uniforms.uAmbient.set(AMBIENT[look.ambient]);
    this.uniforms.uMemory = seen ? 1 : 0;
    this.areas.clear();
    this.night.clear();
    this.truth.clear();
    /** A disc about them, only where they see. */
    const about = (g: Graphics, e: Looked["eyes"][number], far: number, color: number) => {
      const near = far > 0 ? within(e.area, e.x - far, e.y - far, e.x + far, e.y + far) : [];
      if (!near.length) return;
      const by = (2 * far) / DISC;
      // Only as far as the disc goes: past its edge it would begin again.
      g.poly(near).fill({ texture: discTexture(), color, matrix: new Matrix(by, 0, 0, by, e.x - far, e.y - far), textureSpace: "global" });
    };
    for (const c of [this.over, this.overTruth]) for (const g of c.removeChildren()) g.destroy({ children: true });
    /** Drawn by itself, less what's hidden from it, and only then added to the rest. */
    const less = (to: Container, shades: number[][], draw: (g: Container) => void) => {
      const one = new Container();
      draw(one);
      const dark = new Graphics();
      // Said outright: else it takes its group's way of mixing, and black added to anything hides nothing.
      dark.blendMode = "normal";
      for (const s of shades) dark.poly(s).fill(0x000000);
      one.addChild(dark);
      // The filter does the adding: what one can't see must not blot out what another can.
      one.filters = [new AlphaFilter({ alpha: 1, blendMode: "add" })];
      to.addChild(one);
    };
    const truly = look.ambient === "dark" ? 0xf0f0f0 : 0x888888;
    for (const e of look.eyes) {
      if (e.area.length < 6) continue;
      if (e.shades.length) {
        less(this.over, e.shades, (to) => {
          const night = new Graphics();
          night.blendMode = "add";
          const area = new Graphics().poly(e.area).fill(0xff0000);
          area.blendMode = "normal";
          to.addChild(area, night);
          about(night, e, e.dark, 0x00ff00);
        });
        if (look.ambient !== "day" && e.truth > 0)
          less(this.overTruth, e.shades, (to) => {
            const g = new Graphics();
            g.blendMode = "normal";
            to.addChild(g);
            about(g, e, e.truth, truly);
          });
        continue;
      }
      this.areas.poly(e.area).fill(0xff0000);
      about(this.night, e, e.dark, 0x00ff00);
      // At dusk there's some light already.
      if (look.ambient !== "day") about(this.truth, e, e.truth, truly);
    }
    this.lamps.removeChildren().forEach((c) => c.destroy({ texture: true, textureSource: true }));
    this.flames = [];
    for (const g of look.glows) {
      const sprite = lamp(g);
      this.lamps.addChild(sprite);
      if (g.effect !== "steady") this.flames.push({ sprite, effect: g.effect, phase: (g.x * 7 + g.y * 13) % 100 });
    }
    const old = this.known.texture;
    this.known.visible = !!seen;
    if (seen) {
      const canvas = new OffscreenCanvas(seen.across, seen.down);
      const c = canvas.getContext("2d")!;
      const px = c.createImageData(seen.across, seen.down);
      seen.bits.forEach((b, i) => b && px.data.fill(255, i * 4, i * 4 + 4));
      c.putImageData(px, 0, 0);
      this.known.texture = Texture.from(canvas as unknown as HTMLCanvasElement, true);
      this.known.texture.source.scaleMode = "linear";
      this.known.setSize(seen.across * seen.step, seen.down * seen.step);
    } else this.known.texture = Texture.EMPTY;
    if (old !== Texture.EMPTY) old.destroy(true);
  }
  /** Before the frame it's part of. */
  draw(renderer: Renderer, width: number, height: number, scale: number, left: number, top: number, still: boolean) {
    const [w, h] = [Math.max(1, Math.ceil(width * HALF)), Math.max(1, Math.ceil(height * HALF))];
    if (this.eyes.width !== w || this.eyes.height !== h) for (const t of [this.eyes, this.lit]) t.resize(w, h);
    const now = performance.now() / 1000;
    if (!still)
      for (const f of this.flames) {
        const t = now + f.phase;
        f.sprite.alpha = f.effect === "flame" ? 0.92 + 0.045 * Math.sin(t * 9.1) + 0.035 * Math.sin(t * 14.7 + 1.3) + 0.03 * Math.sin(t * 5.3) : 0.8 + 0.2 * Math.sin(t * 1.6);
      }
    for (const c of [this.sight, this.truth, this.overTruth, this.lamps]) {
      c.scale.set(scale * HALF);
      c.position.set(left * HALF, top * HALF);
    }
    renderer.render({ container: this.eyesRoot, target: this.eyes, clear: true, clearColor: [0, 0, 0, 1] });
    renderer.render({ container: this.litRoot, target: this.lit, clear: true, clearColor: [0, 0, 0, 1] });
  }
  destroy() {
    if (this.known.texture !== Texture.EMPTY) this.known.texture.destroy(true);
    this.lamps.removeChildren().forEach((c) => c.destroy({ texture: true, textureSource: true }));
    this.eyesRoot.destroy({ children: true });
    this.litRoot.destroy({ children: true });
    this.eyes.destroy(true);
    this.lit.destroy(true);
    this.filter.destroy();
  }
}

/** The part of an area (x, y, x, y…) in a box. */
function within(area: number[], left: number, top: number, right: number, bottom: number): number[] {
  let points = area;
  for (const [axis, edge, sign] of [[0, left, 1], [0, right, -1], [1, top, 1], [1, bottom, -1]] as const) {
    const out: number[] = [];
    for (let i = 0; i < points.length; i += 2) {
      const j = (i + points.length - 2) % points.length;
      const [a, b] = [(points[j + axis]! - edge) * sign, (points[i + axis]! - edge) * sign];
      if (a > 0 !== b > 0) {
        const t = a / (a - b);
        out.push(points[j]! + (points[i]! - points[j]!) * t, points[j + 1]! + (points[i + 1]! - points[j + 1]!) * t);
      }
      if (b > 0) out.push(points[i]!, points[i + 1]!);
    }
    points = out;
    if (points.length < 6) return [];
  }
  return points;
}
/** A light as it falls: its colour, less and less of it, where the room said it's lit. */
function lamp(g: Looked["glows"][number]): Sprite {
  const [x0, y0, w, h] = g.at;
  const bits = bytesOf(g.bits);
  const on = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : (bits[(y * w + x) >> 3]! >> ((y * w + x) & 7)) & 1);
  const canvas = new OffscreenCanvas(w, h);
  const c = canvas.getContext("2d")!;
  const px = c.createImageData(w, h);
  // Its own colour, but never so much of it that the map's is lost; unless it's wanted whole.
  const own = [1, 3, 5].map((i) => parseInt(g.color.slice(i, i + 2), 16) / 255);
  const most = Math.max(...own, 0.01);
  const color = own.map((v) => (g.vivid ? v / most : 0.45 + 0.55 * v));
  const half = g.angle / 2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      px.data[i + 3] = 255;
      let soft = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) soft += on(x + dx, y + dy);
      if (!soft) continue;
      const d = Math.hypot((x0 + x + 0.5) * GLOW_STEP - g.x, (y0 + y + 0.5) * GLOW_STEP - g.y);
      const much = d <= g.bright ? 1.1 - (1.1 - BRIGHT_EDGE) * (d / Math.max(1, g.bright)) ** 2 : BRIGHT_EDGE - (BRIGHT_EDGE - DIM_EDGE) * ((d - g.bright) / Math.max(1, g.dim - g.bright)) ** 0.7;
      // A beam's sides are soft too.
      const off = Math.abs(((((Math.atan2((y0 + y + 0.5) * GLOW_STEP - g.y, (x0 + x + 0.5) * GLOW_STEP - g.x) * 180) / Math.PI + 90 - g.direction) % 360) + 540) % 360 - 180);
      const side = g.angle >= 360 || d < GLOW_STEP * 2 ? 1 : Math.max(0, Math.min(1, (half - off) / Math.min(6, half / 3)));
      // Its last stretch goes out softly.
      const end = Math.max(0, Math.min(1, (g.dim - d) / Math.max(GLOW_STEP, g.dim * 0.08)));
      for (let k = 0; k < 3; k++) px.data[i + k] = 255 * Math.min(1, much * end * side * (Math.min(9, soft * 1.5) / 9) * color[k]!);
    }
  c.putImageData(px, 0, 0);
  const texture = Texture.from(canvas as unknown as HTMLCanvasElement, true);
  texture.source.scaleMode = "linear";
  const s = new Sprite(texture);
  s.blendMode = "add";
  s.position.set(x0 * GLOW_STEP, y0 * GLOW_STEP);
  s.setSize(w * GLOW_STEP, h * GLOW_STEP);
  return s;
}

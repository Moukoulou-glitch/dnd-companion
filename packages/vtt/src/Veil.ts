import { BlurFilter, Container, Graphics, RenderTexture, Sprite, Texture, type Renderer } from "pixi.js";
import type { Seen } from "./shared/vision";

/** Drawn at half the screen's size: it's soft anyway. */
const HALF = 0.5;

/** The dark over a player's map: whole where they've never been, thin where they remember (if they do), gone where they see. */
export class Veil {
  readonly sprite = new Sprite();
  private readonly scene = new Container();
  private readonly dark = new Graphics();
  private readonly known = new Sprite();
  private readonly world = new Container();
  private readonly areas = new Graphics();
  private readonly soft = new BlurFilter({ strength: 3, quality: 3 });
  private readonly sharp = new Container();
  private readonly now = new Sprite();
  private target?: RenderTexture;
  private light?: RenderTexture;

  constructor(private readonly map: { width: number; height: number }) {
    this.known.blendMode = "erase";
    // Made soft first, in a picture of its own: a filter and this blend don't go together.
    this.areas.filters = [this.soft];
    this.sharp.addChild(this.areas);
    this.now.blendMode = "erase";
    this.world.addChild(this.known);
    this.scene.addChild(this.dark, this.world, this.now);
    this.sprite.scale.set(1 / HALF);
  }
  /** What's in sight, and what has been. */
  set(areas: number[][], seen: Seen, memory: boolean) {
    this.known.alpha = memory ? 0.42 : 0;
    this.areas.clear();
    for (const a of areas) if (a.length > 5) this.areas.poly(a).fill(0xffffff);
    const canvas = new OffscreenCanvas(seen.across, seen.down);
    const c = canvas.getContext("2d")!;
    const px = c.createImageData(seen.across, seen.down);
    seen.bits.forEach((b, i) => b && px.data.fill(255, i * 4, i * 4 + 4));
    c.putImageData(px, 0, 0);
    const old = this.known.texture;
    this.known.texture = Texture.from(canvas as unknown as HTMLCanvasElement, true);
    this.known.texture.source.scaleMode = "linear";
    this.known.setSize(seen.across * seen.step, seen.down * seen.step);
    if (old !== Texture.EMPTY) old.destroy(true);
  }
  /** Before the frame it's part of. */
  draw(renderer: Renderer, width: number, height: number, scale: number, left: number, top: number) {
    const [w, h] = [Math.ceil(width * HALF), Math.ceil(height * HALF)];
    if (!this.target || this.target.width !== w || this.target.height !== h) {
      this.target?.destroy(true);
      this.light?.destroy(true);
      this.target = RenderTexture.create({ width: w, height: h });
      this.light = RenderTexture.create({ width: w, height: h });
      this.now.texture = this.light;
      this.target.source.scaleMode = "linear";
      this.sprite.texture = this.target;
      this.dark.clear().rect(0, 0, w, h).fill(0x000000);
    }
    this.world.scale.set(scale * HALF);
    this.world.position.set(left * HALF, top * HALF);
    this.sharp.scale.copyFrom(this.world.scale);
    this.sharp.position.copyFrom(this.world.position);
    renderer.render({ container: this.sharp, target: this.light!, clear: true, clearColor: [0, 0, 0, 0] });
    renderer.render({ container: this.scene, target: this.target, clear: true, clearColor: [0, 0, 0, 0] });
  }
  destroy() {
    this.target?.destroy(true);
    this.light?.destroy(true);
    this.sharp.destroy({ children: true });
    if (this.known.texture !== Texture.EMPTY) this.known.texture.destroy(true);
    this.scene.destroy({ children: true });
  }
}

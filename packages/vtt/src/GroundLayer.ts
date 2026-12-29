import { Container, Graphics, Text } from "pixi.js";
import { feetText, heightColour, type SeenZone } from "./shared/ground";

/** Heights of the ground as on a map of hills: a line round each, with small strokes down the slope, a light tint, and its feet. Under the tokens; it takes no clicks. */
export class GroundLayer {
  readonly all = new Container();
  private readonly tint = new Graphics();
  private readonly lines = new Graphics();
  private readonly words = new Container();
  private zones: readonly SeenZone[] = [];
  private drawn = 0;
  constructor(private readonly resolution: () => number) {
    this.all.addChild(this.tint, this.lines, this.words);
  }
  set(zones: readonly SeenZone[]) {
    this.zones = zones;
    this.drawn = 0;
    this.words.removeChildren().forEach((t) => t.destroy());
    const g = this.tint.clear();
    for (const z of zones) {
      if ("whole" in z.fill) g.poly(z.fill.whole);
      else for (let i = 0; i < z.fill.rows.length; i += 3) g.rect(z.fill.rows[i + 1]!, z.fill.rows[i]!, z.fill.rows[i + 2]! - z.fill.rows[i + 1]!, z.fill.step);
      g.fill({ color: heightColour(z.feet), alpha: 0.13 });
    }
  }
  /** Lines as thick at any zoom; made again only when it changes. */
  draw(cell: number, scale: number) {
    if (!this.all.visible || this.drawn === scale) return;
    this.drawn = scale;
    const px = 1 / scale;
    const g = this.lines.clear();
    // Strokes as far apart as the map's squares ask, but never a smear from afar.
    const apart = Math.max(cell / 3, 11 * px);
    const long = Math.max(cell / 9, 5 * px);
    for (const z of this.zones) {
      const color = heightColour(z.feet);
      const way = (width: number, c: number, alpha: number) => {
        for (const l of z.lines) for (let i = 0; i < l.length; i += 2) i ? g.lineTo(l[i]!, l[i + 1]!) : g.moveTo(l[0]!, l[1]!);
        if (z.lines.length) g.stroke({ color: c, width: width * px, alpha, cap: "round", join: "round" });
      };
      way(5, 0x0c1018, 0.55);
      let any = false;
      for (const l of z.lines) {
        let left = apart / 2;
        for (let i = 2; i < l.length; i += 2) {
          const [ax, ay, bx, by] = [l[i - 2]!, l[i - 1]!, l[i]!, l[i + 1]!];
          const d = Math.hypot(bx - ax, by - ay);
          if (!d) continue;
          // The zone's on the right of the line (y goes down the map): down the slope is left of it, or right.
          const side = z.out ? 1 : -1;
          const [nx, ny] = [((by - ay) / d) * side, (-(bx - ax) / d) * side];
          for (; left < d; left += apart) {
            const [x, y] = [ax + ((bx - ax) * left) / d, ay + ((by - ay) * left) / d];
            g.moveTo(x, y).lineTo(x + nx * long, y + ny * long);
            any = true;
          }
          left -= d;
        }
      }
      if (any) g.stroke({ color, width: 2 * px, alpha: 0.85, cap: "round" });
      way(2.5, color, 0.95);
    }
    // Not before there's a screen to draw on: what's told may be here first.
    if (!this.words.children.length)
      for (const z of this.zones) {
        if (!z.at) continue;
        const t = new Text({ text: feetText(z.feet), style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 17, fill: "#ffffff", stroke: { color: "#0c1018", width: 5, join: "round" } }, resolution: this.resolution() });
        t.anchor.set(0.5);
        t.tint = heightColour(z.feet);
        t.position.set(...z.at);
        this.words.addChild(t);
      }
    let i = 0;
    for (const z of this.zones) {
      if (!z.at) continue;
      const t = this.words.children[i++]!;
      t.scale.set(px);
      // Too small from here to be told apart from its own number.
      const xs = z.lines.flatMap((l) => l.filter((_, k) => k % 2 === 0));
      t.visible = !xs.length || (Math.max(...xs) - Math.min(...xs)) * scale > 34;
    }
  }
}

import { Container, Graphics, Text } from "pixi.js";
import { lying, type Bearer, type SeenArea } from "./shared/areas";

/** Areas of effect as they lie on the map, under the tokens; their names over it. */
export class AreaLayer {
  readonly shapes = new Graphics();
  /** Round those the one picked touches. */
  readonly rings = new Graphics();
  readonly words = new Container();
  areas: SeenArea[] = [];
  /** In hand: in place of its own, or a new one. */
  doing?: (() => SeenArea | undefined) | undefined;
  touched: { id: string; how: "in" | "edge" }[] = [];
  private readonly texts: Text[] = [];
  constructor(private readonly resolution: () => number, private readonly bearer: (id: string) => Bearer | undefined, /** Where a token is seen, for its ring. */ private readonly seen: (id: string) => Bearer | undefined) {}

  draw(cell: number, scale: number, left: number, top: number) {
    const g = this.shapes.clear();
    const rings = this.rings.clear();
    const px = 1 / scale;
    const doing = this.doing?.();
    let used = 0;
    for (const a of [...this.areas.filter((x) => x.id !== doing?.id), ...(doing ? [doing] : [])]) {
      const who = a.on ? this.bearer(a.on) : undefined;
      if (a.on && !who) continue;
      const l = lying(a, cell, who);
      const color = parseInt(a.color.slice(1), 16);
      const shape = () => (l.circle !== undefined ? g.circle(l.from.x, l.from.y, l.circle) : g.poly(l.corners!));
      shape().fill({ color, alpha: 0.24 }).stroke({ color: 0x0c1018, width: 5 * px, alpha: 0.55, join: "round" });
      shape().stroke({ color, width: 2.5 * px, join: "round" });
      const words = [a.label, l.up ? `${Math.abs(l.up)} ft ${l.up > 0 ? "up" : "down"}` : ""].filter(Boolean).join(" · ");
      if (!words) continue;
      let t = this.texts[used];
      if (!t) {
        t = new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 16, fill: "#ffffff", stroke: { color: "#0c1018", width: 4, join: "round" } }, resolution: this.resolution() });
        t.anchor.set(0.5, 1);
        this.texts.push(t);
        this.words.addChild(t);
      }
      used++;
      if (t.text !== words) t.text = words;
      t.visible = true;
      // Over its highest point.
      const [x, y] = l.circle !== undefined ? [l.from.x, l.from.y - l.circle] : [l.corners!.reduce((s, p) => s + p.x, 0) / l.corners!.length, Math.min(...l.corners!.map((p) => p.y))];
      t.position.set(Math.round(left + x * scale), Math.round(top + y * scale - 4));
    }
    for (const t of this.texts.slice(used)) t.visible = false;
    for (const { id, how } of this.touched) {
      const t = this.seen(id);
      if (t) rings.circle(t.x, t.y, (t.size * cell) / 2 + 3 * px).stroke({ color: how === "in" ? 0xff7a59 : 0xf2d27a, width: (how === "in" ? 4 : 2.5) * px });
    }
  }
}

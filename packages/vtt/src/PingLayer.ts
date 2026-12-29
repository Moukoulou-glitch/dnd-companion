import { Container, Graphics, Text } from "pixi.js";
import { atEdge, beside } from "./shared/ping";

const LASTS = 2600;
const FOCUS = 0xf2d27a;
const PING = 0x86b8f5;
interface Ping {
  x: number;
  y: number;
  by: string;
  focus: boolean;
  at: number;
}

/** "Look here": rings that spread from a point and fade, the same size at any zoom; at the screen's edge, pointing to it, when it's out of sight. */
export class PingLayer {
  readonly shapes = new Graphics();
  readonly words = new Container();
  private pings: Ping[] = [];
  private readonly texts: Text[] = [];
  constructor(private readonly resolution: () => number) {}

  /** One for each person: the latest. */
  add(p: Omit<Ping, "at">) {
    this.pings = [...this.pings.filter((o) => o.by !== p.by), { ...p, at: performance.now() }];
  }
  private say(i: number, text: string, x: number, y: number, color: number, alpha: number) {
    let t = this.texts[i];
    if (!t) {
      t = new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 17, fill: "#ffffff", stroke: { color: "#0c1018", width: 5, join: "round" } }, resolution: this.resolution() });
      t.anchor.set(0.5);
      this.texts.push(t);
      this.words.addChild(t);
    }
    if (t.text !== text) t.text = text;
    t.tint = color;
    t.alpha = alpha;
    t.visible = !!text;
    t.position.set(Math.round(x), Math.round(y));
  }
  /** Over the screen, in its own pixels. Whether there's more to come. `still`: no motion, only there and gone. */
  draw(scale: number, left: number, top: number, width: number, height: number, still: boolean, /** The panel over a point of the screen, if any. */ under: (x: number, y: number) => { left: number; right: number } | undefined): boolean {
    const g = this.shapes.clear();
    const now = performance.now();
    this.pings = this.pings.filter((p) => now - p.at < LASTS);
    this.pings.forEach((p, i) => {
      const age = (now - p.at) / LASTS;
      const alpha = age < 0.7 ? 1 : (1 - age) / 0.3;
      const color = p.focus || !p.by ? FOCUS : PING;
      const [x, y] = [left + p.x * scale, top + p.y * scale];
      const over = under(x, y);
      const edge = atEdge(x, y, width, height) ?? (over && beside(x, y, over, width, height));
      if (edge) {
        const { x: ex, y: ey, turn } = edge;
        const tip = (r: number, a: number): [number, number] => [ex + Math.cos(turn + a) * r, ey + Math.sin(turn + a) * r];
        g.poly([...tip(20, 0), ...tip(16, 2.4), ...tip(6, Math.PI), ...tip(16, -2.4)]).fill({ color, alpha }).stroke({ color: 0x0c1018, width: 2, alpha });
        return this.say(i, p.by, ex - Math.cos(turn) * 34, ey - Math.sin(turn) * 34 - (over ? 24 : 0), color, alpha);
      }
      for (const lag of still ? [0] : [0, 0.33, 0.66]) {
        const t = still ? 0.6 : ((now - p.at) / 1100 + lag) % 1;
        // Not one that was on its way before it began.
        if (!still && (now - p.at) / 1100 < 1 - lag && lag) continue;
        const r = 8 + 52 * (1 - (1 - t) ** 2);
        const a = alpha * (still ? 1 : 1 - t);
        g.circle(x, y, r).stroke({ color: 0x0c1018, width: 6, alpha: a * 0.5 });
        g.circle(x, y, r).stroke({ color, width: 3.5, alpha: a });
      }
      g.circle(x, y, 7).fill({ color, alpha }).stroke({ color: 0x0c1018, width: 2.5, alpha });
      this.say(i, p.by, x, y - 26, color, alpha);
    });
    for (const t of this.texts.slice(this.pings.length)) t.visible = false;
    return this.pings.length > 0;
  }
}

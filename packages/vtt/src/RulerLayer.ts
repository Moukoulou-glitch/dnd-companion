import { Container, Graphics, Text } from "pixi.js";
import { reach } from "./shared/lights";
import { beneath, inWords, measure, type Diagonals, type Ruler, type Spot } from "./shared/measure";
import type { Grid } from "./shared/table";

const MINE = 0xf2d27a;
const THEIRS = 0x86b8f5;

/** What's being measured, one's own and the others': lines over the tokens, and how far in words of the same size at any zoom. */
export class RulerLayer {
  readonly lines = new Graphics();
  readonly words = new Container();
  /** By whose they are; one's own: "". */
  private readonly rulers = new Map<string, Ruler>();
  private readonly texts: Text[] = [];
  private used = 0;
  diagonals: Diagonals = "five";
  constructor(private readonly resolution: () => number, private readonly who: (s: Spot) => string | undefined = () => undefined) {}

  set(by: string, ruler: Ruler | undefined) {
    if (ruler) this.rulers.set(by, ruler);
    else this.rulers.delete(by);
  }
  /** Those of the others only. */
  clearOthers() {
    for (const by of [...this.rulers.keys()]) if (by) this.rulers.delete(by);
  }
  private say(text: string, x: number, y: number, color: number, big: boolean) {
    let t = this.texts[this.used];
    if (!t) {
      t = new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 18, fill: "#ffffff", stroke: { color: "#0c1018", width: 5, join: "round" } }, resolution: this.resolution() });
      t.anchor.set(0.5);
      this.texts.push(t);
      this.words.addChild(t);
    }
    this.used++;
    if (t.text !== text) t.text = text;
    t.tint = color;
    t.scale.set(big ? 1.15 : 0.85);
    t.visible = true;
    t.position.set(Math.round(x), Math.round(y));
  }
  draw(grid: Grid, scale: number, left: number, top: number) {
    const g = this.lines.clear();
    this.used = 0;
    const px = 1 / scale;
    for (const [by, r] of this.rulers) {
      const color = by ? THEIRS : MINE;
      const [first, last] = [r.spots[0]!, r.spots.at(-1)!];
      if (r.range) {
        const far = reach(r.range, grid.size, first.size ?? (grid.type === "none" ? 0 : 1));
        g.circle(first.x, first.y, far).fill({ color, alpha: 0.1 }).stroke({ color, width: 2 * px, alpha: 0.9 });
        this.say(`${r.range} ft`, left + first.x * scale, top + (first.y - far) * scale - 12, color, false);
      }
      const way = (width: number, c: number, alpha: number) => {
        r.spots.forEach((s, i) => (i ? g.lineTo(s.x, s.y) : g.moveTo(s.x, s.y)));
        g.stroke({ color: c, width: width * px, alpha, cap: "round", join: "round" });
      };
      if (r.spots.length > 1) {
        way(7, 0x0c1018, 0.75);
        way(3, color, 1);
      }
      for (const s of r.spots) g.circle(s.x, s.y, 5 * px).fill(color).stroke({ color: 0x0c1018, width: 1.5 * px });
      const m = measure(grid, this.diagonals, r.spots);
      const at = (x: number, y: number) => [left + x * scale, top + y * scale - 20] as const;
      if (r.spots.length > 1) {
        // Each corner: how far it is till there.
        r.spots.slice(1, -1).forEach((s, i) => this.say(`${m.feet[i]}`, ...at(s.x, s.y), color, false));
        const unit = grid.type.startsWith("hex") ? "hex" : "square";
        const low = beneath(grid, this.diagonals, r.spots);
        const below = [...(low.last ? [`The ground there: ${inWords(low.last)}`] : []), ...(low.first ? [`From the ground under ${this.who(first) ?? "the start"}: ${inWords(low.first)}`] : [])];
        const [x, y] = at(last.x, last.y);
        below.forEach((t, i) => this.say(t, x, y - (below.length - 1 - i) * 20, color, false));
        const up = y - below.length * 20 - (below.length ? 4 : 0);
        this.say(`${low.last ? `${this.who(last) ?? "Up there"}: ` : ""}${inWords(m)}${m.squares === undefined || m.up ? "" : ` · ${m.squares} ${unit}${m.squares === 1 ? "" : unit === "hex" ? "es" : "s"}`}${by ? ` (${by})` : ""}`, x, up, color, true);
      }
    }
    for (const t of this.texts.slice(this.used)) t.visible = false;
  }
}

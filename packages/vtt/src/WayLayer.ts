import { Container, Graphics, Text } from "pixi.js";
import type { Stop } from "./shared/movement";

/** The way of the one whose turn it is, on this person's screen. */
export interface Walked {
  token: string;
  stops: Stop[];
  /** What it comes to, were it to stop here (none: as it is). */
  says(to?: { x: number; y: number }): { text: string; color: number };
}

/** How it came to where it is this turn, under the tokens, and what that costs by it while it's moving. */
export class WayLayer {
  readonly lines = new Graphics();
  readonly words = new Container();
  private text?: Text;
  way?: Walked | undefined;
  constructor(private readonly resolution: () => number) {}

  /** `at`: where it's shown now, brought to its place on the grid. */
  draw(at: { x: number; y: number; size: number } | undefined, cell: number, scale: number, left: number, top: number) {
    const g = this.lines.clear();
    if (this.text) this.text.visible = false;
    const { way } = this;
    if (!way || !at) return;
    const px = 1 / scale;
    const last = way.stops.at(-1)!;
    const moving = Math.hypot(at.x - last.x, at.y - last.y) > cell * 0.2;
    if (way.stops.length < 2 && !moving) return;
    const { text, color } = way.says(moving ? at : undefined);
    const all: Stop[] = moving ? [...way.stops, at] : way.stops;
    for (const [width, c, alpha] of [[7, 0x0c1018, 0.6], [3, color, 1]] as const) {
      let drawn = false;
      all.forEach((s, i) => {
        // Where it was put, not where it walked: no line.
        if (i && !s.free) {
          g.moveTo(all[i - 1]!.x, all[i - 1]!.y).lineTo(s.x, s.y);
          drawn = true;
        }
      });
      if (drawn) g.stroke({ color: c, width: width * px, alpha, cap: "round", join: "round" });
    }
    all.forEach((s, i) => i < all.length - 1 && g.circle(s.x, s.y, (i ? 4 : 6) * px).fill(color).stroke({ color: 0x0c1018, width: 1.5 * px }));
    if (!moving) return;
    if (!this.text) {
      this.text = new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 20, fill: "#ffffff", stroke: { color: "#0c1018", width: 5, join: "round" } }, resolution: this.resolution() });
      this.text.anchor.set(0.5, 1);
      this.words.addChild(this.text);
    }
    const t = this.text;
    if (t.text !== text) t.text = text;
    t.tint = color;
    t.visible = true;
    t.position.set(Math.round(left + at.x * scale), Math.round(top + (at.y - (at.size * cell) / 2) * scale - 10));
  }
}

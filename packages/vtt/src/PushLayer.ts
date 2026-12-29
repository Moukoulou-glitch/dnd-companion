import { Graphics } from "pixi.js";
import type { Planned } from "./shared/pushes";

const COLOR = 0xffb84d;
/** Where those offered to be pushed would end: an arrow each, and a ring as big as they are. On the DM's map alone, over the tokens. */
export class PushLayer {
  readonly shapes = new Graphics();
  all: readonly Planned[] = [];

  draw(cell: number, scale: number) {
    const g = this.shapes.clear();
    const px = 1 / scale;
    for (const p of this.all) {
      const [a, b] = [p.at, p.to];
      const far = Math.hypot(b.x - a.x, b.y - a.y);
      const r = Math.max(6 * px, (p.size * cell) / 2 - 3 * px);
      if (far < 1) {
        // Held where it stands.
        g.circle(a.x, a.y, r).stroke({ color: 0x0c1018, width: 7 * px, alpha: 0.6 }).circle(a.x, a.y, r).stroke({ color: COLOR, width: 3 * px, alpha: 0.7 });
        continue;
      }
      const [ux, uy] = [(b.x - a.x) / far, (b.y - a.y) / far];
      const head = Math.min(far * 0.5, Math.max(14 * px, cell * 0.3));
      const [hx, hy] = [b.x - ux * head, b.y - uy * head];
      g.circle(b.x, b.y, r).fill({ color: COLOR, alpha: 0.16 }).stroke({ color: COLOR, width: 2 * px, alpha: 0.9 });
      for (const [width, color, alpha] of [[9, 0x0c1018, 0.6], [5, COLOR, 1]] as const) g.moveTo(a.x, a.y).lineTo(hx, hy).stroke({ color, width: width * px, alpha, cap: "round" });
      g.poly([b.x, b.y, hx - uy * head * 0.55, hy + ux * head * 0.55, hx + uy * head * 0.55, hy - ux * head * 0.55]).fill(COLOR).stroke({ color: 0x0c1018, width: 2 * px });
    }
  }
}

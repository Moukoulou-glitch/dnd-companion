import type { Graphics } from "pixi.js";
import { aimed, aims, lying, placeFor, tidy, type Area, type Bearer } from "./shared/areas";
import { NO_GRID, snap, type Grid } from "./shared/table";
import { measure, type Diagonals } from "./shared/measure";
import type { Corner } from "./shared/walls";
import type { How, Tool } from "./WallTool";

/** What's to be put on the map: an area, or a token that floats (with the area round it, if it has one). */
export interface Placing {
  area?: Omit<Area, "id" | "x" | "y"> | undefined;
  /** Squares across. */
  thing?: number | undefined;
  /** It comes out of its caster: a click says which way. */
  from?: (Bearer & { id: string }) | undefined;
  /** How far from its caster it may be put: said, never stopped. */
  reach?: { x: number; y: number; feet: number } | undefined;
}
export interface Put {
  x: number;
  y: number;
  /** As it lies there; one round a thing goes with that. */
  area?: Omit<Area, "id"> | undefined;
}

/** One press of the mouse: there it goes. Seen under the pointer till then. */
export class PlaceTool implements Tool {
  what?: Placing | undefined;
  grid: Grid = NO_GRID;
  how: Diagonals = "five";
  private at?: { p: Corner; how: How } | undefined;
  constructor(private readonly on: { feet(x: number, y: number): number; put(p: Put): void; cancel(): void; redraw(): void }) {}

  where(p: Corner, how: How): Put | undefined {
    const w = this.what;
    if (!w) return undefined;
    if (w.from && w.area) {
      const { from } = w;
      const a = { ...w.area, x: from.x, y: from.y, on: from.id };
      return { x: from.x, y: from.y, area: tidy({ ...a, ...(aims(a.shape) ? aimed(a, this.grid.size, from, { x: p[0], y: p[1], height: this.on.feet(p[0], p[1]) }, how.free) : {}) }) };
    }
    const at = how.free ? { x: p[0], y: p[1] } : w.thing ? snap(this.grid, w.thing, p[0], p[1]) : placeFor(this.grid, w.area!, p[0], p[1]);
    const height = this.on.feet(at.x, at.y);
    return { ...at, ...(w.area ? { area: { ...w.area, ...at, ...(height ? { height } : {}), ...(aims(w.area.shape) ? { direction: w.area.shape === "cube" ? 0 : 90 } : {}) } } : {}) };
  }
  private put(p: Corner, how: How) {
    const it = this.where(p, how);
    this.at = undefined;
    if (it) this.on.put(it);
  }
  down(_p: Corner, _how: How, mouse: boolean) {
    return mouse;
  }
  move(p: Corner, how: How) {
    this.at = { p, how };
    this.on.redraw();
  }
  up(p: Corner, how: How) {
    this.put(p, how);
  }
  click(p: Corner, how: How) {
    this.put(p, how);
  }
  key(key: string) {
    if (key !== "Escape") return false;
    this.at = undefined;
    this.on.cancel();
    return true;
  }
  draw(g: Graphics, scale: number) {
    const it = this.at && this.where(this.at.p, this.at.how);
    if (!it) return;
    const px = 1 / scale;
    const r = this.what!.reach;
    const far = !!r && measure(this.grid, this.how, [{ x: r.x, y: r.y, size: 1 }, { x: it.x, y: it.y }]).whole > r.feet;
    if (r) g.circle(r.x, r.y, ((r.feet + 2.5) / 5) * this.grid.size).stroke({ color: far ? 0xe0505c : 0xf2d27a, width: 2 * px, alpha: 0.7 });
    if (it.area) {
      const l = lying(it.area, this.grid.size, this.what!.from);
      const color = far ? 0xe0505c : parseInt(it.area.color.slice(1), 16);
      (l.circle !== undefined ? g.circle(l.from.x, l.from.y, l.circle) : g.poly(l.corners!)).fill({ color, alpha: 0.28 }).stroke({ color, width: 3 * px });
    }
    if (this.what!.thing) g.circle(it.x, it.y, this.grid.size * 0.32).fill({ color: 0xffffff, alpha: 0.75 }).stroke({ color: 0x0c1018, width: 2 * px });
  }
}

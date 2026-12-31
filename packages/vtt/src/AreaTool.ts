import type { Rule } from "./shared/hazards";
import { settled } from "./shared/ground";
import type { Graphics } from "pixi.js";
import { PATCH_MAX, aimed, aims, lying, tidy, placeFor, type Area, type AreaKind, type Bearer } from "./shared/areas";
import { NO_GRID, type Grid } from "./shared/table";
import { simplify, type Change, type Corner } from "./shared/walls";
import type { How, Tool } from "./WallTool";

/** Sets areas of effect down, aims them, and moves them. What they look like is AreaLayer's. */
export class AreaTool implements Tool {
  areas: Area[] = [];
  grid: Grid = NO_GRID;
  picked?: string | undefined;
  /** What the next press sets down. `self`: a circle starts at the creature pressed, too. */
  next?: (AreaKind & { self?: boolean | undefined; rule?: Rule; by?: string }) | undefined;
  private scale = 1;
  /** A shape being drawn by hand, corner after corner. */
  private lasso?: Corner[] | undefined;
  private held?: { area: Area; from: Corner; moved: boolean; aim: boolean; fresh?: boolean } | undefined;
  constructor(private readonly on: { /** How high the ground is at a point. */ feet(x: number, y: number): number; token(x: number, y: number): (Bearer & { id: string }) | undefined; bearer(id: string): Bearer | undefined; change(c: Change<Area>): void; pick(id: string | undefined): void; /** Pointed at a place: who else may be meant there. */ aimed?(area: string, x: number, y: number): void; redraw(): void }) {}

  /** The one in hand, as it is meanwhile: drawn in place of its own, or before it's there. */
  get doing(): Area | undefined {
    return this.held?.area ?? (this.lasso && this.patch(this.lasso));
  }
  private patch(all: Corner[]): Area | undefined {
    if (!this.next || all.length < 3) return undefined;
    // As few corners as it takes to look the same.
    let points = simplify(all, 3 / this.scale);
    for (let by = 6; points.length > PATCH_MAX; by *= 2) points = simplify(all, by / this.scale);
    if (points.length < 3) return undefined;
    const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
    const box = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] as const;
    // A slip isn't a shape.
    if (Math.min(box[1] - box[0], box[3] - box[2]) * this.scale < 8) return undefined;
    const [x, y] = [Math.round((box[0] + box[1]) / 2), Math.round((box[2] + box[3]) / 2)];
    const { self: _, ...kind } = this.next;
    return tidy({ ...kind, size: 5, id: this.drawing, x, y, height: this.on.feet(x, y), points: points.map((p): [number, number] => [Math.round(p[0] - x), Math.round(p[1] - y)]) });
  }
  private drawing = "";
  private from(a: Area) {
    return lying(a, this.grid.size, a.on ? this.on.bearer(a.on) : undefined).from;
  }
  private handle(a: Area): Corner {
    const { from } = { from: this.from(a) };
    const turn = (((a.direction ?? 0) - 90) * Math.PI) / 180;
    const far = Math.max(46 / this.scale, Math.min((a.size / 5) * this.grid.size * (a.shape === "cube" && !a.on ? 0.5 : 1), 220 / this.scale));
    return [from.x + Math.cos(turn) * far, from.y + Math.sin(turn) * far];
  }
  private hit(p: Corner): Area | undefined {
    return [...this.areas].reverse().find((a) => {
      const f = this.from(a);
      return Math.hypot(f.x - p[0], f.y - p[1]) * this.scale < 16;
    });
  }
  private place(p: Corner, how: How): Area | undefined {
    if (!this.next || this.next.shape === "patch") return undefined;
    const { self, ...kind } = this.next;
    const id = crypto.randomUUID();
    const who = how.free ? undefined : this.on.token(p[0], p[1]);
    const direction = aims(kind.shape) ? { direction: 90 } : {};
    if (who && (self || aims(kind.shape))) return { ...kind, id, x: who.x, y: who.y, on: who.id, ...direction };
    const at = how.free ? { x: p[0], y: p[1] } : placeFor(this.grid, kind, p[0], p[1]);
    // On someone who isn't on the ground: up there. Else on the ground, however high that is.
    const height = who ? who.height : this.on.feet(at.x, at.y);
    return { ...kind, id, ...at, ...(height ? { height } : {}), ...(kind.shape === "cube" ? { direction: 0 } : direction) };
  }
  down(p: Corner, how: How, mouse: boolean): boolean {
    const one = this.areas.find((a) => a.id === this.picked);
    if (one && aims(one.shape)) {
      const h = this.handle(one);
      if (Math.hypot(h[0] - p[0], h[1] - p[1]) * this.scale < 14) {
        this.held = { area: one, from: p, moved: false, aim: true };
        return true;
      }
    }
    const area = this.hit(p);
    if (area) {
      this.on.pick(area.id);
      this.held = { area, from: p, moved: false, aim: false };
      return true;
    }
    if (!mouse || one) return mouse;
    if (this.next?.shape === "patch") {
      this.drawing = crypto.randomUUID();
      this.lasso = [p];
      return true;
    }
    // A new one: pressed where it starts, dragged where it points.
    const made = this.place(p, how);
    if (made) this.held = { area: made, from: p, moved: false, aim: aims(made.shape), fresh: true };
    this.on.redraw();
    return true;
  }
  move(p: Corner, how: How) {
    if (this.lasso) {
      const last = this.lasso.at(-1)!;
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) * this.scale >= 4) this.lasso.push(p);
      return this.on.redraw();
    }
    const h = this.held;
    if (!h) return;
    if (!h.moved && Math.hypot(p[0] - h.from[0], p[1] - h.from[1]) * this.scale < 4) return;
    h.moved = true;
    if (h.aim) {
      const b = h.area.on ? this.on.bearer(h.area.on) : undefined;
      // Over someone: at them, as high as they are. By fives; to the degree with Alt.
      const who = this.on.token(p[0], p[1]);
      const { direction, tilt } = aimed(h.area, this.grid.size, b, { x: p[0], y: p[1], height: who && who.id !== h.area.on ? who.height : this.on.feet(p[0], p[1]) }, how.free);
      h.area = tidy({ ...h.area, direction, tilt });
    } else if (!h.area.on) {
      const to = how.free ? { x: p[0], y: p[1] } : placeFor(this.grid, h.area, p[0], p[1]);
      const height = settled(h.area.height ?? 0, this.on.feet(h.area.x, h.area.y), this.on.feet(to.x, to.y));
      h.area = tidy({ ...h.area, ...to, height });
    }
    this.on.redraw();
  }
  up(p: Corner, how: How) {
    if (this.lasso) {
      const made = this.patch(this.lasso);
      this.lasso = undefined;
      if (made) this.on.change({ remove: [], put: [made] });
      return this.on.redraw();
    }
    const h = this.held;
    this.held = undefined;
    if (!h) return this.click(p, how);
    if (h.fresh || h.moved) this.on.change({ remove: [], put: [h.area] });
    if (h.fresh) this.on.pick(h.area.id);
    if (h.aim && h.moved) this.on.aimed?.(h.area.id, p[0], p[1]);
    this.on.redraw();
  }
  /** A finger's tap, or a click with one picked: beside it, it's let go. */
  click(p: Corner, how: How) {
    const area = this.hit(p);
    if (area) return this.on.pick(area.id);
    if (this.picked) return this.on.pick(undefined);
    const made = this.place(p, how);
    if (!made) return;
    this.on.change({ remove: [], put: [made] });
    this.on.pick(made.id);
  }
  key(key: string): boolean {
    if (key === "Escape" && this.lasso) {
      this.lasso = undefined;
      this.on.redraw();
      return true;
    }
    if (key === "Escape" && (this.held || this.picked)) {
      this.held = undefined;
      this.on.pick(undefined);
      this.on.redraw();
      return true;
    }
    if ((key === "Delete" || key === "Backspace") && this.picked) {
      this.on.change({ remove: [this.picked], put: [] });
      this.on.pick(undefined);
      return true;
    }
    return false;
  }
  /** The marks to take hold of them by. */
  draw(g: Graphics, scale: number) {
    this.scale = scale;
    const px = 1 / scale;
    const all = this.held?.fresh ? [...this.areas, this.held.area] : this.areas;
    for (const was of all) {
      const a = this.held?.area.id === was.id ? this.held.area : was;
      const color = parseInt(a.color.slice(1), 16);
      const picked = a.id === this.picked || a.id === this.held?.area.id;
      const { x, y } = this.from(a);
      if (picked && aims(a.shape)) {
        const [hx, hy] = this.handle(a);
        g.moveTo(x, y).lineTo(hx, hy).stroke({ color: 0xffffff, width: 1.5 * px, alpha: 0.7 });
        g.circle(hx, hy, 7 * px).fill(0xffffff).stroke({ color: 0x0c1018, width: 1.5 * px });
      }
      g.circle(x, y, 9 * px).fill({ color: 0x1d2533, alpha: 0.95 }).stroke({ color: picked ? 0xffffff : color, width: 2.5 * px });
      g.circle(x, y, 3 * px).fill(color);
    }
  }
}

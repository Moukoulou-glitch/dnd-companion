import type { Graphics } from "pixi.js";
import { chains, moveCorner, nearCorner, nearWall, opening, simplify, type Corner, type Wall, type WallsChange } from "./shared/walls";
import type { Grid } from "./shared/table";

export type Drawing = { does: "pick" } | { does: "draw"; kind: Wall["kind"]; how: "corners" | "room" | "hand" };
/** What takes the pointer on the map while it's in hand. Points are the map's own. */
export interface Tool {
  /** Whether it takes this press (and then the moves until it's let go); if not, the map moves, and a click is told. */
  down(p: Corner, free: boolean): boolean;
  move(p: Corner, free: boolean): void;
  up(p: Corner, free: boolean): void;
  click(p: Corner, free: boolean): void;
  key(key: string): boolean;
  draw(g: Graphics, scale: number): void;
}
export const WALL_COLOURS = { wall: 0xf0a04b, door: 0x55bcb1, open: 0x8fe3a5, window: 0x86b8f5, picked: 0xffffff, secret: 0xd884e8 } as const;

/** Draws walls, doors and windows, and picks one to change. */
export class WallTool implements Tool {
  walls: Wall[] = [];
  grid: Grid | undefined;
  /** New corners go to the grid's (half squares too). Those of other walls come first, always. */
  snapping = false;
  scale = 1;
  picked?: string | undefined;
  private doing: Drawing = { does: "pick" };
  private path: Corner[] = [];
  private pointer?: Corner;
  /** A room's first corner, or a corner taken hold of. */
  private from?: Corner | undefined;
  private held?: { from: Corner; to: Corner } | undefined;

  constructor(private readonly on: { change(c: WallsChange): void; pick(id: string | undefined): void; redraw(): void }) {}

  set drawing(d: Drawing) {
    this.doing = d;
    this.path = [];
    this.from = this.held = undefined;
    this.on.redraw();
  }
  private id = () => crypto.randomUUID();
  private near(px: number) {
    return px / this.scale;
  }
  /** Where a new corner goes: on another's, on a wall, on the grid, or right there (Alt: right there). */
  private place(p: Corner, free: boolean): Corner {
    const round = (c: Corner): Corner => [Math.round(c[0] * 10) / 10, Math.round(c[1] * 10) / 10];
    if (free) return round(p);
    const first = this.path[0];
    if (first && Math.hypot(first[0] - p[0], first[1] - p[1]) < this.near(12)) return first;
    const c = nearCorner(this.walls, p, this.near(12)) ?? nearWall(this.walls, p, this.near(8))?.at;
    if (c) return c;
    const g = this.grid;
    if (!this.snapping || g?.type !== "square") return round(p);
    const to = (v: number, start: number) => start + Math.round((v - start) / (g.size / 2)) * (g.size / 2);
    return round([to(p[0], g.x), to(p[1], g.y)]);
  }

  down(p: Corner, free: boolean): boolean {
    const d = this.doing;
    this.pointer = p;
    if (d.does === "pick") {
      const w = this.walls.find((x) => x.id === this.picked);
      const c = w && nearCorner([w], p, this.near(12));
      if (!c) return false;
      this.held = { from: c, to: c };
      return true;
    }
    if (d.kind !== "wall" || d.how === "corners") return false;
    if (d.how === "room") this.from = this.place(p, free);
    else this.path = [this.place(p, free)];
    return true;
  }
  move(p: Corner, free: boolean) {
    this.pointer = p;
    const d = this.doing;
    if (this.held) {
      const others = this.walls.filter((w) => w.id !== this.picked);
      this.held.to = free ? p : (nearCorner(others, p, this.near(10)) ?? p);
    } else if (d.does === "draw" && d.kind === "wall" && d.how === "hand" && this.path.length) {
      const last = this.path.at(-1)!;
      if (Math.hypot(last[0] - p[0], last[1] - p[1]) > this.near(3)) this.path.push(p);
    }
    this.on.redraw();
  }
  up(p: Corner, free: boolean) {
    this.move(p, free);
    if (this.held) {
      const { from, to } = this.held;
      this.held = undefined;
      if (from !== to) this.on.change({ remove: [], put: moveCorner(this.walls, from, to) });
    } else if (this.from) {
      const [[x, y], [r, b]] = [this.from, this.place(p, free)];
      this.from = undefined;
      if (Math.min(Math.abs(r - x), Math.abs(b - y)) * this.scale > 6) this.on.change({ remove: [], put: [{ id: this.id(), kind: "wall", points: [[x, y], [r, y], [r, b], [x, b], [x, y]] }] });
    } else if (this.path.length) {
      const all = [...this.path, this.place(p, free)];
      this.path = [];
      const points = simplify(all, this.near(2.5));
      if (points.length > 1 && !(points.length === 2 && Math.hypot(points[0]![0] - points[1]![0], points[0]![1] - points[1]![1]) < this.near(6))) this.on.change({ remove: [], put: chains(points).map((c) => ({ id: this.id(), kind: "wall", points: c })) });
    }
    this.on.redraw();
  }
  click(p: Corner, free: boolean) {
    const d = this.doing;
    if (d.does === "pick") return this.on.pick(nearWall(this.walls, p, this.near(10))?.wall.id);
    if (d.kind === "wall" && d.how !== "corners") return;
    const at = this.place(p, free);
    const last = this.path.at(-1);
    // The same place again (a double click), or back at the start: it's done.
    if (last && Math.hypot(last[0] - at[0], last[1] - at[1]) < this.near(4)) return this.finish();
    this.path.push(at);
    if (d.kind !== "wall" ? this.path.length === 2 : this.path.length > 3 && at === this.path[0]) this.finish();
    this.on.redraw();
  }
  private finish() {
    const [d, path] = [this.doing, this.path];
    this.path = [];
    this.on.redraw();
    if (d.does !== "draw" || path.length < 2) return;
    this.on.change(d.kind === "wall" ? { remove: [], put: chains(path).map((c) => ({ id: this.id(), kind: "wall", points: c })) } : opening(this.walls, d.kind, path[0]!, path[1]!, this.near(12), this.id));
  }
  key(key: string): boolean {
    if (key === "Enter" && this.path.length) {
      this.finish();
      return true;
    }
    if (key === "Escape" && (this.path.length || this.picked)) {
      this.path = [];
      if (this.picked) this.on.pick(undefined);
      this.on.redraw();
      return true;
    }
    if ((key === "Delete" || key === "Backspace") && this.path.length) {
      this.path.pop();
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

  draw(g: Graphics, scale: number) {
    this.scale = scale;
    const line = (points: Corner[], color: number, width: number, alpha = 1) => {
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke({ color, width: width / scale, alpha, cap: "round", join: "round" });
    };
    const dot = ([x, y]: Corner, r: number, color: number) => g.circle(x, y, r / scale).fill(color).stroke({ color: 0x0c1018, width: 1 / scale });
    const moved = this.held ? new Map(moveCorner(this.walls, this.held.from, this.held.to).map((w) => [w.id, w])) : undefined;
    for (const was of this.walls) {
      const w = moved?.get(was.id) ?? was;
      const color = w.kind === "door" ? (w.open ? WALL_COLOURS.open : w.secret ? WALL_COLOURS.secret : WALL_COLOURS.door) : WALL_COLOURS[w.kind];
      line(w.points, 0x0c1018, w.kind === "wall" ? 6 : 9, 0.7);
      line(w.points, color, w.kind === "wall" ? 3 : 5, w.open ? 0.55 : 1);
      if (w.id === this.picked) {
        line(w.points, WALL_COLOURS.picked, 1.5);
        for (const c of w.points) dot(c, 5, WALL_COLOURS.picked);
      }
    }
    const d = this.doing;
    if (d.does !== "draw") return;
    const color = WALL_COLOURS[d.kind];
    const p = this.pointer;
    if (this.from && p) {
      const [[x, y], [r, b]] = [this.from, this.place(p, false)];
      line([[x, y], [r, y], [r, b], [x, b], [x, y]], color, 3);
    } else if (this.path.length) {
      line(d.how === "hand" && d.kind === "wall" ? this.path : [...this.path, ...(p ? [this.place(p, false)] : [])], color, 3);
      dot(this.path[0]!, 5, color);
    }
    // Where the next corner would go.
    if (p && !this.from && !(d.how === "hand" && this.path.length)) dot(this.place(p, false), 4, color);
  }
}

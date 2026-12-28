import type { Graphics } from "pixi.js";
import { chains, cut, moveCorner, nearCorner, nearWall, opening, simplify, type Corner, type Wall, type WallsChange } from "./shared/walls";
import type { Grid } from "./shared/table";

export type Drawing = { does: "pick" } | { does: "erase" } | { does: "draw"; kind: Wall["kind"]; how: "corners" | "room" | "hand" };
/** Alt: exactly there, joined to nothing. Shift: straight across, up or down from the corner before. */
export interface How {
  free: boolean;
  straight: boolean;
}
/** What takes the pointer on the map while it's in hand. Points are the map's own. */
export interface Tool {
  /** Whether it takes this press (and then the moves until it's let go); if not, the map moves, and a click is told. `mouse`: a finger's drag moves the map instead. */
  down(p: Corner, how: How, mouse: boolean): boolean;
  move(p: Corner, how: How): void;
  up(p: Corner, how: How): void;
  click(p: Corner, how: How): void;
  key(key: string): boolean;
  draw(g: Graphics, scale: number): void;
}
export const WALL_COLOURS = { wall: 0xf0a04b, door: 0x55bcb1, open: 0x8fe3a5, window: 0x86b8f5, low: 0xf3dc8c, picked: 0xffffff, secret: 0xd884e8 } as const;

/** Draws walls, doors and windows, and picks one to change. */
export class WallTool implements Tool {
  walls: Wall[] = [];
  grid: Grid | undefined;
  /** New corners go to the grid's (half squares too). Those of other walls come first, always. */
  snapping = false;
  scale = 1;
  /** How high the next ones are, in feet (none: past everything). */
  top: number | undefined;
  picked: ReadonlySet<string> = new Set();
  private doing: Drawing = { does: "pick" };
  private path: Corner[] = [];
  private pointer?: Corner;
  private how: How = { free: false, straight: false };
  /** Where the button went down, while it's a click or a drag yet to be told. */
  private press?: Corner | undefined;
  private boxFrom?: Corner | undefined;
  /** A room's first corner, or a corner taken hold of. */
  private from?: Corner | undefined;
  private held?: { from: Corner; to: Corner } | undefined;

  constructor(private readonly on: { change(c: WallsChange): void; pick(ids: string[], more: boolean): void; redraw(): void }) {}

  set drawing(d: Drawing) {
    this.doing = d;
    this.path = [];
    this.from = this.held = this.press = this.boxFrom = undefined;
    this.on.redraw();
  }
  private id = () => crypto.randomUUID();
  private wall(points: Corner[]): Wall {
    return { id: this.id(), kind: "wall", points, ...(this.top === undefined ? {} : { top: this.top }) };
  }
  private near(px: number) {
    return px / this.scale;
  }
  /** Where a new corner goes: on another's, on a wall, on the grid, or right there (Alt: right there). */
  private place(p: Corner, { free, straight }: How): Corner {
    const before = this.path.at(-1);
    if (straight && before) {
      const flat = Math.abs(p[0] - before[0]) > Math.abs(p[1] - before[1]);
      // As far as a corner nearby reaches, but straight all the same.
      const to = this.place(p, { free, straight: false });
      return flat ? [to[0], before[1]] : [before[0], to[1]];
    }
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

  down(p: Corner, how: How, mouse: boolean): boolean {
    const d = this.doing;
    this.pointer = p;
    this.how = how;
    if (d.does === "pick") {
      const c = this.picked.size === 1 ? nearCorner(this.walls.filter((w) => this.picked.has(w.id)), p, this.near(12)) : undefined;
      if (!c) {
        if (mouse) this.boxFrom = p;
        return mouse;
      }
      this.held = { from: c, to: c };
      return true;
    }
    if (d.does === "erase") {
      if (mouse) this.press = p;
      return mouse;
    }
    if (d.kind !== "wall" || d.how === "corners") {
      if (mouse) this.press = p;
      return mouse;
    }
    if (d.how === "room") this.from = this.place(p, how);
    else this.path = [this.place(p, how)];
    return true;
  }
  move(p: Corner, how: How) {
    this.pointer = p;
    this.how = how;
    const d = this.doing;
    if (this.held) {
      const others = this.walls.filter((w) => !this.picked.has(w.id));
      this.held.to = how.free ? p : (nearCorner(others, p, this.near(10)) ?? p);
    } else if (d.does === "draw" && d.kind === "wall" && d.how === "hand" && this.path.length) {
      const last = this.path.at(-1)!;
      if (Math.hypot(last[0] - p[0], last[1] - p[1]) > this.near(3)) this.path.push(p);
    }
    this.on.redraw();
  }
  up(p: Corner, how: How) {
    this.move(p, how);
    const moved = (from: Corner) => Math.hypot(from[0] - p[0], from[1] - p[1]) > this.near(6);
    if (this.press && this.doing.does === "erase") {
      const from = this.press;
      this.press = undefined;
      this.erase(from, moved(from) ? p : from);
    } else if (this.press) {
      // A drag draws a piece from where it began to where it ends; a click, one corner.
      const from = this.press;
      this.press = undefined;
      if (moved(from) && !this.path.length) this.click(from, how);
      this.click(p, how);
    } else if (this.boxFrom) {
      const from = this.boxFrom;
      this.boxFrom = undefined;
      if (!moved(from)) return this.click(p, how);
      const [x, y, r, b] = [Math.min(from[0], p[0]), Math.min(from[1], p[1]), Math.max(from[0], p[0]), Math.max(from[1], p[1])];
      this.on.pick(this.walls.filter((w) => w.points.every(([cx, cy]) => cx >= x && cx <= r && cy >= y && cy <= b)).map((w) => w.id), how.straight);
    } else if (this.held) {
      const { from, to } = this.held;
      this.held = undefined;
      if (from !== to) this.on.change({ remove: [], put: moveCorner(this.walls, from, to) });
    } else if (this.from) {
      const [[x, y], [r, b]] = [this.from, this.place(p, how)];
      this.from = undefined;
      if (Math.min(Math.abs(r - x), Math.abs(b - y)) * this.scale > 6) this.on.change({ remove: [], put: [this.wall([[x, y], [r, y], [r, b], [x, b], [x, y]])] });
    } else if (this.path.length) {
      const all = [...this.path, this.place(p, { ...how, straight: false })];
      this.path = [];
      const points = simplify(all, this.near(2.5));
      if (points.length > 1 && !(points.length === 2 && Math.hypot(points[0]![0] - points[1]![0], points[0]![1] - points[1]![1]) < this.near(6))) this.on.change({ remove: [], put: chains(points).map((c) => this.wall(c)) });
    }
    this.on.redraw();
  }
  private erase(from: Corner, to: Corner) {
    const c = cut(this.walls, from, to, this.near(12), this.id);
    if (c) this.on.change(c.change);
  }
  click(p: Corner, how: How) {
    const d = this.doing;
    if (d.does === "erase") return this.erase(p, p);
    if (d.does === "pick") {
      const id = nearWall(this.walls, p, this.near(10))?.wall.id;
      return this.on.pick(id ? [id] : [], how.straight);
    }
    if (d.kind === "wall" && d.how !== "corners") return;
    const at = this.place(p, how);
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
    this.on.change(d.kind === "wall" ? { remove: [], put: chains(path).map((c) => this.wall(c)) } : opening(this.walls, d.kind, path[0]!, path[1]!, this.near(12), this.id));
  }
  key(key: string): boolean {
    if (key === "Enter" && this.path.length) {
      this.finish();
      return true;
    }
    if (key === "Escape" && (this.path.length || this.picked.size)) {
      this.path = [];
      if (this.picked.size) this.on.pick([], false);
      this.on.redraw();
      return true;
    }
    if ((key === "Delete" || key === "Backspace") && this.path.length) {
      this.path.pop();
      this.on.redraw();
      return true;
    }
    if ((key === "Delete" || key === "Backspace") && this.picked.size) {
      this.on.change({ remove: [...this.picked], put: [] });
      this.on.pick([], false);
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
      const color = w.kind === "door" ? (w.open ? WALL_COLOURS.open : w.secret ? WALL_COLOURS.secret : WALL_COLOURS.door) : w.top !== undefined ? WALL_COLOURS.low : WALL_COLOURS[w.kind];
      line(w.points, 0x0c1018, w.kind === "wall" ? 6 : 9, 0.7);
      if (w.top === undefined || w.kind !== "wall") line(w.points, color, w.kind === "wall" ? 3 : 5, w.open ? 0.55 : 1);
      else {
        // One may see over it: in dashes, as long as they are on any map.
        const [on, off] = [9 / scale, 6 / scale];
        for (let i = 1; i < w.points.length; i++) {
          const [[ax, ay], [bx, by]] = [w.points[i - 1]!, w.points[i]!];
          const long = Math.hypot(bx - ax, by - ay) || 1;
          for (let d = 0; d < long; d += on + off) {
            const e = Math.min(long, d + on);
            g.moveTo(ax + ((bx - ax) * d) / long, ay + ((by - ay) * d) / long).lineTo(ax + ((bx - ax) * e) / long, ay + ((by - ay) * e) / long);
          }
        }
        g.stroke({ color, width: 3 / scale, cap: "round" });
      }
      if (this.picked.has(w.id)) {
        line(w.points, WALL_COLOURS.picked, 1.5);
        if (this.picked.size === 1) for (const c of w.points) dot(c, 5, WALL_COLOURS.picked);
      }
    }
    if (this.boxFrom && this.pointer) {
      const [[x, y], [r, b]] = [this.boxFrom, this.pointer];
      g.rect(Math.min(x, r), Math.min(y, b), Math.abs(r - x), Math.abs(b - y)).fill({ color: 0xf2d27a, alpha: 0.12 }).stroke({ color: 0xf2d27a, width: 1.5 / scale });
    }
    const d = this.doing;
    if (d.does === "erase" && this.pointer) {
      // What would go.
      const c = cut(this.walls, this.press ?? this.pointer, this.pointer, this.near(12), () => "");
      if (c) {
        line(c.piece, 0x0c1018, 11, 0.8);
        line(c.piece, 0xff6b6b, 6);
      }
      return;
    }
    if (d.does !== "draw") return;
    const color = d.kind === "wall" && this.top !== undefined ? WALL_COLOURS.low : WALL_COLOURS[d.kind];
    const p = this.pointer;
    if (this.from && p) {
      const [[x, y], [r, b]] = [this.from, this.place(p, this.how)];
      line([[x, y], [r, y], [r, b], [x, b], [x, y]], color, 3);
    } else if (this.press && !this.path.length && p) {
      line([this.place(this.press, this.how), this.place(p, this.how)], color, 3);
    } else if (this.path.length) {
      line(d.how === "hand" && d.kind === "wall" ? this.path : [...this.path, ...(p ? [this.place(p, this.how)] : [])], color, 3);
      dot(this.path[0]!, 5, color);
    }
    // Where the next corner would go.
    if (p && !this.from && !(d.how === "hand" && this.path.length)) dot(this.place(p, this.how), 4, color);
  }
}

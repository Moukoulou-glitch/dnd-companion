import type { Graphics } from "pixi.js";
import { ZONE_POINTS, heightColour, zoneAt, type GroundChange, type Zone } from "./shared/ground";
import type { Grid } from "./shared/table";
import { simplify, type Corner } from "./shared/walls";
import type { How, Tool } from "./WallTool";

export type GroundDoes = "hand" | "corners" | "box" | "circle" | "pick";
/** Draws zones of a height, and takes hold of one to move it or a corner of it. */
export class GroundTool implements Tool {
  zones: Zone[] = [];
  grid: Grid | undefined;
  /** Boxes line up with the grid. */
  snapping = true;
  feet = 10;
  slope = false;
  picked: string | undefined;
  private doing: GroundDoes = "hand";
  private scale = 1;
  private path: Corner[] = [];
  private from?: Corner | undefined;
  private pointer?: Corner | undefined;
  private how: How = { free: false, straight: false };
  private held?: { zone: Zone; from: Corner; /** One of its corners; none: all of it. */ corner?: number | undefined; now: Zone; moved: boolean } | undefined;
  constructor(private readonly on: { change(c: GroundChange): void; pick(id: string | undefined): void; redraw(): void }) {}

  set does(d: GroundDoes) {
    this.doing = d;
    this.drop();
  }
  /** Out of hand: nothing half drawn waits for the next time. */
  drop() {
    this.path = [];
    this.from = this.held = this.pointer = undefined;
    this.on.redraw();
  }
  private line(p: Corner, how: How): Corner {
    const g = this.grid;
    if (this.doing !== "box" || how.free || !this.snapping || g?.type !== "square") return p;
    return [g.x + Math.round((p[0] - g.x) / g.size) * g.size, g.y + Math.round((p[1] - g.y) / g.size) * g.size];
  }
  private shape(): Corner[] {
    const [a, p] = [this.from, this.pointer];
    if (!a || !p) return [];
    if (this.doing === "circle") {
      const r = Math.hypot(p[0] - a[0], p[1] - a[1]);
      return Array.from({ length: 48 }, (_, i): Corner => [a[0] + r * Math.cos((i * Math.PI) / 24), a[1] + r * Math.sin((i * Math.PI) / 24)]);
    }
    const [[x, y], [r, b]] = [this.line(a, this.how), this.line(p, this.how)];
    return [[x, y], [r, y], [r, b], [x, b]];
  }
  private keep(all: Corner[]) {
    let points = all;
    for (let by = 2 / this.scale; points.length > ZONE_POINTS; by *= 1.5) points = simplify(all, by);
    const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
    // A click, or a slip: not a zone.
    if (points.length < 3 || Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * this.scale < 8) return;
    this.on.change({ remove: [], put: [{ id: crypto.randomUUID(), feet: this.feet, ...(this.slope ? { slope: true as const } : {}), points: points.map(([x, y]): Corner => [Math.round(x), Math.round(y)]) }] });
  }
  private one() {
    return this.zones.find((z) => z.id === this.picked);
  }
  down(p: Corner, how: How, mouse: boolean): boolean {
    this.pointer = p;
    this.how = how;
    if (this.doing === "corners") return false;
    if (this.doing === "pick") {
      const one = this.one();
      const corner = one ? one.points.findIndex((c) => Math.hypot(c[0] - p[0], c[1] - p[1]) * this.scale < 10) : -1;
      const zone = corner >= 0 ? one! : zoneAt(this.zones, ...p);
      if (!zone) return false;
      // The one picked stays in hand, though a smaller one lies in it.
      this.held = { zone, from: p, now: zone, moved: false, ...(corner >= 0 ? { corner } : {}) };
      return mouse || corner >= 0 || zone.id === this.picked;
    }
    this.from = p;
    if (this.doing === "hand") this.path = [p];
    return true;
  }
  move(p: Corner, how: How) {
    this.pointer = p;
    this.how = how;
    const h = this.held;
    if (h) {
      const [dx, dy] = [p[0] - h.from[0], p[1] - h.from[1]];
      if (!h.moved && Math.hypot(dx, dy) * this.scale < 4) return;
      h.moved = true;
      const to = ([x, y]: Corner): Corner => [Math.round(x + dx), Math.round(y + dy)];
      h.now = { ...h.zone, points: h.zone.points.map((c, i) => (h.corner === undefined || h.corner === i ? to(c) : c)) };
    } else if (this.doing === "hand" && this.path.length) {
      const last = this.path.at(-1)!;
      if (Math.hypot(last[0] - p[0], last[1] - p[1]) * this.scale > 3) this.path.push(p);
    }
    this.on.redraw();
  }
  up(p: Corner, how: How) {
    this.move(p, how);
    const h = this.held;
    if (h) {
      this.held = undefined;
      if (h.moved) this.on.change({ remove: [], put: [h.now] });
      this.on.pick(h.zone.id);
    } else if (this.doing === "hand") this.keep(simplify(this.path, 2.5 / this.scale));
    else if (this.from) this.keep(this.shape());
    this.path = [];
    this.from = undefined;
    this.on.redraw();
  }
  click(p: Corner, _how: How) {
    this.held = undefined;
    if (this.doing === "pick") return this.on.pick(zoneAt(this.zones, ...p)?.id);
    if (this.doing !== "corners") return;
    const near = (c: Corner | undefined, by: number) => !!c && Math.hypot(c[0] - p[0], c[1] - p[1]) * this.scale < by;
    if (this.path.length > 2 && (near(this.path[0], 12) || near(this.path.at(-1), 4))) return this.finish();
    if (!near(this.path.at(-1), 4) && this.path.length < ZONE_POINTS) this.path.push(p);
    this.on.redraw();
  }
  private finish() {
    const path = this.path;
    this.path = [];
    this.keep(path);
    this.on.redraw();
  }
  key(key: string): boolean {
    if (this.path.length) {
      if (key === "Enter") this.finish();
      else if (key === "Escape") this.drop();
      else if (key === "Delete" || key === "Backspace") {
        this.path.pop();
        this.on.redraw();
      } else return false;
      return true;
    }
    if (!this.picked) return false;
    if (key === "Delete" || key === "Backspace") this.on.change({ remove: [this.picked], put: [] });
    else if (key !== "Escape") return false;
    this.on.pick(undefined);
    return true;
  }
  draw(g: Graphics, scale: number) {
    this.scale = scale;
    const px = 1 / scale;
    const draw = (points: readonly Corner[], color: number, close: boolean) => {
      if (points.length < 2) return;
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      if (close) g.closePath();
      g.stroke({ color, width: 3 * px, cap: "round", join: "round" });
    };
    const one = this.held?.moved ? this.held.now : this.one();
    if (one && this.doing === "pick") {
      draw(one.points, 0xffffff, true);
      for (const [x, y] of one.points) g.circle(x, y, 4 * px).fill(0xffffff).stroke({ color: 0x0c1018, width: px });
    }
    const color = heightColour(this.feet);
    if (this.from && this.doing !== "hand") draw(this.shape(), color, true);
    else if (this.path.length) {
      draw(this.doing === "corners" && this.pointer ? [...this.path, this.pointer] : this.path, color, false);
      const [x, y] = this.path[0]!;
      g.circle(x, y, 5 * px).fill(color).stroke({ color: 0x0c1018, width: px });
    }
  }
}

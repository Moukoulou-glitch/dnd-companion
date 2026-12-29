/**
 * What can be seen from a point, among walls. Exact: no rays sent out blindly, only the walls' own ends matter.
 * Used where it decides (the room) and where it's drawn (the page).
 */
export interface Wall {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** How high it reaches, in the map's pixels (none: past everything). */
  top?: number | undefined;
  /** The ground it stands on, when that isn't the scene's own. */
  base?: number | undefined;
}
export interface Point {
  x: number;
  y: number;
}
export type Polygon = Point[];

/** Walls that cross are cut where they do, so that of two in a direction one is always the nearer. Once, when they change. */
export function splitWalls(walls: Wall[]): Wall[] {
  const out: Wall[] = [];
  for (const [i, w] of walls.entries()) {
    const cuts = [0, 1];
    const [dx, dy] = [w.bx - w.ax, w.by - w.ay];
    for (const [j, o] of walls.entries()) {
      if (i === j || Math.max(o.ax, o.bx) < Math.min(w.ax, w.bx) - 1 || Math.min(o.ax, o.bx) > Math.max(w.ax, w.bx) + 1 || Math.max(o.ay, o.by) < Math.min(w.ay, w.by) - 1 || Math.min(o.ay, o.by) > Math.max(w.ay, w.by) + 1) continue;
      const [ex, ey] = [o.bx - o.ax, o.by - o.ay];
      const d = dx * ey - dy * ex;
      if (Math.abs(d) < 1e-9) continue;
      const t = ((o.ax - w.ax) * ey - (o.ay - w.ay) * ex) / d;
      const u = ((o.ax - w.ax) * dy - (o.ay - w.ay) * dx) / d;
      if (t > 1e-6 && t < 1 - 1e-6 && u > -1e-6 && u < 1 + 1e-6) cuts.push(t);
    }
    cuts.sort((a, b) => a - b);
    for (let k = 1; k < cuts.length; k++) if (cuts[k]! - cuts[k - 1]! > 1e-6) out.push({ ax: w.ax + dx * cuts[k - 1]!, ay: w.ay + dy * cuts[k - 1]!, bx: w.ax + dx * cuts[k]!, by: w.ay + dy * cuts[k]!, ...(w.top === undefined ? {} : { top: w.top }) });
  }
  return out;
}

/**
 * The area in sight of a point, no further than `range` (a square of that half-side; a circle is the light's or the
 * eye's own matter). `walls` from splitWalls. A wall the point stands on doesn't blind it.
 */
export function sight(from: Point, walls: Wall[], range: number): Polygon {
  const { x: ox, y: oy } = from;
  // Everything ends at the range's own four walls.
  const r = range;
  const near: Wall[] = [
    { ax: -r, ay: -r, bx: r, by: -r },
    { ax: r, ay: -r, bx: r, by: r },
    { ax: r, ay: r, bx: -r, by: r },
    { ax: -r, ay: r, bx: -r, by: -r },
  ];
  for (const w of walls) {
    const c = clip(w.ax - ox, w.ay - oy, w.bx - ox, w.by - oy, r);
    if (c) near.push(c);
  }
  interface Side extends Wall {
    from: number;
    to: number;
  }
  const sides: Side[] = [];
  const angles: number[] = [-Math.PI, Math.PI];
  for (const w of near) {
    const turn = w.ax * w.by - w.ay * w.bx;
    // Seen edge on: it hides nothing.
    if (Math.abs(turn) < 1e-6) continue;
    const s = turn > 0 ? w : { ax: w.bx, ay: w.by, bx: w.ax, by: w.ay };
    const [from, to] = [Math.atan2(s.ay, s.ax), Math.atan2(s.by, s.bx)];
    angles.push(from, to);
    // Across the line behind (−π, π): in two.
    if (from > to) sides.push({ ...s, from, to: Math.PI }, { ...s, from: -Math.PI, to });
    else sides.push({ ...s, from, to });
  }
  angles.sort((a, b) => a - b);
  sides.sort((a, b) => a.from - b.from);
  const out: Polygon = [];
  let open: Side[] = [];
  let next = 0;
  /** How far a wall is along a direction. */
  const far = (s: Wall, c: number, d: number) => {
    const [ex, ey] = [s.bx - s.ax, s.by - s.ay];
    return (s.ax * ey - s.ay * ex) / (c * ey - d * ex);
  };
  const put = (x: number, y: number) => {
    const p = out[out.length - 1];
    if (!p || Math.abs(p.x - ox - x) > 0.01 || Math.abs(p.y - oy - y) > 0.01) out.push({ x: ox + x, y: oy + y });
  };
  let last: Side | undefined;
  for (let i = 1; i < angles.length; i++) {
    const [a, b] = [angles[i - 1]!, angles[i]!];
    if (b - a < 1e-10) continue;
    const mid = (a + b) / 2;
    while (next < sides.length && sides[next]!.from <= mid) open.push(sides[next++]!);
    // Between two ends the nearest wall stays the nearest: asked once, in the middle.
    const [c, d] = [Math.cos(mid), Math.sin(mid)];
    let best: Side | undefined;
    let at = Infinity;
    let live = 0;
    for (const s of open) {
      if (s.to < mid) continue;
      open[live++] = s;
      const f = far(s, c, d);
      if (f > 0 && f < at) [at, best] = [f, s];
    }
    open.length = live;
    if (!best) continue;
    // The same wall going on: its corner is where it ends, not at each end of what's behind it.
    if (best !== last) {
      if (last) edge(last, a);
      edge(best, a);
    }
    last = best;
  }
  if (last) edge(last, Math.PI);
  function edge(s: Side, angle: number) {
    const [c, d] = [Math.cos(angle), Math.sin(angle)];
    const f = far(s, c, d);
    put(c * f, d * f);
  }
  return out;
}
/** The part of an area seen from its middle that lies within so many degrees about a direction (0: up the map, clockwise). */
export function wedge(area: Polygon, from: Point, direction: number, angle: number): Polygon {
  if (angle >= 360 || area.length < 3) return area;
  const [turn, wide] = [Math.PI * 2, (angle * Math.PI) / 180];
  const start = ((direction - 90) * Math.PI) / 180 - wide / 2;
  const past = area.map((p) => (((Math.atan2(p.y - from.y, p.x - from.x) - start) % turn) + turn) % turn);
  // The corners come in order round the middle: from the first past the start.
  let first = 0;
  past.forEach((a, i) => a < past[(i + past.length - 1) % past.length]! - Math.PI && (first = i));
  /** Where the area ends along a direction. */
  const end = (a: number): Point => {
    const [c, d] = [Math.cos(a), Math.sin(a)];
    let best = 0;
    for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
      const [p, q] = [area[j]!, area[i]!];
      const [ex, ey] = [q.x - p.x, q.y - p.y];
      const by = c * ey - d * ex;
      if (Math.abs(by) < 1e-9) continue;
      const t = ((p.x - from.x) * ey - (p.y - from.y) * ex) / by;
      const u = ((p.x - from.x) * d - (p.y - from.y) * c) / by;
      if (t > 0 && u >= -1e-9 && u <= 1 + 1e-9) best = Math.max(best, t);
    }
    return { x: from.x + c * best, y: from.y + d * best };
  };
  const out: Polygon = [{ x: from.x, y: from.y }, end(start)];
  for (let k = 0; k < area.length; k++) {
    const i = (first + k) % area.length;
    if (past[i]! > 1e-9 && past[i]! < wide - 1e-9) out.push(area[i]!);
  }
  out.push(end(start + wide));
  return out;
}
/** A wall within a box around the origin, or nothing. */
function clip(ax: number, ay: number, bx: number, by: number, r: number): Wall | undefined {
  if ((ax > r && bx > r) || (ax < -r && bx < -r) || (ay > r && by > r) || (ay < -r && by < -r)) return undefined;
  let from = 0;
  let to = 1;
  const [dx, dy] = [bx - ax, by - ay];
  for (const [p, q] of [[-dx, ax + r], [dx, r - ax], [-dy, ay + r], [dy, r - ay]] as const) {
    if (p === 0) {
      if (q < 0) return undefined;
    } else if (p < 0) from = Math.max(from, q / p);
    else to = Math.min(to, q / p);
    if (from >= to) return undefined;
  }
  return { ax: ax + dx * from, ay: ay + dy * from, bx: ax + dx * to, by: ay + dy * to };
}

/** What of a map is seen, or has been: a bit for each small square of it. */
export class Seen {
  readonly across: number;
  readonly down: number;
  readonly bits: Uint8Array;
  constructor(
    readonly width: number,
    readonly height: number,
    /** The side of one, in the map's pixels. */
    readonly step: number,
  ) {
    this.across = Math.ceil(width / step);
    this.down = Math.ceil(height / step);
    this.bits = new Uint8Array(this.across * this.down);
  }
  at(x: number, y: number): boolean {
    const [i, j] = [Math.floor(x / this.step), Math.floor(y / this.step)];
    return i >= 0 && j >= 0 && i < this.across && j < this.down && this.bits[j * this.across + i] !== 0;
  }
  /** Marks the squares an area's edge passes through (where `where` says so, by the point and the square). How many are new. */
  outline(area: Polygon, where?: (p: Point, square: number) => boolean): number {
    let fresh = 0;
    for (let i = 0, k = area.length - 1; i < area.length; k = i++) {
      const [a, b] = [area[k]!, area[i]!];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (this.step / 2)));
      for (let s = 0; s <= n; s++) {
        const p = { x: a.x + ((b.x - a.x) * s) / n, y: a.y + ((b.y - a.y) * s) / n };
        const [x, y] = [Math.floor(p.x / this.step), Math.floor(p.y / this.step)];
        if (x < 0 || y < 0 || x >= this.across || y >= this.down || this.bits[y * this.across + x] || (where && !where(p, y * this.across + x))) continue;
        this.bits[y * this.across + x] = 1;
        fresh++;
      }
    }
    return fresh;
  }
  /** Marks the squares whose middle is in an area (within a circle, if there's one), and where `only` says so. How many are new. */
  fill(area: Polygon, circle?: Point & { radius: number }, only?: Seen, /** Parts of it that aren't in it after all. */ but: readonly Polygon[] = []): number {
    let fresh = 0;
    const { step } = this;
    let [top, bottom] = [Infinity, -Infinity];
    for (const p of area) [top, bottom] = [Math.min(top, p.y), Math.max(bottom, p.y)];
    const xs: number[] = [];
    // Row by row, what's missing from it: put together, so that however many lie over one another it's asked once.
    const missing = new Map<number, [number, number][]>();
    const [first, last] = circle ? [Math.max(top, circle.y - circle.radius), Math.min(bottom, circle.y + circle.radius)] : [top, bottom];
    for (const p of but) {
      let [t, b] = [Infinity, -Infinity];
      for (const q of p) [t, b] = [Math.min(t, q.y), Math.max(b, q.y)];
      for (let j = Math.max(0, Math.ceil(Math.max(t, first) / step - 0.5)); j < this.down && (j + 0.5) * step <= Math.min(b, last); j++) {
        const y = (j + 0.5) * step;
        const cross: number[] = [];
        for (let i = 0, k = p.length - 1; i < p.length; k = i++) {
          const [a, c] = [p[i]!, p[k]!];
          if (a.y > y !== c.y > y) cross.push(((c.x - a.x) * (y - a.y)) / (c.y - a.y) + a.x);
        }
        cross.sort((a, c) => a - c);
        for (let i = 0; i + 1 < cross.length; i += 2) {
          const gap: [number, number] = [cross[i]! / step - 0.5, cross[i + 1]! / step - 0.5];
          const row = missing.get(j);
          if (row) row.push(gap);
          else missing.set(j, [gap]);
        }
      }
    }
    for (const row of missing.values()) {
      row.sort((a, c) => a[0] - c[0]);
      let n = 0;
      for (const g of row) {
        if (n && g[0] <= row[n - 1]![1]) row[n - 1]![1] = Math.max(row[n - 1]![1], g[1]);
        else row[n++] = g;
      }
      row.length = n;
    }
    for (let j = Math.max(0, Math.floor(top / step)); j < Math.min(this.down, Math.ceil(bottom / step)); j++) {
      const y = (j + 0.5) * step;
      xs.length = 0;
      for (let i = 0, k = area.length - 1; i < area.length; k = i++) {
        const [a, b] = [area[i]!, area[k]!];
        if (a.y > y !== b.y > y) xs.push(((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x);
      }
      xs.sort((a, b) => a - b);
      const gaps = missing.get(j);
      let [left, right] = [-Infinity, Infinity];
      if (circle) {
        const h = circle.radius ** 2 - (y - circle.y) ** 2;
        if (h <= 0) continue;
        [left, right] = [circle.x - Math.sqrt(h), circle.x + Math.sqrt(h)];
      }
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const from = Math.max(0, Math.ceil(Math.max(left, xs[i]!) / step - 0.5));
        const to = Math.min(this.across - 1, Math.floor(Math.min(right, xs[i + 1]!) / step - 0.5));
        const row = j * this.across;
        let g = 0;
        for (let x = from; x <= to; x++) {
          if (gaps) {
            while (g < gaps.length && gaps[g]![1] < x) g++;
            if (g < gaps.length && gaps[g]![0] <= x) {
              x = Math.floor(gaps[g]![1]);
              continue;
            }
          }
          if (!this.bits[row + x] && (!only || only.bits[row + x])) fresh += this.bits[row + x] = 1;
        }
      }
    }
    return fresh;
  }
}

/** An area seen from a point (star-shaped round it), no further than `radius`, and not into or past `holes`: magical darkness, from outside of it. */
export function bounded(area: Polygon, from: Point, radius = Infinity, holes: readonly (Point & { radius: number })[] = []): Polygon {
  if (area.length < 3 || (radius === Infinity && !holes.length)) return area;
  const round = holes.map((h) => ({ x: h.x - from.x, y: h.y - from.y, r: h.radius, far: Math.hypot(h.x - from.x, h.y - from.y) }));
  /** How far one sees along a direction (of length 1). */
  const limit = (c: number, d: number) => {
    let best = radius;
    for (const h of round) {
      const along = h.x * c + h.y * d;
      const off = h.far ** 2 - along ** 2;
      if (along > 0 && off < h.r ** 2) best = Math.min(best, along - Math.sqrt(h.r ** 2 - off));
    }
    return best;
  };
  const put = (p: Point) => {
    const [dx, dy] = [p.x - from.x, p.y - from.y];
    const far = Math.hypot(dx, dy) || 1;
    const by = Math.min(1, limit(dx / far, dy / far) / far);
    out.push({ x: from.x + dx * by, y: from.y + dy * by });
  };
  // Where a hole begins and ends to the eye: a hair on either side, so that its shadow is as sharp as a wall's.
  const edges = round.flatMap((h) => (h.far > h.r ? [1, -1].flatMap((s) => [1e-4, -1e-4].map((e) => Math.atan2(h.y, h.x) + s * Math.asin(h.r / h.far) + e)) : []));
  const out: Polygon = [];
  const STEP = 0.025;
  for (let i = 0; i < area.length; i++) {
    const [a, b] = [area[i]!, area[(i + 1) % area.length]!];
    const at = Math.atan2(a.y - from.y, a.x - from.x);
    const turn = ((Math.atan2(b.y - from.y, b.x - from.x) - at + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    put(a);
    if (Math.abs(turn) < 1e-6) continue;
    // Where along the turn from a to b, 0 to 1; a side seen edge on has none.
    const steps = Array.from({ length: Math.ceil(Math.abs(turn) / STEP) - 1 }, (_, k) => (k + 1) / Math.ceil(Math.abs(turn) / STEP));
    for (const e of edges) {
      const t = (((e - at + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) / turn;
      if (t > 0 && t < 1) steps.push(t);
    }
    steps.sort((x, y) => x - y);
    const [ex, ey] = [b.x - a.x, b.y - a.y];
    for (const t of steps) {
      const [c, d] = [Math.cos(at + turn * t), Math.sin(at + turn * t)];
      const by = c * ey - d * ex;
      if (Math.abs(by) < 1e-9) continue;
      const far = ((a.x - from.x) * ey - (a.y - from.y) * ex) / by;
      if (far > 0) put({ x: from.x + c * far, y: from.y + d * far });
    }
  }
  return out;
}

/** An area seen from a point, and the ground in it that's behind something low: seen over, but not right behind. */
export interface View {
  area: Polygon;
  shades: Polygon[];
}
/**
 * The ground a low wall hides from an eye over it, as far as `reach`: from the wall on, to where the line over its
 * top comes down. Only behind the pieces of it that are in sight (`area`): of the rest nothing is said.
 * `eye`: how high; `past`: so much of what's right behind it still shows (the wall itself is drawn there).
 */
export function shade(from: Point, eye: number, w: Wall, area: Polygon, reach: number, past = 0): Polygon[] {
  const top = w.top ?? Infinity;
  if (top >= eye || top <= 0) return [];
  const [ax, ay, bx, by] = [w.ax - from.x, w.ay - from.y, w.bx - from.x, w.by - from.y];
  const [dx, dy] = [bx - ax, by - ay];
  // Seen edge on, or stood upon.
  if (Math.abs(ax * by - ay * bx) < 1e-6 * Math.hypot(dx, dy) + 1e-9) return [];
  const t0 = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  if (Math.hypot(ax + dx * t0, ay + dy * t0) > reach) return [];
  const cuts = [0, 1];
  for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
    const [p, q] = [area[j]!, area[i]!];
    const [ex, ey] = [q.x - p.x, q.y - p.y];
    const d = dx * ey - dy * ex;
    if (Math.abs(d) < 1e-9) continue;
    const [ox, oy] = [p.x - w.ax, p.y - w.ay];
    const t = (ox * ey - oy * ex) / d;
    const u = (ox * dy - oy * dx) / d;
    if (t > 1e-9 && t < 1 - 1e-9 && u > -1e-9 && u < 1 + 1e-9) cuts.push(t);
  }
  cuts.sort((a, b) => a - b);
  const k = eye / (eye - top);
  const at = (t: number, by: number): Point => ({ x: from.x + (ax + dx * t) * by, y: from.y + (ay + dy * t) * by });
  const out: Polygon[] = [];
  let open: [number, number] | undefined;
  const put = () => {
    if (!open) return;
    const [s, e] = open;
    open = undefined;
    const near = (t: number) => 1 + past / Math.max(past, Math.hypot(ax + dx * t, ay + dy * t), 1e-6);
    if (near(s) < k || near(e) < k) out.push([at(s, Math.min(k, near(s))), at(e, Math.min(k, near(e))), at(e, k), at(s, k)]);
  };
  for (let i = 1; i < cuts.length; i++) {
    const [s, e] = [cuts[i - 1]!, cuts[i]!];
    if (e - s < 1e-7) continue;
    const m = (s + e) / 2;
    if (within(area, w.ax + dx * m, w.ay + dy * m)) open = [open?.[0] ?? s, e];
    else put();
  }
  put();
  return out;
}
function within(p: Polygon, x: number, y: number): boolean {
  let is = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [a, b] = [p[i]!, p[j]!];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) is = !is;
  }
  return is;
}
/** Whether the line between two points in the air passes over every wall that has a top. */
export function clears(walls: readonly Wall[], a: Point, az: number, b: Point, bz: number): boolean {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  for (const w of walls) {
    const [ex, ey] = [w.bx - w.ax, w.by - w.ay];
    const d = dx * ey - dy * ex;
    if (Math.abs(d) < 1e-9) continue;
    const [ox, oy] = [w.ax - a.x, w.ay - a.y];
    const t = (ox * ey - oy * ex) / d;
    if (t <= 0 || t >= 1) continue;
    const u = (ox * dy - oy * dx) / d;
    if (u >= 0 && u <= 1 && az + (bz - az) * t <= (w.top ?? Infinity)) return false;
  }
  return true;
}
const boxes = new WeakMap<Polygon, [number, number, number, number]>();
/** Those of some shapes that come anywhere near a box: most lie elsewhere. */
export function about(shapes: readonly Polygon[], left: number, top: number, right: number, bottom: number): Polygon[] {
  return shapes.filter((s) => {
    let b = boxes.get(s);
    if (!b) {
      b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const p of s) b = [Math.min(b[0], p.x), Math.min(b[1], p.y), Math.max(b[2], p.x), Math.max(b[3], p.y)];
      boxes.set(s, b);
    }
    return b[0] <= right && b[2] >= left && b[1] <= bottom && b[3] >= top;
  });
}

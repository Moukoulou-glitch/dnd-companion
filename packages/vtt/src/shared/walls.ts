/**
 * A scene's walls, doors and windows, drawn by the DM over the map. Only the DM's page and the room have them:
 * a player is never sent one. A wall is a chain of corners; one whose ends meet is closed.
 */
import { z } from "zod";
import { FLAT, type Feet } from "./ground";
import { MAP_SIDE } from "./table";
import { feetToPx } from "./tall";
import type { Wall as Side } from "./vision";

export const CORNERS_MAX = 200;
export const WALLS_MAX = 1500;
const At = z.number().min(-MAP_SIDE).max(2 * MAP_SIDE);
export const Wall = z
  .object({
    id: z.string().uuid(),
    /** A window stops people, not eyes. */
    kind: z.enum(["wall", "door", "window"]),
    points: z.array(z.tuple([At, At])).min(2).max(CORNERS_MAX),
    /** Doors only. A secret one is a wall to everyone but the DM, until it's opened. */
    open: z.boolean().optional(),
    locked: z.boolean().optional(),
    secret: z.boolean().optional(),
    /** A wall's height in feet, when one may see over it. None: it reaches past everything. */
    top: z.number().int().min(1).max(200).optional(),
  })
  .strict();
export type Wall = z.infer<typeof Wall>;
export type Corner = Wall["points"][number];
export const Walls = z.object({ edition: z.number().int(), walls: z.array(Wall) });
export type Walls = z.infer<typeof Walls>;
/** All of it or none: some go, some come (or come anew, by their id). */
export const WallsChange = z.object({ remove: z.array(z.string().uuid()).max(WALLS_MAX), put: z.array(Wall).max(WALLS_MAX) }).strict();
export type WallsChange = z.infer<typeof WallsChange>;
export const WallsKept = z.object({ edition: z.number().int() });

export const closed = (w: Wall) => w.points.length > 3 && same(w.points[0]!, w.points.at(-1)!);
const same = (a: Corner, b: Corner, by = 0.5) => Math.hypot(a[0] - b[0], a[1] - b[1]) < by;
const far = (a: Corner, b: Corner) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** What stops the eye, piece by piece: walls, and doors that are shut. `cell`: the grid's, for how high the low ones are. */
/** `ground`: a low wall stands on it, so high over it as it's said to be. */
export function blocks(walls: Wall[], cell = 100, ground: Feet = FLAT): Side[] {
  const low = (top: number, a: Corner, b: Corner) => {
    const base = ground((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    return { top: feetToPx(base + top, cell), ...(base ? { base: feetToPx(base, cell) } : {}) };
  };
  return walls.flatMap((w) => (w.kind === "window" || (w.kind === "door" && w.open) ? [] : w.points.slice(1).map((b, i) => ({ ax: w.points[i]![0], ay: w.points[i]![1], bx: b[0], by: b[1], ...(w.kind === "wall" && w.top !== undefined ? low(w.top, w.points[i]!, b) : {}) }))));
}

/** The nearest corner of any wall within `by` of a point: new ones join on to it. */
export function nearCorner(walls: Wall[], p: Corner, by: number): Corner | undefined {
  let best: Corner | undefined;
  for (const w of walls) for (const c of w.points) if (far(c, p) < by) [best, by] = [c, far(c, p)];
  return best;
}
/** The nearest point on a wall: which wall, where, and how far along it. */
export function nearWall(walls: Wall[], p: Corner, by: number): { wall: Wall; at: Corner; along: number } | undefined {
  let best: { wall: Wall; at: Corner; along: number } | undefined;
  for (const wall of walls) {
    let gone = 0;
    for (let i = 1; i < wall.points.length; i++) {
      const [a, b] = [wall.points[i - 1]!, wall.points[i]!];
      const long = far(a, b);
      const t = long ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / long ** 2)) : 0;
      const at: Corner = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const d = far(at, p);
      if (d < by) [best, by] = [{ wall, at, along: gone + t * long }, d];
      gone += long;
    }
  }
  return best;
}

/** The part of a chain between two distances along it. */
function part(points: Corner[], from: number, to: number): Corner[] {
  const out: Corner[] = [];
  const put = (c: Corner) => !(out.length && same(out.at(-1)!, c, 0.01)) && out.push(c);
  let gone = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const long = far(a, b);
    const [s, e] = [Math.max(from, gone), Math.min(to, gone + long)];
    if (long && s <= e) for (const at of [s, e]) put([a[0] + ((b[0] - a[0]) * (at - gone)) / long, a[1] + ((b[1] - a[1]) * (at - gone)) / long]);
    gone += long;
  }
  return out;
}
/**
 * A door or a window between two points. On a wall, it takes that piece's place: the wall is cut there.
 * `by`: how near to a wall counts as on it. `id`: makes a new one.
 */
export function opening(walls: Wall[], kind: "door" | "window", from: Corner, to: Corner, by: number, id: () => string): WallsChange {
  const made = (points: Corner[]): Wall => ({ id: id(), kind, points });
  const solid = walls.filter((w) => w.kind === "wall");
  const a = nearWall(solid, from, by);
  const b = a && nearWall([a.wall], to, by);
  if (!a || !b || Math.abs(a.along - b.along) < 1) return { remove: [], put: [made([from, to])] };
  const { wall } = a;
  const total = wall.points.slice(1).reduce((n, c, i) => n + far(wall.points[i]!, c), 0);
  let [s, e] = [Math.min(a.along, b.along), Math.max(a.along, b.along)];
  const ring = closed(wall);
  // On a closed one the shorter way round, which may pass where it begins.
  const around = ring && e - s > total / 2;
  const left: Corner[][] = around ? [part(wall.points, s, e)] : ring ? [[...part(wall.points, e, total), ...part(wall.points, 0, s).slice(1)]] : [part(wall.points, 0, s), part(wall.points, e, total)];
  // What's left over of a corner isn't a wall.
  const put = left.filter((p) => p.length > 1).map((points): Wall => ({ ...wall, id: id(), points }));
  return { remove: [wall.id], put: [...put, made([a.at, b.at])] };
}

/** The piece of a wall or window (never a door) between two points on it, or its straight side under one point: where it is, and the change that takes it away. */
export function cut(walls: Wall[], from: Corner, to: Corner, by: number, id: () => string): { piece: Corner[]; change: WallsChange } | undefined {
  const a = nearWall(walls.filter((w) => w.kind !== "door"), from, by);
  if (!a) return undefined;
  const { wall } = a;
  const ends = [0];
  wall.points.slice(1).forEach((c, i) => ends.push(ends[i]! + far(wall.points[i]!, c)));
  const total = ends.at(-1)!;
  let s: number;
  let e: number;
  if (far(from, to) <= by / 2) {
    // From one corner to the next.
    const i = Math.max(1, ends.findIndex((x) => x > a.along + 1e-6) < 0 ? ends.length - 1 : ends.findIndex((x) => x > a.along + 1e-6));
    [s, e] = [ends[i - 1]!, ends[i]!];
  } else {
    // Wherever the pointer went, the nearest place of the same wall.
    const b = nearWall([wall], to, Infinity)!;
    [s, e] = [Math.min(a.along, b.along), Math.max(a.along, b.along)];
  }
  if (e - s < 1) return undefined;
  const ring = closed(wall);
  const around = ring && e - s > total / 2 && far(from, to) > by / 2;
  const left = around ? [part(wall.points, s, e)] : ring ? [[...part(wall.points, e, total), ...part(wall.points, 0, s).slice(1)]] : [part(wall.points, 0, s), part(wall.points, e, total)];
  const piece = around ? [...part(wall.points, e, total), ...part(wall.points, 0, s).slice(1)] : part(wall.points, s, e);
  // What's too short to be seen goes too.
  const long = (p: Corner[]) => p.slice(1).reduce((n, c, i) => n + far(p[i]!, c), 0);
  return { piece, change: { remove: [wall.id], put: left.filter((p) => p.length > 1 && long(p) >= 2).map((points): Wall => ({ ...wall, id: id(), points })) } };
}

/** A line drawn by hand with only the corners that matter: none is further than `by` from it. */
export function simplify(points: Corner[], by: number): Corner[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const todo: [number, number][] = [[0, points.length - 1]];
  while (todo.length) {
    const [i, j] = todo.pop()!;
    const [a, b] = [points[i]!, points[j]!];
    const long = far(a, b);
    let [worst, at] = [by, -1];
    for (let k = i + 1; k < j; k++) {
      const p = points[k]!;
      const d = long ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / long : far(a, p);
      if (d > worst) [worst, at] = [d, k];
    }
    if (at < 0) continue;
    keep[at] = 1;
    todo.push([i, at], [at, j]);
  }
  return points.filter((_, i) => keep[i]);
}
/** A chain too long for one wall, in several that meet. */
export function chains(points: Corner[]): Corner[][] {
  const out: Corner[][] = [];
  for (let i = 0; i < points.length - 1; i += CORNERS_MAX - 1) out.push(points.slice(i, i + CORNERS_MAX));
  return out;
}
/** A corner moved, and with it every other wall's that stands on it. */
export function moveCorner(walls: Wall[], from: Corner, to: Corner): Wall[] {
  return walls.flatMap((w) => (w.points.some((c) => same(c, from)) ? [{ ...w, points: w.points.map((c) => (same(c, from) ? to : c)) }] : []));
}
/** Things (walls, lights) that go, and that come, by their ids. */
export interface Change<T> {
  remove: string[];
  put: T[];
}
/** The change that takes another back. */
export function inverse<T extends { id: string }>(walls: T[], c: Change<T>): Change<T> {
  const was = new Map(walls.map((w) => [w.id, w]));
  const touched = new Set([...c.remove, ...c.put.map((w) => w.id)]);
  return { remove: c.put.filter((w) => !was.has(w.id)).map((w) => w.id), put: [...touched].flatMap((id) => was.get(id) ?? []) };
}
export function applied<T extends { id: string }>(walls: T[], c: Change<T>): T[] {
  const gone = new Set([...c.remove, ...c.put.map((w) => w.id)]);
  return [...walls.filter((w) => !gone.has(w.id)), ...c.put];
}

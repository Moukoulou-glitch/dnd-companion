/**
 * What of a scene's map the players see: covered whole, then opened (and covered again) shape by shape, the last
 * one deciding. The DM's browser cuts the tiles at the edges anew, without what's covered: a player is sent whole
 * tiles, cut ones, or nothing.
 */
import { z } from "zod";
import { MAP_SIDE, TILE, levelsOf, tileCount, tilesAt, type TileOf } from "./table";

export const SHAPES_MAX = 600;
export const POINTS_MAX = 120;
const At = z.number().int().min(-MAP_SIDE).max(2 * MAP_SIDE);
export const Shape = z.object({ open: z.boolean(), points: z.array(z.tuple([At, At])).min(3).max(POINTS_MAX) }).strict();
export type Shape = z.infer<typeof Shape>;
/** `states`: a byte for each tile, level by level, in base64. COVERED, OPEN, or a cut one's edition. */
export const Fog = z.object({ on: z.boolean(), edition: z.number().int(), shapes: z.array(Shape), states: z.string() });
export type Fog = z.infer<typeof Fog>;
/** `edition`: the one it changes. `drew`: how many cut tiles were sent for it. */
export const FogChange = z.object({ on: z.boolean(), edition: z.number().int().min(0), shapes: z.array(Shape).max(SHAPES_MAX), states: z.string().max(8000), drew: z.number().int().min(0) }).strict();
export type FogChange = z.infer<typeof FogChange>;

export const COVERED = 0;
export const OPEN = 1;
/** A cut tile's byte: another one each time it's cut, so a player's page knows to ask for it again. */
export const cutState = (edition: number) => 2 + (edition % 250);

type Size = { width: number; height: number };
/** Where a tile's byte is. */
export function tileIndex(map: Size, t: TileOf): number {
  let n = 0;
  for (let l = 0; l < t.z; l++) {
    const a = tilesAt(map.width, map.height, l);
    n += a.across * a.down;
  }
  return n + t.y * tilesAt(map.width, map.height, t.z).across + t.x;
}
export function toText(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
export const bytesOf = (text: string): Uint8Array => {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    return new Uint8Array();
  }
};
/** The bytes of a map's tiles, or nothing when they aren't as many as its tiles. */
export function fromText(map: Size, text: string): Uint8Array | undefined {
  try {
    const s = atob(text);
    return s.length === tileCount(map.width, map.height) ? Uint8Array.from(s, (c) => c.charCodeAt(0)) : undefined;
  } catch {
    return undefined;
  }
}

function inside(points: Shape["points"], x: number, y: number): boolean {
  let is = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i]!;
    const [bx, by] = points[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) is = !is;
  }
  return is;
}
/** Whether a point of the map is open. */
export function openAt(shapes: Shape[], x: number, y: number): boolean {
  for (let i = shapes.length - 1; i >= 0; i--) if (inside(shapes[i]!.points, x, y)) return shapes[i]!.open;
  return false;
}
/** Whether any square a token stands on is open: one beside a wall doesn't show through it. */
export function tokenOpen(shapes: Shape[], cell: number, t: { x: number; y: number; size: number }): boolean {
  const n = Math.max(1, Math.round(t.size));
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (openAt(shapes, t.x + (i - (n - 1) / 2) * cell, t.y + (j - (n - 1) / 2) * cell)) return true;
  return false;
}

interface Rect {
  x: number;
  y: number;
  right: number;
  bottom: number;
}
/** Whether a line passes through a box (along its edge doesn't count). */
function crosses(a: readonly [number, number], b: readonly [number, number], r: Rect): boolean {
  const e = 1e-6;
  let from = 0;
  let to = 1;
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  for (const [p, q] of [[-dx, a[0] - r.x - e], [dx, r.right - e - a[0]], [-dy, a[1] - r.y - e], [dy, r.bottom - e - a[1]]] as const) {
    if (p === 0) {
      if (q < 0) return false;
    } else if (p < 0) from = Math.max(from, q / p);
    else to = Math.min(to, q / p);
    if (from > to) return false;
  }
  return true;
}
/** A box against a shape: all in it, all out of it, or on its edge. */
function against(s: Shape, r: Rect): "in" | "out" | "edge" {
  for (let i = 0, j = s.points.length - 1; i < s.points.length; j = i++) if (crosses(s.points[i]!, s.points[j]!, r)) return "edge";
  return inside(s.points, (r.x + r.right) / 2, (r.y + r.bottom) / 2) ? "in" : "out";
}
export const tileRect = (map: Size, t: TileOf): Rect => {
  const side = TILE * 2 ** t.z;
  return { x: t.x * side, y: t.y * side, right: Math.min(map.width, (t.x + 1) * side), bottom: Math.min(map.height, (t.y + 1) * side) };
};
/** The tiles a shape added (or taken back) touches, and what each is now: covered, open, or to be cut. */
export function touched(map: Size, shapes: Shape[], area: Shape): (TileOf & { now: typeof COVERED | typeof OPEN | "cut" })[] {
  const xs = area.points.map((p) => p[0]);
  const ys = area.points.map((p) => p[1]);
  const out: ReturnType<typeof touched> = [];
  for (let z = 0; z < levelsOf(map.width, map.height); z++) {
    const side = TILE * 2 ** z;
    const { across, down } = tilesAt(map.width, map.height, z);
    const span = (v: number[], n: number) => [Math.max(0, Math.floor(Math.min(...v) / side)), Math.min(n - 1, Math.floor(Math.max(...v) / side))] as const;
    const [x0, x1] = span(xs, across);
    const [y0, y1] = span(ys, down);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const r = tileRect(map, { z, x, y });
        if (against(area, r) === "out") continue;
        let now: typeof COVERED | typeof OPEN | "cut" = COVERED;
        let edge = false;
        for (let i = shapes.length - 1; i >= 0; i--) {
          const is = against(shapes[i]!, r);
          if (is === "edge") edge = true;
          else if (is === "in") {
            now = shapes[i]!.open ? OPEN : COVERED;
            break;
          }
        }
        out.push({ z, x, y, now: edge ? "cut" : now });
      }
  }
  return out;
}

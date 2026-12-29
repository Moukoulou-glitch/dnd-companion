/**
 * How high the ground lies: zones the DM draws over a map seen from above, so that players read a hill for what it is.
 * A zone's height is in feet from the scene's ground; where zones lie in one another the smallest counts, whatever
 * the order they were drawn in. A player is told only the pieces of a zone that lie where they see, or have seen.
 */
import { z } from "zod";
import { SEEN_STEP } from "./blocks";
import { HEIGHT_MAX, HEIGHT_MIN, MAP_SIDE } from "./table";
import type { Corner } from "./walls";

export const ZONES_MAX = 100;
export const ZONE_POINTS = 120;
const At = z.number().min(-MAP_SIDE).max(2 * MAP_SIDE);
export const Zone = z.object({ id: z.string().uuid(), feet: z.number().int().min(HEIGHT_MIN).max(HEIGHT_MAX), /** Walked up; without it, its edge is climbed. */ slope: z.literal(true).optional(), points: z.array(z.tuple([At, At])).min(3).max(ZONE_POINTS) }).strict();
export type Zone = z.infer<typeof Zone>;
export const Ground = z.object({ edition: z.number().int(), zones: z.array(Zone) });
export type Ground = z.infer<typeof Ground>;
export const GroundChange = z.object({ remove: z.array(z.string().uuid()).max(ZONES_MAX), put: z.array(Zone).max(ZONES_MAX) }).strict();
export type GroundChange = z.infer<typeof GroundChange>;

/** A zone as it's drawn. */
export const SeenZone = z.object({
  feet: z.number(),
  slope: z.literal(true).optional(),
  /** Which way it goes down over its edge: outwards from a hill, inwards into a pit. */
  out: z.boolean(),
  /** The pieces of its edge, x and y in turn; the zone is on their right hand. */
  lines: z.array(z.array(z.number())),
  /** All of it, or what's known of it: rows so many pixels tall, each as y, from x, to x. */
  fill: z.union([z.object({ whole: z.array(z.number()) }), z.object({ step: z.number(), rows: z.array(z.number()) })]),
  /** Where its feet are written. */
  at: z.tuple([z.number(), z.number()]).nullable(),
});
export type SeenZone = z.infer<typeof SeenZone>;

const signed = (p: readonly Corner[]) => p.reduce((n, [ax, ay], i) => { const [bx, by] = p[(i + 1) % p.length]!; return n + ax * by - bx * ay; }, 0) / 2;
export const areaOf = (z: Pick<Zone, "points">) => Math.abs(signed(z.points));
export function holds(points: readonly Corner[], x: number, y: number): boolean {
  let is = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [[ax, ay], [bx, by]] = [points[i]!, points[j]!];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) is = !is;
  }
  return is;
}
/** The zone that counts at a point: the smallest there. */
export function zoneAt(zones: readonly Zone[], x: number, y: number): Zone | undefined {
  let best: Zone | undefined;
  for (const z of zones) if (holds(z.points, x, y) && (!best || areaOf(z) < areaOf(best))) best = z;
  return best;
}
const fromEdge = (p: readonly Corner[], x: number, y: number) => {
  let d = Infinity;
  p.forEach(([ax, ay], i) => {
    const [bx, by] = p[(i + 1) % p.length]!;
    const long = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = long ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long)) : 0;
    d = Math.min(d, Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y));
  });
  return d;
};
/** Pieces of an edge no longer than this are told, or not, each by itself. */
const PIECE = 16;
const ROW = 8;

interface Made {
  zone: Zone;
  points: Corner[];
  out: boolean;
  /** Places for its number, the best first. */
  places: Corner[];
}
/** A scene's zones, made ready to be told to one after another. */
export class Heights {
  private readonly made: Made[];
  constructor(zones: readonly Zone[], private readonly map: { width: number; height: number }) {
    // The widest first: those within them are drawn over them.
    this.made = [...zones].sort((a, b) => areaOf(b) - areaOf(a)).map((zone) => {
      const points = signed(zone.points) < 0 ? [...zone.points].reverse() : zone.points;
      const mine = areaOf(zone);
      const around = zones.filter((o) => o.id !== zone.id && areaOf(o) > mine && holds(o.points, ...points[0]!));
      const under = around.sort((a, b) => areaOf(a) - areaOf(b))[0]?.feet ?? 0;
      const xs = points.map((p) => p[0]);
      const ys = points.map((p) => p[1]);
      const [x0, y0, x1, y1] = [Math.max(0, Math.min(...xs)), Math.max(0, Math.min(...ys)), Math.min(map.width, Math.max(...xs)), Math.min(map.height, Math.max(...ys))];
      const within = zones.filter((o) => o.id !== zone.id && areaOf(o) < mine && o.points.some((p) => holds(points, ...p)));
      const places: { at: Corner; d: number }[] = [];
      const n = 16;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const at: Corner = [x0 + ((i + 0.5) * (x1 - x0)) / n, y0 + ((j + 0.5) * (y1 - y0)) / n];
          if (!holds(points, ...at) || within.some((o) => holds(o.points, ...at))) continue;
          places.push({ at: [Math.round(at[0]), Math.round(at[1])], d: Math.min(fromEdge(points, ...at), ...within.map((o) => fromEdge(o.points, ...at))) });
        }
      return { zone, points, out: zone.feet >= under, places: places.sort((a, b) => b.d - a.d).map((p) => p.at) };
    });
  }
  /** What of them is told to one who knows these places (none given: all of the map). */
  told(knows?: (x: number, y: number) => boolean): SeenZone[] {
    return this.made.flatMap(({ zone, points, out, places }) => {
      const flat = (all: readonly Corner[]) => all.flatMap(([x, y]) => [Math.round(x), Math.round(y)]);
      const slope = zone.slope ? { slope: true as const } : {};
      const all: SeenZone = { feet: zone.feet, ...slope, out, lines: [flat([...points, points[0]!])], fill: { whole: flat(points) }, at: places[0] ?? null };
      if (!knows) return [all];
      let missing = false;
      const lines: Corner[][] = [];
      let run: Corner[] | undefined;
      points.forEach((a, i) => {
        const b = points[(i + 1) % points.length]!;
        const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / PIECE));
        const at = (t: number): Corner => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        let from: number | undefined;
        for (let k = 0; k < n; k++) {
          if (knows(...at((k + 0.5) / n))) {
            from ??= k;
            if (!run) lines.push((run = [at(k / n)]));
          } else {
            missing = true;
            if (run && from !== undefined) run.push(at(k / n));
            run = from = undefined;
          }
        }
        if (run) run.push(b);
      });
      // Round past the corner it began at: one piece, not two.
      if (missing && lines.length > 1 && run && lines[0]![0]![0] === points[0]![0] && lines[0]![0]![1] === points[0]![1]) lines[0] = [...lines.pop()!, ...lines[0]!.slice(1)];
      const ys = points.map((p) => p[1]);
      const [top, bottom] = [Math.max(0, Math.min(...ys)), Math.min(this.map.height, Math.max(...ys))];
      const step = ROW * Math.max(1, Math.ceil((bottom - top) / (ROW * 300)));
      const rows: number[] = [];
      for (let y = Math.floor(top / step) * step; y < bottom; y += step) {
        const m = y + step / 2;
        const xs = points.flatMap(([ax, ay], i) => {
          const [bx, by] = points[(i + 1) % points.length]!;
          return ay > m !== by > m ? [((bx - ax) * (m - ay)) / (by - ay) + ax] : [];
        }).sort((a, b) => a - b);
        for (let i = 0; i + 1 < xs.length; i += 2) {
          const [left, right] = [Math.max(0, xs[i]!), Math.min(this.map.width, xs[i + 1]!)];
          let from: number | undefined;
          for (let x = left; x < right; ) {
            const next = Math.min(right, (Math.floor(x / SEEN_STEP) + 1) * SEEN_STEP);
            if (knows((x + next) / 2, m)) from ??= x;
            else {
              missing = true;
              if (from !== undefined) rows.push(y, Math.round(from), Math.round(x));
              from = undefined;
            }
            x = next;
          }
          if (from !== undefined) rows.push(y, Math.round(from), Math.round(right));
        }
      }
      if (!missing) return [all];
      if (!rows.length && !lines.length) return [];
      // A crumb of it at the edge of what they know has no number: it would only float there.
      let known = 0;
      for (let i = 0; i < rows.length; i += 3) known += (rows[i + 2]! - rows[i + 1]!) * step;
      const enough = known >= 6 * SEEN_STEP * SEEN_STEP;
      return [{ feet: zone.feet, ...slope, out, lines: lines.map(flat), fill: { step, rows }, at: (enough && places.find(([x, y]) => knows(x, y) && [[SEEN_STEP, 0], [-SEEN_STEP, 0], [0, SEEN_STEP], [0, -SEEN_STEP]].every(([a, b]) => knows(x + a!, y + b!) || !holds(points, x + a!, y + b!)))) || null }];
    });
  }
}

const mix = (a: number, b: number, t: number) => [16, 8, 0].reduce((n, s) => n | (Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t) << s), 0);
/** The higher the warmer; below the ground, blue. */
export function heightColour(feet: number): number {
  const t = Math.min(1, Math.abs(feet) / 60);
  if (!feet) return 0xd8dde6;
  if (feet < 0) return mix(0x8fd0f5, 0x4f6fe0, t);
  return t < 0.5 ? mix(0xf0dc82, 0xf09a45, t * 2) : mix(0xf09a45, 0xe05a4a, t * 2 - 1);
}
export const feetText = (feet: number) => `${feet < 0 ? "−" : ""}${Math.abs(feet)} ft`;

/** How high the ground is at a point, in feet from the scene's own. */
export type Feet = (x: number, y: number, /** Beneath a creature so many squares across: the highest it stands on. None: at the point itself. */ size?: number) => number;
export const FLAT: Feet = () => 0;
interface Spot { x: number; y: number; size?: number | undefined }
/** The middles of the squares something so big covers. */
export function covered({ x, y, size = 1 }: Spot, cell: number): { x: number; y: number }[] {
  const n = Math.max(1, Math.round(size));
  return n < 2 ? [{ x, y }] : Array.from({ length: n * n }, (_, i) => ({ x: x + ((i % n) - (n - 1) / 2) * cell, y: y + (Math.floor(i / n) - (n - 1) / 2) * cell }));
}
/** The lie of the land: how high it is at a point, and what of the way from one point to the next one must climb, up or down. */
export interface Land {
  feet: Feet;
  climbs(a: Spot, b: Spot): number;
}
export const LEVEL: Land = { feet: FLAT, climbs: () => 0 };
interface Lie { feet: number; slope?: true | undefined }
const landBy = (one: (x: number, y: number) => Lie | undefined, cell: number): Land => {
  // A big one stands on the highest ground beneath it: it can't sink into the rest.
  const at = (s: Spot) => covered(s, cell).map((p) => one(p.x, p.y)).reduce((best, z) => ((z?.feet ?? 0) > (best?.feet ?? 0) ? z : best));
  return ({
  feet: (x, y, size) => at({ x, y, size })?.feet ?? 0,
  climbs: (a, b) => {
    const [p, q] = [at(a), at(b)];
    const rise = (q?.feet ?? 0) - (p?.feet ?? 0);
    // Whose edge it is: the higher one's, or a pit's own.
    const [high, low] = rise > 0 ? [q, p] : [p, q];
    return (high ?? low)?.slope ? 0 : Math.abs(rise);
  },
  });
};
/** `cell`: the grid's, for those bigger than a square. */
export const landOf = (zones: readonly Zone[], cell = 100): Land => (zones.length ? landBy((x, y) => zoneAt(zones, x, y), cell) : LEVEL);
export const feetOf = (zones: readonly Zone[], cell = 100): Feet => landOf(zones, cell).feet;
/** The same from what a player's told: the smaller ones come after those they lie in. Where nothing's told, none's known. */
export function landSeen(zones: readonly SeenZone[], cell = 100): Land {
  if (!zones.length) return LEVEL;
  const all = [...zones].reverse().map((z) => {
    const is = { feet: z.feet, slope: z.slope };
    if ("rows" in z.fill) {
      const { step, rows } = z.fill;
      return { is, in: (x: number, y: number) => { for (let i = 0; i < rows.length; i += 3) if (y >= rows[i]! && y < rows[i]! + step && x >= rows[i + 1]! && x < rows[i + 2]!) return true; return false; } };
    }
    const { whole } = z.fill;
    const points = Array.from({ length: whole.length / 2 }, (_, i): Corner => [whole[i * 2]!, whole[i * 2 + 1]!]);
    return { is, in: (x: number, y: number) => holds(points, x, y) };
  });
  return landBy((x, y) => all.find((z) => z.in(x, y))?.is, cell);
}
export const feetSeen = (zones: readonly SeenZone[]): Feet => landSeen(zones).feet;
/** How far over the ground beneath it something is (under it, as beneath a bridge: less than 0). */
export const over = (t: { height?: number | undefined; ground?: number | undefined }) => (t.height ?? 0) - (t.ground ?? 0);
/**
 * How high one is that was so high over ground of `was` feet, and is now over ground of `is`: who stood still stands;
 * who flew flies on as high, unless the ground comes up to them; who was beneath (a bridge) stays there, unless it's lower still.
 */
export function settled(height: number, was: number, is: number): number {
  return height === was ? is : height > was ? Math.max(height, is) : Math.min(height, is);
}

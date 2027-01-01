/**
 * How far apart things are on a map, in feet. Nothing here draws or moves anything: the DM's page and the players'
 * count the same way. What it costs to walk there, or how far a spell reaches, are other questions.
 */
import { z } from "zod";
import { FEET_A_SQUARE } from "./lights";
import { Height, MAP_SIDE, hexStep, snap, type Grid } from "./table";

/**
 * How squares are counted. `five`: each 5 feet, slanting too (PHB p. 192, playing on a grid). `alternate`: every
 * second slanting one is 10 (the DMG's option, p. 252). `true`: the line's own length, whatever the squares.
 */
export const Diagonals = z.enum(["five", "alternate", "true"]);
export type Diagonals = z.infer<typeof Diagonals>;

const At = z.number().min(-MAP_SIDE).max(2 * MAP_SIDE);
/** A place measured from or to: a point, or all the room a creature takes (`size` squares across). */
export const Spot = z.object({ x: At, y: At, size: z.number().min(0.25).max(20).optional(), /** Feet over the scene's ground. */ height: Height.optional(), /** How high the ground beneath them is, when they aren't on it (they fly, or are down in something). */ ground: Height.optional() }).strict();
export type Spot = z.infer<typeof Spot>;
export const SPOTS_MAX = 24;
/** `range`: a circle of so many feet round the first. */
export const Ruler = z.object({ spots: z.array(Spot).min(1).max(SPOTS_MAX), range: z.number().min(1).max(5000).optional() }).strict();
export type Ruler = z.infer<typeof Ruler>;

/** How many squares across a creature takes when they're counted: a Tiny one fills none, but stands in one. */
const wide = (s: Spot) => Math.max(1, Math.round(s.size ?? 1));
const counts = (grid: Grid, how: Diagonals) => how !== "true" && grid.type !== "none";

/** From one place to another, in squares across and down: between their nearest ones. */
function apart(grid: Grid, a: Spot, b: Spot): { across: number; down: number } {
  const first = (v: number, start: number, n: number) => Math.round((v - start) / grid.size - n / 2);
  const gap = (from: number, n: number, to: number, m: number) => Math.max(0, to - (from + n - 1), from - (to + m - 1));
  const [n, m] = [wide(a), wide(b)];
  return { across: gap(first(a.x, grid.x, n), n, first(b.x, grid.x, m), m), down: gap(first(a.y, grid.y, n), n, first(b.y, grid.y, m), m) };
}
/** From one hex to another, and the two of them as if they were one hex each. */
function hexes(grid: Grid, a: Spot, b: Spot): number {
  const rows = grid.type === "hexRows";
  const at = (s: Spot) => {
    const c = snap(grid, 1, s.x, s.y);
    const [u, v, u0, v0] = rows ? [c.x, c.y, grid.x, grid.y] : [c.y, c.x, grid.y, grid.x];
    const r = Math.round((v - v0) / hexStep(grid.size));
    const odd = Math.abs(r % 2);
    return { q: Math.round((u - u0) / grid.size - odd / 2) - (r - odd) / 2, r };
  };
  const [p, o] = [at(a), at(b)];
  const [dq, dr] = [p.q - o.q, p.r - o.r];
  const far = Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
  return Math.max(far && 1, far - Math.floor((wide(a) - 1) / 2) - Math.floor((wide(b) - 1) / 2));
}
/** The length of the line itself, in squares; to a big creature, to its nearest side as a small one's is counted. */
function straight(grid: Grid, a: Spot, b: Spot): number {
  // From the middle of the square of theirs that's nearest, as a small one's is measured from its own.
  const own = (wide(a) + wide(b)) / 2 - 1;
  const gap = (d: number) => Math.max(0, Math.abs(d) / grid.size - own);
  return Math.hypot(gap(a.x - b.x), gap(a.y - b.y));
}

/**
 * How much higher the second is than the first, in feet: between their nearest levels, as squares are counted. A
 * creature is taken to be as tall as it's wide; a place on the map is on the ground.
 */
export function rise(a: Spot, b: Spot): number {
  const tall = (s: Spot) => (s.size === undefined ? 0 : (Math.max(1, s.size) - 1) * FEET_A_SQUARE);
  const [p, q] = [a.height ?? 0, b.height ?? 0];
  return q > p ? Math.max(0, q - p - tall(a)) : -Math.max(0, p - q - tall(b));
}

/** Across and up together: a step of five feet, as from square to square, takes nobody out of reach of those beside them. */
const together = (total: number, up: number) => (Math.abs(up) <= FEET_A_SQUARE ? Math.max(total, Math.abs(up)) : Math.round(Math.hypot(total, up)));
export interface Measured {
  /** Feet from the first place to each of the others, along the way. */
  feet: number[];
  /** Across the map: what's counted by the grid. */
  total: number;
  /** From the first to the last: how much higher (lower: less than 0), and the straight line there, `total` and that together. */
  up: number;
  whole: number;
  /** In squares or hexes, when they're what was counted. */
  squares?: number;
}
export function measure(grid: Grid, how: Diagonals, spots: readonly Spot[]): Measured {
  const feet: number[] = [];
  let sum = 0;
  let squares = 0;
  /** Slanting ones so far: every second counts double, corners or not. */
  let slanting = 0;
  for (let i = 1; i < spots.length; i++) {
    const [a, b] = [spots[i - 1]!, spots[i]!];
    if (!counts(grid, how)) sum += straight(grid, a, b);
    else if (grid.type !== "square") {
      const n = hexes(grid, a, b);
      sum += n;
      squares += n;
    } else {
      const { across, down } = apart(grid, a, b);
      const slant = Math.min(across, down);
      squares += Math.max(across, down);
      sum += how === "alternate" ? Math.max(across, down) - slant + Math.floor(1.5 * (slanting + slant)) - Math.floor(1.5 * slanting) : Math.max(across, down);
      slanting += slant;
    }
    feet.push(Math.round(sum * FEET_A_SQUARE));
  }
  const total = feet.at(-1) ?? 0;
  const up = spots.length > 1 ? rise(spots[0]!, spots.at(-1)!) : 0;
  return { feet, total, up, whole: together(total, up), ...(counts(grid, how) ? { squares } : {}) };
}
/**
 * To someone who isn't on the ground there are two distances: to them, and to the place on the ground beneath them.
 * These are the second: of who stands where it ends, and of who stands where it starts.
 */
export function beneath(grid: Grid, how: Diagonals, spots: readonly Spot[]): { last?: Measured; first?: Measured } {
  if (spots.length < 2) return {};
  const [a, b] = [spots[0]!, spots.at(-1)!];
  const m = measure(grid, how, spots);
  const down = (s: Spot): Spot => ({ x: s.x, y: s.y, height: s.ground ?? 0 });
  const as = (p: Spot, q: Spot): Measured => ((up) => ({ ...m, up, whole: together(m.total, up) }))(rise(p, q));
  return { ...(b.ground === undefined ? {} : { last: as(a, down(b)) }), ...(a.ground === undefined ? {} : { first: as(down(a), b) }) };
}
/** "36 ft (30 across, 20 up)". */
export const inWords = (m: Measured) => (m.up ? `${m.whole} ft (${m.total} across, ${Math.abs(m.up)} ${m.up > 0 ? "up" : "down"})` : `${m.total} ft`);
/** Where a point belongs: the middle of its square, when squares are counted. */
export const spotAt = (grid: Grid, how: Diagonals, x: number, y: number): Spot => (counts(grid, how) ? snap(grid, 1, x, y) : { x, y });
/** The grid's size when a line on the map is so many feet: for maps with no grid of their own. */
export const scaleFrom = (pixels: number, feet: number) => Math.round((pixels / feet) * FEET_A_SQUARE * 1e4) / 1e4;

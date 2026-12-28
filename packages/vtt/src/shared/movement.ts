/**
 * What a creature's way in its turn costs it, in feet. It counts and says; nobody is ever stopped. How far apart two
 * places are is measure.ts's; this is what it takes to get there (PHB p. 181 to 182, 190 to 191; 2014).
 */
import { z } from "zod";
import { FEET_A_SQUARE } from "./lights";
import { covers, lying, type Bearer, type SeenArea } from "./areas";
import { measure, type Diagonals } from "./measure";
import { Height, MAP_SIDE, type Grid } from "./table";

export const Mode = z.enum(["walk", "fly", "climb", "swim", "crawl"]);
export type Mode = z.infer<typeof Mode>;
const At = z.number().min(-MAP_SIDE).max(2 * MAP_SIDE);
/** Where it stopped. `how` it came there (none: as it looks: up in the air, flying); `free`: it cost nothing (pushed, teleported). */
export const Stop = z.object({ x: At, y: At, height: Height.optional(), how: Mode.optional(), free: z.boolean().optional() });
export type Stop = z.infer<typeof Stop>;
export const STOPS_MAX = 200;
export const DASH_MAX = 5;
/** A creature's way in this turn, from where it began. `how`: what it goes on by, when it was said. */
export const Way = z.object({ stops: z.array(Stop).min(1).max(STOPS_MAX), dash: z.number().int().min(0).max(DASH_MAX), how: Mode.optional() });
export type Way = z.infer<typeof Way>;
/** What one can do with it. `back`: to the last stop, and its feet with it. `free`: the last bit cost nothing (or did). `again`: counted from here. */
export const WayDo = z.discriminatedUnion("do", [z.object({ do: z.literal("back") }), z.object({ do: z.literal("free") }), z.object({ do: z.literal("again") }), z.object({ do: z.literal("dash"), dash: z.number().int().min(0).max(DASH_MAX) }), z.object({ do: z.literal("how"), how: Mode.nullable() })]);
export type WayDo = z.infer<typeof WayDo>;

type Speeds = Readonly<Record<string, number>>;
/** Whether the ground is difficult at a point. */
export type Rough = (x: number, y: number) => boolean;

/** The difficult ground among some areas, down on the ground itself. */
export function roughOf(areas: readonly SeenArea[], cell: number, bearer: (id: string) => Bearer | undefined): Rough {
  const all = areas.flatMap((a) => {
    const who = a.on ? bearer(a.on) : undefined;
    if (!a.rough || (a.on && !who)) return [];
    const l = lying(a, cell, who);
    return l.up > 0 ? [] : [l];
  });
  // Two in one place don't add up.
  return (x, y) => all.some((l) => covers(l, { x, y }));
}

export interface Leg {
  from: Stop;
  to: Stop;
  mode: Mode;
  free: boolean;
  /** As far as it is. */
  feet: number;
  /** What it costs beside that, and what for. */
  rough: number;
  slow: number;
}
export interface Counted {
  legs: Leg[];
  /** All it has cost. */
  spent: number;
  /** Of that, for difficult ground; and for climbing, swimming or crawling. */
  rough: number;
  slow: number;
}

const up = (s: Stop) => s.height ?? 0;
const flat = (a: Stop, b: Stop) => Math.hypot(a.x - b.x, a.y - b.y) < 1;
/** How it went, when nobody said: off the ground with a flying speed, it flew. */
export const modeOf = (how: Mode | undefined, speeds: Speeds | undefined, high: boolean): Mode => how ?? (high && speeds?.fly ? "fly" : "walk");

/** `size`: squares across. */
export function count(grid: Grid, how: Diagonals, way: Pick<Way, "stops">, size: number, speeds: Speeds | undefined, rough: Rough): Counted {
  // Up and across in two steps is one slanting line: rising goes with the bit before or after it.
  const parts: { from: Stop; to: Stop; free: boolean; across: boolean }[] = [];
  for (let i = 1; i < way.stops.length; i++) {
    const [from, to] = [way.stops[i - 1]!, way.stops[i]!];
    const across = !flat(from, to);
    const last = parts.at(-1);
    if (last && !last.free && !to.free && !(last.across && across)) Object.assign(last, { to, across: last.across || across });
    else parts.push({ from, to, free: !!to.free, across });
  }
  const legs: Leg[] = [];
  /** Those counted one after the other, so that every second slanting square is every second along the whole way. */
  let run: Stop[] = [];
  const square = grid.type === "square" && how !== "true";
  for (const { from, to, free, across } of parts) {
    const mode = modeOf(to.how, speeds, up(from) > 0 || up(to) > 0);
    if (free) {
      run = [];
      legs.push({ from, to, mode, free, feet: 0, rough: 0, slow: 0 });
      continue;
    }
    if (!run.length) run = [from];
    const before = run.length > 1 ? measure(grid, how, bare(run)).total : 0;
    if (across) run.push(to);
    const far = (run.length > 1 ? measure(grid, how, bare(run)).total : 0) - before;
    const feet = up(to) === up(from) ? far : Math.round(Math.hypot(far, up(to) - up(from)));
    // Each square it comes into, or as many bits of a way with none.
    const onGround = mode !== "fly" && up(to) <= 0;
    const [dx, dy] = [(to.x - from.x) / grid.size, (to.y - from.y) / grid.size];
    const n = square ? Math.max(1, Math.round(Math.max(Math.abs(dx), Math.abs(dy)))) : Math.max(1, Math.ceil(Math.hypot(dx, dy) * 2));
    let bad = 0;
    if (onGround && across)
      for (let i = 1; i <= n; i++) {
        const [u, v] = square ? [Math.round((dx * i) / n), Math.round((dy * i) / n)] : [(dx * i) / n, (dy * i) / n];
        if (stands(size, grid.size, from.x + u * grid.size, from.y + v * grid.size, rough)) bad++;
      }
    const more = (feet * bad) / n;
    const slow = mode === "crawl" || ((mode === "climb" || mode === "swim") && !speeds?.[mode]) ? feet : 0;
    legs.push({ from, to, mode, free, feet, rough: square ? Math.round(more / FEET_A_SQUARE) * FEET_A_SQUARE : Math.round(more), slow });
  }
  const sum = (of: (l: Leg) => number) => legs.reduce((s, l) => s + of(l), 0);
  return { legs, spent: sum((l) => l.feet + l.rough + l.slow), rough: sum((l) => l.rough), slow: sum((l) => l.slow) };
}
const bare = (stops: Stop[]) => stops.map(({ x, y }) => ({ x, y }));
/** Whether any square it fills is difficult. */
function stands(size: number, cell: number, x: number, y: number, rough: Rough): boolean {
  const n = Math.max(1, Math.round(size));
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (rough(x + (i - (n - 1) / 2) * cell, y + (j - (n - 1) / 2) * cell)) return true;
  return false;
}

export interface Budget {
  mode: Mode;
  /** Its speed that way (climbing, swimming and crawling without one: the walking speed, at twice the cost). None: not known. */
  speed: number | undefined;
  /** With its dashes. */
  all: number | undefined;
  /** Less than 0: more than it has. */
  left: number | undefined;
  /** More than its speed, but no more than a Dash would give. */
  dash: boolean;
}
export function budget(way: Pick<Way, "dash" | "how"> | undefined, spent: number, speeds: Speeds | undefined, high: boolean): Budget {
  const mode = modeOf(way?.how, speeds, high);
  const speed = speeds && (speeds[mode] ?? speeds.walk);
  if (speed === undefined) return { mode, speed, all: undefined, left: undefined, dash: false };
  // Going on another way, what's been spent already counts against that speed (PHB p. 190).
  const all = speed * (1 + (way?.dash ?? 0));
  return { mode, speed, all, left: all - spent, dash: spent > all && spent <= all + speed };
}
/** "25 of 30 ft": what's written by a creature on its way. */
export const inFeet = (spent: number, b: Budget) => (b.all === undefined ? `${spent} ft` : b.left! < 0 ? `${spent} of ${b.all} ft · ${-b.left!} over` : `${spent} of ${b.all} ft · ${b.left} left`);
/** What stops a creature going anywhere, by the conditions on it (PHB, appendix A). */
const HELD = ["grappled", "restrained", "paralyzed", "petrified", "stunned", "unconscious"];
export const heldBy = (conditions: readonly string[] | undefined) => conditions?.filter((c) => HELD.includes(c.toLowerCase())) ?? [];

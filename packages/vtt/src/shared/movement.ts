/**
 * What a creature's way in its turn costs it, in feet. It counts and says; nobody is ever stopped. How far apart two
 * places are is measure.ts's; this is what it takes to get there (PHB p. 181 to 182, 190 to 191; 2014).
 */
import { z } from "zod";
import { FEET_A_SQUARE } from "./lights";
import { covers, lying, type Bearer, type SeenArea } from "./areas";
import { FLAT, LEVEL, over, settled, type Feet, type Land } from "./ground";
import { measure, type Diagonals } from "./measure";
import { Height, MAP_SIDE, type Grid } from "./table";

export const Mode = z.enum(["walk", "fly", "climb", "swim", "crawl", "squeeze"]);
export type Mode = z.infer<typeof Mode>;
const At = z.number().min(-MAP_SIDE).max(2 * MAP_SIDE);
/** Where it stopped. `how` it came there (none: as it looks: up in the air, flying); `free`: it cost nothing (pushed, teleported). */
export const Stop = z.object({ x: At, y: At, height: Height.optional(), /** How high the ground was there. */ ground: Height.optional(), how: Mode.optional(), free: z.boolean().optional(), /** How many feet it climbed on its way here, when the land has been drawn anew since. */ climbed: z.number().min(0).max(100_000).optional() });
export type Stop = z.infer<typeof Stop>;
export const STOPS_MAX = 200;
export const DASH_MAX = 5;
/** A creature's way in this turn, from where it began. `how`: what it goes on by, when it was said. */
export const Way = z.object({ stops: z.array(Stop).min(1).max(STOPS_MAX), dash: z.number().int().min(0).max(DASH_MAX), how: Mode.optional(), /** It Disengaged. */ calm: z.boolean().optional() });
export type Way = z.infer<typeof Way>;
/** What one can do with it. `back`: to the last stop, and its feet with it. `free`: the last bit cost nothing (or did). `again`: counted from here. */
export const WayDo = z.discriminatedUnion("do", [z.object({ do: z.literal("back") }), z.object({ do: z.literal("free") }), z.object({ do: z.literal("again") }), z.object({ do: z.literal("dash"), dash: z.number().int().min(0).max(DASH_MAX) }), z.object({ do: z.literal("how"), how: Mode.nullable() }), z.object({ do: z.literal("calm"), calm: z.boolean() })]);
export type WayDo = z.infer<typeof WayDo>;

type Speeds = Readonly<Record<string, number>>;
/** Whether the ground is difficult at a point. */
export type Rough = (x: number, y: number) => boolean;

/** The difficult ground among some areas, down on the ground itself. */
export function roughOf(areas: readonly SeenArea[], cell: number, bearer: (id: string) => Bearer | undefined, ground: Feet = FLAT): Rough {
  const all = areas.flatMap((a) => {
    const who = a.on ? bearer(a.on) : undefined;
    if (!a.rough || (a.on && !who)) return [];
    const l = lying(a, cell, who);
    return l.up > ground(l.from.x, l.from.y) ? [] : [l];
  });
  // Two in one place don't add up.
  return (x, y) => all.some((l) => covers(l, { x, y }));
}

/** Someone else on the map, as far as moving past them goes. `side`: the heroes', or against them (none: neither). */
export interface Body {
  id: string;
  name: string;
  x: number;
  y: number;
  size: number;
  height?: number | undefined;
  side?: "hero" | "foe" | undefined;
  /** Dead or out: not in anyone's way. */
  down?: boolean | undefined;
  /** Can't act: enemies may pass, and it strikes nobody. */
  helpless?: boolean | undefined;
  /** The DM's alone to know of. */
  hidden?: boolean | undefined;
  /** May be where others are, and they where it is (a swarm). */
  shares?: boolean | undefined;
}
/** The size categories, as far as the squares across tell: Tiny, Small or Medium, Large, Huge, Gargantuan. */
const rank = (squares: number) => (squares < 1 ? 0 : squares < 2 ? 2 : squares < 3 ? 3 : squares < 4 ? 4 : 5);
/** What lets a creature end in another's space: its trait's own words (Incorporeal Movement, Air Form, Swarm…). */
export const sharingBy = (traits: readonly { name: string; text: string }[] | undefined) => traits?.find((t) => /move through other creatures|occupy another creature.s space|enter a hostile creature.s space and stop/i.test(t.text) || /^incorporeal movement/i.test(t.name))?.name;
/** Whether one creature's room and another's meet, or come within `by` feet. */
export function meets(a: { x: number; y: number; size: number; height?: number | undefined }, b: Body, cell: number, by = 0): boolean {
  const near = ((Math.max(1, a.size) + Math.max(1, b.size)) / 2) * cell + (by / FEET_A_SQUARE) * cell - cell * 0.02;
  const [low, high] = [a.height ?? 0, b.height ?? 0];
  const tall = (n: number) => Math.max(1, n) * FEET_A_SQUARE;
  return Math.abs(a.x - b.x) < near && Math.abs(a.y - b.y) < near && low < high + tall(b.size) + by && high < low + tall(a.size) + by;
}
const HARMLESS = ["incapacitated", "paralyzed", "petrified", "stunned", "unconscious"];
export const helplessBy = (conditions: readonly string[] | undefined) => !!conditions?.some((c) => HARMLESS.includes(c.toLowerCase()));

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
  /** What a halved speed makes of it all. */
  halved: number;
}
export interface Counted {
  legs: Leg[];
  /** All it has cost. */
  spent: number;
  /** Those it went through; `foe`: an enemy it may not pass by the rules (PHB p. 191). */
  through: { name: string; foe: boolean }[];
  /** In whose room it is now: it may not end its move there. */
  ends: { id: string; name: string }[];
  /** Enemies whose reach (5 feet, for all that's known here) it left. */
  leaves: string[];
  /** Of that, for difficult ground, creatures in the way among it; and for climbing, swimming, crawling or squeezing. */
  rough: number;
  slow: number;
  halved: number;
}

const up = (s: Stop) => s.height ?? 0;
const stood = (s: Stop) => over(s) === 0;
/** Where a stop is, on its way from the one before: the ground carries whoever stands on it up and down. */
export function stopOn(from: Stop, to: { x: number; y: number }, ground: Feet, size = 1): Stop {
  const g = ground(to.x, to.y, size);
  const height = settled(up(from), from.ground ?? 0, g);
  return { x: to.x, y: to.y, ...(height ? { height } : {}), ...(g ? { ground: g } : {}) };
}
const flat = (a: Stop, b: Stop) => Math.hypot(a.x - b.x, a.y - b.y) < 1;
/** How it went, when nobody said: off the ground with a flying speed, it flew. */
export const modeOf = (how: Mode | undefined, speeds: Speeds | undefined, high: boolean): Mode => how ?? (high && speeds?.fly ? "fly" : "walk");

/** In how many bits a way is gone: its squares, or halves of one where none are counted. */
const bitsOf = (square: boolean, dx: number, dy: number) => (square ? Math.max(1, Math.round(Math.max(Math.abs(dx), Math.abs(dy)))) : Math.max(1, Math.ceil(Math.hypot(dx, dy) * 2)));
/** A way with what was climbed on it written down, by the land as it was: a hill drawn later wasn't there to climb. */
export function settledWay(grid: Grid, how: Diagonals, stops: readonly Stop[], land: Land, size = 1): Stop[] {
  const square = grid.type === "square" && how !== "true";
  return stops.map((to, i) => {
    const from = stops[i - 1];
    if (!from || to.free || to.climbed !== undefined) return to;
    const [dx, dy] = [(to.x - from.x) / grid.size, (to.y - from.y) / grid.size];
    const n = bitsOf(square, dx, dy);
    let climbed = 0;
    let was = { x: from.x, y: from.y, size };
    for (let k = 1; k <= n; k++) {
      const [u, v] = square ? [Math.round((dx * k) / n), Math.round((dy * k) / n)] : [(dx * k) / n, (dy * k) / n];
      const here = { ...(k === n ? { x: to.x, y: to.y } : { x: from.x + u * grid.size, y: from.y + v * grid.size }), size };
      climbed += land.climbs(was, here);
      was = here;
    }
    return { ...to, climbed };
  });
}

/** `size`: squares across. */
export function count(grid: Grid, how: Diagonals, way: Pick<Way, "stops">, size: number, speeds: Speeds | undefined, rough: Rough, others: readonly Body[] = [], side?: Body["side"], /** It may be where others are. */ shares = false, { land = LEVEL, halved }: { land?: Land; /** Whether its speed is halved there. */ halved?: ((at: { x: number; y: number; height: number }) => boolean) | undefined } = {}): Counted {
  // Up and across in two steps is one slanting line: rising goes with the bit before or after it.
  const parts: { from: Stop; to: Stop; free: boolean; across: boolean; climbed?: number | undefined }[] = [];
  for (let i = 1; i < way.stops.length; i++) {
    const [from, to] = [way.stops[i - 1]!, way.stops[i]!];
    const across = !flat(from, to);
    const last = parts.at(-1);
    if (last && !last.free && !to.free && !(last.across && across)) Object.assign(last, { to, across: last.across || across, climbed: across ? to.climbed : last.climbed });
    else parts.push({ from, to, free: !!to.free, across, climbed: to.climbed });
  }
  const legs: Leg[] = [];
  const start = way.stops[0]!;
  // Whoever it began with (a rider and the horse) isn't in its way.
  const about = others.filter((b) => !b.down && !meets({ ...start, size }, b, grid.size));
  const against = (b: Body) => !!side && !!b.side && b.side !== side;
  const through = new Map<string, { name: string; foe: boolean }>();
  const leaves = new Set<string>();
  /** Those counted one after the other, so that every second slanting square is every second along the whole way. */
  let run: Stop[] = [];
  const square = grid.type === "square" && how !== "true";
  for (const { from, to, free, across, climbed: then } of parts) {
    const mode = modeOf(to.how, speeds, over(from) > 0 || over(to) > 0);
    if (free) {
      run = [];
      legs.push({ from, to, mode, free, feet: 0, rough: 0, slow: 0, halved: 0 });
      continue;
    }
    if (!run.length) run = [from];
    const before = run.length > 1 ? measure(grid, how, bare(run)).total : 0;
    if (across) run.push(to);
    const far = (run.length > 1 ? measure(grid, how, bare(run)).total : 0) - before;
    // On foot the ground carries it up and down; in the air, up and across is one slanting line.
    const afoot = stood(from) && stood(to) && mode !== "fly";
    const across1 = afoot || up(to) === up(from) ? far : Math.round(Math.hypot(far, up(to) - up(from)));
    // Each square it comes into, or as many bits of a way with none.
    const onGround = mode !== "fly" && over(to) <= 0;
    const [dx, dy] = [(to.x - from.x) / grid.size, (to.y - from.y) / grid.size];
    const n = bitsOf(square, dx, dy);
    const bit = across1 / n;
    /** Climbing, swimming, crawling: one foot more for each, without a speed for it (PHB p. 182). */
    const heavy = mode === "crawl" || mode === "squeeze" || ((mode === "climb" || mode === "swim") && !speeds?.[mode]);
    const climber = !!(speeds?.climb || speeds?.fly);
    let [climbed, more, slow, half] = [0, 0, 0, 0];
    let was = { ...from, size };
    if (across || up(to) !== up(from))
      for (let i = 1; i <= n; i++) {
        const [u, v] = square ? [Math.round((dx * i) / n), Math.round((dy * i) / n)] : [(dx * i) / n, (dy * i) / n];
        const [x, y] = i === n ? [to.x, to.y] : [from.x + u * grid.size, from.y + v * grid.size];
        const height = i === n ? up(to) : afoot ? land.feet(x, y, size) : up(from) + ((up(to) - up(from)) * i) / n;
        const here = { x, y, height, size };
        const met = about.filter((b) => !b.hidden && meets(here, b, grid.size));
        for (const b of met) through.set(b.id, { name: b.name, foe: !shares && against(b) && !b.helpless && Math.abs(rank(b.size) - rank(size)) < 2 });
        for (const b of others) if (!b.down && !b.helpless && against(b) && meets(was, b, grid.size, FEET_A_SQUARE) && !meets(here, b, grid.size, FEET_A_SQUARE)) leaves.add(b.name);
        const climb = !afoot ? 0 : then === undefined ? land.climbs(was, here) : then / n;
        const bad = across && (met.length || (onGround && stands(size, grid.size, x, y, rough))) ? bit : 0;
        const hard = heavy ? bit + climb : climber ? 0 : climb;
        climbed += climb;
        more += bad;
        slow += hard;
        if (halved?.(here)) half += bit + climb + bad + hard;
        was = here;
      }
    const whole = (v: number) => (square ? Math.round(v / FEET_A_SQUARE) * FEET_A_SQUARE : Math.round(v));
    legs.push({ from, to, mode, free, feet: across1 + climbed, rough: whole(more), slow: Math.round(slow), halved: whole(half) });
  }
  const sum = (of: (l: Leg) => number) => legs.reduce((s, l) => s + of(l), 0);
  const last = way.stops.at(-1)!;
  const ends = way.stops.length > 1 && !shares ? about.filter((b) => !b.hidden && !b.shares && meets({ ...last, size }, b, grid.size)).map(({ id, name }) => ({ id, name })) : [];
  return { legs, through: [...through.values()], ends, leaves: [...leaves], spent: sum((l) => l.feet + l.rough + l.slow + l.halved), rough: sum((l) => l.rough), slow: sum((l) => l.slow), halved: sum((l) => l.halved) };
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
/** What the rules say about a way, in words: the longer for a panel, the shorter by the creature itself. */
export function warnings(c: Pick<Counted, "through" | "ends" | "leaves">, calm = false): { long: string; short: string }[] {
  const ends = c.ends.map((e) => e.name);
  const foes = c.through.filter((t) => t.foe).map((t) => t.name);
  const [all, reach] = [(n: string[]) => n.join(", "), calm ? [] : c.leaves];
  return [
    ...(foes.length ? [{ long: `Through ${all(foes)}: an enemy's space can't be passed, unless it's two sizes larger or smaller`, short: `Through ${all(foes)}` }] : []),
    ...(ends.length ? [{ long: `In ${all(ends)}'s space: a move can't end there`, short: `Can't stop on ${all(ends)}` }] : []),
    ...(reach.length ? [{ long: `Leaves the reach of ${all(reach)}: an opportunity attack, unless it Disengages`, short: `Opportunity attack: ${all(reach)}` }] : []),
  ];
}
/** What stops a creature going anywhere, by the conditions on it (PHB, appendix A). */
const HELD = ["grappled", "restrained", "paralyzed", "petrified", "stunned", "unconscious"];
export const heldBy = (conditions: readonly string[] | undefined) => conditions?.filter((c) => HELD.includes(c.toLowerCase())) ?? [];

/** What something that floats has gone, as the squares are counted: nothing's in its way, and up is as far as across. */
export function drifted(way: Pick<Way, "stops"> | undefined, feet: number, grid: Grid, how: Diagonals, size = 1): number {
  return way ? count(grid, how, { stops: way.stops.map((s) => ({ ...s, how: "fly" as const })) }, size, { fly: feet }, () => false).spent : 0;
}

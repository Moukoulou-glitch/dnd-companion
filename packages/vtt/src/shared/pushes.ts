/**
 * What moves a creature against its will: how far a text says it's pushed or pulled, and where that takes it on the
 * map. It's only ever offered: the DM's hand moves the token, and nothing of it counts as the creature's own movement.
 */
import { FEET_A_SQUARE } from "./lights";
import { LEVEL, settled, type Land } from "./ground";
import { measure, type Diagonals } from "./measure";
import { meets, type Body } from "./movement";
import { snap, type Grid } from "./table";
import type { Wall } from "./walls";

export interface Shove {
  feet: number;
  /** Pulled to whoever did it; otherwise away from them. */
  toward: boolean;
  /** Falls prone too. */
  prone?: true;
  /** None bigger than so many squares across. */
  max?: number;
}
const SIZE = { medium: 1, large: 2, huge: 3 } as const;
/**
 * What a text says of being pushed or pulled. `ability`: of the save that was failed, when there was one, since a
 * dragon has two breaths under one name; none: of a hit, and then a text with a save or a contest waits for that.
 */
export function shoveIn(text: string, ability?: string): Shove | undefined {
  const names: Record<string, string> = { str: "strength", dex: "dexterity", con: "constitution", int: "intelligence", wis: "wisdom", cha: "charisma" };
  let part = text;
  if (ability) {
    const saves = [...text.matchAll(/\b(strength|dexterity|constitution|intelligence|wisdom|charisma) sav(?:e|ing throw)/gi)];
    const own = saves.findIndex((m) => m[1]!.toLowerCase() === (names[ability] ?? ability));
    if (own >= 0) part = text.slice(saves[own]!.index, saves[own + 1]?.index);
    else return undefined;
  } else if (/\bsaving throw|\bsaves?\b|\bcontest/i.test(text)) return undefined;
  // "10 ft. away" doesn't end a sentence.
  for (const s of part.replace(/\bft\./gi, "ft").split(/(?<=[.;!?])\s+/)) {
    if (/\bon a success|successful save|\bobjects?\b(?!.*\bcreature)/i.test(s)) continue;
    const m = /\b(push|pull)(?:e[ds]|s)?\b[^\d]*?(\d+)[ -](?:feet|foot|ft)\b(.*)/i.exec(s);
    if (!m) continue;
    const toward = m[1]!.toLowerCase() === "pull";
    // To something that isn't who did it (a vine, a vortex): where that is, the map can't tell.
    if (/^\s*\+|toward (?:it|the vine)\b|\bto the side\b/i.test(m[3]!)) continue;
    const size = /\b(medium|large|huge) or smaller\b/i.exec(s)?.[1]?.toLowerCase() as keyof typeof SIZE | undefined;
    return { feet: Number(m[2]), toward, ...(/\band (?:is |be )?(?:knocked |falls )?prone\b/i.test(s) ? { prone: true as const } : {}), ...(size ? { max: SIZE[size] } : {}) };
  }
  return undefined;
}

export interface Pushed {
  x: number;
  y: number;
  /** How far it goes, in feet. */
  feet: number;
  /** What it stops at, before all of that. */
  by?: string;
  /** Over an edge, and how far down. */
  falls?: number;
}
interface Place {
  x: number;
  y: number;
}
/** Whether two lines cross, ends counted. */
function cross(a: Place, b: Place, [cx, cy]: readonly [number, number], [dx, dy]: readonly [number, number]): boolean {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const [s, t] = [side(a.x, a.y, b.x, b.y, cx, cy), side(a.x, a.y, b.x, b.y, dx, dy)];
  const [u, v] = [side(cx, cy, dx, dy, a.x, a.y), side(cx, cy, dx, dy, b.x, b.y)];
  return s * t <= 0 && u * v <= 0 && !(s === 0 && t === 0);
}
export interface About {
  grid: Grid;
  how: Diagonals;
  map: { width: number; height: number };
  walls?: readonly Wall[];
  land?: Land;
  /** Everyone there. */
  bodies: readonly Body[];
}
/** Where a push from a place takes someone: in a straight line, till its feet run out or something's in the way. None: they're in one place, so there's no telling which way. */
export function pushed(who: Body, from: Body | Place, shove: Pick<Shove, "feet" | "toward">, { grid, how, map, walls = [], land = LEVEL, bodies }: About): Pushed | undefined {
  const [dx, dy] = [who.x - from.x, who.y - from.y];
  if (Math.hypot(dx, dy) < 1) return undefined;
  const s = shove.toward ? -1 : 1;
  const cell = grid.size;
  const square = grid.type === "square";
  // A square at a time, the longer way; with no squares, half of one.
  const span = square ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.hypot(dx, dy) * (grid.type === "none" ? 2 : 1);
  const [ux, uy] = [(s * dx) / span, (s * dy) / span];
  const near = (v: number) => Math.sign(v) * Math.round(Math.abs(v) - 1e-6);
  const puller = shove.toward && "id" in from ? from : undefined;
  const others = bodies.filter((b) => b.id !== who.id && !b.down && b.id !== puller?.id && !meets(who, b, cell));
  const lead = Math.max(0, who.size - 1) / 2;
  let at: Pushed = { x: who.x, y: who.y, feet: 0 };
  const climb = (a: Place, b: Place) => land.climbs({ x: a.x, y: a.y, size: who.size }, { x: b.x, y: b.y, size: who.size });
  let height = who.height ?? 0;
  let fell = 0;
  for (let k = 1; k <= 200; k++) {
    const p = square ? { x: who.x + near(ux * k) * cell, y: who.y + near(uy * k) * cell } : grid.type === "none" ? { x: who.x + ux * k * cell, y: who.y + uy * k * cell } : snap(grid, who.size, who.x + ux * k * cell, who.y + uy * k * cell);
    const feet = measure(grid, how, [{ x: who.x, y: who.y }, p]).total;
    if (feet > shove.feet) break;
    const low = land.feet(at.x, at.y, who.size);
    const ground = land.feet(p.x, p.y, who.size);
    const next = settled(height, low, ground);
    // Pulled as far as whoever pulls: no further.
    if (puller && meets({ ...p, size: who.size, height: next }, puller, cell)) break;
    const stop = (by: string) => ({ ...at, by, ...(fell ? { falls: fell } : {}) });
    if (p.x < 0 || p.y < 0 || p.x > map.width || p.y > map.height) return stop("the map's edge");
    const [vx, vy] = [p.x - at.x, p.y - at.y];
    const far = Math.hypot(vx, vy) || 1;
    // A big one's front comes to the wall before its middle does.
    const front = { x: p.x + (vx / far) * lead * cell, y: p.y + (vy / far) * lead * cell };
    const wall = walls.find((w) => {
      if (w.kind === "door" && w.open) return false;
      if (!w.points.slice(1).some((b, i) => cross(at, front, w.points[i]!, b))) return false;
      return w.top === undefined || height - low < w.top;
    });
    if (wall) return stop(wall.kind === "door" ? "a door" : wall.kind === "window" ? "a window" : "a wall");
    if (ground > low && height < ground && climb(at, p) > 0) return stop("higher ground");
    const met = others.find((b) => meets({ ...p, size: who.size, height: next }, b, cell));
    if (met) return stop(met.name);
    if (height <= low && ground < low) fell += climb(at, p);
    height = next;
    at = { ...p, feet };
  }
  return { ...at, ...(fell ? { falls: fell } : {}) };
}

/** A d6 for every ten feet fallen, twenty at most (PHB p. 183). */
export const fallDice = (feet: number) => Math.min(20, Math.floor(feet / 10));
/** A push offered to the DM. */
export interface Offer {
  id: string;
  /** What did it, and whose it was. */
  what: string;
  by: string;
  target: string;
  /** Where the push comes from, as it stood then (`id`: who, so as not to be pulled into them). */
  from: Body;
  /** Where the target stood: moved since, it's settled. */
  at: Place;
  shove: Shove;
  /** So many feet of it. */
  feet: number;
}
export interface Planned extends Offer {
  name: string;
  size: number;
  to: Pushed;
}
/** Where each would go, were all of them done: the furthest first when pushed, the nearest when pulled, so that none stands in another's way. Those moved since aren't in it. */
export function plan(offers: readonly Offer[], about: About): Planned[] {
  let bodies = [...about.bodies];
  const far = (o: Offer) => Math.hypot(o.at.x - o.from.x, o.at.y - o.from.y) * (o.shove.toward ? 1 : -1);
  const done = new Set<string>();
  return [...offers]
    .sort((a, b) => far(a) - far(b))
    .flatMap((o) => {
      const who = about.bodies.find((b) => b.id === o.target);
      if (!who || Math.hypot(who.x - o.at.x, who.y - o.at.y) > 1) return [];
      const to = pushed(who, o.from, { ...o.shove, feet: o.feet }, { ...about, bodies });
      if (!to) return [];
      // Two for one creature: one or the other.
      if (!done.has(o.target)) bodies = bodies.map((b) => (b.id === o.target ? { ...b, x: to.x, y: to.y } : b));
      done.add(o.target);
      return [{ ...o, name: who.name, size: who.size, to }];
    });
}
/** "10 ft away from Lyra (Thunderwave)", and what comes of it. */
export function inWords(p: Planned): string {
  const { to } = p;
  const dice = fallDice(to.falls ?? 0);
  if (!to.feet) return `can't be ${p.shove.toward ? "pulled toward" : "pushed away from"} ${p.by}${p.what ? ` (${p.what})` : ""}: ${to.by ? `${to.by} is in the way` : "no room"}${p.shove.prone ? "; still prone" : ""}`;
  return [
    `${p.shove.toward ? "pulled" : "pushed"} ${to.feet} ft ${p.shove.toward ? "toward" : "away from"} ${p.by}${p.what ? ` (${p.what})` : ""}`,
    to.by ? `stopped by ${to.by}` : "",
    to.falls ? `falls ${to.falls} ft${dice ? `: ${dice}d6 bludgeoning, and prone` : ""}` : "",
    p.shove.prone && !dice ? "and prone" : "",
  ]
    .filter(Boolean)
    .join("; ");
}
export const STEP = FEET_A_SQUARE;

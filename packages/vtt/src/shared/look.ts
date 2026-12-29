/**
 * What some eyes see of a scene, by its walls and its light. The room asks for each player; the DM's page asks to
 * try a token's eyes: the same answer for both.
 */
import { z } from "zod";
import { clearOf, inside, note } from "./blocks";
import type { Eyes } from "./eyes";
import { toText } from "./fog";
import { Ambient, reach, type Glow } from "./lights";
import { along, type Stature } from "./tall";
import { Seen, about, bounded, wedge, type Point, type Polygon } from "./vision";

/** Lit places are told in small squares of this side: soft shadows, and nothing of a wall they don't see. */
export const GLOW_STEP = 16;
const N = z.number();
/** As told to a page. Everything in the map's pixels; `area`: x, y, x, y…; `bits`: which squares of `at` (first across, first down, how many across, down) are lit and in sight. */
export const Looked = z.object({
  ambient: Ambient,
  eyes: z.array(z.object({ x: N, y: N, dark: N, truth: N, area: z.array(N), /** What in it is hidden by something low, each a shape of its own. */ shades: z.array(z.array(N)).default([]) })),
  glows: z.array(z.object({ x: N, y: N, bright: N, dim: N, color: z.string(), effect: z.enum(["steady", "flame", "pulse"]), angle: N, direction: N, vivid: z.boolean(), at: z.tuple([N, N, N, N]), bits: z.string() })),
});
export type Looked = z.infer<typeof Looked>;

/** Someone's own senses on a map: how far each reaches, in its pixels. None of them passes a wall. */
export interface Senses {
  /** Darkvision: in the dark, shades of grey. */
  dark: number;
  /** Blindsight: as good in any darkness, magical too, and it notices what can't be seen. */
  blind: number;
  /** Truesight and Devil's Sight: darkness, magical too, is nothing to them. */
  truth: number;
  /** See Invisibility: the invisible as if it weren't, and into the Ethereal Plane, where there's light enough to see. */
  veil: number;
  /** Truesight alone: things as they are. The invisible, the Ethereal Plane, illusions, a shapechanger's own form. */
  real: number;
}
/** `up`: how high it is over the ground; `top`: how high its eyes are. In the map's pixels. */
export interface Viewer extends Point, Senses, Stature {}
/** The spell See Invisibility, written as a sense: as far as one sees. */
export const VEIL = "see invisibility";
/** From the sheet's feet. */
export function sensesOf(senses: Record<string, number> | undefined, cell: number, size: number): Senses {
  const best = (...of: string[]) => reach(Math.max(0, ...of.map((s) => senses?.[s] ?? 0)), cell, size);
  return { dark: best("darkvision"), blind: best("blindsight"), truth: best("truesight", "devil's sight"), real: best("truesight"), veil: best(VEIL) };
}
/** A place of magical darkness: no light shines in it, and no eyes see into it, but those that see through any. */
export type Hole = Point & { radius: number };
/** One pair of eyes, or one of two ways the same ones see: as others do, and through magical darkness, as far as that goes. */
interface Part extends Point {
  dark: number;
  truth: number;
  up: number;
  top: number;
  over: number;
  size?: number | undefined;
  /** The ground it sees; what of that is hidden by something low; and where it sees whatever stands over the low walls. */
  area: Polygon;
  shades: Polygon[];
  open: Polygon;
}
/** How far they need no light. */
const near = (v: { dark: number; truth: number }) => Math.max(v.dark, v.truth);
/** `bright`: how far; `dim`: how far in all. */
export interface Glowing extends Point {
  bright: number;
  dim: number;
  color: string;
  effect: "steady" | "flame" | "pulse";
  angle?: number | undefined;
  direction?: number | undefined;
  vivid?: boolean | undefined;
  /** How high it is over the ground, as far as that takes from its reach; and how high it shines from. */
  up: number;
  high: number;
  over: number;
  /** Its bearer's squares across. */
  size?: number | undefined;
}
/** A light on a map: its distances from feet, where it stands and how high (or who carries it, that many squares big). */
export const glowing = (g: Glow, at: Point, cell: number, how: { up: number; high: number; over: number }, size = 1): Glowing => ({ ...g, ...how, ...(size > 1 ? { size } : {}), x: at.x, y: at.y, bright: reach(g.bright, cell, size), dim: reach(g.bright + g.dim, cell, size) });

const glowKey = (g: Glowing) => `${g.x} ${g.y} ${g.bright} ${g.dim} ${g.color} ${g.effect} ${g.angle ?? 360} ${g.direction ?? 0} ${g.vivid ?? ""} ${g.up} ${g.high} ${g.over} ${g.size ?? 1}`;
/** From one point in the air to a body, or to the ground: taken to be as high there as beneath the one who looks. */
const away = (a: Point & { up: number; over: number }, p: Point, body: Stature | undefined) => Math.hypot(a.x - p.x, a.y - p.y, body ? a.up - body.up : a.over);
const shifted = (area: Polygon, x: number, y: number): Polygon => area.map((p) => ({ x: p.x - x, y: p.y - y }));

const flat = (area: Polygon) => area.flatMap((p) => [Math.round(p.x), Math.round(p.y)]);

export class Look {
  private readonly parts: Part[];
  private readonly lit: { glow: Glowing; area: Polygon; shades: Polygon[]; open: Polygon }[];
  /** What tells one look from another: whose eyes, and all the light there is. */
  private readonly who: string;
  private readonly key: string;
  constructor(
    private readonly eyes: Eyes,
    private readonly viewers: Viewer[],
    glows: Glowing[],
    private readonly ambient: Ambient,
    holes: readonly Hole[] = [],
  ) {
    const pits = holes.map((h) => `${h.x} ${h.y} ${h.radius}`).join(";");
    this.who = `${viewers.map((v) => `${v.x} ${v.y} ${v.dark} ${v.blind} ${v.truth} ${v.up} ${v.top} ${v.over} ${v.size ?? 1}`).join(";")}|${pits}`;
    this.key = `${this.who}|${ambient}|${glows.map(glowKey).join(";")}`;
    this.parts = viewers.flatMap((v): Part[] => {
      const { area: all, shades } = eyes.view(v, v.top);
      const over = eyes.lows ? eyes.from(v) : all;
      const its = { x: v.x, y: v.y, size: v.size, up: v.up, top: v.top, over: v.over, shades };
      if (!holes.length) return [{ ...its, dark: Math.max(v.dark, v.blind), truth: v.truth, area: all, open: over }];
      const cut = (radius: number, to: readonly Hole[]) => {
        const one = (a: Polygon, what: string) => eyes.once(`cut ${what} ${v.x} ${v.y} ${radius} ${to.length ? pits : ""}`, () => bounded(a, v, radius, to));
        const area = one(all, eyes.lows ? `${v.top}` : "");
        return { area, open: over === all ? area : one(over, "open") };
      };
      const through = Math.max(v.blind, v.truth);
      return [
        { ...its, dark: v.dark, truth: 0, ...(holes.some((h) => Math.hypot(h.x - v.x, h.y - v.y) < h.radius) ? { area: [], open: [] } : cut(Infinity, holes)) },
        ...(through > 0 ? [{ ...its, dark: v.blind, truth: v.truth, ...cut(through, []) }] : []),
      ];
    });
    // Without anyone to see it there's no light to work out.
    this.lit = viewers.length ? glows.filter((g) => g.dim > 0).map((glow) => ({
      glow,
      ...eyes.once(`area ${glowKey(glow)}`, () => {
        const beam = (a: Polygon) => wedge(a, glow, glow.direction ?? 0, glow.angle ?? 360);
        const { area, shades } = eyes.view(glow, glow.high, glow.dim);
        const on = beam(area);
        return { area: on, shades, open: eyes.lows ? beam(eyes.from(glow, glow.dim)) : on };
      }),
    })) : [];
  }
  /** Whether one sees a point from another: of the ground, or of a body, which may show over a low wall. */
  private reaches(from: Point & { size?: number | undefined; area: Polygon; shades: Polygon[]; open: Polygon }, high: number, p: Point, body?: Stature): boolean {
    return body ? inside(from.open, p) && this.eyes.clear(from, high, p, body.top) : inside(from.area, p) && !about(from.shades, p.x, p.y, p.x, p.y).some((s) => inside(s, p));
  }
  private isLit(p: Point, body?: Stature): boolean {
    return this.lit.some((l) => away(l.glow, p, body) <= l.glow.dim && this.reaches({ ...l, x: l.glow.x, y: l.glow.y, size: l.glow.size }, l.glow.high, p, body));
  }
  /** Whether a point is seen: in sight, and lit or near enough for eyes that see in the dark. `body`: not of the ground there, but of what stands (or flies) on it. */
  sees = (p: Point, body?: Stature): boolean => {
    let light: boolean | undefined = this.ambient !== "dark" || undefined;
    return this.parts.some((v) => this.reaches(v, v.top, p, body) && (away(v, p, body) <= near(v) || (light ??= this.isLit(p, body))));
  };
  private within(p: Point, body: Stature | undefined, how: (v: Viewer) => number): boolean {
    return this.viewers.some((v) => how(v) > 0 && away(v, p, body) <= how(v) && this.reaches({ ...v, ...this.eyes.view(v, v.top), open: this.eyes.from(v) }, v.top, p, body));
  }
  /** Whether truesight falls on a point: what's there is seen as it is. */
  real = (p: Point, body?: Stature): boolean => this.within(p, body, (v) => v.real);
  /** Whether what's on the Ethereal Plane there is seen. */
  beyond = (p: Point, body?: Stature): boolean => this.real(p, body) || (this.within(p, body, (v) => v.veil) && this.sees(p, body));
  /** Whether something there that can't be seen is noticed all the same. */
  feels = (p: Point, body?: Stature): boolean => this.within(p, body, (v) => Math.max(v.real, v.blind)) || (this.within(p, body, (v) => v.veil) && this.sees(p, body));
  /** Marks what's seen. How much of it is new. */
  mark(seen: Seen): number {
    const now = this.eyes.once(`mark ${this.key}`, () => {
      const s = new Seen(seen.width, seen.height, seen.step);
      this.markNow(s);
      return s;
    }, true);
    let fresh = 0;
    for (let i = 0; i < now.bits.length; i++) if (now.bits[i] && !seen.bits[i]) fresh += seen.bits[i] = 1;
    return fresh;
  }
  private markNow(seen: Seen): number {
    let fresh = 0;
    if (this.ambient !== "dark") {
      for (const v of this.parts) fresh += note(seen, v.area, v.shades);
      return fresh;
    }
    // By the middle of each square, for light and eye alike: the two sides of a wall never meet in one.
    const lit = this.eyes.once(`lit ${this.lit.map((l) => glowKey(l.glow)).join(";")}`, () => {
      const s = new Seen(seen.width, seen.height, seen.step);
      for (const { glow, area, shades } of this.lit) s.fill(area, { x: glow.x, y: glow.y, radius: along(glow.dim, glow.over) }, undefined, shades);
      return s;
    }, true);
    this.parts.forEach((v) => {
      const { area, shades } = v;
      const far = along(near(v), v.over);
      if (far > 0) fresh += seen.fill(area, { x: v.x, y: v.y, radius: far }, undefined, shades);
      fresh += seen.fill(area, undefined, lit, shades) + seen.outline(area, (p) => Math.hypot(p.x - v.x, p.y - v.y) <= far && clearOf(shades, p));
    });
    return fresh;
  }
  /** To tell a page. Of each light, only where it falls in sight. */
  told(): Looked {
    return this.eyes.once(`told ${this.key}`, () => ({
      ambient: this.ambient,
      eyes: this.parts.map((v) => ({ x: Math.round(v.x), y: Math.round(v.y), dark: Math.round(along(v.dark, v.over)), truth: Math.round(along(v.truth, v.over)), area: flat(v.area), shades: v.shades.map(flat) })),
      // Each light by itself: when one moves, the others are as they were.
      glows: this.lit.flatMap((l) => this.eyes.once(`glow ${glowKey(l.glow)}|${this.who}`, () => this.inSight(l)) ?? []),
    }));
  }
  private inSight({ glow, area, shades }: { glow: Glowing; area: Polygon; shades: Polygon[] }): Looked["glows"][number] | undefined {
    // As far as it goes along the ground, from however high.
    const g = { ...glow, bright: along(glow.bright, glow.over), dim: along(glow.dim, glow.over) };
    if (!g.dim) return undefined;
    const S = GLOW_STEP;
    const [x0, y0] = [Math.floor((g.x - g.dim) / S), Math.floor((g.y - g.dim) / S)];
    const n = Math.ceil((2 * g.dim) / S) + 1;
    const [ox, oy] = [x0 * S, y0 * S];
    const c = { x: g.x - ox, y: g.y - oy, radius: g.dim };
    // Lit and in sight, each by the squares' middles: light on the other side of a wall isn't told of at all.
    const on = this.eyes.once(`on ${glowKey(glow)}`, () => {
      const s = new Seen(n * S, n * S, S);
      s.fill(shifted(area, ox, oy), c, undefined, about(shades, ox, oy, ox + n * S, oy + n * S).map((x) => shifted(x, ox, oy)));
      return s;
    });
    const both = new Seen(n * S, n * S, S);
    let any = 0;
    for (const v of this.parts) any += both.fill(shifted(v.area, ox, oy), undefined, on, about(v.shades, ox, oy, ox + n * S, oy + n * S).map((x) => shifted(x, ox, oy)));
    const bits = new Uint8Array(Math.ceil((n * n) / 8));
    // And one square about it, so that it reaches the walls it falls on.
    both.bits.forEach((b, i) => {
      if (!b) return;
      for (let y = Math.max(0, Math.floor(i / n) - 1); y <= Math.min(n - 1, Math.floor(i / n) + 1); y++) for (let x = Math.max(0, (i % n) - 1); x <= Math.min(n - 1, (i % n) + 1); x++) bits[(y * n + x) >> 3]! |= 1 << ((y * n + x) & 7);
    });
    return any ? { x: Math.round(g.x), y: Math.round(g.y), bright: Math.round(g.bright), dim: Math.round(g.dim), color: g.color, effect: g.effect, angle: g.angle ?? 360, direction: g.direction ?? 0, vivid: !!g.vivid, at: [x0, y0, n, n], bits: toText(bits) } : undefined;
  }
}

/**
 * What some eyes see of a scene, by its walls and its light. The room asks for each player; the DM's page asks to
 * try a token's eyes: the same answer for both.
 */
import { z } from "zod";
import { inside, note } from "./blocks";
import type { Eyes } from "./eyes";
import { toText } from "./fog";
import { Ambient, reach, type Glow } from "./lights";
import { Seen, bounded, wedge, type Point, type Polygon } from "./vision";

/** Lit places are told in small squares of this side: soft shadows, and nothing of a wall they don't see. */
export const GLOW_STEP = 16;
const N = z.number();
/** As told to a page. Everything in the map's pixels; `area`: x, y, x, y…; `bits`: which squares of `at` (first across, first down, how many across, down) are lit and in sight. */
export const Looked = z.object({
  ambient: Ambient,
  eyes: z.array(z.object({ x: N, y: N, dark: N, truth: N, area: z.array(N) })),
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
export interface Viewer extends Point, Senses {}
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
  area: Polygon;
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
}
/** A light on a map: its distances from feet, where it stands (or who carries it, that many squares big). */
export const glowing = (g: Glow, at: Point, cell: number, size = 1): Glowing => ({ ...g, x: at.x, y: at.y, bright: reach(g.bright, cell, size), dim: reach(g.bright + g.dim, cell, size) });

const glowKey = (g: Glowing) => `${g.x} ${g.y} ${g.bright} ${g.dim} ${g.color} ${g.effect} ${g.angle ?? 360} ${g.direction ?? 0} ${g.vivid ?? ""}`;
const shifted = (area: Polygon, x: number, y: number): Polygon => area.map((p) => ({ x: p.x - x, y: p.y - y }));

export class Look {
  private readonly parts: Part[];
  private readonly areas: Polygon[];
  private readonly lit: { glow: Glowing; area: Polygon }[];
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
    this.who = `${viewers.map((v) => `${v.x} ${v.y} ${v.dark} ${v.blind} ${v.truth}`).join(";")}|${pits}`;
    this.key = `${this.who}|${ambient}|${glows.map(glowKey).join(";")}`;
    this.parts = viewers.flatMap((v): Part[] => {
      const all = eyes.from(v);
      if (!holes.length) return [{ x: v.x, y: v.y, dark: Math.max(v.dark, v.blind), truth: v.truth, area: all }];
      const cut = (radius: number, to: readonly Hole[]) => eyes.once(`cut ${v.x} ${v.y} ${radius} ${to.length ? pits : ""}`, () => bounded(all, v, radius, to));
      const through = Math.max(v.blind, v.truth);
      return [
        { x: v.x, y: v.y, dark: v.dark, truth: 0, area: holes.some((h) => Math.hypot(h.x - v.x, h.y - v.y) < h.radius) ? [] : cut(Infinity, holes) },
        ...(through > 0 ? [{ x: v.x, y: v.y, dark: v.blind, truth: v.truth, area: cut(through, []) }] : []),
      ];
    });
    this.areas = this.parts.map((p) => p.area);
    // Without anyone to see it there's no light to work out.
    this.lit = viewers.length ? glows.filter((g) => g.dim > 0).map((glow) => ({ glow, area: eyes.once(`area ${glowKey(glow)}`, () => wedge(eyes.from(glow, glow.dim), glow, glow.direction ?? 0, glow.angle ?? 360)) })) : [];
  }
  private isLit(p: Point): boolean {
    return this.lit.some(({ glow: g, area }) => Math.hypot(g.x - p.x, g.y - p.y) <= g.dim && inside(area, p));
  }
  /** Whether a point is seen: in sight, and lit or near enough for eyes that see in the dark. */
  sees = (p: Point): boolean => {
    let light: boolean | undefined = this.ambient !== "dark" || undefined;
    return this.parts.some((v, i) => inside(this.areas[i]!, p) && (Math.hypot(v.x - p.x, v.y - p.y) <= near(v) || (light ??= this.isLit(p))));
  };
  private within(p: Point, how: (v: Viewer) => number): boolean {
    return this.viewers.some((v) => how(v) > 0 && Math.hypot(v.x - p.x, v.y - p.y) <= how(v) && inside(this.eyes.from(v), p));
  }
  /** Whether truesight falls on a point: what's there is seen as it is. */
  real = (p: Point): boolean => this.within(p, (v) => v.real);
  /** Whether what's on the Ethereal Plane there is seen. */
  beyond = (p: Point): boolean => this.real(p) || (this.within(p, (v) => v.veil) && this.sees(p));
  /** Whether something there that can't be seen is noticed all the same. */
  feels = (p: Point): boolean => this.within(p, (v) => Math.max(v.real, v.blind)) || (this.within(p, (v) => v.veil) && this.sees(p));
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
      for (const a of this.areas) fresh += note(seen, a);
      return fresh;
    }
    // By the middle of each square, for light and eye alike: the two sides of a wall never meet in one.
    const lit = this.eyes.once(`lit ${this.lit.map((l) => glowKey(l.glow)).join(";")}`, () => {
      const s = new Seen(seen.width, seen.height, seen.step);
      for (const { glow, area } of this.lit) s.fill(area, { x: glow.x, y: glow.y, radius: glow.dim });
      return s;
    }, true);
    this.parts.forEach((v, i) => {
      const area = this.areas[i]!;
      if (near(v) > 0) fresh += seen.fill(area, { x: v.x, y: v.y, radius: near(v) });
      fresh += seen.fill(area, undefined, lit) + seen.outline(area, (p) => Math.hypot(p.x - v.x, p.y - v.y) <= near(v));
    });
    return fresh;
  }
  /** To tell a page. Of each light, only where it falls in sight. */
  told(): Looked {
    return this.eyes.once(`told ${this.key}`, () => ({
      ambient: this.ambient,
      eyes: this.parts.map((v, i) => ({ x: Math.round(v.x), y: Math.round(v.y), dark: Math.round(v.dark), truth: Math.round(v.truth), area: this.areas[i]!.flatMap((p) => [Math.round(p.x), Math.round(p.y)]) })),
      // Each light by itself: when one moves, the others are as they were.
      glows: this.lit.flatMap((l) => this.eyes.once(`glow ${glowKey(l.glow)}|${this.who}`, () => this.inSight(l)) ?? []),
    }));
  }
  private inSight({ glow: g, area }: { glow: Glowing; area: Polygon }): Looked["glows"][number] | undefined {
    const S = GLOW_STEP;
    const [x0, y0] = [Math.floor((g.x - g.dim) / S), Math.floor((g.y - g.dim) / S)];
    const n = Math.ceil((2 * g.dim) / S) + 1;
    const [ox, oy] = [x0 * S, y0 * S];
    const c = { x: g.x - ox, y: g.y - oy, radius: g.dim };
    // Lit and in sight, each by the squares' middles: light on the other side of a wall isn't told of at all.
    const on = this.eyes.once(`on ${glowKey(g)}`, () => {
      const s = new Seen(n * S, n * S, S);
      s.fill(shifted(area, ox, oy), c);
      return s;
    });
    const both = new Seen(n * S, n * S, S);
    let any = 0;
    for (const a of this.areas) any += both.fill(shifted(a, ox, oy), undefined, on);
    const bits = new Uint8Array(Math.ceil((n * n) / 8));
    // And one square about it, so that it reaches the walls it falls on.
    both.bits.forEach((b, i) => {
      if (!b) return;
      for (let y = Math.max(0, Math.floor(i / n) - 1); y <= Math.min(n - 1, Math.floor(i / n) + 1); y++) for (let x = Math.max(0, (i % n) - 1); x <= Math.min(n - 1, (i % n) + 1); x++) bits[(y * n + x) >> 3]! |= 1 << ((y * n + x) & 7);
    });
    return any ? { x: Math.round(g.x), y: Math.round(g.y), bright: Math.round(g.bright), dim: Math.round(g.dim), color: g.color, effect: g.effect, angle: g.angle ?? 360, direction: g.direction ?? 0, vivid: !!g.vivid, at: [x0, y0, n, n], bits: toText(bits) } : undefined;
  }
}

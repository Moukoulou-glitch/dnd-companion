/**
 * Areas of effect on a map: their shapes, and whom they touch. It measures and says; whom to hurt is the DM's to
 * decide. Drawn as they look from above; whom they touch goes by height too.
 */
import { z } from "zod";
import { FEET_A_SQUARE, towards } from "./lights";
import { Rule } from "./hazards";
import { Height, MAP_SIDE, snap, type Grid } from "./table";

export const AREAS_MAX = 60;
export const AREA_FEET = 500;
const At = z.number().min(-MAP_SIDE).max(2 * MAP_SIDE);
export const Shape = z.enum(["sphere", "cylinder", "cone", "cube", "line", "patch"]);
export type Shape = z.infer<typeof Shape>;
/** A shape drawn by hand: its corners from its middle, in the map's pixels. */
export const PATCH_MAX = 80;
const Off = z.number().int().min(-MAP_SIDE).max(MAP_SIDE);
/** What an area is, wherever it goes. `size`, in feet (a drawn one's says nothing): a sphere's or cylinder's radius, a cone's or line's length, a cube's side. */
/** One of an area's squares of 5 feet, counted from its top left corner. */
export const Cell = z.tuple([z.number().int().min(0).max(210), z.number().int().min(0).max(210)]);
export type Cell = z.infer<typeof Cell>;
export const CELLS_MAX = 1600;
const Cells = z.array(Cell).max(CELLS_MAX);
/** When a square caught fire: in whose turn of which combat, and by the clock. */
export const Lit = z.object({ at: z.number(), fight: z.string().max(100).optional(), turn: z.string().max(120).optional(), round: z.number().int().optional() }).strict();
export type Lit = z.infer<typeof Lit>;
export const AreaKind = z.object({ shape: Shape, size: z.number().int().min(5).max(AREA_FEET), /** A line's. */ width: z.number().int().min(5).max(AREA_FEET).optional(), /** How high a cylinder or a cube reaches from where it starts (a cube, none: its side; a cylinder, none: any height). */ tall: z.number().int().min(5).max(AREA_FEET).optional(), color: z.string().regex(/^#[0-9a-f]{6}$/), label: z.string().max(60).optional(), /** Difficult ground: every foot over it costs one more. */ rough: z.boolean().optional() }).strict();
export type AreaKind = z.infer<typeof AreaKind>;
/** `x`, `y`: where it starts (a cube's middle). `direction`: as a light's: 0 is up the map, then clockwise. */
export const Area = AreaKind.extend({ id: z.string().uuid(), x: At, y: At, direction: z.number().min(0).max(360).optional(), /** Feet over the ground where it starts; one that goes with a token starts at that one's. */ height: Height.optional(), /** A cone's or line's, in degrees: how far up it points, or down (less than 0). */ tilt: z.number().int().min(-90).max(90).optional(), /** The token it goes with: it starts at its side. */ on: z.string().max(100).optional(), /** A drawn one's. */ points: z.array(z.tuple([Off, Off])).min(3).max(PATCH_MAX).optional(), /** Players see it. */ shown: z.boolean().optional(), /** It lies round the middle of the one it goes with, as if that had no size (a Moonbeam moved by its token). */ mid: z.literal(true).optional(), /** Whose spell it is (`castKey`): it goes when they stop keeping it up. The DM's alone. */ by: z.string().max(320).optional(), /** E7: what it does by itself to those in it. The DM's alone. */ rule: Rule.optional(), /** Squares of it that aren't there any more: burnt away, or taken out. */ gone: Cells.optional(), /** Squares of it that burn now. */ fire: Cells.optional(), /** When each of those caught, in the same order. The DM's alone. */ lit: z.array(Lit).max(CELLS_MAX).optional(), /** Its fire goes on to the squares beside it as it burns: the DM's own ruling. */ spreads: z.literal(true).optional(), /** Where a spell that strikes once goes off: till it has. */ aim: z.literal(true).optional() }).strict();
export type Area = z.infer<typeof Area>;
export const SeenArea = Area.omit({ shown: true, rule: true, by: true, lit: true, spreads: true }).extend({ /** A trap: noticed, or gone off. */ trap: z.boolean().optional() });
export type SeenArea = z.infer<typeof SeenArea>;
export const Areas = z.object({ edition: z.number().int(), areas: z.array(Area) });
export type Areas = z.infer<typeof Areas>;
export const AreasChange = z.object({ remove: z.array(z.string().uuid()).max(AREAS_MAX), put: z.array(Area).max(AREAS_MAX) }).strict();
export type AreasChange = z.infer<typeof AreasChange>;
/** Those that point somewhere. */
export const aims = (s: Shape) => s === "cone" || s === "line" || s === "cube";
/** Those that may point up or down. */
export const tilts = (s: Shape) => s === "cone" || s === "line";
/** Without what its shape has no use for, or that's as if it weren't said. */
export function tidy<K extends Partial<Area> & Pick<AreaKind, "shape">>(a: K): K {
  const out = { ...a };
  if (a.shape !== "line") delete out.width;
  else out.width ??= 5;
  if (a.shape !== "cylinder" && a.shape !== "cube" && a.shape !== "patch") delete out.tall;
  if (a.shape !== "patch") delete out.points;
  if (!a.rough) delete out.rough;
  if (!tilts(a.shape) || !a.tilt) delete out.tilt;
  if (a.on || !a.height) delete out.height;
  if (!a.on) delete out.on;
  if (!a.on || !a.mid) delete out.mid;
  if (!a.gone?.length) delete out.gone;
  if (!a.fire?.length) {
    delete out.fire;
    delete out.lit;
  }
  return out;
}

interface Point {
  x: number;
  y: number;
}
/** Who carries one: their place, and how many squares across they are. */
export type Bearer = Point & { size: number; name?: string | undefined; height?: number | undefined; /** How high the ground is beneath them. */ ground?: number | undefined };
/** How tall a creature is taken to be, in feet: as it's wide. */
const tallOf = (t: Bearer) => Math.max(0.5, t.size) * FEET_A_SQUARE;
/** An area as it lies on the map, in its pixels. */
export interface Lying {
  /** Where its effect comes from: what a wall may cover someone from. */
  from: Point;
  circle?: number;
  corners?: Point[];
  /** Drawn by hand: its sides may go in and out. */
  drawn?: true;
  /** Feet over the ground where it starts. */
  up: number;
  /** Its squares that aren't there, by `cellKey`, and how big one is. */
  gone?: { cells: ReadonlySet<string>; cell: number; corner: Point };
}
export const cellKey = (c: Cell) => `${c[0]} ${c[1]}`;
/** Its top left corner, whence its squares are counted. */
export const cornerOf = (l: Pick<Lying, "from" | "circle" | "corners">): Point => (l.circle !== undefined ? { x: l.from.x - l.circle, y: l.from.y - l.circle } : { x: Math.min(...l.corners!.map((p) => p.x)), y: Math.min(...l.corners!.map((p) => p.y)) });
const cellAt = (l: Lying, p: Point, cell: number): Cell => {
  const c = l.gone?.corner ?? cornerOf(l);
  return [Math.floor((p.x - c.x) / cell + 1e-6), Math.floor((p.y - c.y) / cell + 1e-6)];
};
/** The square of it at a point (none: it isn't there). */
export function cellUnder(l: Lying, p: Point, cell: number): Cell | undefined {
  return covers(l, p) ? cellAt(l, p, cell) : undefined;
}
/** The middle of one of its squares. */
export const cellMiddle = (l: Lying, [i, j]: Cell, cell: number): Point => ((c) => ({ x: c.x + (i + 0.5) * cell, y: c.y + (j + 0.5) * cell }))(cornerOf(l));
/** All its squares that are there: those whose middle it covers, or more than a little of them. */
export function cellsOf(l: Lying, cell: number): Cell[] {
  const [xs, ys] = l.circle !== undefined ? [[l.from.x - l.circle, l.from.x + l.circle], [l.from.y - l.circle, l.from.y + l.circle]] : [l.corners!.map((p) => p.x), l.corners!.map((p) => p.y)];
  const [n, m] = [xs, ys].map((v) => Math.min(210, Math.ceil((Math.max(...v!) - Math.min(...v!)) / cell - 1e-6))) as [number, number];
  const c = cornerOf(l);
  const out: Cell[] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) if ([0.5, 0.15, 0.85].some((u) => [0.5, 0.15, 0.85].some((v) => covers(l, { x: c.x + (i + u) * cell, y: c.y + (j + v) * cell })))) out.push([i, j]);
  return out.slice(0, CELLS_MAX);
}
type Placed = Omit<Area, "id" | "color">;
const RAD = Math.PI / 180;
/** One that lies round its bearer's middle: as if it were set down there. */
function loose<A extends Placed>(a: A, bearer: Bearer | undefined): [A, Bearer | undefined] {
  return a.mid && bearer ? [{ ...a, x: bearer.x, y: bearer.y, height: bearer.height }, undefined] : [a, bearer];
}
export function lying(a: Placed, cell: number, bearer?: Bearer): Lying {
  const l = whole(a, cell, bearer);
  return a.gone?.length ? { ...l, gone: { cells: new Set(a.gone.map(cellKey)), cell, corner: cornerOf(l) } } : l;
}
function whole(a0: Placed, cell: number, bearer0?: Bearer): Lying {
  const [a, bearer] = loose(a0, bearer0);
  const px = (feet: number) => (feet / FEET_A_SQUARE) * cell;
  const turn = ((a.direction ?? 0) - 90) * RAD;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const half = bearer ? (bearer.size / 2) * cell : 0;
  const base = bearer ? (bearer.height ?? 0) : (a.height ?? 0);
  if (a.shape === "patch") {
    const o = bearer ?? a;
    return { from: { x: o.x, y: o.y }, corners: (a.points ?? []).map(([x, y]) => ({ x: o.x + x, y: o.y + y })), drawn: true, up: base };
  }
  if (!aims(a.shape)) return { from: bearer ? { x: bearer.x, y: bearer.y } : { x: a.x, y: a.y }, circle: px(a.size) + half, up: base };
  const tilt = tilts(a.shape) ? (a.tilt ?? 0) * RAD : 0;
  const [flat, steep] = [Math.cos(tilt), Math.sin(tilt)];
  // From a creature's side: the edge of the square it takes, that way; pointing down, from under it, and up, from over it.
  const out = (half / Math.max(Math.abs(c), Math.abs(s))) * flat;
  const at = bearer ? { x: bearer.x + c * out, y: bearer.y + s * out } : { x: a.x, y: a.y };
  const up = base + (bearer && steep > 0 ? tallOf(bearer) * steep : 0);
  /** So far along its direction, so far to its side. */
  const to = (along: number, side: number): Point => ({ x: at.x + c * along - s * side, y: at.y + s * along + c * side });
  const long = px(a.size);
  // As wide at any point as it is far from where it starts (PHB p. 204).
  if (a.shape === "cone") {
    if (!tilt) return { from: at, corners: [at, to(long, -long / 2), to(long, long / 2)], up };
    // Its round end, seen aslant: an oval.
    const end = Array.from({ length: 32 }, (_, i) => to(long * flat + (long / 2) * Math.abs(steep) * Math.cos((i * Math.PI) / 16), (long / 2) * Math.sin((i * Math.PI) / 16)));
    return { from: at, corners: around([at, ...end]), up };
  }
  const w = (a.shape === "line" ? px(a.width ?? 5) : long) / 2;
  const start = a.shape === "cube" && !bearer ? -long / 2 : -w * Math.abs(steep);
  const end = a.shape === "cube" ? start + long : long * flat + w * Math.abs(steep);
  return { from: at, corners: [to(start, -w), to(end, -w), to(end, w), to(start, w)], up };
}
/** The outermost of some points, going round. */
function around(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (all: Point[]) => {
    const out: Point[] = [];
    for (const q of all) {
      while (out.length > 1 && (out.at(-1)!.x - out.at(-2)!.x) * (q.y - out.at(-2)!.y) - (out.at(-1)!.y - out.at(-2)!.y) * (q.x - out.at(-2)!.x) <= 1e-9) out.pop();
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}
/** Whether it reaches, over a point of the map, anything between two heights. */
function solid(a: Placed, l: Lying, cell: number, bearer0?: Bearer): (p: Point, low: number, high: number) => boolean {
  const bearer = a.mid ? undefined : bearer0;
  const feet = (px: number) => (px / cell) * FEET_A_SQUARE;
  if (a.shape === "sphere") {
    const top = bearer ? l.up + tallOf(bearer) : l.up;
    const half = bearer ? (bearer.size / 2) * FEET_A_SQUARE : 0;
    return (p, low, high) => {
      const off = Math.max(0, low - top, l.up - high);
      return off < a.size && !(l.gone && !covers(l, p)) && feet(Math.hypot(p.x - l.from.x, p.y - l.from.y)) <= Math.sqrt(a.size ** 2 - off ** 2) + half + 1e-6;
    };
  }
  if (!tilts(a.shape)) {
    const tall = a.tall ?? (a.shape === "cube" ? a.size : a.shape === "patch" ? FEET_A_SQUARE : undefined);
    return (p, low, high) => (tall === undefined || (low < l.up + tall && high > l.up)) && covers(l, p);
  }
  const turn = ((a.direction ?? 0) - 90) * RAD;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const [flat, steep] = [Math.cos((a.tilt ?? 0) * RAD), Math.sin((a.tilt ?? 0) * RAD)];
  const w = (a.width ?? 5) / 2;
  return (p, low, high) => {
    if (l.gone && !covers(l, p)) return false;
    const [dx, dy] = [feet(p.x - l.from.x), feet(p.y - l.from.y)];
    const [ahead, side] = [dx * c + dy * s, dy * c - dx * s];
    for (let z = low - l.up; z < high - l.up; z += 1) {
      const along = ahead * flat + z * steep;
      const over = z * flat - ahead * steep;
      if (along < -1e-6 || along > a.size + 1e-6) continue;
      if (a.shape === "cone" ? Math.hypot(side, over) <= along / 2 + 1e-6 : Math.abs(side) <= w + 1e-6 && Math.abs(over) <= w + 1e-6) return true;
    }
    return false;
  };
}
/** How tall someone standing on the ground is taken to be, in feet: what's drawn as reached down there. */
const STANDING = 5;
/**
 * Where it reaches someone who stands on the ground: all of what's seen from above, part of it, or nowhere (all of it
 * stays up in the air, or down a pit).
 */
export function onGround(a: Placed, cell: number, bearer0?: Bearer): "all" | "none" | Pick<Lying, "circle" | "corners"> {
  const l = lying(a, cell, bearer0);
  const bearer = a.mid ? undefined : bearer0;
  if (!l.up && !(tilts(a.shape) && a.tilt)) return "all";
  const reaches = solid(a, l, cell, bearer);
  const at = (p: Point) => covers(l, p) && reaches(p, 0, STANDING);
  if (a.shape === "sphere") {
    const [low, high] = [l.up, l.up + (bearer ? tallOf(bearer) : 0)];
    const off = Math.max(0, -high, low - STANDING);
    if (off >= a.size) return "none";
    return off ? { circle: (Math.sqrt(a.size ** 2 - off ** 2) / FEET_A_SQUARE) * cell + (bearer ? (bearer.size / 2) * cell : 0) } : "all";
  }
  if (a.shape === "patch") return l.up < STANDING && l.up + (a.tall ?? FEET_A_SQUARE) > 0 ? "all" : "none";
  if (!tilts(a.shape)) return at(a.shape === "cube" && bearer ? middle(l.corners!) : l.circle !== undefined ? l.from : middle(l.corners!)) ? "all" : "none";
  // What a slab cuts from a solid with no hollows has none either: from any point in it, out to its edge each way.
  const [xs, ys] = [l.corners!.map((p) => p.x), l.corners!.map((p) => p.y)];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const N = 40;
  const hits: Point[] = [];
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const p = { x: x0 + ((i + 0.5) / N) * (x1 - x0), y: y0 + ((j + 0.5) / N) * (y1 - y0) };
      if (at(p)) hits.push(p);
    }
  if (!hits.length) return "none";
  const m = middle(hits);
  const far = Math.hypot(x1 - x0, y1 - y0);
  return {
    corners: around(
      Array.from({ length: 64 }, (_, i) => {
        const [c, s] = [Math.cos((i * Math.PI) / 32), Math.sin((i * Math.PI) / 32)];
        let [near, out] = [0, far];
        for (let n = 0; n < 12; n++) {
          const half = (near + out) / 2;
          if (at({ x: m.x + c * half, y: m.y + s * half })) near = half;
          else out = half;
        }
        return { x: m.x + c * near, y: m.y + s * near };
      }),
    ),
  };
}
const middle = (p: readonly Point[]): Point => ({ x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length });

/** Pointed at a place, or at whoever stands there: which way, and how far up or down. By fives, but for `exact`. */
export function aimed(a: Placed, cell: number, bearer: Bearer | undefined, to: Point & { height?: number | undefined }, exact = false): { direction: number; tilt: number } {
  const by = (v: number) => (exact ? Math.round(v) : Math.round(v / 5) * 5);
  const direction = (by(towards(bearer ?? a, to)) + 360) % 360;
  let tilt = 0;
  // Where it starts moves a little as it turns up or down.
  if (tilts(a.shape))
    for (let i = 0; i < 6; i++) {
      const l = lying({ ...a, direction, tilt }, cell, bearer);
      const far = Math.max(0, Math.hypot(to.x - (bearer ?? a).x, to.y - (bearer ?? a).y) - Math.hypot(l.from.x - (bearer ?? a).x, l.from.y - (bearer ?? a).y));
      const base = bearer ? (bearer.height ?? 0) : (a.height ?? 0);
      // Both on one level: level.
      if ((to.height ?? 0) === base) break;
      tilt = Math.atan2((to.height ?? 0) - l.up, (far / cell) * FEET_A_SQUARE) / RAD;
    }
  return { direction, tilt: Math.max(-90, Math.min(90, by(tilt))) };
}
export function covers(l: Lying, p: Point): boolean {
  return within(l, p) && !(l.gone && l.gone.cells.has(cellKey(cellAt(l, p, l.gone.cell))));
}
function within(l: Lying, p: Point): boolean {
  if (l.circle !== undefined) return Math.hypot(p.x - l.from.x, p.y - l.from.y) <= l.circle;
  const q = l.corners!;
  if (l.drawn) {
    let is = false;
    q.forEach((a, i) => {
      const b = q[(i + 1) % q.length]!;
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) is = !is;
    });
    return is;
  }
  // All its corners go round one way: inside is on the same side of each.
  return q.every((a, i) => {
    const b = q[(i + 1) % q.length]!;
    return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= -1e-6;
  });
}

/** `in`: it covers at least half of one of their squares (the DMG's rule for circles, p. 251, for every shape here). `edge`: less than that. `past`: it would, on the same level, but goes by over or under them. */
export interface Touched {
  id: string;
  how: "in" | "edge" | "past";
  /** `past`: over them, or under. */
  goes?: "above" | "below" | undefined;
  /** No straight line to them from where it starts: maybe behind cover. */
  covered: boolean;
  /** It goes with them. */
  own: boolean;
}
const FINE = 8;
export function touched(a: Omit<Area, "id" | "color">, tokens: readonly (Bearer & { id: string; /** It only floats there: nothing touches it. */ floats?: number | undefined })[], cell: number, inSight?: (from: Point) => (p: Point) => boolean): Touched[] {
  const bearer = a.on ? tokens.find((t) => t.id === a.on) : undefined;
  if (a.on && !bearer) return [];
  const l = lying(a, cell, bearer);
  const reaches = solid(a, l, cell, bearer);
  const far = a.size + (a.tall ?? 0) + (bearer && !a.mid ? tallOf(bearer) : 0);
  const goesBy = (p: Point, low: number, high: number): Pick<Touched, "goes"> => (reaches(p, high, Math.max(high, l.up + far)) ? { goes: "above" } : reaches(p, Math.min(low, l.up - far), low) ? { goes: "below" } : {});
  const sees = inSight?.(l.from);
  return tokens.flatMap((t): Touched[] => {
    if (t.floats !== undefined) return [];
    const n = Math.max(1, Math.round(t.size));
    const side = cell * Math.min(1, t.size);
    const low = t.height ?? 0;
    const high = low + tallOf(t);
    let most = 0;
    let flat = 0;
    /** One of the points it would reach them at, were they on its level. */
    let missed: Point | undefined;
    let open = false;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const [x, y] = [t.x + (i - (n - 1) / 2) * cell, t.y + (j - (n - 1) / 2) * cell];
        let some = 0;
        let level = 0;
        for (let u = 0; u < FINE; u++)
          for (let v = 0; v < FINE; v++) {
            const p = { x: x + ((u + 0.5) / FINE - 0.5) * side, y: y + ((v + 0.5) / FINE - 0.5) * side };
            const on = covers(l, p);
            if (on) level++;
            if (!reaches(p, low, high)) {
              if (on) missed ??= p;
              continue;
            }
            some++;
            open ||= !sees || sees(p);
          }
        most = Math.max(most, some / FINE ** 2);
        flat = Math.max(flat, level / FINE ** 2);
      }
    return most > 0 ? [{ id: t.id, how: most >= 0.5 ? "in" : "edge", covered: !open, own: t.id === a.on }] : flat >= 0.5 ? [{ id: t.id, how: "past", ...goesBy(missed!, low, high), covered: false, own: t.id === a.on }] : [];
  });
}

/** Where one's set down: a circle on a corner of the squares (DMG p. 251), a cube along them, a cone or line by halves of a square. */
export function placeFor(grid: Grid, kind: AreaKind, x: number, y: number): Point {
  if (grid.type !== "square") return { x, y };
  if (kind.shape === "cube") return snap(grid, Math.max(1, Math.round(kind.size / FEET_A_SQUARE)), x, y);
  if (!aims(kind.shape)) return snap(grid, 2, x, y);
  const by = grid.size / 2;
  return { x: grid.x + Math.round((x - grid.x) / by) * by, y: grid.y + Math.round((y - grid.y) / by) * by };
}

/** A spell with an area, as the content has it. */
export interface SpellArea {
  name: string;
  /** The content's id; whether it takes concentration. */
  id?: string;
  conc?: boolean;
  /** It does something to those in it as it's cast; how far from its caster, in feet. */
  strikes?: true;
  reach?: number;
  shape: Shape;
  size: number;
  width?: number;
  tall?: number;
  /** It makes the ground difficult, in its own words. */
  rough?: true;
  /** It starts at the caster. */
  self: boolean;
  /** E7: what it does to those in it, cast with its own slot; `more`: with a higher one. */
  rule?: Rule;
  more?: { dice: string; from: number };
}
const FORM = "sphere|cylinder|cone|cube|line|radius|square|emanation";
/** What the books call it, by what it covers on a map. */
const COVERS: Record<string, Shape> = { radius: "sphere", emanation: "sphere", square: "cube" };
/** Those whose size stands only in their words. Light and "no larger than" aren't areas of effect. */
const AROUND_YOU = [/around you to a distance of (\d+) feet/i, /each (?:other )?creature[^.]*? within (\d+) feet of you/i];
const IN_WORDS = [/(\d+)-foot[- ](radius)[- ](?:sphere )?centered on/i, /in(?:side)? a (\d+)-foot (cube) within range/i];
/** Read from "20-foot sphere", "Self (15-foot radius)" or what the spell says; nothing where that isn't clear. */
export function spellArea(s: { name: string; area?: string | undefined; range?: string | undefined; text?: readonly string[] | undefined }): SpellArea | undefined {
  const text = (s.text ?? []).join(" ");
  const self = /^self/i.test(s.range ?? "");
  let m = new RegExp(`^self \\((\\d+)-foot[- ](?:radius[- ])?(${FORM})\\)`, "i").exec(s.range ?? "") ?? new RegExp(`^(\\d+)-foot (${FORM})$`, "i").exec(s.area?.trim() ?? "");
  if (m && /radius/i.test(m[2]!) && new RegExp(`light in a ${m[1]}-foot[- ]radius`, "i").test(text)) m = null;
  let [size, form] = [Number(m?.[1]), m?.[2]?.toLowerCase()];
  if (!m) {
    const around = self ? AROUND_YOU.map((r) => r.exec(text)).find(Boolean) : undefined;
    const words = around ?? IN_WORDS.map((r) => r.exec(text)).find(Boolean);
    [size, form] = [Number(words?.[1]), around ? "sphere" : words?.[2]?.toLowerCase()];
  }
  // "10-foot-radius, 40-foot-high cylinder": the content may have kept its height.
  if (form === "cylinder") size = Number(/(\d+)-foot[- ]radius, \d+-foot[- ](?:high|tall)/i.exec(text)?.[1] ?? size);
  if (!form || !(size >= 5 && size <= AREA_FEET)) return undefined;
  const shape = COVERS[form] ?? (form as Shape);
  const width = shape === "line" ? Number(/(\d+) feet wide/.exec(text)?.[1] ?? 5) : undefined;
  // How high: as it's written; a square on the ground is no higher than that.
  const high = /(\d+)[- ]f(?:oo|ee)t[- ](?:high|tall)/i.exec(text)?.[1];
  const tall = shape === "cylinder" ? Number(high) : shape === "cube" && (form === "square" || new RegExp(`${size}-foot[- ]square`, "i").test(text)) ? 5 : NaN;
  return { name: s.name, shape, size, ...(tall >= 5 && tall <= AREA_FEET ? { tall } : {}), ...(/(?:\bis|\bare|becomes?|considered|into|as|considered to be) difficult terrain/i.test(text) ? { rough: true as const } : {}), ...(width !== undefined ? { width: Math.max(5, width) } : {}), self };
}
/** A monster's breath or presence, by its stat block's words: "in a 60-foot cone", "a 90-foot line that is 10 feet wide", "each creature within 20 feet of it". */
export function areaInText(name: string, text: string): SpellArea | undefined {
  const t = text.replace(/\bft\.?(?=\W)/g, "feet").replace(/\s+/g, " ");
  const shaped = /(\d+)[- ](?:foot|feet)[- ](?:long )?(cone|line|cube)\b/i.exec(t) ?? ((m) => m && ([m[0], m[2], m[1]] as const))(/\b(line)\b[^.]{0,40}?(\d+) feet long/i.exec(t));
  const ball = /(\d+)[- ](?:foot|feet)[- ]radius/i.exec(t) ?? /(\d+)[- ](?:foot|feet)[- ](?:sphere|cylinder)/i.exec(t);
  const round = /\beach (?:\w+ ){0,2}creature\b[^.]*? within (\d+) feet of (?!a point|the target|that (?!point))/i.exec(t);
  const reach = Number(/\bpoint\b[^.]*? within (\d+) feet|within (\d+) feet[^.]*? point\b/i.exec(t)?.slice(1).find(Boolean)) || undefined;
  const far = /centered on a point|point (?:it|the \w+) (?:can see|chooses)|centered on (?:that|a) |feet of that point/i.test(t);
  const size = Number(shaped?.[1] ?? ball?.[1] ?? round?.[1]);
  if (!(size >= 5 && size <= AREA_FEET)) return undefined;
  const shape: Shape = shaped ? (shaped[2]!.toLowerCase() as Shape) : ball && /cylinder/i.test(t) ? "cylinder" : "sphere";
  const width = shape === "line" ? Math.max(5, Number(/(\d+) feet wide/i.exec(t)?.[1] ?? 5)) : undefined;
  return { name, shape, size, ...(width ? { width } : {}), strikes: true, ...(reach && far ? { reach } : {}), self: !(far || (ball && reach)) };
}
/** "20-foot sphere", "100 × 5-foot line". */
export const wordsOf = (a: Pick<AreaKind, "shape" | "size" | "width">) => a.shape === "patch" ? "drawn" : `${a.size}${a.shape === "line" ? ` × ${a.width ?? 5}` : ""} ft ${a.shape}`;

/** An area (and who carries it) as it lies to the ground beneath it: what's drawn there, and how far over it, goes by that. */
export function toGround<A extends Pick<Area, "height">, B extends Bearer>(a: A, who: B | undefined, ground: number): [A, B | undefined] {
  if (!ground) return [a, who];
  return [{ ...a, height: (a.height ?? 0) - ground }, who && { ...who, height: (who.height ?? 0) - ground }];
}

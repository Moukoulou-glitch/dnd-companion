/**
 * Areas of effect on a map: their shapes, and whom they touch. It measures and says; whom to hurt is the DM's to
 * decide. Drawn as they look from above; whom they touch goes by height too.
 */
import { z } from "zod";
import { FEET_A_SQUARE, towards } from "./lights";
import { Height, MAP_SIDE, snap, type Grid } from "./table";

export const AREAS_MAX = 60;
export const AREA_FEET = 500;
const At = z.number().min(-MAP_SIDE).max(2 * MAP_SIDE);
export const Shape = z.enum(["sphere", "cylinder", "cone", "cube", "line"]);
export type Shape = z.infer<typeof Shape>;
/** What an area is, wherever it goes. `size`, in feet: a sphere's or cylinder's radius, a cone's or line's length, a cube's side. */
export const AreaKind = z.object({ shape: Shape, size: z.number().int().min(5).max(AREA_FEET), /** A line's. */ width: z.number().int().min(5).max(AREA_FEET).optional(), /** How high a cylinder or a cube reaches from where it starts (a cube, none: its side; a cylinder, none: any height). */ tall: z.number().int().min(5).max(AREA_FEET).optional(), color: z.string().regex(/^#[0-9a-f]{6}$/), label: z.string().max(60).optional() }).strict();
export type AreaKind = z.infer<typeof AreaKind>;
/** `x`, `y`: where it starts (a cube's middle). `direction`: as a light's: 0 is up the map, then clockwise. */
export const Area = AreaKind.extend({ id: z.string().uuid(), x: At, y: At, direction: z.number().min(0).max(360).optional(), /** Feet over the ground where it starts; one that goes with a token starts at that one's. */ height: Height.optional(), /** A cone's or line's, in degrees: how far up it points, or down (less than 0). */ tilt: z.number().int().min(-90).max(90).optional(), /** The token it goes with: it starts at its side. */ on: z.string().max(100).optional(), /** Players see it. */ shown: z.boolean().optional() }).strict();
export type Area = z.infer<typeof Area>;
export const SeenArea = Area.omit({ shown: true });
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
  if (a.shape !== "cylinder" && a.shape !== "cube") delete out.tall;
  if (!tilts(a.shape) || !a.tilt) delete out.tilt;
  if (a.on || !a.height) delete out.height;
  if (!a.on) delete out.on;
  return out;
}

interface Point {
  x: number;
  y: number;
}
/** Who carries one: their place, and how many squares across they are. */
export type Bearer = Point & { size: number; height?: number | undefined };
/** How tall a creature is taken to be, in feet: as it's wide. */
const tallOf = (t: Bearer) => Math.max(0.5, t.size) * FEET_A_SQUARE;
/** An area as it lies on the map, in its pixels. */
export interface Lying {
  /** Where its effect comes from: what a wall may cover someone from. */
  from: Point;
  circle?: number;
  corners?: Point[];
  /** Feet over the ground where it starts. */
  up: number;
}
type Placed = Omit<Area, "id" | "color">;
const RAD = Math.PI / 180;
export function lying(a: Placed, cell: number, bearer?: Bearer): Lying {
  const px = (feet: number) => (feet / FEET_A_SQUARE) * cell;
  const turn = ((a.direction ?? 0) - 90) * RAD;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const half = bearer ? (bearer.size / 2) * cell : 0;
  const base = bearer ? (bearer.height ?? 0) : (a.height ?? 0);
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
function solid(a: Placed, l: Lying, cell: number, bearer?: Bearer): (p: Point, low: number, high: number) => boolean {
  const feet = (px: number) => (px / cell) * FEET_A_SQUARE;
  if (a.shape === "sphere") {
    const top = bearer ? l.up + tallOf(bearer) : l.up;
    const half = bearer ? (bearer.size / 2) * FEET_A_SQUARE : 0;
    return (p, low, high) => {
      const off = Math.max(0, low - top, l.up - high);
      return off < a.size && feet(Math.hypot(p.x - l.from.x, p.y - l.from.y)) <= Math.sqrt(a.size ** 2 - off ** 2) + half + 1e-6;
    };
  }
  if (!tilts(a.shape)) {
    const tall = a.tall ?? (a.shape === "cube" ? a.size : undefined);
    return (p, low, high) => (tall === undefined || (low < l.up + tall && high > l.up)) && covers(l, p);
  }
  const turn = ((a.direction ?? 0) - 90) * RAD;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const [flat, steep] = [Math.cos((a.tilt ?? 0) * RAD), Math.sin((a.tilt ?? 0) * RAD)];
  const w = (a.width ?? 5) / 2;
  return (p, low, high) => {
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
  if (l.circle !== undefined) return Math.hypot(p.x - l.from.x, p.y - l.from.y) <= l.circle;
  const q = l.corners!;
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
  /** No straight line to them from where it starts: maybe behind cover. */
  covered: boolean;
  /** It goes with them. */
  own: boolean;
}
const FINE = 8;
export function touched(a: Omit<Area, "id" | "color">, tokens: readonly (Bearer & { id: string })[], cell: number, inSight?: (from: Point) => (p: Point) => boolean): Touched[] {
  const bearer = a.on ? tokens.find((t) => t.id === a.on) : undefined;
  if (a.on && !bearer) return [];
  const l = lying(a, cell, bearer);
  const reaches = solid(a, l, cell, bearer);
  const sees = inSight?.(l.from);
  return tokens.flatMap((t): Touched[] => {
    const n = Math.max(1, Math.round(t.size));
    const side = cell * Math.min(1, t.size);
    const low = t.height ?? 0;
    const high = low + tallOf(t);
    let most = 0;
    let flat = 0;
    let open = false;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const [x, y] = [t.x + (i - (n - 1) / 2) * cell, t.y + (j - (n - 1) / 2) * cell];
        let some = 0;
        let level = 0;
        for (let u = 0; u < FINE; u++)
          for (let v = 0; v < FINE; v++) {
            const p = { x: x + ((u + 0.5) / FINE - 0.5) * side, y: y + ((v + 0.5) / FINE - 0.5) * side };
            if (covers(l, p)) level++;
            if (!reaches(p, low, high)) continue;
            some++;
            open ||= !sees || sees(p);
          }
        most = Math.max(most, some / FINE ** 2);
        flat = Math.max(flat, level / FINE ** 2);
      }
    return most > 0 ? [{ id: t.id, how: most >= 0.5 ? "in" : "edge", covered: !open, own: t.id === a.on }] : flat >= 0.5 ? [{ id: t.id, how: "past", covered: false, own: t.id === a.on }] : [];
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
  shape: Shape;
  size: number;
  width?: number;
  tall?: number;
  /** It starts at the caster. */
  self: boolean;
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
  return { name: s.name, shape, size, ...(tall >= 5 && tall <= AREA_FEET ? { tall } : {}), ...(width !== undefined ? { width: Math.max(5, width) } : {}), self };
}
/** "20-foot sphere", "100 × 5-foot line". */
export const wordsOf = (a: Pick<AreaKind, "shape" | "size" | "width">) => `${a.size}${a.shape === "line" ? ` × ${a.width ?? 5}` : ""} ft ${a.shape}`;

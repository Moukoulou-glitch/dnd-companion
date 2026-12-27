/**
 * Areas of effect on a map: their shapes, and whom they touch. It measures and says; whom to hurt is the DM's to
 * decide. Flat for now: a cylinder and a sphere are the same circle.
 */
import { z } from "zod";
import { FEET_A_SQUARE } from "./lights";
import { MAP_SIDE, snap, type Grid } from "./table";

export const AREAS_MAX = 60;
export const AREA_FEET = 500;
const At = z.number().min(-MAP_SIDE).max(2 * MAP_SIDE);
export const Shape = z.enum(["sphere", "cylinder", "cone", "cube", "line"]);
export type Shape = z.infer<typeof Shape>;
/** What an area is, wherever it goes. `size`, in feet: a sphere's or cylinder's radius, a cone's or line's length, a cube's side. */
export const AreaKind = z.object({ shape: Shape, size: z.number().int().min(5).max(AREA_FEET), /** A line's. */ width: z.number().int().min(5).max(AREA_FEET).optional(), color: z.string().regex(/^#[0-9a-f]{6}$/), label: z.string().max(60).optional() }).strict();
export type AreaKind = z.infer<typeof AreaKind>;
/** `x`, `y`: where it starts (a cube's middle). `direction`: as a light's: 0 is up the map, then clockwise. */
export const Area = AreaKind.extend({ id: z.string().uuid(), x: At, y: At, direction: z.number().min(0).max(360).optional(), /** The token it goes with: it starts at its side. */ on: z.string().max(100).optional(), /** Players see it. */ shown: z.boolean().optional() }).strict();
export type Area = z.infer<typeof Area>;
export const SeenArea = Area.omit({ shown: true });
export type SeenArea = z.infer<typeof SeenArea>;
export const Areas = z.object({ edition: z.number().int(), areas: z.array(Area) });
export type Areas = z.infer<typeof Areas>;
export const AreasChange = z.object({ remove: z.array(z.string().uuid()).max(AREAS_MAX), put: z.array(Area).max(AREAS_MAX) }).strict();
export type AreasChange = z.infer<typeof AreasChange>;
/** Those that point somewhere. */
export const aims = (s: Shape) => s === "cone" || s === "line" || s === "cube";

interface Point {
  x: number;
  y: number;
}
/** Who carries one: their place, and how many squares across they are. */
export type Bearer = Point & { size: number };
/** An area as it lies on the map, in its pixels. */
export interface Lying {
  /** Where its effect comes from: what a wall may cover someone from. */
  from: Point;
  circle?: number;
  corners?: Point[];
}
export function lying(a: Omit<Area, "id" | "color">, cell: number, bearer?: Bearer): Lying {
  const px = (feet: number) => (feet / FEET_A_SQUARE) * cell;
  const turn = (((a.direction ?? 0) - 90) * Math.PI) / 180;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const half = bearer ? (bearer.size / 2) * cell : 0;
  if (!aims(a.shape)) return { from: bearer ? { x: bearer.x, y: bearer.y } : { x: a.x, y: a.y }, circle: px(a.size) + half };
  // From a creature's side: the edge of the square it takes, that way.
  const out = half / Math.max(Math.abs(c), Math.abs(s));
  const at = bearer ? { x: bearer.x + c * out, y: bearer.y + s * out } : { x: a.x, y: a.y };
  /** So far along its direction, so far to its side. */
  const to = (along: number, side: number): Point => ({ x: at.x + c * along - s * side, y: at.y + s * along + c * side });
  const long = px(a.size);
  // As wide at any point as it is far from where it starts (PHB p. 204).
  if (a.shape === "cone") return { from: at, corners: [at, to(long, -long / 2), to(long, long / 2)] };
  const w = (a.shape === "line" ? px(a.width ?? 5) : long) / 2;
  const start = a.shape === "cube" && !bearer ? -long / 2 : 0;
  return { from: at, corners: [to(start, -w), to(start + long, -w), to(start + long, w), to(start, w)] };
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

/** `in`: it covers at least half of one of their squares (the DMG's rule for circles, p. 251, for every shape here). `edge`: less than that. */
export interface Touched {
  id: string;
  how: "in" | "edge";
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
  const sees = inSight?.(l.from);
  return tokens.flatMap((t): Touched[] => {
    const n = Math.max(1, Math.round(t.size));
    const side = cell * Math.min(1, t.size);
    let most = 0;
    let open = false;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const [x, y] = [t.x + (i - (n - 1) / 2) * cell, t.y + (j - (n - 1) / 2) * cell];
        let some = 0;
        for (let u = 0; u < FINE; u++)
          for (let v = 0; v < FINE; v++) {
            const p = { x: x + ((u + 0.5) / FINE - 0.5) * side, y: y + ((v + 0.5) / FINE - 0.5) * side };
            if (!covers(l, p)) continue;
            some++;
            open ||= !sees || sees(p);
          }
        most = Math.max(most, some / FINE ** 2);
      }
    return most > 0 ? [{ id: t.id, how: most >= 0.5 ? "in" : "edge", covered: !open, own: t.id === a.on }] : [];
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
  return { name: s.name, shape, size, ...(width !== undefined ? { width: Math.max(5, width) } : {}), self };
}
/** "20-foot sphere", "100 × 5-foot line". */
export const wordsOf = (a: Pick<AreaKind, "shape" | "size" | "width">) => `${a.size}${a.shape === "line" ? ` × ${a.width ?? 5}` : ""} ft ${a.shape}`;

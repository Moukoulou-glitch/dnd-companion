/**
 * Maps with their walls: the Universal VTT format (.dd2vtt, .uvtt, .df2vtt), as Dungeon Alchemist and Dungeondraft
 * write it. One JSON file: the picture, and lines, openings and lights measured in squares.
 */
import { z } from "zod";
import { FEET_A_SQUARE, LIGHTS_MAX, type Light } from "./lights";
import { NO_GRID, type Grid } from "./table";
import { WALLS_MAX, chains, closed, simplify, type Corner, type Wall } from "./walls";

const Num = z.number().finite();
const At = z.object({ x: Num, y: Num });
const Line = z.array(At).max(20_000);
export const Uvtt = z.object({
  format: z.union([Num, z.string()]).optional(),
  resolution: z.object({ map_origin: At.default({ x: 0, y: 0 }), map_size: z.object({ x: Num.positive(), y: Num.positive() }) }),
  line_of_sight: z.array(Line).max(20_000).default([]),
  objects_line_of_sight: z.array(Line).max(20_000).default([]),
  /** `closed`: a door. One that isn't shut is what the eye passes: a window, a fence, a hedge. */
  portals: z.array(z.object({ bounds: z.tuple([At, At]), closed: z.boolean().default(true) })).max(5000).default([]),
  lights: z.array(z.object({ position: At, range: Num, color: z.string().default("ffffffff") })).max(5000).default([]),
  image: z.string().min(1),
});
export type Uvtt = z.infer<typeof Uvtt>;
export const UVTT_FILE = /\.(dd2vtt|uvtt|df2vtt)$/i;

/** Ends as near as this, in squares, are one corner: a slit between a wall and its door would let the eye through. */
const NEAR = 0.06;
const far = (a: Corner, b: Corner) => Math.hypot(a[0] - b[0], a[1] - b[1]);
interface Piece {
  kind: Wall["kind"];
  points: Corner[];
}

/** Walls joined where they meet two by two, so that a room is one wall, not forty pieces. */
function joined(pieces: Corner[][]): Corner[][] {
  const key = (c: Corner) => `${c[0]} ${c[1]}`;
  const at = new Map<string, number[]>();
  pieces.forEach((p, i) => [p[0]!, p.at(-1)!].forEach((c) => at.set(key(c), [...(at.get(key(c)) ?? []), i])));
  const used = new Set<number>();
  /** On from the end of a chain, while exactly one other piece begins or ends there. */
  const on = (chain: Corner[]) => {
    for (;;) {
      const here = at.get(key(chain.at(-1)!))!;
      const next = here.length === 2 ? here.find((i) => !used.has(i)) : undefined;
      if (next === undefined) return chain;
      used.add(next);
      const p = pieces[next]!;
      chain.push(...(key(p[0]!) === key(chain.at(-1)!) ? p : [...p].reverse()).slice(1));
    }
  };
  return pieces.flatMap((p, i) => {
    if (used.has(i)) return [];
    used.add(i);
    return [on(on([...p]).reverse())];
  });
}

/** What a map brings with it, in the pixels of the picture as it's kept here (`width` across). */
export function fromUvtt(u: Uvtt, width: number, id: () => string): { grid: Grid; walls: Wall[]; lights: Light[]; left: number } {
  const { map_origin: o, map_size } = u.resolution;
  const cell = width / map_size.x;
  const near = NEAR;
  // Each end takes the place of the first one found beside it.
  const corners: Corner[] = [];
  const corner = (p: { x: number; y: number }): Corner => {
    const c: Corner = [p.x - o.x, p.y - o.y];
    const had = corners.find((k) => far(k, c) < near);
    if (!had) corners.push(c);
    return had ?? c;
  };
  const chain = (l: { x: number; y: number }[]) => l.map(corner).filter((c, i, all) => c !== all[i - 1]);
  const solid = [...u.line_of_sight, ...u.objects_line_of_sight].map(chain).filter((p) => p.length > 1);
  const openings = u.portals.map((p): Piece => ({ kind: p.closed ? "door" : "window", points: chain(p.bounds) })).filter((p) => p.points.length > 1);
  // An end that stops just short of the middle of another wall: on to it, and a hair past.
  const sides = [...solid, ...openings.map((p) => p.points)].flatMap((p) => p.slice(1).map((b, i) => [p[i]!, b] as const));
  const reached = (end: Corner, from: Corner): Corner => {
    for (const [a, b] of sides) {
      const long = far(a, b);
      if (a === end || b === end || !long) continue;
      const t = ((end[0] - a[0]) * (b[0] - a[0]) + (end[1] - a[1]) * (b[1] - a[1])) / long ** 2;
      const on: Corner = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const gap = far(on, end);
      if (t <= 0 || t >= 1 || gap >= near || gap < 1e-6) continue;
      const back = far(from, end) || 1;
      return [on[0] + ((end[0] - from[0]) / back) * 0.005, on[1] + ((end[1] - from[1]) / back) * 0.005];
    }
    return end;
  };
  const meeting = (p: Corner[]) => p.map((c, i) => (i === 0 ? reached(c, p[1]!) : i === p.length - 1 ? reached(c, p[i - 1]!) : c));
  const px = (p: Corner[]) => p.map(([x, y]): Corner => [Math.round(x * cell * 100) / 100, Math.round(y * cell * 100) / 100]);
  const made: Wall[] = [
    ...joined(solid).flatMap((p) => chains(px(simplify(closed({ id: "", kind: "wall", points: p }) ? p : meeting(p), 0.01))).map((points): Wall => ({ id: id(), kind: "wall", points }))),
    ...openings.map((p): Wall => ({ id: id(), kind: p.kind, points: px(meeting(p.points)) })),
  ];
  // Doors first, should there be too many: they're what one would miss.
  const walls = made.length > WALLS_MAX ? [...made].sort((a, b) => Number(b.kind === "door") - Number(a.kind === "door")).slice(0, WALLS_MAX) : made;
  /** The rules' own steps: fives, a half of it bright. Counted here from the middle of its square. */
  const five = (n: number) => Math.max(5, Math.round(n / 5) * 5);
  const lights = u.lights
    .filter((l) => l.range > 0)
    .slice(0, LIGHTS_MAX)
    .map((l): Light => {
      const all = Math.min(300, five((l.range - 0.5) * FEET_A_SQUARE));
      const bright = five(all / 2);
      const hex = /([0-9a-f]{6})$/i.exec(l.color)?.[1]?.toLowerCase() ?? "ffffff";
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
      const fire = r > g && g > b && r - b > 80;
      // A flame's colour comes without any blue, and would turn stone olive: a third of the way to white, as a torch is here.
      const color = fire ? [r, g, b].map((v) => Math.round(v + (255 - v) * 0.35).toString(16).padStart(2, "0")).join("") : hex;
      return { id: id(), x: (l.position.x - o.x) * cell, y: (l.position.y - o.y) * cell, bright, dim: Math.max(0, all - bright), color: `#${color}`, effect: fire ? "flame" : "steady" };
    });
  const whole = (n: number) => (((-n % 1) + 1) % 1) * cell;
  return { grid: { ...NO_GRID, type: "square", size: Math.round(cell * 1000) / 1000, x: whole(o.x), y: whole(o.y) }, walls, lights, left: made.length - walls.length + Math.max(0, u.lights.length - LIGHTS_MAX) };
}

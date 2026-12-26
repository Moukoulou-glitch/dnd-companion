import { describe, expect, it } from "vitest";
import { Uvtt, fromUvtt } from "../../vtt/src/shared/uvtt.js";
import { WALLS_MAX, blocks, type Wall } from "../../vtt/src/shared/walls.js";
import { LightsChange } from "../../vtt/src/shared/lights.js";
import { WallsChange } from "../../vtt/src/shared/walls.js";
import { Grid } from "../../vtt/src/shared/table.js";
import { sight, splitWalls } from "../../vtt/src/shared/vision.js";

const p = (x: number, y: number) => ({ x, y });
/** A room of 4 by 4 squares at 2,2, in pieces a hair apart as Dungeon Alchemist writes them; a door in its south side, a window in its east. */
const ROOM = {
  format: 0.2,
  resolution: { map_origin: p(0, 0), map_size: p(10, 10), pixels_per_grid: 150 },
  line_of_sight: [[p(2, 2), p(4, 2)], [p(4.01, 2), p(6, 2.01)], [p(6, 2), p(6.01, 3)], [p(6, 4), p(6, 6)], [p(6, 6), p(5, 6)], [p(4, 6.01), p(2, 6)], [p(2.01, 6), p(2, 2.01)], [p(4, 2.03), p(4, 3)]],
  portals: [{ position: p(4.5, 6), bounds: [p(4.01, 6), p(5.01, 6)], rotation: 0, closed: true, freestanding: false }, { position: p(6, 3.5), bounds: [p(6.01, 3.01), p(6.01, 4)], rotation: 0, closed: false, freestanding: false }],
  lights: [{ position: p(3, 3), range: 4, intensity: 3, color: "ffFF9800", shadows: true }, { position: p(5, 5), range: 10, intensity: 1, color: "ff80C0FF", shadows: true }],
  environment: { baked_lighting: true, ambient_light: "ffffffff" },
  image: "AAAA",
};
const read = (more: object = {}, width = 1000) => {
  let n = 0;
  return fromUvtt(Uvtt.parse({ ...ROOM, ...more }), width, () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`);
};
/** Whether the eye reaches a point from another, past these walls. */
const area = (poly: { x: number; y: number }[]) => Math.abs(poly.reduce((n, a, i) => { const b = poly[(i + 1) % poly.length]!; return n + a.x * b.y - b.x * a.y; }, 0) / 2);
const seenFrom = (walls: Wall[], x: number, y: number) => area(sight({ x, y }, splitWalls(blocks(walls)), 5000));

describe("6a: a map with its walls, from Dungeon Alchemist and the like", () => {
  it("brings the grid, walls joined, doors, windows and lights, all as they're kept here", () => {
    const r = read();
    expect(r.grid).toMatchObject({ type: "square", size: 100, x: 0, y: 0 });
    expect(Grid.safeParse(r.grid).success && WallsChange.safeParse({ remove: [], put: r.walls }).success && LightsChange.safeParse({ remove: [], put: r.lights }).success).toBe(true);
    expect(r.walls.map((w) => w.kind).sort()).toEqual(["door", "wall", "wall", "wall", "wall", "window"]);
    expect(r.walls.find((w) => w.kind === "door")!.open).toBeUndefined();
    expect(r.lights).toMatchObject([{ x: 300, y: 300, bright: 10, dim: 10, color: "#ffbc59", effect: "flame" }, { bright: 25, dim: 25, color: "#80c0ff", effect: "steady" }]);
    expect(r.left).toBe(0);
  });
  it("no slit lets the eye out of a shut room; its door open, and its window, do", () => {
    const { walls } = read();
    const shut = walls.filter((w) => w.kind !== "window").concat(walls.filter((w) => w.kind === "window").map((w) => ({ ...w, kind: "wall" as const })));
    // 4 by 4 squares, less what the stub of a wall hides.
    for (const [x, y] of [[300, 500], [250, 250], [555, 444], [411, 590]] as const) expect(seenFrom(shut, x, y)).toBeLessThan(161_500);
    const window = seenFrom(walls, 300, 500);
    expect(window).toBeGreaterThan(200_000);
    expect(seenFrom(walls.map((w) => (w.kind === "door" ? { ...w, open: true } : w)), 300, 500)).toBeGreaterThan(window + 50_000);
  });
  it("a picture brought down in size, or a map that doesn't begin at 0: all of it goes along", () => {
    const small = read({}, 500);
    expect([small.grid.size, small.lights[0]!.x, small.lights[0]!.bright]).toEqual([50, 150, 10]);
    const moved = read({ resolution: { map_origin: p(1.25, -2), map_size: p(10, 10), pixels_per_grid: 150 } });
    expect([moved.grid.x, moved.grid.y, moved.lights[0]!.x, moved.lights[0]!.y]).toEqual([75, 0, 175, 500]);
  });
  it("too many walls: doors are kept first, and it's said how many didn't fit", () => {
    const many = Array.from({ length: WALLS_MAX + 50 }, (_, i) => [p((i % 60) / 6, Math.floor(i / 60) / 6), p((i % 60) / 6 + 0.08, Math.floor(i / 60) / 6)]);
    const r = read({ line_of_sight: many });
    expect([r.walls.length, r.walls.filter((w) => w.kind === "door").length, r.left]).toEqual([WALLS_MAX, 1, 52]);
  });
  it("another file isn't taken for one", () => {
    for (const bad of [{}, [], { image: "AAAA" }, { ...ROOM, resolution: { map_size: p(0, 5) } }, { ...ROOM, line_of_sight: "x" }]) expect(Uvtt.safeParse(bad).success).toBe(false);
  });
});

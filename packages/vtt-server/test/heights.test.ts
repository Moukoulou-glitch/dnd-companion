import { describe, expect, it } from "vitest";
import { Eyes } from "../../vtt/src/shared/eyes.js";
import { Look, glowing, sensesOf, type Viewer } from "../../vtt/src/shared/look.js";
import { inside, seenOf, tokenInSight } from "../../vtt/src/shared/blocks.js";
import { along, feetToPx, isProne, lampHeld, lampSet, statureOf } from "../../vtt/src/shared/tall.js";
import { cut, opening, type Wall } from "../../vtt/src/shared/walls.js";
import { clears, type Point, type Wall as Side } from "../../vtt/src/shared/vision.js";

let seed = 5;
const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SIZE = { width: 2000, height: 2000 };
const wall = (points: [number, number][], top?: number, i = 1): Wall => ({ id: uid(i), kind: "wall", points, ...(top === undefined ? {} : { top }) });
const CELL = 100;
const px = (feet: number) => feetToPx(feet, CELL);

describe("E9: over a low wall", () => {
  it("agrees with every line of sight: the ground, and what stands or flies over it, among walls of any height", () => {
    let [ground, bodies, hidden] = [0, 0, 0];
    for (let round = 0; round < 40; round++) {
      const walls = Array.from({ length: 5 + rnd(40) }, (_, i) => {
        const [x, y] = [rnd(2000), rnd(2000)];
        return wall([[x, y], [x + rnd(600) - 300, y + rnd(600) - 300]], rnd(3) ? 1 + rnd(20) : undefined, i);
      });
      const eyes = new Eyes().at("s", round, SIZE, () => walls, CELL);
      const eye = { x: 200 + rnd(1600) + 0.37, y: 200 + rnd(1600) + 0.71 };
      const high = px(2 + rnd(30)) + 0.13;
      const { area, shades } = eyes.view(eye, high);
      const open = eyes.from(eye);
      const sides: Side[] = walls.map((w) => ({ ax: w.points[0]![0], ay: w.points[0]![1], bx: w.points[1]![0], by: w.points[1]![1], top: w.top === undefined ? 1e9 : px(w.top) }));
      for (let i = 0; i < 300; i++) {
        const p: Point = { x: rnd(2000) + 0.13, y: rnd(2000) + 0.29 };
        // The plain answer, and the same a little to each side: near an edge either will do.
        const plain = (z: number) => {
          const all = [[0, 0], [7, 0], [-7, 0], [0, 7], [0, -7]].map(([dx, dy]) => clears(sides, eye, high, { x: p.x + dx!, y: p.y + dy! }, z));
          return all.every((a) => a === all[0]) ? all[0] : undefined;
        };
        const want = plain(0);
        if (want !== undefined) {
          ground++;
          if (!want) hidden++;
          expect(inside(area, p) && !shades.some((s) => inside(s, p)), JSON.stringify({ round, eye, p, high })).toBe(want);
        }
        const z = px(rnd(40)) + 0.7;
        const up = plain(z);
        if (up !== undefined) {
          bodies++;
          expect(inside(open, p) && eyes.clear(eye, high, p, z), JSON.stringify({ round, eye, p, high, z })).toBe(up);
        }
      }
    }
    expect(ground).toBeGreaterThan(5000);
    expect(bodies).toBeGreaterThan(5000);
    expect(hidden).toBeGreaterThan(1000);
  });
  const viewer = (x: number, y: number, more: { height?: number; prone?: boolean; size?: number } = {}, senses: Record<string, number> = {}): Viewer => ({ x, y, ...statureOf({ size: 1, ...more }, CELL), ...sensesOf(senses, CELL, 1) });
  const body = (x: number, y: number, more: { height?: number; prone?: boolean; size?: number } = {}) => ({ x, y, size: 1, ...more });
  const fence = wall([[1000, 0], [1000, 2000]], 4);
  const at = (walls: Wall[]) => new Eyes().at("s", 1, SIZE, () => walls, CELL);
  it("a fence hides the ground right behind it, not who stands there; prone, or flat on one's own belly, it does", () => {
    const eyes = at([fence]);
    const look = new Look(eyes, [viewer(800, 1000)], [], "day");
    // Eyes at 5½ feet, two squares from it: 4 feet hide some seven squares from the eye.
    expect([look.sees({ x: 900, y: 1000 }), look.sees({ x: 1100, y: 1000 }), look.sees({ x: 1700, y: 1000 })]).toEqual([true, false, true]);
    expect(tokenInSight(look.sees, CELL, body(1150, 1000))).toBe(true);
    expect(tokenInSight(look.sees, CELL, body(1150, 1000, { prone: true }))).toBe(false);
    expect(tokenInSight(look.sees, CELL, body(1150, 1000, { size: 0.5 }))).toBe(false);
    const flat = new Look(eyes, [viewer(800, 1000, { prone: true })], [], "day");
    expect([flat.sees({ x: 1700, y: 1000 }), tokenInSight(flat.sees, CELL, body(1250, 1000)), tokenInSight(flat.sees, CELL, body(1700, 1000))]).toEqual([false, false, false]);
    // From the air, all but a strip.
    const up = new Look(eyes, [viewer(800, 1000, { height: 40 })], [], "day");
    expect([up.sees({ x: 1015, y: 1000 }), up.sees({ x: 1060, y: 1000 })]).toEqual([false, true]);
  });
  it("one that flies is seen over a high wall, its ground not; a full wall hides it at any height", () => {
    const high = new Look(at([wall([[1000, 0], [1000, 2000]], 15)]), [viewer(500, 1000)], [], "day");
    expect([high.sees({ x: 1400, y: 1000 }), tokenInSight(high.sees, CELL, body(1400, 1000)), tokenInSight(high.sees, CELL, body(1400, 1000, { height: 60 }))]).toEqual([false, false, true]);
    const full = new Look(at([wall([[1000, 0], [1000, 2000]])]), [viewer(500, 1000, { height: 90 })], [], "day");
    expect(tokenInSight(full.sees, CELL, body(1400, 1000, { height: 90 }))).toBe(false);
  });
  it("light does the same: a torch behind a fence, and one in the air, whose reach goes slanting", () => {
    const eyes = at([fence]);
    const torch = { bright: 20, dim: 20, color: "#ffb469", effect: "flame" as const };
    const seer = [viewer(1500, 1000, { height: 20 })];
    const low = new Look(eyes, seer, [glowing(torch, { x: 900, y: 1000 }, CELL, lampHeld({ size: 1 }, CELL), 1)], "dark");
    // Held at the fence's own height: the ground behind it stays dark.
    expect([low.sees({ x: 860, y: 1000 }), low.sees({ x: 1200, y: 1000 }), tokenInSight(low.sees, CELL, body(1200, 1000))]).toEqual([true, false, true]);
    const above = new Look(eyes, seer, [glowing(torch, { x: 900, y: 1000 }, CELL, lampHeld({ size: 1, height: 30 }, CELL), 1)], "dark");
    // 40 feet and a half, from 30 up: some 28 along the ground.
    expect([above.sees({ x: 1200, y: 1000 }), above.sees({ x: 1520, y: 1000 })]).toEqual([true, false]);
    const told = above.told();
    expect(told.glows[0]!.dim).toBe(Math.round(along(850, 600)));
    expect(lampSet(undefined, CELL)).toEqual({ over: 0, up: 0, high: 120 });
    // Darkvision too.
    const bat = new Look(eyes, [viewer(500, 500, { height: 50 }, { darkvision: 60 })], [], "dark");
    expect([bat.sees({ x: 800, y: 500 }), bat.sees({ x: 1300, y: 500 }), tokenInSight(bat.sees, CELL, body(950, 500, { height: 50 }))]).toEqual([true, false, true]);
  });
  it("what's told to a page: the hidden ground by itself, and only behind what's in sight", () => {
    const [near, far] = [wall([[1000, 900], [1000, 1100]], 4, 1), wall([[300, 200], [400, 200]], 4, 2)];
    const between = wall([[200, 400], [600, 400]], undefined, 3);
    const look = new Look(at([near, far, between]), [viewer(400, 1000)], [], "day");
    const { eyes } = look.told();
    expect(eyes[0]!.shades).toHaveLength(1);
    expect(eyes[0]!.shades[0]!.length).toBe(8);
    expect(JSON.stringify(look.told())).not.toMatch(/top|height/);
    // Nor remembered as seen.
    const seen = seenOf(SIZE);
    look.mark(seen);
    expect([seen.at(1200, 1000), seen.at(900, 1000), seen.at(1200, 400)]).toEqual([false, true, true]);
  });
  it("with nothing low, all as before", () => {
    const look = new Look(at([wall([[1000, 0], [1000, 2000]])]), [viewer(500, 1000)], [], "day");
    expect(look.told().eyes[0]!.shades).toEqual([]);
    expect([look.sees({ x: 900, y: 10 }), look.sees({ x: 1010, y: 10 })]).toEqual([true, false]);
  });
  it("a wall keeps its height when a door is put in it, or a piece of it goes", () => {
    let n = 50;
    const id = () => uid(++n);
    const w = wall([[0, 0], [1000, 0]], 4);
    expect(opening([w], "door", [400, 0], [500, 0], 10, id).put.map((x) => [x.kind, x.top])).toEqual([["wall", 4], ["wall", 4], ["door", undefined]]);
    expect(cut([w], [400, 0], [500, 0], 10, id)!.change.put.map((x) => x.top)).toEqual([4, 4]);
    expect([isProne(["Prone"]), isProne(["poisoned"]), isProne(undefined)]).toEqual([true, false, false]);
  });
});

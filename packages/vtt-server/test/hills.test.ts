import { describe, expect, it } from "vitest";
import { inside } from "../../vtt/src/shared/blocks.js";
import { Eyes } from "../../vtt/src/shared/eyes.js";
import { holds, type Zone } from "../../vtt/src/shared/ground.js";
import { behind, hillsOf, overHills } from "../../vtt/src/shared/hills.js";
import type { Corner, Wall } from "../../vtt/src/shared/walls.js";

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** Five feet are 100 pixels: a man's eyes are at 110. */
const CELL = 100;
const EYE = 110;
const zone = (n: number, feet: number, ...points: Corner[]): Zone => ({ id: uid(n), feet, points });
const box = (n: number, feet: number, x: number, y: number, r: number, b: number) => zone(n, feet, [x, y], [r, y], [r, b], [x, b]);
const MAP = { width: 4000, height: 3000 };
const HILL = box(1, 10, 1000, 1000, 1400, 1400);
const eyes = (zones: Zone[], walls: Wall[] = []) => new Eyes().at("s", 1, MAP, () => walls, CELL, zones);
/** Whether the ground at a point is seen from another. */
const seen = (e: Eyes, p: { x: number; y: number }, eye: number, x: number, y: number) => {
  const v = e.view(p, eye);
  return inside(v.area, { x, y }) && !v.shades.some((s) => inside(s, { x, y }));
};

describe("L3: a hill hides what's behind it", () => {
  it("not itself, nor what's before it or beside it; from its top nothing's hidden; higher eyes see over it", () => {
    const e = eyes([HILL]);
    const p = { x: 500, y: 1200 };
    const look = (eye: number) => [[900, 1200], [1050, 1200], [1350, 1200], [1500, 1200], [3500, 1200], [1500, 400]].map(([x, y]) => seen(e, p, eye, x!, y!));
    expect(look(EYE)).toEqual([true, true, true, false, false, true]);
    // 15 feet up, over 10: from 900 off to three times as far.
    expect(look(300)).toEqual([true, true, true, false, true, true]);
    expect([3150, 3250].map((x) => seen(e, p, 300, x, 1200))).toEqual([false, true]);
    expect([500, 1500, 3500].map((x) => seen(e, { x: 1200, y: 1200 }, 310, x, 1200))).toEqual([true, true, true]);
  });
  it("a peak hides the far side of the hill it's on; out of a deep pit one sees no ground, into it all of it", () => {
    const e = eyes([box(1, 10, 800, 800, 2000, 2000), box(2, 20, 1200, 1200, 1600, 1600)]);
    expect([900, 1300, 1800, 2500].map((x) => seen(e, { x: 300, y: 1400 }, EYE, x, 1400))).toEqual([true, true, false, false]);
    const pit = eyes([box(3, -10, 1000, 1000, 1600, 1600)]);
    expect([[1100, 1100], [1700, 1300], [500, 500]].map(([x, y]) => seen(pit, { x: 1300, y: 1300 }, -90, x!, y!))).toEqual([true, false, false]);
    expect(seen(pit, { x: 1300, y: 1300 }, 20, 1700, 1300)).toBe(true);
    expect(seen(pit, { x: 500, y: 1300 }, EYE, 1300, 1300)).toBe(true);
  });
  it("behind a wall nothing's said of a hill; of one in sight, only where it's in sight", () => {
    const wall: Wall = { id: uid(9), kind: "wall", points: [[800, 0], [800, 3000]] };
    expect(eyes([HILL], [wall]).view({ x: 500, y: 1200 }, EYE).shades).toEqual([]);
    const half = eyes([HILL], [{ ...wall, points: [[800, 0], [800, 1200]] }]).view({ x: 500, y: 1200 }, EYE);
    expect(half.shades.length).toBeGreaterThan(0);
    expect(half.shades.flat().every((q) => q.y >= 1199)).toBe(true);
  });
  it("any shape, from anywhere, as high as you like: the same as asking ray by ray", () => {
    let seed = 5;
    const r = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    let hidden = 0;
    for (let round = 0; round < 60; round++) {
      const n = 3 + r(14);
      const [cx, cy, big] = [1200 + r(1500), 1000 + r(1000), 200 + r(600)];
      const z = zone(1, 5 + r(20), ...Array.from({ length: n }, (_, i): Corner => { const d = big * (0.35 + r(100) / 150); const a = (i * 2 * Math.PI) / n; return [Math.round(cx + d * Math.cos(a)), Math.round(cy + d * Math.sin(a))]; }));
      const p = { x: 50 + r(3900) + 0.3, y: 50 + r(2900) + 0.7 };
      const eye = 110 + r(4) * 150;
      if (holds(z.points, p.x, p.y)) continue;
      const area = eyes([]).from(p);
      const [hill] = hillsOf([z], CELL);
      const shades = behind(p, eye, hill!, area, 5000, 0);
      const k = eye > hill!.top ? eye / (eye - hill!.top) : Infinity;
      for (let i = 0; i < 120; i++) {
        const q = { x: r(4000) + 0.5, y: r(3000) + 0.5 };
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        const [c, s] = [(q.x - p.x) / d, (q.y - p.y) / d];
        let last = 0;
        for (let t = 0; t < 5200; t += 2) if (holds(z.points, p.x + c * t, p.y + s * t)) last = t;
        if (!last ? false : Math.abs(d - last) < 5 || Math.abs(d - last * k) < 6 * k) continue;
        const should = last > 0 && d > last && d < last * k;
        // A ray that only grazes a corner may miss it here.
        const near = z.points.some(([x, y]) => Math.abs((x - p.x) * s - (y - p.y) * c) < 5);
        if (!near) expect(shades.some((h) => inside(h, q)), `${round} ${i}`).toBe(should);
        if (should) hidden++;
      }
    }
    expect(hidden).toBeGreaterThan(400);
  });
  it("a body shows over it when the line to its head does, and always when it's on it", () => {
    const hills = hillsOf([HILL], CELL);
    const line = (ax: number, az: number, bx: number, bz: number) => overHills(hills, { x: ax, y: 1200 }, az, { x: bx, y: 1200 }, bz);
    expect([line(500, 110, 1500, 110), line(500, 110, 1200, 310), line(1200, 310, 1500, 110), line(500, 110, 900, 110)]).toEqual([false, true, true, true]);
    // A giant, or one who flies, behind it.
    expect([line(500, 110, 1500, 500), line(500, 300, 3500, 110)]).toEqual([true, true]);
    expect(overHills(hills, { x: 500, y: 500 }, 110, { x: 3000, y: 500 }, 110)).toBe(true);
    const pit = hillsOf([box(3, -10, 1000, 1000, 1600, 1600)], CELL);
    const out = (bx: number, bz: number) => overHills(pit, { x: 1300, y: 1300 }, -90, { x: bx, y: 1300 }, bz);
    expect([out(3500, 110), out(1650, 110), out(3500, 900)]).toEqual([false, true, true]);
    expect(overHills(pit, { x: 100, y: 1300 }, 110, { x: 1300, y: 1300 }, -90)).toBe(true);
  });
});

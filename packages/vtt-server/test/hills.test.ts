import { describe, expect, it } from "vitest";
import { inside, note, seenOf } from "../../vtt/src/shared/blocks.js";
import { Eyes } from "../../vtt/src/shared/eyes.js";
import { areaOf, feetOf, holds, type Zone } from "../../vtt/src/shared/ground.js";
import { hidden, hillsOf, overHills, reliefOf } from "../../vtt/src/shared/hills.js";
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
  it("a peak hides the far side of the hill it's on; out of a deep pit one sees only the ground about its rim, into it all of it", () => {
    const e = eyes([box(1, 10, 800, 800, 2000, 2000), box(2, 20, 1200, 1200, 1600, 1600)]);
    expect([900, 1300, 1800, 2500].map((x) => seen(e, { x: 300, y: 1400 }, EYE, x, 1400))).toEqual([true, true, false, false]);
    const pit = eyes([box(3, -10, 1000, 1000, 1600, 1600)]);
    expect([[1100, 1100], [1700, 1300], [2100, 1300], [500, 500]].map(([x, y]) => seen(pit, { x: 1300, y: 1300 }, -90, x!, y!))).toEqual([true, true, false, false]);
    expect(seen(pit, { x: 1300, y: 1300 }, 20, 2100, 1300)).toBe(true);
    expect(seen(pit, { x: 500, y: 1300 }, EYE, 1300, 1300)).toBe(true);
  });
  it("behind a wall nothing's said of a hill; of one in sight, only where it's in sight", () => {
    const wall: Wall = { id: uid(9), kind: "wall", points: [[800, 0], [800, 3000]] };
    expect(eyes([HILL], [wall]).view({ x: 500, y: 1200 }, EYE).shades).toEqual([]);
    const half = eyes([HILL], [{ ...wall, points: [[800, 0], [800, 1200]] }]).view({ x: 500, y: 1200 }, EYE);
    expect(half.shades.length).toBeGreaterThan(0);
    expect(half.shades.flat().every((q) => q.y >= 1199)).toBe(true);
  });
  it("ledge upon ledge, as he drew them: each by its own height, from the top and from below", () => {
    // 20, 10, 15 and 20 feet, one beside the other.
    const e = eyes([box(1, 20, 1000, 1000, 1400, 1100), box(2, 10, 1000, 1100, 1400, 1200), box(3, 15, 1000, 1200, 1400, 1300), box(4, 20, 1000, 1300, 1400, 1400)]);
    const look = (p: { x: number; y: number }, eye: number) => [1050, 1150, 1250, 1350, 1450, 2000, 2900].map((y) => seen(e, p, eye, p.x, y));
    // Standing on the first: all of them; the street past the last only from far off.
    expect(look({ x: 1250, y: 1050 }, 400 + EYE)).toEqual([true, true, true, true, false, false, true]);
    // From the street before them: the first alone.
    expect(look({ x: 1250, y: 700 }, EYE)).toEqual([true, false, false, false, false, false, false]);
    // On the second, with the third a little over it, and the fourth over that.
    expect(look({ x: 1250, y: 1150 }, 200 + EYE)).toEqual([true, true, true, true, false, false, false]);
  });
  it("the top of a cliff: nothing of it from its foot, its edge from further off, all of it from as high", () => {
    const e = eyes([box(1, 70, 1000, 1000, 1500, 2000)]);
    const deep = (x: number, eye = EYE) => [...Array(100)].filter((_, i) => seen(e, { x, y: 1500 }, eye, 1003 + i * 5, 1500)).length * 5;
    expect(deep(950)).toBe(5);
    // A person there would show three feet in from 37 feet off.
    expect(deep(250)).toBe(65);
    expect(deep(950, 1400)).toBe(500);
    // Nor somebody who stands on it, but at its edge.
    const line = (ax: number, bx: number) => e.clear({ x: ax, y: 1500 }, EYE, { x: bx, y: 1500 }, 1400 + EYE);
    expect([line(950, 1050), line(100, 1050), line(100, 1400)]).toEqual([false, true, false]);
    expect(e.clear({ x: 1050, y: 1500 }, 1400 + EYE, { x: 950, y: 1500 }, EYE)).toBe(true);
  });
  it("his street of 70, 70, 80 and 90 feet: from 37 feet off the first hides the rest, from a square further back it doesn't", () => {
    const step = (n: number, feet: number, k: number) => box(n, feet, 1000 + k * 100, 1000, 1100 + k * 100, 1400);
    const e = eyes([step(1, 70, 0), step(2, 70, 1), step(3, 80, 2), step(4, 90, 3)]);
    const edges = (x: number) => [1003, 1103, 1203, 1303].map((at) => seen(e, { x, y: 1200 }, EYE, at, 1200));
    expect(edges(250)).toEqual([true, false, false, false]);
    expect(edges(150)).toEqual([true, false, true, true]);
  });
  it("a big one between two ledges stands on the higher, and sees over what it stands on: the ground and those on it alike", () => {
    // His Large goblin: its middle on the line of 20 feet and 10.
    const zones = [box(1, 20, 1000, 1000, 1400, 1100), box(2, 10, 1000, 1100, 1400, 1200)];
    const p = { x: 1200, y: 1100, size: 2 };
    expect([feetOf(zones, CELL)(1200, 1100, 2), feetOf(zones, CELL)(1250, 1150, 1), feetOf(zones, CELL)(1200, 1200, 2), feetOf(zones, CELL)(1200, 1300, 2)]).toEqual([20, 10, 10, 0]);
    const e = eyes(zones);
    const eye = 400 + 180;
    const both = (x: number, y: number) => { const v = e.view(p, eye); return [inside(v.area, { x, y }) && !v.shades.some((s) => inside(s, { x, y })), e.clear(p, eye, { x, y }, EYE)]; };
    for (const [x, y] of [[1250, 950], [1150, 600], [1250, 1250], [500, 1100]] as const) expect(both(x, y), `${x} ${y}`).toEqual([true, true]);
    // From the lower one alone, a small one's eyes don't clear the higher, whichever side of the line its middle is.
    const low = e.view({ x: 1250, y: 1150 }, 200 + EYE);
    expect(low.shades.some((s) => inside(s, { x: 1250, y: 900 }))).toBe(true);
    expect(e.clear({ x: 1250, y: 1150 }, 200 + EYE, { x: 1250, y: 900 }, EYE)).toBe(false);
  });
  it("an eye on the very line where two zones meet is on one side of it", () => {
    const v = eyes([box(1, 20, 1000, 1000, 1400, 1100), box(2, 10, 1000, 1100, 1400, 1200)]).view({ x: 1200, y: 1300 }, EYE);
    expect(v.shades.some((s) => inside(s, { x: 1200, y: 900 }))).toBe(true);
    const on = eyes([box(1, 20, 1000, 1000, 1400, 1100)]).view({ x: 1200, y: 1100 }, EYE);
    expect(on.shades.some((s) => inside(s, { x: 1210, y: 900 }))).toBe(true);
    expect(on.shades.some((s) => inside(s, { x: 1210, y: 1300 }))).toBe(false);
  });
  it("of hidden ground it isn't told how it lies, nor of what's behind a wall that there's a hill", () => {
    const hill = box(1, 20, 1000, 1000, 1400, 1100);
    const at = { x: 1250, y: 700 };
    const text = (zones: Zone[], walls: Wall[] = []) => JSON.stringify(eyes(zones, walls).view(at, EYE).shades);
    expect(text([hill, box(2, 10, 1100, 1500, 1300, 1700)]).split("},{").length).toBe(text([hill]).split("},{").length);
    const wall: Wall = { id: uid(9), kind: "wall", points: [[0, 1200], [4000, 1200]] };
    expect(text([hill, box(2, 40, 200, 1500, 3000, 1700)], [wall])).toBe(text([hill], [wall]));
  });
  it("a sliver along the edge of sight isn't taken for seen", () => {
    const wall: Wall = { id: uid(9), kind: "wall", points: [[1300, 900], [1300, 960]] };
    const e = eyes([box(1, 20, 1000, 1000, 1400, 1100), box(2, 20, 900, 1100, 1700, 2000)], [wall]);
    const v = e.view({ x: 1213, y: 607 }, EYE);
    const s = seenOf(MAP);
    note(s, v.area, v.shades);
    const told = [];
    for (let y = 1200; y < 2000; y += 32) for (let x = 1100; x < 1400; x += 32) if (s.bits[Math.floor(y / 32) * s.across + Math.floor(x / 32)]) told.push([x, y]);
    expect(told).toEqual([]);
  });
  it("any land, from anywhere, as high as you like: the same as walking each line step by step", () => {
    let seed = 5;
    const r = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const count = { hid: 0, shown: 0, wrong: 0 };
    for (let round = 0; round < 150; round++) {
      const zones = Array.from({ length: 1 + r(6) }, (_, k) => {
        if (r(3) === 0) { const [x, y] = [600 + r(20) * 100, 600 + r(15) * 100]; return box(k + 1, r(9) * 5 - 10, x, y, x + 100 + r(6) * 100, y + 100 + r(4) * 100); }
        const n = 3 + r(12);
        const [cx, cy, big] = [1000 + r(2000), 800 + r(1400), 150 + r(600)];
        return zone(k + 1, r(9) * 5 - 10, ...Array.from({ length: n }, (_, i): Corner => { const d = big * (0.35 + r(100) / 150); const a = (i * 2 * Math.PI) / n; return [Math.round(cx + d * Math.cos(a)), Math.round(cy + d * Math.sin(a))]; }));
      });
      const land = [...zones].sort((a, b) => areaOf(a) - areaOf(b));
      const at = (x: number, y: number) => land.filter((z) => holds(z.points, x, y));
      const p = { x: 50 + r(3900) + 0.3, y: 50 + r(2900) + 0.7 };
      const own = at(p.x, p.y);
      const eye = (own[0]?.feet ?? 0) * 20 + 110 + r(3) * 150;
      const area = eyes([]).from(p);
      const shades = hidden(p, eye, reliefOf(zones, CELL), area, 5000, EYE);
      for (let i = 0; i < 80; i++) {
        const q = { x: r(4000) + 0.5, y: r(3000) + 0.5 };
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        const on = at(q.x, q.y);
        const g = (on[0]?.feet ?? 0) * 20;
        // How near the line comes to something that decides it: such as are too close to call are passed over.
        let [should, close] = [false, false];
        for (let t = 1; t < d; t += 1.5) {
          const under = at(p.x + ((q.x - p.x) * t) / d, p.y + ((q.y - p.y) * t) / d);
          const z = under[0];
          const h = (z?.feet ?? 0) * 20;
          if ((!z || own.includes(z)) && h <= eye) continue;
          const over = eye + (((g >= h ? g + EYE : g) - eye) * t) / d - h;
          if (over < -2) should = true;
          else if (over < 2) close = true;
        }
        const edge = zones.some((z) => z.points.some(([ax, ay], k) => { const [bx, by] = z.points[(k + 1) % z.points.length]!; const u = Math.max(0, Math.min(1, ((q.x - ax) * (bx - ax) + (q.y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2))); return Math.hypot(q.x - ax - u * (bx - ax), q.y - ay - u * (by - ay)) < 6; }) || z.points.some(([x, y]) => Math.abs((x - p.x) * (q.y - p.y) - (y - p.y) * (q.x - p.x)) / d < 6));
        if (edge || (close && !should)) continue;
        const is = shades.some((h) => inside(h, q));
        should ? count.hid++ : count.shown++;
        if (is !== should) count.wrong++;
      }
    }
    // Where the shadow's own edge falls within a step.
    expect(count.hid).toBeGreaterThan(1500);
    expect(count.shown).toBeGreaterThan(3000);
    expect(count.wrong / (count.hid + count.shown)).toBeLessThan(0.004);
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

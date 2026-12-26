import { describe, expect, it } from "vitest";
import { Seen, sight, splitWalls, wedge, type Point, type Polygon, type Wall } from "../../vtt/src/shared/vision.js";

let seed = 11;
const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
const wall = (ax: number, ay: number, bx: number, by: number): Wall => ({ ax, ay, bx, by });
const inside = (p: Polygon, { x, y }: Point) => {
  let is = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i]!.y > y !== p[j]!.y > y && x < ((p[j]!.x - p[i]!.x) * (y - p[i]!.y)) / (p[j]!.y - p[i]!.y) + p[i]!.x) is = !is;
  return is;
};
/** The slow, plain answer: does any wall cross the line between two points? And how near is it to being otherwise? */
const blocked = (a: Point, b: Point, w: Wall) => {
  const s = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const [d1, d2] = [s(w.ax, w.ay, w.bx, w.by, a.x, a.y), s(w.ax, w.ay, w.bx, w.by, b.x, b.y)];
  const [d3, d4] = [s(a.x, a.y, b.x, b.y, w.ax, w.ay), s(a.x, a.y, b.x, b.y, w.bx, w.by)];
  const len = Math.hypot(w.bx - w.ax, w.by - w.ay) || 1;
  const way = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { is: d1 > 0 !== d2 > 0 && d3 > 0 !== d4 > 0, close: Math.min(Math.abs(d2) / len, Math.abs(d3) / way, Math.abs(d4) / way) < 0.5 };
};

describe("4b: what's in sight", () => {
  it("a closed room holds the eye; a door opened lets it out", () => {
    const room = [wall(0, 0, 100, 0), wall(100, 0, 100, 40), wall(100, 60, 100, 100), wall(100, 100, 0, 100), wall(0, 100, 0, 0)];
    const door = wall(100, 40, 100, 60);
    const eye = { x: 50, y: 50 };
    const shut = sight(eye, splitWalls([...room, door]), 500);
    expect([inside(shut, { x: 90, y: 90 }), inside(shut, { x: 150, y: 50 })]).toEqual([true, false]);
    expect(shut.length).toBeLessThan(12);
    const open = sight(eye, splitWalls(room), 500);
    expect([inside(open, { x: 150, y: 50 }), inside(open, { x: 150, y: 95 }), inside(open, { x: -20, y: 50 })]).toEqual([true, false, false]);
  });
  it("agrees with every line of sight, among hundreds of walls that cross", () => {
    let looked = 0;
    for (let round = 0; round < 40; round++) {
      const walls = Array.from({ length: 5 + rnd(120) }, () => {
        const [x, y] = [rnd(2000), rnd(2000)];
        return rnd(2) ? wall(x, y, x + rnd(500) - 250, y + rnd(500) - 250) : rnd(2) ? wall(x, y, x + rnd(400), y) : wall(x, y, x, y + rnd(400));
      });
      const split = splitWalls(walls);
      const eye = { x: rnd(2000) + 0.37, y: rnd(2000) + 0.71 };
      const area = sight(eye, split, 900);
      for (let i = 0; i < 400; i++) {
        const p = { x: eye.x + rnd(1700) - 850 + 0.13, y: eye.y + rnd(1700) - 850 + 0.29 };
        const all = walls.map((w) => blocked(eye, p, w));
        // Within half a pixel of a wall or a shadow's edge, either will do.
        if (all.some((b) => b.close)) continue;
        looked++;
        expect(inside(area, p), `round ${round}: ${JSON.stringify({ eye, p })}`).toBe(!all.some((b) => b.is));
      }
    }
    expect(looked).toBeGreaterThan(3000);
  });
  it("standing on a wall, at its end or in a corner: still an area, never an error", () => {
    const walls = splitWalls([wall(0, 0, 100, 0), wall(100, 0, 100, 100), wall(50, -50, 50, 50)]);
    for (const p of [{ x: 50, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 30, y: 0 }]) {
      const a = sight(p, walls, 300);
      expect(a.length).toBeGreaterThan(2);
      expect(a.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))).toBe(true);
    }
  });
  it("marks the small squares in an area, in a circle, and only where another says", () => {
    const whole = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
    const [lit, seen] = [new Seen(200, 100, 10), new Seen(200, 100, 10)];
    lit.fill(whole, { x: 50, y: 50, radius: 30 });
    expect([lit.at(50, 50), lit.at(75, 50), lit.at(95, 95), lit.at(150, 50), lit.at(-5, 5)]).toEqual([true, true, false, false, false]);
    seen.fill([{ x: 50, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 50, y: 100 }], undefined, lit);
    expect([seen.at(45, 50), seen.at(55, 50), seen.at(150, 50)]).toEqual([false, true, false]);
  });
});

describe("4f: a beam", () => {
  it("is what's in sight, and within its degrees: any width, any way", () => {
    const walls = splitWalls(Array.from({ length: 60 }, () => wall(rnd(2000), rnd(2000), rnd(2000), rnd(2000))));
    let looked = 0;
    for (let round = 0; round < 60; round++) {
      const eye = { x: 400 + rnd(1200) + 0.31, y: 400 + rnd(1200) + 0.57 };
      const area = sight(eye, walls, 700);
      const [direction, angle] = [rnd(360), 5 + rnd(355)];
      const beam = wedge(area, eye, direction, angle);
      for (let i = 0; i < 200; i++) {
        const p = { x: eye.x + rnd(1300) - 650 + 0.13, y: eye.y + rnd(1300) - 650 + 0.29 };
        const off = Math.abs(((((Math.atan2(p.y - eye.y, p.x - eye.x) * 180) / Math.PI + 90 - direction) % 360) + 540) % 360 - 180);
        // Right on its side, either will do.
        if (Math.abs(off - angle / 2) < 0.2) continue;
        looked++;
        expect(inside(beam, p), JSON.stringify({ round, eye, p, direction, angle })).toBe(inside(area, p) && off < angle / 2);
      }
    }
    expect(looked).toBeGreaterThan(8000);
  });
});

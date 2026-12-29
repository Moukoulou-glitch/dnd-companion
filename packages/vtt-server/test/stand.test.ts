import { describe, expect, it } from "vitest";
import { onGround, toGround, touched } from "../../vtt/src/shared/areas.js";
import { Heights, feetOf, feetSeen, landOf, landSeen, over, settled, type Zone } from "../../vtt/src/shared/ground.js";
import { aurasOfSpells, halvedBy } from "../../vtt/src/shared/auras.js";
import { measure } from "../../vtt/src/shared/measure.js";
import { budget, count, roughOf, stopOn, type Stop } from "../../vtt/src/shared/movement.js";
import { NO_GRID, packTiles, type Grid, type NewToken } from "../../vtt/src/shared/table.js";
import { MINI_Z } from "../../vtt/src/shared/blocks.js";
import { RoomStore } from "../src/room.js";
import { sql } from "./fakes.js";

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const box = (n: number, feet: number, x: number, y: number, r: number, b: number): Zone => ({ id: uid(n), feet, points: [[x, y], [r, y], [r, b], [x, b]] });
const pic = new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 0, 0, 0, 1]);
const GRID: Grid = { ...NO_GRID, type: "square", size: 64 };
const MAP = { width: 1024, height: 512 };
/** Squares of 64: a hill of 10 ft from the fourth column, 20 ft from the eighth. */
const HILL = box(1, 10, 256, 0, 1024, 512);
const TOP = box(2, 20, 512, 0, 896, 512);
const at = (c: number, r = 3) => ({ x: c * 64 + 32, y: r * 64 + 32 });
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
function room(...zones: Zone[]) {
  const db = sql();
  const s = new RoomStore(db);
  const { map } = s.startMap({ name: "Hill", ...MAP });
  value(s.addTiles(map, packTiles([...Array.from({ length: 8 }, (_, i) => ({ z: 0, x: i % 4, y: i >> 2, body: pic })), { z: 1, x: 0, y: 0, body: pic }, { z: 1, x: 1, y: 0, body: pic }, { z: 2, x: 0, y: 0, body: pic }])));
  const scene = value(s.finishMap(map)).id;
  value(s.changeScene(scene, { grid: { type: "square", size: 64, x: 0, y: 0, color: "#ffffff", opacity: 0.3, line: 1 } }));
  value(s.addMinis(map, packTiles(Array.from({ length: 8 }, (_, i) => ({ z: MINI_Z, x: i % 4, y: i >> 2, body: pic })))));
  s.show(scene);
  if (zones.length) value(s.changeGround(scene, { remove: [], put: zones }));
  const add = (c: number, more: Partial<NewToken> = {}) => value(s.addToken(scene, { ...at(c), ...more })).id;
  const high = (id: string) => value(s.tokens(scene)).tokens.find((t) => t.id === id)!.height ?? 0;
  const go = (id: string, c: number) => value(s.changeToken(id, at(c)));
  return { db, s, scene, add, high, go };
}

describe("T2: who stands on the ground goes up and down with it", () => {
  it("standing, flying, beneath", () => {
    expect([settled(0, 0, 20), settled(20, 20, 0), settled(-10, -10, 0)]).toEqual([20, 0, 0]);
    // In the air: as high as it was, unless the hill's higher.
    expect([settled(30, 0, 20), settled(30, 20, 0), settled(15, 0, 20)]).toEqual([30, 30, 20]);
    // Under a bridge, and out from under it; into a pit from there.
    expect([settled(0, 20, 20), settled(0, 20, 0), settled(0, 20, -10)]).toEqual([0, 0, -10]);
    expect([over({ height: 20, ground: 20 }), over({ height: 30, ground: 20 }), over({ ground: 20 })]).toEqual([0, 10, -20]);
  });
  it("at the table: set down, moved, flying, and when the hill itself changes", () => {
    const { s, scene, add, high, go } = room(HILL, TOP);
    const [a, b] = [add(1), add(9)];
    expect([high(a), high(b)]).toEqual([0, 20]);
    go(a, 5);
    expect(high(a)).toBe(10);
    go(a, 9);
    expect(high(a)).toBe(20);
    go(a, 1);
    expect(high(a)).toBe(0);
    s.changeToken(a, { height: 15 });
    go(a, 5);
    expect(high(a)).toBe(15);
    go(a, 9);
    expect(high(a)).toBe(20);
    // Beneath: said by hand, and kept till it's out again.
    s.changeToken(b, { height: 0 });
    go(b, 10);
    expect(high(b)).toBe(0);
    go(b, 1);
    go(b, 5);
    expect(high(b)).toBe(10);
    const c = add(9, { height: 50 });
    s.changeGround(scene, { remove: [HILL.id], put: [{ ...TOP, feet: 30 }] });
    expect([high(a), high(b), high(c)]).toEqual([30, 0, 50]);
    expect(JSON.stringify(value(s.tokens(scene)))).not.toContain("ground");
  });
  it("a big one stands on the highest beneath it, once it's grown too; those that stood lower are put right, once", () => {
    const { db, s, scene, add, high } = room(HILL, TOP);
    const a = add(7);
    expect(high(a)).toBe(10);
    // On the line between the two: half of it over each.
    s.changeToken(a, { size: 2, x: 512, y: 192 });
    expect(high(a)).toBe(20);
    s.changeToken(a, { size: 1, ...at(7) });
    expect(high(a)).toBe(10);
    // As they were kept before: by what was beneath the middle.
    const both = [512, 896].map((x) => add(1, { size: 2, x, y: 192, height: feetOf([HILL, TOP])(x, 192) }));
    expect(both.map(high).sort()).toEqual([10, 20]);
    db.exec("DELETE FROM state WHERE key = 'stood big'");
    const again = new RoomStore(db);
    expect(both.map((id) => value(again.tokens(scene)).tokens.find((t) => t.id === id)!.height)).toEqual([20, 20]);
  });
  it("those that stood on heights drawn before this are put on them, once", () => {
    const { db, scene, add } = room();
    const [a, c] = [add(9), add(9, { height: 40 })];
    db.exec("INSERT INTO ground (scene, id, data) VALUES (?, ?, ?)", scene, TOP.id, JSON.stringify(TOP));
    db.exec("DELETE FROM state WHERE key = 'stood'");
    const again = new RoomStore(db);
    const now = (id: string) => value(again.tokens(scene)).tokens.find((t) => t.id === id)!.height;
    expect([now(a), now(c)]).toEqual([20, 40]);
    again.changeToken(a, { height: 0 });
    expect(value(new RoomStore(db).tokens(scene)).tokens.find((t) => t.id === a)!.height).toBeUndefined();
  });
});

describe("T2: what it costs, and how far things are", () => {
  const feet = feetOf([HILL, TOP]);
  const walk = (cols: number[], first: Partial<Stop> = {}, more: Partial<Stop> = {}) => cols.slice(1).reduce<Stop[]>((all, c) => [...all, { ...stopOn(all.at(-1)!, at(c), feet), ...more }], [{ ...at(cols[0]!), ...first }]);
  const cost = (stops: Stop[], speeds: Record<string, number> = { walk: 30, fly: 60 }, rough = () => false) => count(GRID, "five", { stops }, 1, speeds, rough);
  it("an edge is climbed: two feet for each, up or down, one with a speed for it; a slope is walked", () => {
    const land = landOf([HILL, TOP]);
    const gentle = landOf([{ ...HILL, slope: true }, TOP]);
    const go = (stops: Stop[], speeds: Record<string, number> = { walk: 30 }, how = land) => count(GRID, "five", { stops }, 1, speeds, () => false, [], undefined, false, { land: how });
    // Seven squares, 10 feet up, and 10 more.
    expect(go(walk([2, 9]))).toMatchObject({ spent: 35 + 40, slow: 20 });
    expect(go(walk([2, 5, 9])).spent).toBe(75);
    expect(go(walk([9, 2], { height: 20, ground: 20 })).spent).toBe(75);
    // All the way over: the hill's there, though it ends as low as it began.
    expect(go(walk([5, 15], { height: 10, ground: 10 })).spent).toBe(50 + 40);
    expect(go(walk([2, 9]), { walk: 30, climb: 30 }).spent).toBe(55);
    expect(go(walk([2, 9]), { walk: 30 }, gentle).spent).toBe(35 + 20);
    expect(go(walk([2, 9]), { walk: 30 }, landOf([{ ...HILL, slope: true }, { ...TOP, slope: true }])).spent).toBe(35);
    // Climbing all of it.
    expect(go(walk([3, 5], {}, { how: "climb" })).spent).toBe(40);
    // Over it in the air, and crawling: as ever.
    expect(go(walk([2, 9], { height: 30 }), { walk: 30, fly: 60 })).toMatchObject({ spent: 35, slow: 0 });
    expect(go(walk([5, 7]).map((s, i) => (i ? { ...s, how: "crawl" as const } : s))).spent).toBe(20);
    expect(budget({ dash: 0 }, 0, { walk: 30, fly: 60 }, false).all).toBe(30);
  });
  it("a player's page counts the same, as far as they know the land", () => {
    const land = landSeen(new Heights([HILL, { ...TOP, slope: true }], MAP).told((x) => x < 900));
    expect([land.climbs(at(3), at(4)), land.climbs(at(7), at(8)), land.climbs(at(5), at(6))]).toEqual([10, 0, 0]);
  });
  it("Spirit Guardians halve the speed of foes: each foot in them costs two, with all it costs already", () => {
    const [guard] = aurasOfSpells(["Spirit Guardians"]);
    const cleric = { id: "c", ...at(1), size: 1, side: "hero" as const, auras: [guard!] };
    const all = (side: "hero" | "foe") => [cleric, { id: "g", ...at(8), size: 1, side }];
    const go = (cols: number[], side: "hero" | "foe" = "foe", rough = () => false, how = "five" as const) => count(GRID, how, { stops: cols.map((c) => at(c)) }, 1, { walk: 30 }, rough, [], undefined, false, { halved: halvedBy(all(side), "g", GRID, how) });
    // 15 feet out from the first column: the fourth is in, the fifth isn't.
    expect(go([8, 5])).toMatchObject({ spent: 15, halved: 0 });
    expect(go([8, 3])).toMatchObject({ spent: 35, halved: 10 });
    expect(go([3, 8])).toMatchObject({ spent: 30, halved: 5 });
    expect(go([8, 3], "hero").spent).toBe(25);
    expect(go([4, 3], "foe", () => true)).toMatchObject({ spent: 20, rough: 5, halved: 10 });
    expect(halvedBy(all("foe"), "nobody", GRID, "five")(at(1))).toBe(false);
  });
  it("difficult ground on the hill is difficult to who walks there, not to who flies over", () => {
    const mud = [{ id: uid(5), shape: "cylinder" as const, size: 20, color: "#aa7744", rough: true, ...at(10), height: 20 }];
    const rough = roughOf(mud, 64, () => undefined, feet);
    expect(cost(walk([9, 10]), undefined, rough as never).rough).toBe(5);
    expect(cost(walk([9, 10], { height: 40, ground: 20 }), undefined, rough as never).rough).toBe(0);
    expect(roughOf(mud, 64, () => undefined)(at(10).x, at(10).y)).toBe(false);
  });
  it("from below to the top it's further; one step of five feet takes nobody out of reach", () => {
    const { s, add } = room(HILL, TOP);
    add(2, { character: "lyra" });
    const M = "m:00000000-0000-4000-8000-000000000001";
    add(8, { monster: M });
    // 30 across, 20 up.
    expect(s.near("lyra", null)).toEqual({ [M]: { feet: 36, up: 20 } });
    const spot = (c: number, height: number) => ({ ...at(c), size: 1, height });
    expect([5, 10].map((h) => measure(GRID, "five", [spot(1, 0), spot(2, h)]).whole)).toEqual([5, 11]);
  });
  it("an area on the hill lies on it, whole, and touches who stands there", () => {
    const ball = { id: uid(6), shape: "sphere" as const, size: 20, color: "#ff0000", ...at(10), height: 20 };
    const [low] = toGround(ball, undefined, feet(ball.x, ball.y));
    expect(onGround(low, 64)).toEqual(onGround({ ...ball, height: 0 }, 64));
    const token = { id: "t", ...at(13), size: 1 };
    expect([20, 0].map((height) => touched(ball, [{ ...token, height }], 64)[0]?.how)).toEqual(["in", "edge"]);
  });
  it("a player knows the ground's height only where they've looked", () => {
    const f = feetSeen(new Heights([HILL, TOP], MAP).told((x) => x < 640));
    expect([2, 5, 9, 12].map((c) => f(at(c).x, at(c).y))).toEqual([0, 10, 20, 0]);
    const all = feetSeen(new Heights([TOP, HILL], MAP).told());
    for (let c = 0; c < 16; c++) expect(all(at(c).x, at(c).y)).toBe(feet(at(c).x, at(c).y));
  });
});

describe("T2: eyes and lamps on a hill", () => {
  const marked = (t: ReturnType<typeof room>) => atob(t.s.lookAround("p", ["lyra"])!.bits).split("").reduce((n, c) => n + (c.charCodeAt(0).toString(2).match(/1/g)?.length ?? 0), 0);
  const night = (zones: Zone[], more: Partial<NewToken>) => {
    const t = room(...zones);
    t.s.setSight(t.scene, { on: true, shared: false, memory: false, ambient: "dark" });
    t.add(10, { character: "lyra", ...more });
    return t;
  };
  const TORCH = { bright: 20, dim: 20, color: "#ffcc88", effect: "steady" as const };
  it("a torch lights as far on a hill as anywhere, and darkvision reaches as far; up in the air, less", () => {
    const [low, high, air] = [night([], { glow: TORCH }), night([HILL, TOP], { glow: TORCH }), night([HILL, TOP], { glow: TORCH, height: 50 })].map(marked);
    expect(high).toBe(low);
    expect(air!).toBeLessThan(low!);
    const dark = (zones: Zone[]) => {
      const t = night(zones, {});
      t.s.setVitals({ lyra: { hp: 1, max: 1, temp: 0, ac: 10, conditions: [], senses: { darkvision: 30 } } });
      return marked(t);
    };
    expect(dark([HILL, TOP])).toBe(dark([]));
  });
  it("a low wall on the hill hides there what it would hide on the flat; from below, all behind it", () => {
    const seen = (zones: Zone[], who: number, what: number, prone = false) => {
      const t = room(...zones);
      t.s.changeWalls(t.scene, { remove: [], put: [{ id: uid(9), kind: "wall", points: [[640, 0], [640, 512]], top: 4 }] });
      t.s.setSight(t.scene, { on: true, shared: false, memory: false, ambient: "day" });
      t.add(who, { character: "lyra" });
      const gob = t.add(what);
      if (prone) t.s.changeToken(gob, { size: 0.5 });
      return [t.s.table(["lyra"]).tokens.some((x) => x.id === gob), marked(t)];
    };
    const plateau = [box(1, 20, 0, 0, 1024, 512)];
    expect(seen(plateau, 9, 11)).toEqual(seen([], 9, 11));
    expect(seen([], 9, 11)[0]).toBe(true);
    // On the flat, over it one sees a man; from under the hill, not one behind a fence at its top.
    expect(seen([TOP], 2, 13)[0]).toBe(false);
  });
});

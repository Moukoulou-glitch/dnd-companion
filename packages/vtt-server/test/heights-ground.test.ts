import { describe, expect, it } from "vitest";
import { Heights, SeenZone, Zone, feetText, heightColour, holds, zoneAt } from "../../vtt/src/shared/ground.js";
import { FromRoom } from "../../vtt/src/shared/live.js";
import { MINI_Z } from "../../vtt/src/shared/blocks.js";
import { packTiles } from "../../vtt/src/shared/table.js";
import type { Corner } from "../../vtt/src/shared/walls.js";
import { GroundTool } from "../../vtt/src/GroundTool.js";
import { Live, type Seat, type Viewer } from "../src/live.js";
import { RoomStore } from "../src/room.js";
import { sql } from "./fakes.js";

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const box = (n: number, feet: number, x: number, y: number, r: number, b: number): Zone => ({ id: uid(n), feet, points: [[x, y], [r, y], [r, b], [x, b]] });
const MAP = { width: 1024, height: 512 };
const HILL = box(1, 10, 100, 100, 700, 400);
const TOP = box(2, 20, 300, 200, 500, 300);
const PIT = box(3, -10, 800, 100, 900, 200);
const spans = (z: SeenZone) => ("rows" in z.fill ? Array.from({ length: z.fill.rows.length / 3 }, (_, i) => (z.fill as { rows: number[] }).rows.slice(i * 3, i * 3 + 3) as [number, number, number]) : []);

describe("T1: how high the ground lies", () => {
  it("the smallest zone counts, whatever the order", () => {
    for (const all of [[HILL, TOP, PIT], [TOP, PIT, HILL]]) expect([[400, 250], [150, 150], [850, 150], [5, 5]].map(([x, y]) => zoneAt(all, x!, y!)?.feet)).toEqual([20, 10, -10, undefined]);
    expect([feetText(20), feetText(-10), heightColour(10) !== heightColour(40)]).toEqual(["20 ft", "−10 ft", true]);
  });
  it("all of it, to one who knows the map: the widest first, its slope the right way, its number not in a smaller one", () => {
    const hollow = box(4, 5, 320, 220, 360, 260);
    const told = new Heights([TOP, PIT, HILL, hollow], MAP).told();
    expect(told.map((z) => [z.feet, z.out])).toEqual([[10, true], [20, true], [-10, false], [5, false]]);
    expect(zoneAt([HILL, TOP], ...told[0]!.at!)?.feet).toBe(10);
    expect(told.every((z) => "whole" in z.fill && SeenZone.safeParse(z).success)).toBe(true);
    // Drawn the other way round: its inside is on the same hand.
    const back = { ...HILL, points: [...HILL.points].reverse() };
    const turn = (l: number[]) => { let n = 0; for (let i = 2; i < l.length; i += 2) n += l[i - 2]! * l[i + 1]! - l[i]! * l[i - 1]!; return Math.sign(n); };
    expect([HILL, back].map((z) => turn(new Heights([z], MAP).told()[0]!.lines[0]!))).toEqual([1, 1]);
  });
  it("nothing of it lies outside what one knows, and nothing they know is missing", () => {
    const knows = (x: number) => x < 320;
    const [hill, top] = new Heights([HILL, TOP, PIT], MAP).told(knows);
    expect([hill!.feet, top!.feet]).toEqual([10, 20]);
    expect(new Heights([PIT], MAP).told(knows)).toEqual([]);
    for (const z of [hill!, top!]) {
      expect(Math.max(...z.lines.flatMap((l) => l.filter((_, i) => i % 2 === 0)), ...spans(z).map((r) => r[2]))).toBeLessThanOrEqual(328);
      expect(!z.at || knows(z.at[0])).toBe(true);
    }
    // One piece, round its left side: not cut where the drawing began.
    expect(hill!.lines).toHaveLength(1);
    const covered = spans(hill!).reduce((n, [, a, b]) => n + (b - a) * 8, 0);
    expect(covered / (220 * 300)).toBeCloseTo(1, 1);
  });
  it("any shape, among random places known: each point told is known, and the other way round", () => {
    let seed = 11;
    const r = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let round = 0; round < 30; round++) {
      const z: Zone = { id: uid(1), feet: 15, points: Array.from({ length: 3 + r(9) }, (): Corner => [r(1024), r(512)]) };
      const cells = new Set(Array.from({ length: 260 }, () => r(32 * 16)));
      const knows = (x: number, y: number) => cells.has(Math.floor(y / 32) * 32 + Math.floor(x / 32));
      const [t] = new Heights([z], MAP).told(knows);
      const rows = t ? spans(t) : [];
      for (const [y, a, b] of rows) for (let x = a + 1; x < b - 1; x += 7) expect(knows(x, y + 4)).toBe(true);
      for (let y = 4; y < 512; y += 24) for (let x = 3; x < 1024; x += 29) {
        const told = rows.some(([ry, a, b]) => y >= ry && y < ry + 8 && x > a + 1 && x < b - 1);
        const should = holds(z.points, x, y) && knows(x, y);
        const near = rows.some(([ry, a, b]) => y >= ry && y < ry + 8 && x >= a - 1 && x <= b + 1);
        if (told) expect(should).toBe(true);
        else if (!near) expect(should).toBe(false);
      }
    }
  });
});

const pic = new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 0, 0, 0, 1]);
function table() {
  const s = new RoomStore(sql());
  const { map } = s.startMap({ name: "Hill", ...MAP });
  s.addTiles(map, packTiles([...Array.from({ length: 8 }, (_, i) => ({ z: 0, x: i % 4, y: i >> 2, body: pic })), { z: 1, x: 0, y: 0, body: pic }, { z: 1, x: 1, y: 0, body: pic }, { z: 2, x: 0, y: 0, body: pic }]));
  const made = s.finishMap(map);
  if (!made.ok) throw new Error(made.error);
  const scene = made.value.id;
  s.changeScene(scene, { grid: { type: "square", size: 64, x: 0, y: 0, color: "#ffffff", opacity: 0.3, line: 1 } });
  s.addMinis(map, packTiles(Array.from({ length: 8 }, (_, i) => ({ z: MINI_Z, x: i % 4, y: i >> 2, body: pic }))));
  s.show(scene);
  const seats: (Seat & { got: string[] })[] = [];
  const live = new Live(s, () => seats, async (v) => ({ characters: v.characters, names: {} }));
  const sit = (v: Partial<Viewer>) => {
    const p: (typeof seats)[number] = { viewer: { email: "p@x.gr", campaign: "c", dm: false, characters: [], checked: Date.now(), look: null, ...v }, got: [], keep: (n) => void (p.viewer = n), send: (t) => void p.got.push(t), close: () => undefined };
    seats.push(p);
    live.joined(p);
    return p;
  };
  const told = (p: { got: string[] }) => p.got.map((g) => FromRoom.parse(JSON.parse(g))).flatMap((m) => (m.type === "ground" ? [m.zones] : []));
  const put = (...zones: Zone[]) => {
    const r = s.changeGround(scene, { remove: [], put: zones });
    live.changed();
    return r;
  };
  return { s, scene, live, sit, told, put };
}
describe("T1: at the table", () => {
  it("kept with the scene, gone with it; not too many", () => {
    const { s, scene, put } = table();
    expect(put(HILL, TOP)).toEqual({ ok: true, value: { edition: 1 } });
    expect(s.changeGround(scene, { remove: [TOP.id], put: [] })).toMatchObject({ value: { edition: 2 } });
    expect(s.ground(scene)).toEqual({ ok: true, value: { edition: 2, zones: [HILL] } });
    expect(s.changeGround(scene, { remove: [], put: Array.from({ length: 100 }, (_, i) => box(i + 10, 5, 0, 0, 50, 50)) })).toEqual({ ok: false, error: "too-many" });
    s.deleteScene(scene);
    expect(s.ground(scene)).toEqual({ ok: false, error: "not-found" });
    expect(Zone.safeParse({ ...HILL, points: [[0, 0], [1, 1]] }).success).toBe(false);
  });
  it("everyone's told, with no eyes and no cover: once, and again only when it changes; a scene with none says nothing", () => {
    const t = table();
    const p = t.sit({ characters: ["lyra"] });
    expect(t.told(p)).toEqual([]);
    t.put(HILL);
    t.live.changed();
    expect(t.told(p).map((z) => z.length)).toEqual([1]);
    t.s.changeGround(t.scene, { remove: [HILL.id], put: [] });
    t.live.changed();
    expect(t.told(p).map((z) => z.length)).toEqual([1, 0]);
  });
  it("with eyes, only where they've looked; the cover hides the rest; the DM's page is told by edition", () => {
    const t = table();
    // A wall down the middle of the hill; Lyra on its left.
    t.s.changeWalls(t.scene, { remove: [], put: [{ id: uid(9), kind: "wall", points: [[400, 0], [400, 512]] }] });
    t.s.setSight(t.scene, { on: true, shared: false, memory: true, ambient: "day" });
    t.s.addToken(t.scene, { x: 224, y: 224, character: "lyra" });
    t.put(HILL, PIT);
    const [p, stranger, dm] = [t.sit({ characters: ["lyra"] }), t.sit({ email: "q@x.gr", characters: ["borin"] }), t.sit({ dm: true, look: t.scene })];
    const last = t.told(p).at(-1)!;
    expect(last.map((z) => z.feet)).toEqual([10]);
    expect(Math.max(...last[0]!.lines.flat().filter((_, i) => i % 2 === 0), ...spans(last[0]!).map((r) => r[2]))).toBeLessThanOrEqual(400 + 48);
    expect(t.told(stranger)).toEqual([]);
    // Round the wall: more of it is known, and what was stays.
    const times = t.told(p).length;
    const [lyra] = t.s.table(["lyra"]).tokens;
    t.s.changeToken(lyra!.id, { x: 480, y: 224 });
    t.live.changed();
    t.live.changed();
    expect(t.told(p)).toHaveLength(times + 1);
    expect(t.told(p).at(-1)!.map((z) => z.feet).sort()).toEqual([-10, 10]);
    expect(dm.got.map((g) => FromRoom.parse(JSON.parse(g))).flatMap((m) => (m.type === "dm" ? [m.ground] : [])).at(-1)).toBe(1);
    expect(t.told(dm)).toEqual([]);
  });
});

describe("T1: drawing", () => {
  const HOW = { free: false, straight: false };
  const hand = () => {
    const done: Zone[] = [];
    let picked: string | undefined;
    const t: GroundTool = new GroundTool({ change: (c) => { for (const z of c.put) done.push(z); t.zones = [...t.zones.filter((z) => !c.put.some((p) => p.id === z.id) && !c.remove.includes(z.id)), ...c.put]; }, pick: (id) => void (t.picked = picked = id), redraw: () => undefined });
    t.grid = { type: "square", size: 100, x: 0, y: 0, color: "#ffffff", opacity: 1, line: 1 };
    const drag = (...p: Corner[]) => { t.down(p[0]!, HOW, true); for (const q of p) t.move(q, HOW); t.up(p.at(-1)!, HOW); };
    return { t, done, drag, picked: () => picked };
  };
  it("a box on the grid, a circle, a line by hand, corners; a click is none", () => {
    const h = hand();
    h.t.does = "box";
    h.drag([110, 90], [310, 220]);
    expect(h.done.at(-1)).toMatchObject({ feet: 10, points: [[100, 100], [300, 100], [300, 200], [100, 200]] });
    h.t.does = "circle";
    h.t.feet = 20;
    h.drag([500, 500], [600, 500]);
    expect([h.done.at(-1)!.feet, holds(h.done.at(-1)!.points, 595, 500), holds(h.done.at(-1)!.points, 580, 580)]).toEqual([20, true, false]);
    h.t.does = "hand";
    h.drag([500, 500], [500, 500]);
    expect(h.done).toHaveLength(2);
    h.drag(...Array.from({ length: 900 }, (_, i): Corner => [2000 + (900 + 60 * Math.sin(i / 3)) * Math.cos((i * Math.PI) / 450), 2000 + (900 + 60 * Math.sin(i / 3)) * Math.sin((i * Math.PI) / 450)]));
    expect(Zone.safeParse(h.done.at(-1)).success).toBe(true);
    expect(holds(h.done.at(-1)!.points, 2000, 2000)).toBe(true);
    h.t.does = "corners";
    for (const p of [[0, 0], [90, 0], [90, 90], [0, 0]] as Corner[]) h.t.click(p, HOW);
    expect(h.done.at(-1)!.points).toEqual([[0, 0], [90, 0], [90, 90]]);
  });
  it("one picked is moved, a corner of it too, and taken away by its key", () => {
    const h = hand();
    h.t.zones = [HILL, TOP];
    h.t.does = "pick";
    h.drag([400, 250], [400, 250]);
    expect([h.picked(), h.done.length]).toEqual([TOP.id, 0]);
    h.drag([400, 250], [420, 260]);
    expect(h.done.at(-1)).toEqual({ ...TOP, points: TOP.points.map(([x, y]) => [x + 20, y + 10]) });
    h.drag([320, 210], [310, 190]);
    expect(h.done.at(-1)!.points[0]).toEqual([310, 190]);
    expect([h.t.key("Delete"), h.t.zones.map((z) => z.id), h.t.key("Escape")]).toEqual([true, [HILL.id], false]);
  });
});

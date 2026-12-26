import { describe, expect, it } from "vitest";
import { CLOSED, FromRoom, type ToRoom } from "../../vtt/src/shared/live.js";
import { MINI_Z, SEEN_STEP, blockSeen, blockStates, note, packBits, seenOf, tokenInSight, unpackBits } from "../../vtt/src/shared/blocks.js";
import { bytesOf, cutState, OPEN, tileIndex, toText } from "../../vtt/src/shared/fog.js";
import { packTiles, tileCount, tilesAt, unpackTiles, levelsOf, type NewToken, type TileOf } from "../../vtt/src/shared/table.js";
import type { Wall } from "../../vtt/src/shared/walls.js";
import { Live, type Seat, type Viewer } from "../src/live.js";
import { RoomStore } from "../src/room.js";
import { sql } from "./fakes.js";

const SIZE = { width: 1024, height: 512 };
const pic = (n: number) => new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 0, 0, 0, n]);
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** Two rooms side by side, 4 × 2 blocks in all; a wall down the middle with a door in it. */
const WALLS: Wall[] = [
  { id: id(1), kind: "wall", points: [[512, 0], [512, 200]] },
  { id: id(2), kind: "door", points: [[512, 200], [512, 300]] },
  { id: id(3), kind: "wall", points: [[512, 300], [512, 512]] },
];
function table(on = true, shared = false, memory = true) {
  const s = new RoomStore(sql());
  const { map } = s.startMap({ name: "Two rooms", ...SIZE });
  const tiles: TileOf[] = [];
  for (let z = 0; z < levelsOf(SIZE.width, SIZE.height); z++) {
    const at = tilesAt(SIZE.width, SIZE.height, z);
    for (let y = 0; y < at.down; y++) for (let x = 0; x < at.across; x++) tiles.push({ z, x, y });
  }
  value(s.addTiles(map, packTiles(tiles.map((t) => ({ ...t, body: pic(1) })))));
  const scene = value(s.finishMap(map)).id;
  value(s.changeScene(scene, { grid: { type: "square", size: 64, x: 0, y: 0, color: "#ffffff", opacity: 0.3, line: 1 } }));
  value(s.changeWalls(scene, { remove: [], put: WALLS }));
  expect(s.setSight(scene, { on: true, shared, memory })).toEqual({ ok: false, error: "incomplete" });
  value(s.addMinis(map, packTiles(Array.from({ length: 8 }, (_, i) => ({ z: MINI_Z, x: i % 4, y: Math.floor(i / 4), body: pic(2) })))));
  value(s.setSight(scene, { on, shared, memory }));
  s.show(scene);
  const add = (x: number, y: number, more: Partial<NewToken>) => value(s.addToken(scene, { x, y, ...more })).id;
  const every = Array.from({ length: 8 }, (_, i) => ({ x: i % 4, y: Math.floor(i / 4) }));
  const gets = (who: string, small = false) => {
    const b = s.blocks(map, small, every, who);
    return b ? unpackTiles(new Uint8Array(b), 200)!.map((t) => `${t.x}${t.y}:${t.body.at(-1)}`) : [];
  };
  return { s, map, scene, add, gets, every };
}

describe("4d: what's been seen", () => {
  it("is kept bit by bit, and a block is seen when any of it is", () => {
    const s = seenOf(SIZE);
    expect(note(s, [{ x: 300, y: 10 }, { x: 400, y: 10 }, { x: 400, y: 100 }, { x: 300, y: 100 }])).toBeGreaterThan(5);
    expect(note(s, [{ x: 300, y: 10 }, { x: 400, y: 10 }, { x: 400, y: 100 }, { x: 300, y: 100 }])).toBe(0);
    const back = unpackBits(SIZE, bytesOf(toText(packBits(s))));
    expect(back.bits).toEqual(s.bits);
    expect([blockSeen(back, 1, 0), blockSeen(back, 0, 0), blockSeen(back, 1, 1)]).toEqual([true, false, false]);
    // A sliver thinner than a square still counts.
    const t = seenOf(SIZE);
    note(t, [{ x: 700, y: 257 }, { x: 760, y: 257 }, { x: 760, y: 257 + SEEN_STEP / 20 }]);
    expect(blockSeen(t, 2, 1)).toBe(true);
  });
  it("each tile's number changes with what there is of it, at every level", () => {
    const s = seenOf(SIZE);
    const none = blockStates(SIZE, s);
    expect(none.every((l) => l.every((x) => x === 0))).toBe(true);
    note(s, [{ x: 10, y: 10 }, { x: 90, y: 10 }, { x: 90, y: 90 }]);
    const one = blockStates(SIZE, s);
    expect([one[0]![0], one[0]![1], one[1]![0]! > 1, one[1]![1]]).toEqual([OPEN, 0, true, 0]);
    note(s, [{ x: 300, y: 300 }, { x: 390, y: 300 }, { x: 390, y: 390 }]);
    const two = blockStates(SIZE, s);
    expect(two[1]![0]).not.toBe(one[1]![0]);
    expect(two[2]![0]).not.toBe(one[2]![0]);
  });
  it("a token round a corner shows as soon as a good part of it does", () => {
    const room = [[{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]];
    const at = (x: number, size = 1) => tokenInSight(room, 50, { x, y: 50, size });
    expect([at(75), at(115), at(125), at(140, 2), at(175, 2)]).toEqual([true, true, false, true, false]);
  });
});

describe("4d: a player sees through their own eyes", () => {
  it("only the creatures in sight, by token and by drag", () => {
    const r = table();
    const lyra = r.add(100, 250, { character: "lyra" });
    const near = r.add(400, 100, { label: "Guard" });
    const far = r.add(700, 250, { label: "Lich" });
    const borin = r.add(900, 100, { character: "borin" });
    const p = { dm: false, characters: ["lyra"], look: null };
    expect(r.s.table(["lyra"]).tokens.map((t) => t.id)).toEqual([lyra, near]);
    expect(r.s.table(["borin"]).tokens.map((t) => t.id)).toEqual([far, borin]);
    expect(JSON.stringify(r.s.table(["lyra"]))).not.toMatch(/Lich/);
    expect([r.s.sees(p, near), r.s.sees(p, near, { x: 700, y: 100 }), r.s.sees(p, far), r.s.mayMove(p, lyra)]).toEqual([true, false, false, true]);
    expect(r.s.table(["nobody"])).toMatchObject({ tokens: [], doors: [], scene: { sight: [] } });
  });
  it("only the blocks they've seen, large or small; nothing in the ordinary way", () => {
    const r = table();
    r.add(100, 250, { character: "lyra" });
    expect(r.gets("l@x.gr")).toEqual([]);
    expect(r.s.lookAround("l@x.gr", ["lyra"])).toMatchObject({ scene: r.scene, more: true });
    // The wall in the middle is seen from this side, and its line runs along the next blocks' edge: the first of them may come.
    const got = r.gets("l@x.gr");
    expect(got.filter((k) => k.startsWith("0") || k.startsWith("1"))).toEqual(["00:1", "10:1", "01:1", "11:1"]);
    expect(got.some((k) => k.startsWith("3"))).toBe(false);
    expect(r.gets("l@x.gr", true).every((k) => k.endsWith(":2"))).toBe(true);
    expect(r.gets("someone@x.gr")).toEqual([]);
    for (let z = 0; z < 3; z++) expect([r.s.tile(r.map, z, 0, 0, false), r.s.pack(r.map, z, 0, 0, false)]).toEqual([null, null]);
    expect(r.s.tile(r.map, 0, 3, 0, true)).not.toBeNull();
    r.s.show(null);
    expect(r.gets("l@x.gr")).toEqual([]);
  });
  it("remembers where they've been, each their own; until they're made to forget", () => {
    const r = table();
    const lyra = r.add(100, 250, { character: "lyra" });
    r.s.lookAround("l@x.gr", ["lyra"]);
    value(r.s.changeToken(lyra, { x: 950 }));
    r.s.lookAround("l@x.gr", ["lyra"]);
    expect(r.gets("l@x.gr").length).toBe(8);
    expect(r.s.lookAround("l@x.gr", ["lyra"])!.more).toBe(false);
    expect(r.s.table(["lyra"]).tokens.length).toBe(1);
    r.s.forget(r.scene);
    expect(r.gets("l@x.gr")).toEqual([]);
  });
  it("without memory: only what they see now, on the screen and off it", () => {
    const r = table(true, false, false);
    const lyra = r.add(100, 250, { character: "lyra" });
    const first = r.s.lookAround("l@x.gr", ["lyra"])!;
    expect([first.more, r.s.lookAround("l@x.gr", ["lyra"])!.more, r.s.table(["lyra"]).scene!.memory]).toEqual([true, false, false]);
    value(r.s.changeToken(lyra, { x: 950 }));
    expect(r.s.lookAround("l@x.gr", ["lyra"])!.more).toBe(true);
    // The first room is gone, but for the blocks along the wall between them.
    expect(r.gets("l@x.gr").filter((k) => k.startsWith("0"))).toEqual([]);
    value(r.s.changeToken(lyra, { x: 100 }));
    expect(r.s.lookAround("l@x.gr", ["lyra"])!.bits).toBe(first.bits);
  });
  it("shared: what one sees, all do", () => {
    const r = table(true, true);
    r.add(100, 250, { character: "lyra" });
    r.add(900, 250, { character: "borin" });
    const lich = r.add(700, 100, { label: "Lich" });
    expect(r.s.table(["lyra"]).tokens.some((t) => t.id === lich)).toBe(true);
    r.s.lookAround("l@x.gr", ["lyra"]);
    expect(r.gets("b@x.gr").length).toBe(8);
  });
  it("what the cover hides stays hidden, from any eye", () => {
    const r = table();
    r.add(100, 250, { character: "lyra" });
    r.add(400, 100, { label: "Guard" });
    r.s.lookAround("l@x.gr", ["lyra"]);
    const b = new Uint8Array(tileCount(SIZE.width, SIZE.height));
    b[tileIndex(SIZE, { z: 0, x: 0, y: 0 })] = OPEN;
    b[tileIndex(SIZE, { z: 0, x: 0, y: 1 })] = cutState(1);
    value(r.s.coverTiles(r.scene, 1, true, packTiles([{ z: 0, x: 0, y: 1, body: pic(7) }])));
    value(r.s.changeCover(r.scene, { on: true, edition: 0, shapes: [{ open: true, points: [[0, 0], [256, 0], [256, 300], [0, 300]] }], states: toText(b), drew: 1 }));
    expect([r.gets("l@x.gr"), r.gets("l@x.gr", true)]).toEqual([["00:1", "01:7"], ["00:2"]]);
    expect(r.s.table(["lyra"]).tokens.map((t) => t.name)).toEqual(["Creature"]);
  });
});

describe("4d: doors", () => {
  function play(more: Partial<Wall> = {}) {
    const r = table();
    value(r.s.changeWalls(r.scene, { remove: [], put: [{ ...WALLS[1]!, ...more }] }));
    r.add(300, 250, { character: "lyra" });
    r.add(700, 250, { label: "Lich" });
    const seats: (Seat & { got: string[]; closed?: number })[] = [];
    const live = new Live(r.s, () => seats, async (v) => ({ characters: v.characters, names: {} }));
    const sit = (v: Partial<Viewer>) => {
      const s: (typeof seats)[number] = { viewer: { email: "l@x.gr", campaign: "c", dm: false, characters: [], checked: Date.now(), look: null, ...v }, got: [], keep: (n) => void (s.viewer = n), send: (t) => void s.got.push(t), close: (c) => void (s.closed = c) };
      seats.push(s);
      live.joined(s);
      return s;
    };
    const last = (s: { got: string[] }) => FromRoom.parse(JSON.parse(s.got.at(-1)!));
    return { ...r, sit, last, say: (s: Seat, m: ToRoom) => live.said(s, s, JSON.stringify(m)), door: () => (r.s.walls(r.scene) as { value: { walls: Wall[] } }).value.walls.find((w) => w.id === id(2))! };
  }
  it("a player opens one they see: they see past it at once; and shuts it again", async () => {
    const r = play();
    const p = r.sit({ characters: ["lyra"] });
    expect(r.last(p)).toMatchObject({ doors: [{ id: id(2), open: false }], tokens: [{}] });
    expect(p.got.map((g) => JSON.parse(g).type)).toEqual(["seen", "table"]);
    await r.say(p, { type: "door", door: id(2), open: true });
    expect(r.last(p)).toMatchObject({ doors: [{ open: true }], tokens: [{}, { name: "Lich" }] });
    // More of the map came with it, told before the view that shows it.
    expect(p.got.slice(-2).map((g) => JSON.parse(g).type)).toEqual(["seen", "table"]);
    await r.say(p, { type: "door", door: id(2), open: false });
    expect(r.door().open).toBe(false);
    expect((r.last(p) as { tokens: unknown[] }).tokens.length).toBe(1);
  });
  it("a locked one says so and nothing else; a secret one isn't there; nor one out of sight", async () => {
    const locked = play({ locked: true });
    const p = locked.sit({ characters: ["lyra"] });
    expect(JSON.stringify(p.got)).not.toContain("locked");
    await locked.say(p, { type: "door", door: id(2), open: true });
    expect([locked.last(p), !!locked.door().open]).toEqual([{ type: "locked" }, false]);
    const secret = play({ secret: true });
    const q = secret.sit({ characters: ["lyra"] });
    await secret.say(q, { type: "door", door: id(2), open: true });
    expect([JSON.stringify(q.got).includes(id(2)), !!secret.door().open]).toEqual([false, false]);
    const blind = play();
    const o = blind.sit({ characters: ["someone"] });
    await blind.say(o, { type: "door", door: id(2), open: true });
    expect([!!blind.door().open, o.closed]).toEqual([false, undefined]);
    expect(CLOSED.reload).toBe(4009);
  });
});

describe("4d: what's read is read once, until something changes", () => {
  it("looking again costs nothing; after a change it's as it is", () => {
    const count = { n: 0 };
    const real = sql();
    const s = new RoomStore({ exec: (q, ...v) => (q.startsWith("SELECT") && count.n++, real.exec(q, ...v)) });
    const { map } = s.startMap({ name: "Dot", width: 9, height: 9 });
    value(s.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: pic(1) }])));
    const scene = value(s.finishMap(map)).id;
    s.show(scene);
    const token = value(s.addToken(scene, { x: 1, y: 1, label: "Guard" })).id;
    s.table([]);
    const before = count.n;
    for (let i = 0; i < 10; i++) s.table([]);
    expect(count.n).toBe(before);
    value(s.changeToken(token, { x: 5 }));
    expect(s.table([]).tokens[0]!.x).toBe(5);
    value(s.changeToken(token, { hidden: true }));
    expect(s.table([]).tokens).toEqual([]);
    s.startOver();
    expect(s.table([]).tokens).toEqual([]);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import type { Bridge, Fight } from "@dnd/vtt-contract";
import { FromRoom, LIVE_VERSION, SCREEN, type Screen, type ToRoom } from "../../vtt/src/shared/live.js";
import { MINI_Z } from "../../vtt/src/shared/blocks.js";
import { KINDS, type Ambient } from "../../vtt/src/shared/lights.js";
import { packTiles, type NewToken } from "../../vtt/src/shared/table.js";
import { bounded, type Point, type Polygon } from "../../vtt/src/shared/vision.js";
import { handle, type Env } from "../src/index.js";
import { Live, type Seat, type Viewer } from "../src/live.js";
import { RoomStore, type Whose } from "../src/room.js";
import { rooms, sql } from "./fakes.js";

const pic = (n: number) => new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 0, 0, 0, n]);
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const NOW = { hp: 9, max: 9, temp: 0, ac: 10, conditions: [], size: 1 };
const DARKNESS = KINDS.find((k) => k.name === "Darkness spell")!.glow;
const M = (n: number) => `m:00000000-0000-4000-8000-00000000000${n}`;

/** One open room, 16 × 8 squares of 64 (5 feet each). Lyra stands at its left. */
function table(ambient: Ambient = "day", on = true) {
  const s = new RoomStore(sql());
  const { map } = s.startMap({ name: "Hall", width: 1024, height: 512 });
  value(s.addTiles(map, packTiles([[0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [1, 1], [2, 1], [3, 1]].map(([x, y]) => ({ z: 0, x: x!, y: y!, body: pic(1) })).concat([{ z: 1, x: 0, y: 0, body: pic(1) }, { z: 1, x: 1, y: 0, body: pic(1) }, { z: 2, x: 0, y: 0, body: pic(1) }]))));
  const scene = value(s.finishMap(map)).id;
  value(s.changeScene(scene, { grid: { type: "square", size: 64, x: 0, y: 0, color: "#ffffff", opacity: 0.3, line: 1 } }));
  value(s.addMinis(map, packTiles(Array.from({ length: 8 }, (_, i) => ({ z: MINI_Z, x: i % 4, y: Math.floor(i / 4), body: pic(2) })))));
  value(s.setSight(scene, { on, shared: false, memory: true, ambient }));
  s.show(scene);
  s.setNames({ lyra: "Lyra", borin: "Borin" });
  const add = (x: number, y: number, more: Partial<NewToken>) => value(s.addToken(scene, { x, y, ...more })).id;
  const lyra = add(32, 224, { character: "lyra" });
  const senses = (of: Record<string, number>, who = "lyra", more = {}) => void s.setVitals({ [who]: { ...NOW, ...more, senses: of } });
  const get = (id: string, who: Whose = ["lyra"]) => s.table(who).tokens.find((t) => t.id === id);
  const seats: (Seat & { got: string[] })[] = [];
  const live = new Live(s, () => seats, async (v) => ({ characters: v.characters, names: {} }));
  const sit = (v: Partial<Viewer>) => {
    const p: (typeof seats)[number] = { viewer: { email: "p@x.gr", campaign: "c", dm: false, characters: [], checked: Date.now(), look: null, ...v }, got: [], keep: (n) => void (p.viewer = n), send: (t) => void p.got.push(t), close: () => undefined };
    seats.push(p);
    live.joined(p);
    return p;
  };
  const last = (p: { got: string[] }) => {
    const m = p.got.map((g) => FromRoom.parse(JSON.parse(g))).filter((g) => g.type === "table").at(-1);
    if (m?.type !== "table") throw new Error("no view");
    return m;
  };
  return { s, scene, add, lyra, senses, get, live, sit, last, say: (p: Seat, m: ToRoom) => live.said(p, p, JSON.stringify(m)) };
}
const monster = (n: number, more = {}): Fight["order"][number] => ({ key: M(n), kind: "monster", name: "Ogre", init: 5, hp: 9, maxHp: 9, temp: 0, conditions: [], ...more });
const pc = (id: string): Fight["order"][number] => ({ key: id, kind: "pc", characterId: id, name: id, init: 9 });
const fight = (turn: string | null, order: Fight["order"], seq = 1): Fight => ({ id: "f", round: 1, turn, seq, order });

describe("4g: magical darkness", () => {
  const square: Polygon = [{ x: -100, y: -100 }, { x: 100, y: -100 }, { x: 100, y: 100 }, { x: -100, y: 100 }];
  const within = (poly: Polygon, p: Point) => poly.reduce((odd, a, i) => { const b = poly[(i + 1) % poly.length]!; return (a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x ? !odd : odd; }, false);
  it("cuts what's seen: not into it, not past it, all round it; as far as a sense reaches", () => {
    const from = { x: 0, y: 0 };
    const hole = { x: 50, y: 0, radius: 20 };
    const holed = bounded(square, from, Infinity, [hole]);
    const near = bounded(square, from, 60);
    for (let x = -97; x < 100; x += 6)
      for (let y = -97; y < 100; y += 6) {
        const far = Math.hypot(x, y);
        // By the way there: whether the line from the eye touches the circle.
        const along = Math.max(0, Math.min(1, (x * hole.x + y * hole.y) / far ** 2));
        const gap = Math.hypot(hole.x - x * along, hole.y - y * along) - hole.radius;
        if (Math.abs(gap) > 0.5) expect(within(holed, { x, y }), `${x} ${y}`).toBe(gap > 0);
        if (Math.abs(far - 60) > 0.5) expect(within(near, { x, y }), `${x} ${y}`).toBe(far < 60);
      }
    expect(bounded(square, from)).toBe(square);
  });
  it("hides what's in it and behind it, by day too, from darkvision too; not from truesight, Devil's Sight or blindsight, as far as they reach", () => {
    const t = table();
    const [inside, behind, beside] = [t.add(480, 224, {}), t.add(960, 224, {}), t.add(480, 32, {})];
    value(t.s.changeLights(t.scene, { remove: [], put: [{ ...DARKNESS, bright: 10, id: "00000000-0000-4000-8000-000000000001", x: 512, y: 256 }] }));
    const seen = () => [inside, behind, beside].map((id) => !!t.get(id));
    expect(seen()).toEqual([false, false, true]);
    t.senses({ darkvision: 120 });
    expect(seen()).toEqual([false, false, true]);
    for (const sense of ["truesight", "devil's sight", "blindsight"]) {
      t.senses({ [sense]: 120 });
      expect(seen(), sense).toEqual([true, true, true]);
      t.senses({ [sense]: 45 });
      expect(seen(), sense).toEqual([true, false, true]);
    }
  });
  it("from inside one sees nothing; a light in it lights nothing; carried, it goes along", () => {
    const t = table("dark");
    const near = t.add(160, 224, { glow: KINDS[0]!.glow });
    expect(t.get(near)).toBeTruthy();
    value(t.s.changeToken(t.lyra, { glow: DARKNESS }));
    expect(t.s.table(["lyra"]).tokens.map((x) => x.name)).toEqual(["Lyra"]);
    // Nobody is told where someone else's darkness is, only what they see.
    expect(t.s.table(["lyra"]).scene!.sight!.eyes.length).toBeGreaterThan(0);
    value(t.s.changeToken(t.lyra, { glow: null }));
    expect(t.get(near)).toBeTruthy();
  });
});

describe("4g: the invisible, the hidden and the ethereal", () => {
  it("invisible: a faint shape to others, by hand, by the sheet or by the combat; whole to truesight and blindsight in reach", () => {
    const t = table();
    const [thing, borin, ogre] = [t.add(160, 224, { invisible: true }), t.add(160, 96, { character: "borin" }), t.add(160, 352, { monster: M(1) })];
    const faint = () => [thing, borin, ogre].map((id) => t.get(id)!.faint);
    expect(faint()).toEqual(["invisible", undefined, undefined]);
    t.senses({}, "borin", { invisible: true });
    t.s.setFight(fight(null, [monster(1, { conditions: ["invisible"] })]));
    expect(faint()).toEqual(["invisible", "invisible", "invisible"]);
    for (const sense of ["truesight", "blindsight"]) {
      t.senses({ [sense]: 60 });
      expect(faint(), sense).toEqual([undefined, undefined, undefined]);
    }
    // Devil's Sight sees in darkness, and no more than that.
    t.senses({ "devil's sight": 120 });
    expect(faint()).toEqual(["invisible", "invisible", "invisible"]);
    t.senses({ truesight: 5 });
    expect(faint()).toEqual(["invisible", "invisible", "invisible"]);
    // One's own is always shown as the others have it.
    expect(t.get(borin, ["borin"])!.faint).toBe("invisible");
  });
  it("See Invisibility: the invisible whole, the ethereal as a ghost, both only where there's light to see; no illusion, no true form", () => {
    const t = table("dark");
    const [thing, ghost, mask] = [t.add(480, 224, { invisible: true }), t.add(480, 96, { ethereal: true, label: "Ghost" }), t.add(480, 352, { label: "Old Martha", truly: { as: "form", name: "The Faceless", image: null } })];
    const see = () => [thing, ghost, mask].map((id) => { const x = t.get(id); return x && [x.name, x.faint]; });
    t.senses({ "see invisibility": 100_000 });
    expect(see()).toEqual([undefined, undefined, undefined]);
    t.senses({ "see invisibility": 100_000, darkvision: 60 });
    expect(see()).toEqual([["Creature", undefined], ["Ghost", "ethereal"], ["Old Martha", undefined]]);
    t.senses({ darkvision: 60 });
    expect(see()).toEqual([["Creature", "invisible"], undefined, ["Old Martha", undefined]]);
  });
  it("a monster under a spell of invisibility, as with the condition", () => {
    const t = table();
    const ogre = t.add(160, 224, { monster: M(1) });
    for (const [effects, faint] of [[["Invisibility"], "invisible"], [["Greater Invisibility"], "invisible"], [["See Invisibility"], undefined], [["Bless"], undefined]] as const) {
      t.s.setFight(fight(null, [monster(1, { effects: [...effects] })], Math.random()));
      expect(t.get(ogre)!.faint, effects[0]).toBe(faint);
    }
  });
  it("hidden: gone from everyone else's, truesight or not; its own player still has it, and sees through it", () => {
    const t = table();
    const goblin = t.add(160, 224, { invisible: true, hidden: true });
    const borin = t.add(400, 224, { character: "borin" });
    t.senses({ truesight: 120 });
    expect(t.get(goblin)).toBeUndefined();
    value(t.s.changeToken(t.lyra, { hidden: true }));
    expect(t.get(t.lyra)).toMatchObject({ faint: "hidden", mine: true });
    expect(t.get(borin)).toBeTruthy();
    expect(JSON.stringify(t.s.table(["borin"]))).not.toContain(t.lyra);
  });
  it("on the Ethereal Plane: only truesight in reach finds it, and it alone is told of a drag", async () => {
    const t = table();
    const image = value(t.s.addImage(pic(7))).image;
    const ghost = t.add(160, 224, { ethereal: true, label: "Ghost", image, glow: KINDS[0]!.glow });
    t.add(400, 224, { character: "borin" });
    const [p, q, dm] = [t.sit({ characters: ["lyra"] }), t.sit({ email: "b@x.gr", characters: ["borin"] }), t.sit({ dm: true, look: t.scene, email: "dm@x.gr" })];
    expect(t.get(ghost)).toBeUndefined();
    t.senses({ truesight: 30 });
    t.live.changed();
    expect(t.get(ghost)).toMatchObject({ faint: "ethereal", name: "Ghost" });
    expect([!!t.s.image(image, false, ["lyra"]), !!t.s.image(image, false, ["borin"])]).toEqual([true, false]);
    await t.say(dm, { type: "drag", token: ghost, x: 180, y: 224 });
    expect(p.got.at(-1)).toContain('"drag"');
    const n = p.got.length;
    await t.say(dm, { type: "drag", token: ghost, x: 900, y: 224 });
    expect(p.got.length).toBe(n);
    expect(q.got.join("")).not.toContain(ghost);
    // Nor that its light is there.
    expect(t.s.table(["borin"]).scene!.sight!.glows).toEqual([]);
  });
});

describe("a character's token set down again", () => {
  it("stands where it's put, whatever size it was the last time", () => {
    const t = table();
    t.senses({}, "borin", { size: 2 });
    const big = t.s.token(t.add(160, 96, { character: "borin" }))!;
    expect([big.x, big.y, big.size]).toEqual([192, 128, 2]);
    t.s.deleteToken(big.id);
    t.senses({}, "borin", { size: 1 });
    const again = t.s.token(t.add(160, 96, { character: "borin" }))!;
    expect([again.x, again.y, again.size]).toEqual([160, 96, 1]);
  });
});

describe("4g: what truesight makes of things", () => {
  it("a shapechanger's own form, name and picture: to those who see it so, and nobody else hears there's one", () => {
    const t = table();
    const [mask, face] = [value(t.s.addImage(pic(8))).image, value(t.s.addImage(pic(9))).image];
    t.s.setFight(fight(null, [monster(1, { name: "Old Martha", trueName: "Doppelganger" })]));
    const id = t.add(160, 224, { monster: M(1), image: mask, truly: { as: "form", name: null, image: face } });
    t.add(160, 96, { character: "borin" });
    t.senses({ truesight: 60 });
    const [p, q] = [t.sit({ characters: ["lyra"] }), t.sit({ email: "b@x.gr", characters: ["borin"] })];
    expect(t.last(p).tokens.find((x) => x.id === id)).toMatchObject({ name: "Doppelganger", image: face });
    expect(t.last(q).tokens.find((x) => x.id === id)).toMatchObject({ name: "Old Martha", image: mask });
    for (const secret of ["Doppelganger", face, "truly", "illusion"]) expect(q.got.join(""), secret).not.toContain(secret);
    expect([!!t.s.image(face, false, ["lyra"]), !!t.s.image(face, false, ["borin"])]).toEqual([true, false]);
    value(t.s.changeToken(id, { truly: { as: "form", name: "The Faceless", image: null } }));
    expect(t.get(id)).toMatchObject({ name: "The Faceless", image: mask });
    // Another name in the combat alone, with nothing said of truesight, stays the DM's.
    value(t.s.changeToken(id, { truly: null }));
    expect(t.get(id)).toMatchObject({ name: "Old Martha" });
    // Out of reach: as to everyone.
    value(t.s.changeToken(id, { truly: { as: "form", name: "The Faceless", image: null }, x: 960 }));
    expect(t.get(id)).toMatchObject({ name: "Old Martha" });
  });
  it("an illusion, to truesight alone; blindsight isn't told", () => {
    const t = table();
    const id = t.add(160, 224, { label: "Wall of fire", truly: { as: "illusion", name: null, image: null } });
    expect(t.get(id)).not.toHaveProperty("faint");
    t.senses({ blindsight: 60 });
    expect(t.get(id)).not.toHaveProperty("faint");
    t.senses({ truesight: 60 });
    expect(t.get(id)!.faint).toBe("illusion");
  });
  it("a true picture is kept as long as its token has it, and must be there", () => {
    const t = table();
    expect(t.s.addToken(t.scene, { x: 1, y: 1, truly: { as: "form", name: null, image: "nothing" } })).toEqual({ ok: false, error: "bad-request" });
  });
});

describe("6b: the players' shared screen", () => {
  function party() {
    const t = table("dark");
    // Lyra at one end, Borin at the other: neither sees the other's end.
    const borin = t.add(992, 224, { character: "borin" });
    const [byLyra, byBorin] = [t.add(160, 224, { label: "By Lyra" }), t.add(864, 224, { label: "By Borin" })];
    const ogre = t.add(512, 480, { monster: M(1), senses: { darkvision: 15 } });
    const byOgre = t.add(512, 352, { label: "By the ogre" });
    t.senses({ darkvision: 15 });
    t.senses({ darkvision: 15 }, "borin");
    const screen = t.sit({ screen: true, email: "dm@x.gr" });
    const names = () => t.last(screen).tokens.map((x) => x.name).sort();
    const turn = (key: string | null, more = {}) => {
      t.s.setFight(fight(key, [pc("lyra"), pc("borin"), monster(1, more)], Math.random()));
      t.live.fought();
    };
    const set = (s: Partial<Screen>) => {
      t.s.setScreen({ ...SCREEN, ...s });
      t.live.changed();
    };
    return { ...t, borin, byLyra, byBorin, ogre, byOgre, screen, names, turn, set };
  }
  const ALL = ["Borin", "By Borin", "By Lyra", "Lyra"];
  it("with no combat: the whole party's eyes, or one's", () => {
    const r = party();
    expect([r.names(), r.last(r.screen).through]).toEqual([ALL, null]);
    r.set({ who: "borin" });
    expect([r.names(), r.last(r.screen).through]).toEqual([["Borin", "By Borin"], r.borin]);
    // One who isn't here: the party's.
    r.set({ who: "nobody" });
    expect(r.names()).toEqual(ALL);
  });
  it("in a combat: only the eyes of whose turn it is, at once; on a monster's, as the DM chose", () => {
    const r = party();
    r.turn(null);
    expect(r.names()).toEqual(ALL);
    r.turn("lyra");
    expect([r.names(), r.last(r.screen).through]).toEqual([["By Lyra", "Lyra"], r.lyra]);
    r.turn("borin");
    expect(r.names()).toEqual(["Borin", "By Borin"]);
    r.turn(M(1));
    expect(r.names()).toEqual(["Borin", "By Borin"]);
    r.set({ monsters: "own" });
    expect(r.names()).toEqual(["By the ogre", "Ogre"]);
    r.set({ monsters: "who" });
    expect(r.names()).toEqual(ALL);
    r.set({ turn: false });
    r.turn("lyra");
    expect(r.names()).toEqual(ALL);
    r.set({});
    expect(r.names()).toEqual(["By Lyra", "Lyra"]);
    r.s.setFight(null);
    r.live.fought();
    expect(r.names()).toEqual(ALL);
  });
  it("a character with no token on the map: it stays where it was; one in magical darkness is still on it", () => {
    const r = party();
    r.turn("borin");
    r.s.setFight(fight("mara", [pc("borin"), pc("mara"), monster(1)], 7));
    r.live.fought();
    expect(r.names()).toEqual(["Borin", "By Borin"]);
    r.s.setFight(fight(M(1), [pc("borin"), pc("mara"), monster(1)], 8));
    r.live.fought();
    expect(r.names()).toEqual(["Borin", "By Borin"]);
    r.set({ turn: false });
    value(r.s.changeToken(r.lyra, { glow: DARKNESS }));
    r.live.changed();
    expect(r.names()).toEqual(["Borin", "By Borin", "Lyra"]);
  });
  it("a hidden monster's turn isn't given away by its eyes", () => {
    const r = party();
    value(r.s.changeToken(r.ogre, { hidden: true }));
    r.turn("lyra");
    r.set({ monsters: "own" });
    r.turn(M(1));
    expect(r.names()).toEqual(["By Lyra", "Lyra"]);
    expect(r.screen.got.join("")).not.toContain(r.ogre);
  });
  it("shows only: it moves nothing, opens nothing, isn't one of the players, and its memory is its own", async () => {
    const r = party();
    r.turn("lyra");
    await r.say(r.screen, { type: "move", token: r.lyra, x: 100, y: 100 });
    await r.say(r.screen, { type: "look", scene: r.scene });
    await r.say(r.screen, { type: "numbers", of: { lyra: { ...NOW, hp: 1 } } });
    expect(r.s.token(r.lyra)).toMatchObject({ x: 32, y: 224 });
    expect(r.screen.got.every((g) => !g.includes('"type":"dm"') && !g.includes("trueName"))).toBe(true);
    const dm = r.sit({ dm: true, look: r.scene });
    expect(JSON.parse(dm.got.at(-1)!)).toMatchObject({ here: [], screen: SCREEN });
  });
  it("as players see combat: nothing of the monsters' numbers", () => {
    const r = party();
    r.turn("lyra", { name: "Ogre", trueName: "Troll", hp: 4321 });
    expect(r.screen.got.join("")).not.toMatch(/:4321\b|Troll/);
  });

  it("the eyes picked on it: any creature's in the combat, all of the party's, or as it was; till the next turn", async () => {
    const r = party();
    const eyes = () => r.screen.got.map((g) => FromRoom.parse(JSON.parse(g))).flatMap((m) => (m.type === "order" ? [m.fight] : [])).at(-1)!.order.map((e) => e.eyes);
    const see = (of: string | null) => r.say(r.screen, { type: "eyes", of });
    r.turn("lyra");
    expect(eyes()).toEqual([r.lyra, r.borin, r.ogre]);
    expect(r.last(r.screen)).toMatchObject({ picked: false, party: [{ token: r.lyra, name: "Lyra" }, { token: r.borin, name: "Borin" }] });
    await see(r.borin);
    expect([r.names(), r.last(r.screen).through, r.last(r.screen).picked]).toEqual([["Borin", "By Borin"], r.borin, true]);
    await see(r.ogre);
    expect(r.names()).toEqual(["By the ogre", "Ogre"]);
    await see("all");
    expect([r.names(), r.last(r.screen).through]).toEqual([ALL, null]);
    await see(null);
    expect(r.names()).toEqual(["By Lyra", "Lyra"]);
    await see(r.ogre);
    // The same turn told again (someone was hurt): it stays. The next one: theirs.
    r.turn("lyra", { hp: 3 });
    expect(r.names()).toEqual(["By the ogre", "Ogre"]);
    r.turn("borin");
    expect([r.names(), r.last(r.screen).picked]).toEqual([["Borin", "By Borin"], false]);
    // Not by turns: it stays till another is picked, or the DM sets it anew.
    r.set({ turn: false });
    await see(r.lyra);
    r.turn(M(1));
    expect(r.names()).toEqual(["By Lyra", "Lyra"]);
    r.set({ who: "borin" });
    expect(r.names()).toEqual(["Borin", "By Borin"]);
  });
  it("and with no combat too; never a hidden creature's, and nobody else picks", async () => {
    const r = party();
    await r.say(r.screen, { type: "eyes", of: r.lyra });
    expect(r.names()).toEqual(["By Lyra", "Lyra"]);
    const p = r.sit({ characters: ["borin"] });
    await r.say(p, { type: "eyes", of: r.borin });
    expect(r.last(r.screen).through).toBe(r.lyra);
    expect(JSON.stringify(r.last(p))).not.toMatch(/party|picked|through/);
    r.turn("lyra");
    await r.say(r.screen, { type: "eyes", of: r.ogre });
    value(r.s.changeToken(r.ogre, { hidden: true }));
    r.live.changed();
    expect([r.names(), r.last(r.screen).through]).toEqual([["By Lyra", "Lyra"], r.lyra]);
    expect(p.got.join("")).not.toContain('"eyes":"');
  });
  it("a creature on the Ethereal Plane isn't in the players' order, but for who sees it", () => {
    const r = party();
    value(r.s.changeToken(r.ogre, { ethereal: true }));
    r.turn("lyra");
    const p = r.sit({ characters: ["lyra"] });
    expect(p.got.join("") + r.screen.got.at(-1)).not.toContain("Ogre");
  });

  const RED = "11111111-1111-4111-8111-111111111111";
  let env: Env;
  beforeEach(() => {
    const red = { id: RED, name: "Red", active: true, characters: 1 };
    const bridge = { contract: async () => 2, me: async (e: string) => ({ allowed: true, admin: e === "dm@x.gr" }), campaigns: async () => ({ ok: true, value: [red] }), characters: async (e: string) => ({ ok: true, value: { campaign: red, characters: [{ id: "lyra", name: "Lyra", mine: e === "p@x.gr", version: 1 }] } }) } as unknown as Bridge;
    env = { COMPANION: bridge, ROOMS: rooms(), TEAM_DOMAIN: "t", ACCESS_AUD: "vtt", COMPANION_URL: "" } as Env;
  });
  const ask = (as: string, method: string, path: string, body?: unknown) =>
    handle(new Request(`https://vtt.example/api/campaigns/${RED}/${path}`, { method, headers: { upgrade: "websocket", origin: "https://vtt.example" }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, { access: { aud: "vtt", getIdentity: async () => ({ email: as }) } });
  it("is the DM's to open and to set, and then has no more rights than a player", async () => {
    const LIVE = `screen/live?v=${LIVE_VERSION}`;
    expect((await ask("p@x.gr", "GET", LIVE)).status).toBe(404);
    expect(JSON.parse(await (await ask("dm@x.gr", "GET", LIVE)).text())).toMatchObject({ viewer: { dm: false, screen: true, characters: [] } });
    expect((await ask("p@x.gr", "PUT", "screen", SCREEN)).status).toBeGreaterThanOrEqual(403);
    expect((await ask("dm@x.gr", "PUT", "screen", SCREEN)).status).toBe(200);
    expect((await ask("dm@x.gr", "PUT", "screen", { ...SCREEN, monsters: "all" })).status).toBe(400);
    for (const [m, path] of [["GET", "screen/scenes"], ["GET", "screen/tokens/x"], ["POST", "screen/images"], ["PUT", "screen/shown"]] as const) expect((await ask("dm@x.gr", m, path, m === "GET" ? undefined : {})).status, path).toBeGreaterThanOrEqual(400);
  });
});

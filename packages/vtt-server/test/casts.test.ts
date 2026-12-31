import { against, besideId, type Fight } from "@dnd/vtt-contract";
import { describe, expect, it } from "vitest";
import { tableRegistry } from "../../engine/test/helpers.js";
import { PlaceTool, type Put } from "../../vtt/src/PlaceTool.js";
import { Area, SeenArea, lying, onGround, spellArea, touched } from "../../vtt/src/shared/areas.js";
import { castKey, driftFor, driftOf, spellSlug, stays, thingRef } from "../../vtt/src/shared/casts.js";
import { drifted } from "../../vtt/src/shared/movement.js";
import { NO_GRID, packTiles, type Grid, type NewToken } from "../../vtt/src/shared/table.js";
import { RoomStore } from "../src/room.js";
import { sql } from "./fakes.js";

const GRID: Grid = { ...NO_GRID, type: "square", size: 100 };
const PICTURE = new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3, 4]);
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const HOW = { free: false, straight: false };
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("what stays on the map", () => {
  it("by its name, whoever's in front of it", () => {
    expect(spellSlug("Evard's Black Tentacles")).toBe(spellSlug("spell:black-tentacles"));
    for (const s of ["Web", "Moonbeam", "Stinking Cloud", "Wall of Fire", "Grease"]) expect(stays(s)).toBe(true);
    for (const s of ["Fireball", "Slow", "Hypnotic Pattern", "Bless", "Spirit Guardians"]) expect(stays(s)).toBe(false);
    expect(driftOf("Moonbeam")?.feet).toBe(60);
    expect(driftOf("Bigby's Hand")).toBe(driftOf("Arcane Hand"));
    expect(driftOf("Web")).toBeUndefined();
    expect(driftFor(besideId("lyra", thingRef("Spiritual Weapon")))).toMatchObject({ feet: 20 });
    expect([driftFor("lyra"), driftFor(besideId("lyra", "s.1")), driftFor(null)]).toEqual([undefined, undefined, undefined]);
    expect(castKey("lyra", "Mordenkainen's Sword")).toBe(castKey("lyra", "Arcane Sword"));
  });
  it("those of the content that stay have a shape to lay down", () => {
    const all = tableRegistry().list("spell").filter((s) => stays(s.name));
    expect(all.length).toBeGreaterThan(30);
    expect(all.filter((s) => !spellArea(s)).map((s) => s.name)).toEqual([]);
  });
});

describe("a spell given its place", () => {
  const tool = () => {
    const got: Put[] = [];
    let off = 0;
    const t = new PlaceTool({ feet: () => 0, put: (p) => void got.push(p), cancel: () => void off++, redraw: () => undefined });
    t.grid = GRID;
    return { t, got, off: () => off };
  };
  it("where it's clicked, on the squares; Esc gives it up", () => {
    const { t, got, off } = tool();
    t.what = { area: { shape: "cube", size: 20, color: "#ffffff", label: "Web", by: "lyra web" } };
    t.click([512, 498], HOW);
    expect(got[0]).toMatchObject({ x: 500, y: 500, area: { x: 500, y: 500, direction: 0, by: "lyra web" } });
    expect(t.key("Escape")).toBe(true);
    expect(off()).toBe(1);
    t.what = undefined;
    t.click([0, 0], HOW);
    expect(got).toHaveLength(1);
  });
  it("one out of its caster points where it's clicked", () => {
    const { t, got } = tool();
    t.what = { area: { shape: "line", size: 60, width: 10, color: "#ffffff", label: "Gust of Wind" }, from: { id: "tok", x: 150, y: 150, size: 1 } };
    t.up([150, 900], HOW);
    expect(got[0]!.area).toMatchObject({ on: "tok", direction: 180 });
  });
  it("a Moonbeam goes with its token, round its middle: 10 feet across, whatever the token's size", () => {
    const { t, got } = tool();
    t.what = { thing: 2, area: { shape: "cylinder", size: 5, tall: 40, color: "#ffffff", label: "Moonbeam", mid: true } };
    t.click([310, 290], HOW);
    expect(got[0]).toMatchObject({ x: 300, y: 300 });
    const a = { ...got[0]!.area!, on: "t" };
    const bearer = { id: "t", x: 700, y: 700, size: 2, floats: 60 };
    expect(lying(a, 100, bearer)).toMatchObject({ from: { x: 700, y: 700 }, circle: 100 });
    expect(onGround(a, 100, bearer)).toBe("all");
    const near = [bearer, { id: "in", x: 650, y: 650, size: 1 }, { id: "out", x: 550, y: 650, size: 1 }];
    expect(touched(a, near, 100).map((x) => x.id)).toEqual(["in"]);
  });
  it("whose it is, is the DM's alone", () => {
    const a = { id: uid(1), shape: "cube", size: 20, x: 0, y: 0, color: "#ffffff", by: "lyra web", shown: true };
    expect(Area.safeParse(a).success).toBe(true);
    expect(SeenArea.safeParse(a).success).toBe(false);
  });
});

describe("what a caster sends about is counted on their turn", () => {
  const fight = (turn: string): Fight => ({ id: "f", round: 1, turn, seq: 1, order: [{ key: "pc:lyra", kind: "pc", characterId: "lyra", name: "Lyra", init: 10 }, { key: "m:1", kind: "monster", name: "Ogre", init: 5, hp: 9, maxHp: 9 }] });
  const room = () => {
    const s = new RoomStore(sql());
    const { map } = s.startMap({ name: "Mill", width: 9, height: 9 });
    s.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: PICTURE }]));
    const scene = value(s.finishMap(map));
    s.show(scene.id);
    const add = (t: Partial<NewToken>) => value(s.addToken(scene.id, { x: 50, y: 50, ...t }));
    return { s, scene, me: add({ character: "lyra" }), thing: add({ character: besideId("lyra", thingRef("Spiritual Weapon")), label: "Spiritual Weapon", x: 250, y: 50 }) };
  };
  it("its way is its own, apart from its caster's; not on another's turn", () => {
    const { s, me, thing } = room();
    s.setFight(fight("pc:lyra"));
    value(s.changeToken(thing.id, { x: 550 }));
    expect(Object.keys(s.ways())).toEqual([thing.id]);
    expect(drifted(s.ways()[thing.id], 20, GRID, "five")).toBe(15);
    expect(Object.keys(s.waysOf(["lyra"]))).toEqual([thing.id]);
    expect(s.waysOf(["borin"])).toEqual({});
    value(s.changeToken(me.id, { x: 150 }));
    expect(Object.keys(s.ways()).sort()).toEqual([me.id, thing.id].sort());
    expect(s.way(thing.id, { do: "back" })).toBe(true);
    expect(s.token(thing.id)!.x).toBe(250);
    s.setFight(fight("m:1"));
    value(s.changeToken(thing.id, { x: 650 }));
    expect(s.ways()).toEqual({});
  });
  it("its area goes when its token does; players know it floats, not whose spell the area is", () => {
    const { s, scene, thing } = room();
    value(s.changeAreas(scene.id, { remove: [], put: [{ id: uid(2), shape: "cylinder", size: 5, x: 0, y: 0, color: "#ffffff", label: "Moonbeam", on: thing.id, mid: true, shown: true, by: "lyra moonbeam" }] }));
    const seen = s.table(["lyra"]);
    expect(seen.tokens.find((t) => t.id === thing.id)).toMatchObject({ floats: 20 });
    expect(seen.areas).toHaveLength(1);
    expect(JSON.stringify(seen)).not.toContain("lyra moonbeam");
    value(s.deleteToken(thing.id));
    expect(value(s.areas(scene.id)).areas).toEqual([]);
  });
});

describe("attacks against someone, by what's on them", () => {
  it("as the 2014 conditions say, near and far", () => {
    expect(against({ conditions: ["Restrained"] })).toEqual({ near: ["advantage"], far: ["advantage"] });
    expect(against({ conditions: ["prone"] })).toEqual({ near: ["advantage"], far: ["disadvantage"] });
    expect(against({ conditions: ["unconscious"] })).toEqual({ near: ["advantage"], far: ["advantage", "disadvantage"] });
    expect(against({ conditions: ["invisible", "restrained"] })!.near.sort()).toEqual(["advantage", "disadvantage"]);
    expect(against({ effects: [{ mods: { attackers: "advantage" } }] })).toEqual({ near: ["advantage"], far: ["advantage"] });
    expect([against({}), against({ conditions: ["poisoned", "charmed"] })]).toEqual([undefined, undefined]);
  });
});

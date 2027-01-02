import { describe, expect, it } from "vitest";
import { Character } from "@dnd/schema";
import { derive } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { aurasOf, aurasOfSpells, auraTo, guardOf, inAura, pastAura, within, type Aura, type Standing } from "../../vtt/src/shared/auras.js";
import { NO_GRID, packTiles, type Grid } from "../../vtt/src/shared/table.js";
import { RoomStore } from "../src/room.js";
import { sql } from "./fakes.js";
import { SIGNS, signOf } from "../../vtt/src/shared/signs.js";

const GRID: Grid = { ...NO_GRID, type: "square", size: 100 };
/** By its square; ten squares in. */
const at = (id: string, c: number, r: number, more: Partial<Standing> = {}): Standing => ({ id, x: 1050 + c * 100, y: 1050 + r * 100, size: 1, side: "hero", ...more });
const sheetless = { effects: [], toggles: [], features: [] };
const protection: Aura = { name: "Aura of Protection", feet: 10, for: "allies", color: "#f2c14e", quiet: true };

describe("E4: which auras there are", () => {
  it("a spell's, by what's concentrated on; not one a friend cast on you", () => {
    expect(aurasOf({ ...sheetless, concentration: "spell:spirit-guardians" })).toEqual([{ name: "Spirit Guardians", feet: 15, for: "foes", color: "#ffd873", halves: true }]);
    // The effect and the concentration are one aura.
    expect(aurasOf({ ...sheetless, concentration: "spell:holy-aura", effects: [{ id: "effect:holy-aura", concentration: true }] }).map((a) => a.name)).toEqual(["Holy Aura"]);
    expect(aurasOf({ ...sheetless, effects: [{ id: "effect:holy-aura", concentration: true }, { id: "other:aura-of-protection", concentration: false }] })).toEqual([]);
    expect(aurasOf({ ...sheetless, concentration: "spell:bless" })).toEqual([]);
  });
  it("a monster's, by the names of what's on it", () => {
    expect(aurasOfSpells(["Spirit Guardians", "Bless", undefined, "spirit guardians"]).map((a) => a.name)).toEqual(["Spirit Guardians"]);
    expect(aurasOfSpells(["Crusader's Mantle"]).map((a) => a.feet)).toEqual([30]);
  });
  it("a paladin's own, from the sheet: together in one circle, farther at 18th, gone while down", () => {
    const reg = tableRegistry();
    const of = (level: number, hp = 50) => {
      const ch = Character.parse({ schemaVersion: 1, ruleset: "5e-2014", race: "race:human", id: "p", name: "P", classes: [{ class: "class:paladin", level, hpRolls: [] }], abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 10, cha: 16 }, hp: { current: hp } } as never);
      const s = derive(ch, reg);
      return aurasOf({ effects: s.effects, toggles: ch.toggles, features: s.featureTags, paladin: level });
    };
    expect(of(5)).toEqual([]);
    expect(of(6)).toEqual([protection]);
    expect(of(10).map((a) => [a.name, a.feet])).toEqual([["Aura of Protection · Aura of Courage", 10]]);
    expect(of(18).map((a) => a.feet)).toEqual([30]);
    expect(of(18, 0)).toEqual([]);
  });
  it("seen by all for a character, by the DM for a monster, till said otherwise", () => {
    expect([auraTo({ character: "a" }), auraTo({ character: null }), auraTo({ character: null, aura: "all" }), auraTo({ character: "a", aura: "off" })]).toEqual(["all", "dm", "all", "off"]);
  });
});

describe("E4: who stands in them", () => {
  const paladin = at("p", 0, 0, { auras: [protection] });
  it("allies alone, two squares away also slanting, by how squares are counted", () => {
    const all = [paladin, at("near", 2, 0), at("slant", 2, 2), at("far", 3, 0), at("foe", 1, 0, { side: "foe" }), at("chair", 0, 1, { side: undefined })];
    expect(inAura(protection, paladin, all, GRID, "five")).toEqual(["near", "slant"]);
    expect(inAura(protection, paladin, all, GRID, "alternate")).toEqual(["near"]);
    expect(within(all, GRID, "five")).toEqual({ near: [{ name: "Aura of Protection", color: "#f2c14e" }], slant: [{ name: "Aura of Protection", color: "#f2c14e" }] });
  });
  it("by height too: one flying over it isn't in it", () => {
    expect(inAura(protection, paladin, [paladin, at("up", 1, 0, { height: 30 }), at("low", 1, 0, { height: 5 })], GRID, "five")).toEqual(["low"]);
    // And it's said why: Never, 20 ft up, two squares away.
    expect(pastAura(protection, paladin, [paladin, at("never", 0, 2, { height: 20 }), at("low", 1, 0), at("far", 9, 0, { height: 20 }), at("foe", 1, 1, { height: 20, side: "foe" })], 100)).toEqual([{ id: "never", up: 20 }]);
  });
  it("foes, but for the dead", () => {
    const guardians = aurasOfSpells(["Spirit Guardians"])[0]!;
    const cleric = at("c", 0, 0, { auras: [guardians] });
    expect(inAura(guardians, cleric, [cleric, at("friend", 1, 0), at("ogre", 3, 0, { side: "foe", size: 2, x: 1400, y: 1100 }), at("dead", 0, 2, { side: "foe", down: true })], GRID, "five")).toEqual(["ogre"]);
    // A monster's own is for the heroes.
    const priest = at("m", 0, 0, { side: "foe", auras: [guardians] });
    expect(inAura(guardians, priest, [priest, at("friend", 1, 0), at("goblin", 0, 1, { side: "foe" })], GRID, "five")).toEqual(["friend"]);
  });
  it("two of the same aura count once", () => {
    const two = [paladin, at("q", 1, 0, { auras: [protection] }), at("near", 0, 1)];
    expect(within(two, GRID, "five").near).toHaveLength(1);
  });
});

describe("the signs of conditions", () => {
  it("one for every condition of the rules, and one for what the DM writes", () => {
    const all = tableRegistry().list("effect").filter((e) => e.id.startsWith("condition:")).map((e) => e.name.toLowerCase());
    expect(all).toHaveLength(15);
    for (const c of all) expect(signOf(c)).toBe(SIGNS[c]);
    expect(signOf("Exhaustion 3")).toBe(SIGNS.exhaustion);
    expect(signOf("on fire").color).toBe(0x55607a);
  });
});

describe("what players get of them", () => {
  const pic = (n: number) => new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 0, 0, 0, n]);
  const value = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
    if (!r.ok) throw new Error(r.error);
    return r.value;
  };
  function table() {
    const s = new RoomStore(sql());
    const { map } = s.startMap({ name: "Hall", width: 200, height: 200 });
    value(s.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: pic(1) }])));
    const scene = value(s.finishMap(map)).id;
    value(s.changeScene(scene, { grid: { type: "square", size: 20, x: 0, y: 0, color: "#ffffff", opacity: 0.3, line: 1 } }));
    s.show(scene);
    s.setNames({ pal: "Mauros", lyra: "Lyra" });
    const add = (c: number, r: number, more: object) => value(s.addToken(scene, { x: 10 + c * 20, y: 10 + r * 20, ...more })).id;
    const M = (n: number) => `m:00000000-0000-4000-8000-00000000000${n}`;
    const ids = { pal: add(4, 4, { character: "pal" }), lyra: add(5, 4, { character: "lyra" }), priest: add(4, 5, { monster: M(1) }), goblin: add(5, 5, { monster: M(2) }) };
    const now = { hp: 9, max: 9, temp: 0, ac: 10, conditions: ["prone"], signs: ["prone", "paralyzed"], size: 1 };
    s.setVitals({ pal: { ...now, auras: [protection] }, lyra: now });
    const foe = (n: number, name: string, more = {}) => ({ key: M(n), kind: "monster" as const, name, init: 5, hp: 9, maxHp: 9, temp: 0, conditions: [], ...more });
    s.setFight({ id: "f", round: 1, turn: M(1), seq: 1, order: [foe(1, "Priest", { concentration: "Spirit Guardians" }), foe(2, "Goblin", { conditions: ["frightened"] })] });
    const seen = () => Object.fromEntries(s.table(["lyra"]).tokens.map((t) => [t.id, t]));
    return { s, ids, seen };
  }
  it("a hero's aura and who's in it; a monster's, and its conditions, only when the DM lets them", () => {
    const { s, ids, seen } = table();
    expect(seen()[ids.pal]!.auras).toEqual([protection]);
    // With whose it is: they see who bears it.
    expect(seen()[ids.lyra]!.within).toEqual([{ name: `Aura of Protection - ${seen()[ids.pal]!.name}`, color: "#f2c14e" }]);
    // A spell's condition shows on the party's.
    expect(seen()[ids.pal]!.vitals!.signs).toEqual(["prone", "paralyzed"]);
    expect(JSON.stringify(s.table(["lyra"]))).not.toMatch(/Spirit Guardians|frightened|hero|foe/);
    value(s.changeToken(ids.priest, { aura: "all" }));
    expect(seen()[ids.priest]!.auras!.map((a) => a.name)).toEqual(["Spirit Guardians"]);
    expect(seen()[ids.lyra]!.within!.map((w) => w.name.split(" - ")[0])).toEqual(["Aura of Protection", "Spirit Guardians"]);
    expect(seen()[ids.goblin]!.within).toBeUndefined();
    value(s.changeToken(ids.pal, { aura: "dm" }));
    expect(JSON.stringify(s.table(["lyra"]))).not.toContain("Aura of Protection");
  });
  it("of a bearer they don't see, nothing: not even that they stand in it", () => {
    const { s, ids, seen } = table();
    value(s.changeToken(ids.priest, { aura: "all", hidden: true }));
    expect(JSON.stringify(s.table(["lyra"]))).not.toContain("Spirit Guardians");
    expect(seen()[ids.lyra]!.within).toHaveLength(1);
  });
});

describe("E8k: what a paladin adds to the saves of those beside them", () => {
  const both: Aura = { ...protection, name: "Aura of Protection · Aura of Courage" };
  const all = [at("pal", 0, 0, { auras: [both] }), at("pal2", 0, 1, { auras: [protection] }), at("wolf", 2, 0), at("far", 5, 0), at("orc", 1, 0, { side: "foe" })];
  const tokens = [{ id: "pal", name: "Δέος", numbers: { guard: 3 } }, { id: "pal2", name: "Lyra", numbers: { guard: 5 } }, { id: "wolf", name: "Wolf" }, { id: "far", name: "Far" }, { id: "orc", name: "Orc" }];
  it("the best of them, to allies in reach", () => {
    expect(guardOf("wolf", all, tokens, GRID, "five")).toEqual({ bonus: 5, name: "Lyra's Aura of Protection" });
    expect(guardOf("wolf", all.filter((s) => s.id !== "pal2"), tokens, GRID, "five")).toEqual({ bonus: 3, name: "Δέος's Aura of Protection" });
    expect(guardOf("far", all, tokens, GRID, "five")).toBeUndefined();
    expect(guardOf("orc", all, tokens, GRID, "five")).toBeUndefined();
    // One that's down guards nobody: its page says no number.
    expect(guardOf("wolf", all, tokens.map((t) => ({ ...t, numbers: undefined })), GRID, "five")).toBeUndefined();
  });
});

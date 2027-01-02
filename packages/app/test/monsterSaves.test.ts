import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Character, CreatureDef } from "@dnd/schema";
import { derive } from "@dnd/engine";
import { CharacterLog, HybridClock } from "@dnd/store";
import { tableRegistry } from "../../engine/test/helpers.js";
import { besideFacts, besideMode, besideOps, besideRoll } from "../src/besideSaves";
import { casterLevel, costOf, dayKey, diceAt, levelsFor, magicOf, slotKey, slotsLeft } from "../src/monsterMagic";
import { choosy, statSaves } from "../src/monsterAsks";

const reg = tableRegistry();
const of = (name: string) => reg.list("creature").find((c) => c.name === name)!;
const spell = (name: string) => reg.list("spell").find((s) => s.name === name)!;

describe("E8i: a monster's slots and uses a day", () => {
  it("by its stat block: slots by level, so many a day, at will", () => {
    const g = magicOf(reg, of("Archmage"));
    expect(g.slots).toEqual({ 1: 4, 2: 3, 3: 3, 4: 3, 5: 3, 6: 1, 7: 1, 8: 1, 9: 1 });
    const bolt = spell("Lightning Bolt");
    expect(levelsFor(g, {}, bolt)).toEqual({ all: [3, 4, 5, 6, 7, 8, 9], now: 3 });
    // None of the third left: the next it has.
    expect(levelsFor(g, { spent: { [slotKey(3)]: 3 } }, bolt).now).toBe(4);
    expect(costOf(g, { spent: { [slotKey(3)]: 1 } }, bolt, 3)).toEqual({ key: "slot:3", left: 2, of: 3 });
    expect(slotsLeft(g, { spent: { [slotKey(6)]: 5 } }, 6)).toBe(0);
    expect(diceAt(bolt.damage, 5)).toBe("10d6");
    expect(casterLevel(of("Archmage"))).toBe(18);
    const drow = magicOf(reg, of("Drow"));
    expect(costOf(drow, {}, spell("Faerie Fire"), 1)).toEqual({ key: dayKey("Faerie Fire"), left: 1, of: 1 });
    expect(levelsFor(drow, {}, spell("Faerie Fire"))).toEqual({ all: [], now: 1 });
    expect(costOf(magicOf(reg, of("Djinni")), {}, spell("Thunderwave"), 1)).toBeUndefined();
    expect(magicOf(reg, of("Ogre"))).toEqual({ slots: {}, spells: {} });
  });
  it("a warlock's are all of one level; one always cast higher", () => {
    const d = { ...of("Ogre"), traits: [{ name: "Spellcasting", text: "It is a 9th-level spellcaster (spell save DC 15).\nCantrips (at will): light\n1st–5th level (2 5th-level slots): hold person, thunderwave" }, { name: "Innate Spellcasting", text: "spell save DC 15\n1/day each: fireball (5th-level version)" }] } as CreatureDef;
    const g = magicOf(reg, d);
    expect(g.slots).toEqual({ 5: 2 });
    expect(levelsFor(g, {}, spell("Thunderwave"))).toEqual({ all: [5], now: 5 });
    expect(levelsFor(g, {}, spell("Fireball")).now).toBe(5);
  });
});

describe("E8i: legendary and lair actions that ask a save", () => {
  const dragon = CreatureDef.parse({ ...of("Adult White Dragon"), legendary: { count: 3, actions: [{ name: "Detect", text: "It makes a Perception check." }, { name: "Wing Attack (Costs 2 Actions)", text: "The dragon beats its wings. Each creature within 10 feet of the dragon must succeed on a DC 19 Dexterity saving throw or take 13 (2d6 + 6) bludgeoning damage and be knocked prone." }] }, lair: { actions: [{ name: "Freezing fog", text: "Fog fills a 20-foot-radius sphere centered on a point the dragon can see within 120 feet of it. Each creature in the fog must make a DC 10 Constitution saving throw, taking 10 (3d6) cold damage on a failed save." }] } });
  it("are in its list, with what they cost", () => {
    const all = statSaves(dragon, reg.list("spell"));
    expect(all.filter((s) => s.legendary).map((s) => [s.name, s.legendary!.cost])).toEqual([["Wing Attack", 2]]);
    expect(all.filter((s) => s.lair).map((s) => s.name)).toEqual(["Freezing fog"]);
  });
  it("one of its choice doesn't take its own side by itself", () => {
    const all = statSaves(dragon, reg.list("spell"));
    expect(all.filter((s) => choosy(s)).map((s) => s.name.replace(/ \(.*/, ""))).toEqual(["Frightful Presence"]);
  });
});

describe("E8i: a summoned creature's save", () => {
  const beren = JSON.parse(readFileSync(new URL("../../../content/fixtures/beren.json", import.meta.url), "utf8"));
  const log = () => new CharacterLog(Character.parse({ ...beren, summons: [{ id: "w1", creature: "creature:wolf", group: "g", spell: "spell:conjure-animals", hp: 11 }] }), reg, new HybridClock("t"), "p");
  it("its own bonus, and how it's rolled", () => {
    const l = log();
    const f = besideFacts(l.character, reg, "s.w1")!;
    expect(f).toMatchObject({ name: "Wolf", hp: 11, saves: { dex: 2, con: 1 } });
    expect(besideMode(f, "dex", false)).toEqual({});
    expect(besideMode({ ...f, conditions: ["stunned"] }, "dex", false)).toEqual({ fails: "stunned" });
    expect(besideMode({ ...f, conditions: ["restrained"] }, "dex", false).mode).toBe("disadvantage");
    expect(besideRoll({ bonus: 2, dc: 15 }, () => 13)).toEqual({ saved: true, text: "13 + 2 = 15" });
    expect(besideFacts(l.character, reg, "s.gone")).toBeUndefined();
  });
  it("what it comes to goes on its player's sheet", () => {
    const l = log();
    const b = { damage: [{ amount: 9, type: "cold" }], onSuccess: "half" as const, effect: { instanceId: "i", effect: "condition:prone", name: "Prone", from: "x" } };
    for (const o of besideOps("s.w1", b, true)) l.record(o.type as never, o.payload as never);
    expect(besideFacts(l.character, reg, "s.w1")).toMatchObject({ hp: 7, conditions: [] });
    for (const o of besideOps("s.w1", b, false, ["prone"])) expect(o.type).toBe("summonHp");
    l.record("summonEffect" as never, besideOps("s.w1", { effect: b.effect }, false)[0]!.payload as never);
    expect(besideFacts(l.character, reg, "s.w1")!.conditions).toEqual(["prone"]);
    expect(derive(l.character, reg)).toBeTruthy();
  });
});

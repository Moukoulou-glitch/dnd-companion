import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Character, CreatureDef } from "@dnd/schema";
import { derive, newCharacter } from "@dnd/engine";
import { CharacterLog, HybridClock } from "@dnd/store";
import { tableRegistry } from "../../engine/test/helpers.js";
import { guardAura, besideFacts, besideMode, besideOps, besideRoll } from "../src/besideSaves";
import { casterLevel, costOf, dayKey, diceAt, levelsFor, magicOf, raysOf, slotKey, slotsLeft, spellAttack, spellAttacks } from "../src/monsterMagic";
import { choosy, statSaves, useOf } from "../src/monsterAsks";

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

describe("E8j: a breath is marked used", () => {
  it("by what its stat block says of it, two breaths together", () => {
    expect(useOf("Cold Breath (Recharge 5–6)")).toEqual({ recharge: "5–6" });
    expect(useOf("Howl (Recharge 6)")).toEqual({ recharge: "6" });
    expect(useOf("Dreadful Glare (2/Day)")).toEqual({ uses: 2 });
    expect(useOf("Whirl (Recharges after a Short or Long Rest)")).toEqual({ uses: 1, rest: true });
    expect(useOf("Bite")).toBeUndefined();
    const two = statSaves(of("Adult Brass Dragon"), []).filter((s) => / Breath$/.test(s.name));
    expect(two).toHaveLength(2);
    expect(new Set(two.map((s) => s.of)).size).toBe(1);
    expect(useOf(two[0]!.of!)).toEqual({ recharge: "5–6" });
  });
});

describe("E8i: a summoned creature's save", () => {
  const beren = JSON.parse(readFileSync(new URL("../../../content/fixtures/beren.json", import.meta.url), "utf8"));
  const log = () => new CharacterLog(Character.parse({ ...beren, summons: [{ id: "w1", creature: "creature:wolf", group: "g", spell: "spell:conjure-animals", hp: 11 }] }), reg, new HybridClock("t"), "p");
  it("its own bonus, and how it's rolled", () => {
    const l = log();
    const f = besideFacts(l.character, reg, "s.w1")!;
    expect(f).toMatchObject({ name: "Wolf", hp: 11, saves: { dex: { bonus: 2 }, con: { bonus: 1 } } });
    expect(besideMode(f, "dex", false)).toEqual({});
    expect(besideMode({ ...f, conditions: ["stunned"] }, "dex", false)).toEqual({ fails: "stunned" });
    expect(besideMode({ ...f, conditions: ["restrained"] }, "dex", false)).toMatchObject({ mode: "disadvantage" });
    expect(besideRoll({ bonus: 2, dc: 15 }, () => 13)).toEqual({ saved: true, text: "13 + 2 = 15" });
    expect(besideFacts(l.character, reg, "s.gone")).toBeUndefined();
    // Bless on it: a d4 with its save; Bane takes one off; Haste gives its Dexterity saves advantage.
    for (const effect of ["effect:bless", "effect:haste"]) l.record("summonEffect" as never, { id: "w1", effect, add: true } as never);
    const g = besideFacts(l.character, reg, "s.w1")!;
    expect(g.saves.con).toEqual({ bonus: 1, dice: [{ name: "Bless", value: "1d4" }] });
    expect(besideMode(g, "dex", false)).toMatchObject({ mode: "advantage", why: "Haste" });
    expect(besideRoll({ bonus: 1, dc: 15, dice: g.saves.con!.dice! }, (n) => (n === 20 ? 11 : 3))).toEqual({ saved: true, text: "11 + 1 + 3 (Bless) = 15" });
    expect(besideRoll({ bonus: 1, dc: 15, dice: [{ name: "Bane", value: "-1d4" }] }, (n) => (n === 20 ? 16 : 3))).toEqual({ saved: false, text: "16 + 1 − 3 (Bane) = 14" });
    l.record("summonEffect" as never, { id: "w1", effect: "effect:bane", add: true } as never);
    expect(besideFacts(l.character, reg, "s.w1")!.saves.con!.dice).toEqual(expect.arrayContaining([{ name: "Bane", value: "-1d4" }]));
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

describe("E8j: a companion's save", () => {
  it("a drake's, with Bless; what it takes is on its ranger's sheet", () => {
    const c = newCharacter({ id: "d", name: "D", race: "race:human", class: "class:ranger", abilities: { str: 12, dex: 16, con: 14, int: 10, wis: 16, cha: 8 } }, reg);
    c.classes[0] = { ...c.classes[0]!, level: 5, subclass: "subclass:drakewarden" };
    const l = new CharacterLog(c, reg, new HybridClock("t"), "p");
    l.record("summonCompanion", { companion: "drake", form: "fire" });
    const f = besideFacts(l.character, reg, "c.drake")!;
    expect(f.hp).toBeGreaterThan(10);
    expect(typeof f.saves.dex!.bonus).toBe("number");
    l.record("companionEffect", { companion: "drake", effect: "effect:bless", add: true });
    expect(besideFacts(l.character, reg, "c.drake")!.saves.dex).toEqual({ ...f.saves.dex, dice: [{ name: "Bless", value: "1d4" }] });
    const breath = { damage: [{ amount: 10, type: "cold" }], onSuccess: "half" as const, effect: { instanceId: "i", effect: "condition:prone", name: "Prone", from: "x" } };
    for (const o of besideOps("c.drake", breath, false)) l.record(o.type as never, o.payload as never);
    expect(besideFacts(l.character, reg, "c.drake")).toMatchObject({ hp: f.hp - 10, conditions: ["prone"] });
    // It's immune to what it's made of.
    for (const o of besideOps("c.drake", { ...breath, damage: [{ amount: 10, type: "fire" }] }, true)) l.record(o.type as never, o.payload as never);
    expect(besideFacts(l.character, reg, "c.drake")!.hp).toBe(f.hp - 10);
  });
});

describe("E8k: a monster's spells with an attack roll", () => {
  it("its to hit, by the stat block; dice by the slot, or by its level", () => {
    const mage = of("Archmage");
    const all = spellAttacks(magicOf(reg, mage), mage, reg.list("spell"));
    expect(all.map((x) => [x.spell.name, x.toHit])).toEqual(expect.arrayContaining([["Fire Bolt", 9], ["Shocking Grasp", 9]]));
    const bolt = all.find((x) => x.spell.name === "Fire Bolt")!;
    expect(spellAttack(bolt, 0, casterLevel(mage), 5)).toMatchObject({ kind: "ranged", toHit: 9, dice: "4d10", bonus: 0, type: "fire", reach: { feet: 120, ranged: true }, spell: { level: 0 } });
    expect(spellAttack({ spell: spell("Inflict Wounds"), toHit: 5 }, 3, 5, 3)).toMatchObject({ kind: "melee", dice: "5d10", reach: { feet: 5 } });
    const weapon = spellAttack({ spell: spell("Spiritual Weapon"), toHit: 5 }, 4, 5, 3);
    expect(weapon).toMatchObject({ dice: "2d8", bonus: 3 });
    expect(weapon.reach).toBeUndefined();
    expect(spellAttacks(magicOf(reg, of("Ogre")), of("Ogre"), reg.list("spell"))).toEqual([]);
  });
  it("rays and beams", () => {
    expect([2, 3, 5].map((l) => raysOf(spell("Scorching Ray"), l, 9))).toEqual([3, 4, 6]);
    expect([1, 5, 17].map((l) => raysOf(spell("Eldritch Blast"), 0, l))).toEqual([1, 2, 4]);
    expect(raysOf(spell("Guiding Bolt"), 3, 9)).toBe(1);
  });
});

describe("E8k: a paladin's aura", () => {
  it("from 6th level, while they're up, as far as their level says", () => {
    const pal = (level: number, cha = 16) => {
      const c = newCharacter({ id: "p", name: "P", race: "race:half-orc", class: "class:paladin", abilities: { str: 16, dex: 10, con: 14, int: 8, wis: 10, cha } }, reg);
      c.classes[0] = { ...c.classes[0]!, level };
      return c;
    };
    expect(guardAura(pal(5), reg)).toBeUndefined();
    expect(guardAura(pal(6), reg)).toEqual({ feet: 10, bonus: 3 });
    expect(guardAura(pal(18, 8), reg)).toEqual({ feet: 30, bonus: 1 });
    expect(guardAura({ ...pal(6), effects: [{ id: "u", effect: "condition:unconscious" }] } as never, reg)).toBeUndefined();
  });
});

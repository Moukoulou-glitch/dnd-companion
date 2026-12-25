import { describe, expect, it } from "vitest";
import { Character } from "@dnd/schema";
import { derive } from "@dnd/engine";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";
import { tableRegistry } from "../../engine/test/helpers.js";

const reg = tableRegistry();
const pc = (items: { item: string; attuned?: boolean }[], cls = "class:fighter", level = 5) => {
  let t = 1_700_000_000_000;
  const c = Character.parse({ id: "c", schemaVersion: 1, ruleset: "5e-2014", name: "C", abilities: { str: 16, dex: 14, con: 14, int: 14, wis: 14, cha: 14 }, race: "race:human", classes: [{ class: cls, level }], hp: { current: 30, temp: 0 }, inventory: items.map((i, k) => ({ id: `i${k}`, quantity: 1, equipped: true, attuned: false, ...i })) });
  const log = new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
  return { log, sheet: () => derive(log.character, reg) };
};
const attack = (s: ReturnType<typeof derive>, name: string) => s.attacks.find((a) => a.name === name)!;

describe("L10: magic that needs attunement", () => {
  it("a +3 sword is a plain sword until attuned, and says why", () => {
    const off = pc([{ item: "item:vorpal-sword" }]).sheet();
    const on = pc([{ item: "item:vorpal-sword", attuned: true }]).sheet();
    expect(attack(on, "Vorpal Sword").attack.total - attack(off, "Vorpal Sword").attack.total).toBe(3);
    expect(attack(on, "Vorpal Sword").damage.bonus.total - attack(off, "Vorpal Sword").damage.bonus.total).toBe(3);
    expect(off.warnings.join()).toMatch(/Vorpal Sword: not attuned, so its \+3 doesn't apply/);
    expect(on.warnings.join()).not.toMatch(/not attuned/);
  });
  it("armor too; one without attunement keeps its bonus", () => {
    expect(pc([{ item: "item:demon-armor" }]).sheet().ac.total).toBe(18);
    expect(pc([{ item: "item:demon-armor", attuned: true }]).sheet().ac.total).toBe(19);
    expect(pc([{ item: "item:elven-chain" }]).sheet().ac.total).toBe(16);
  });
  it("two copies of one item: said", () => {
    expect(pc([{ item: "item:ring-of-protection", attuned: true }, { item: "item:ring-of-protection", attuned: true }]).sheet().warnings.join()).toMatch(/only one copy/);
  });
});

describe("L10: creatures an item calls while you concentrate", () => {
  for (const [item, action] of [["item:elemental-gem-emerald", "elemental-gem-emerald"], ["item:bowl-of-commanding-water-elementals", "bowl-of-commanding-water-elementals"], ["item:ring-of-djinni-summoning", "ring-of-djinni-summoning"]] as const)
    it(`${action}: concentration for an hour`, () => {
      const { log } = pc([{ item, attuned: true }]);
      log.record("useAction", { action });
      expect(log.character.concentration).toMatchObject({ spell: `feature:${action}`, minutes: 60 });
      expect(log.character.effects).toEqual([]);
    });
  it("an elemental stays, hostile, when it breaks; a djinni goes", () => {
    const a = pc([{ item: "item:elemental-gem-emerald" }]);
    a.log.record("useAction", { action: "elemental-gem-emerald" });
    a.log.record("summon", { spell: "summon:elemental-water", group: "g", creatures: [{ creature: "creature:water-elemental", count: 1 }] });
    expect(a.log.record("endConcentration", {}).join(" ")).toMatch(/turns hostile/);
    expect(a.log.character.summons).toHaveLength(1);
    const b = pc([{ item: "item:ring-of-djinni-summoning", attuned: true }]);
    b.log.record("useAction", { action: "ring-of-djinni-summoning" });
    b.log.record("summon", { spell: "summon:ring-of-djinni-summoning", group: "g", creatures: [{ creature: "creature:djinni", count: 1 }], concentration: true });
    b.log.record("endConcentration", {});
    expect(b.log.character.summons).toHaveLength(0);
  });
});

describe("L10: a class's own focus raises that class's DC and attack", () => {
  for (const [item, cls] of [["rod-of-the-pact-keeper", "warlock"], ["amulet-of-the-devout", "cleric"], ["amulet-of-the-devout", "paladin"], ["bloodwell-vial", "sorcerer"], ["arcane-grimoire", "wizard"], ["rhythm-makers-drum", "bard"], ["moon-sickle", "druid"], ["moon-sickle", "ranger"]] as const)
    it(`${item} for a ${cls}, not for others`, () => {
      const dc = (c: string, on: boolean) => { const s = pc(on ? [{ item: `item:${item}-2`, attuned: true }] : [], `class:${c}`).sheet().spellcasting[0]!; return [s.saveDc.total, s.attack.total]; };
      const [d0, a0] = dc(cls, false);
      expect(dc(cls, true)).toEqual([d0! + 2, a0! + 2]);
      const other = cls === "wizard" ? "sorcerer" : "wizard";
      expect(dc(other, true)).toEqual(dc(other, false));
    });
});

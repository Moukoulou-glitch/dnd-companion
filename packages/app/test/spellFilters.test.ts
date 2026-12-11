import { describe, expect, it } from "vitest";
import { tableRegistry } from "../../engine/test/helpers.js";
import { matchesFilters, spellFacts } from "../src/spellFilters.js";

const reg = tableRegistry();
const summons = new Set(reg.list("summon").flatMap((x) => ("spell" in x && typeof x.spell === "string" ? [x.spell] : [])));
const facts = (id: string) => spellFacts(reg.find(id, "spell")!, summons);

describe("Spell filters: what each spell is", () => {
  it("Fireball: fire damage, a DEX save, an area, an action, evocation", () => {
    const f = facts("spell:fireball");
    for (const k of ["dmg:fire", "role:damage", "save", "save:dex", "area", "time:action", "school:evocation", "dur:instant", "noconc"]) expect(f.has(k), k).toBe(true);
    expect(f.has("role:buff")).toBe(false);
  });
  it("Hold Person: a WIS save, paralyzed, debuff and control, concentration", () => {
    const f = facts("spell:hold-person");
    for (const k of ["save:wis", "cond:paralyzed", "role:debuff", "role:control", "conc"]) expect(f.has(k), k).toBe(true);
    expect(f.has("role:damage")).toBe(false);
  });
  it("Bless: a buff; Cure Wounds: healing, touch; Healing Word: a bonus action", () => {
    expect(facts("spell:bless").has("role:buff")).toBe(true);
    expect(facts("spell:cure-wounds").has("role:healing")).toBe(true);
    expect(facts("spell:cure-wounds").has("range:touch")).toBe(true);
    expect(facts("spell:healing-word").has("time:bonus")).toBe(true);
  });
  it("Fire Bolt: a spell attack; Shield: a reaction; Detect Magic: a ritual", () => {
    expect(facts("spell:fire-bolt").has("attack")).toBe(true);
    expect(facts("spell:shield").has("time:reaction")).toBe(true);
    expect(facts("spell:detect-magic").has("ritual")).toBe(true);
  });
  it("Conjure Animals and Find Familiar: summoning", () => {
    expect(facts("spell:conjure-animals").has("role:summon")).toBe(true);
    expect(facts("spell:find-familiar").has("role:summon")).toBe(true);
  });
  it("any of a group, all of the groups", () => {
    const fb = facts("spell:fireball");
    expect(matchesFilters(fb, ["dmg:fire", "dmg:cold"])).toBe(true);
    expect(matchesFilters(fb, ["dmg:fire", "time:bonus"])).toBe(false);
    expect(matchesFilters(fb, ["save", "save:wis"])).toBe(false);
    expect(matchesFilters(fb, ["save", "save:dex"])).toBe(true);
  });
});

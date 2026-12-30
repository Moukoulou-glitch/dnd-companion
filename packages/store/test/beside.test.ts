import { describe, expect, it } from "vitest";
import { besideLines, besideOf, combatLines, derive, newCharacter, spiritId } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";

const reg = tableRegistry();
let t = 1_860_000_000_000;
const druid = () => {
  const c = newCharacter({ id: "d", name: "D", race: "race:human", class: "class:druid", abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 16, cha: 10 } }, reg);
  c.classes[0] = { ...c.classes[0]!, level: 7, subclass: "subclass:circle-of-wildfire" };
  return new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
};
const all = (l: CharacterLog) => besideOf(l.character, derive(l.character, reg), reg);

describe("S1: who fights beside a character", () => {
  it("a spirit that shares its summoner's initiative: right after them, with its own numbers", () => {
    const l = druid();
    expect(all(l)).toEqual([]);
    l.record("summon", { spell: "spell:summon-undead", group: "g", creatures: [{ creature: spiritId("summon:summon-undead", "ghostly", 3, 7, 15), count: 1 }], concentration: true });
    const [b] = all(l);
    expect(b).toMatchObject({ ref: `s.${l.character.summons[0]!.id}`, group: "g.g", turn: "after", hp: 30, max: 30, size: "Medium", ac: 14 });
    expect(b!.speeds.fly).toBe(40);
    expect(combatLines(all(l))).toEqual([{ group: "g.g", name: b!.name, init: null, after: true, members: [{ ref: b!.ref, name: b!.name }] }]);
  });
  it("gone with the concentration that held it", () => {
    const l = druid();
    l.record("castSpell", { spell: "spell:conjure-animals", list: "druid", level: 3, using: "slot" });
    l.record("summon", { spell: "spell:conjure-animals", group: "w", creatures: [{ creature: "creature:wolf", count: 2 }], concentration: true });
    expect(all(l)).toHaveLength(2);
    l.record("endConcentration", {});
    expect(all(l)).toEqual([]);
  });
  it("a pack is one line, on the initiative it rolled for all; one that falls leaves it, the names of the others stay", () => {
    const l = druid();
    l.record("summon", { spell: "spell:conjure-animals", group: "w", creatures: [{ creature: "creature:wolf", count: 3 }], concentration: true });
    l.record("startCombat", {});
    l.record("summonInitiative", { group: "w", value: 13 });
    expect(all(l).map((b) => b.name)).toEqual(["Wolf 1", "Wolf 2", "Wolf 3"]);
    expect(besideLines(all(l))).toMatchObject([{ name: "Wolf ×3", turn: "own", init: 13 }]);
    l.record("summonHp", { id: l.character.summons[1]!.id, damage: 99 });
    expect(besideLines(all(l))).toMatchObject([{ name: "Wolf ×2", members: [{ name: "Wolf 1" }, { name: "Wolf 3" }] }]);
  });
  it("those with an initiative each are a line each; a steed goes with its rider: on the map, not in the order", () => {
    const l = druid();
    l.record("summon", { spell: "spell:find-steed", group: "s", creatures: [{ creature: "creature:warhorse", count: 1 }] });
    expect(all(l)[0]).toMatchObject({ turn: "with", size: "Large" });
    expect(combatLines(all(l))).toEqual([]);
    const own = reg.list("summon").find((s) => s.initiative === "own" && s.spell)!;
    l.record("summon", { spell: own.spell!, group: "e", creatures: [{ creature: "creature:wolf", count: 2 }] });
    expect(combatLines(all(l)).map((x) => x.members.length)).toEqual([1, 1]);
  });
  it("a companion that's out, by its own rule; its conditions as they are", () => {
    const l = druid();
    l.record("setCompanion", { companion: "wildfire-spirit", form: "wildfire-spirit" });
    l.record("companionEffect", { companion: "wildfire-spirit", effect: "condition:prone", add: true });
    expect(all(l)).toMatchObject([{ ref: "c.wildfire-spirit", turn: "after", effects: [{ id: "condition:prone" }] }]);
    l.record("dismissCompanion", { companion: "wildfire-spirit", how: "away" });
    expect(all(l)).toEqual([]);
  });
});

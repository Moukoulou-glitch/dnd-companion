import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { describeAnswer, hasEvasion, saveDamage, type Ask, type AskSave } from "../src/partyAsks.js";

const reg = tableRegistry();
const burst: AskSave = { kind: "save", what: "Ember Burst", ability: "dex", dc: 15, damage: [{ amount: 21, type: "fire" }], onSuccess: "half" };

describe("29d: Evasion on party saves", () => {
  it("a 7th-level rogue or monk has it; a 6th-level rogue and a wizard don't", () => {
    const mk = (cls: string, level: number) => {
      const c = newCharacter({ id: cls, name: cls, race: "race:human", class: cls, abilities: { str: 10, dex: 16, con: 12, int: 10, wis: 12, cha: 10 } }, reg);
      c.classes = [{ class: cls, level }];
      return derive(c, reg);
    };
    expect(hasEvasion(mk("class:rogue", 7))).toBe(true);
    expect(hasEvasion(mk("class:monk", 7))).toBe(true);
    expect(hasEvasion(mk("class:rogue", 6))).toBe(false);
    expect(hasEvasion(mk("class:wizard", 9))).toBe(false);
  });
  it("a Dexterity save for half: none on a success, half on a failure; other saves as before", () => {
    expect(saveDamage(burst, true, true)).toEqual([]);
    expect(saveDamage(burst, false, true)).toEqual([{ amount: 10, type: "fire" }]);
    expect(saveDamage(burst, false, false)).toEqual([{ amount: 21, type: "fire" }]);
    expect(saveDamage({ ...burst, ability: "con" }, false, true)).toEqual([{ amount: 21, type: "fire" }]);
    expect(saveDamage({ ...burst, onSuccess: "none" }, false, true)).toEqual([{ amount: 21, type: "fire" }]);
    const a: Ask = { id: "a", fromId: "f", fromName: "Lysa", targetId: "t", targetName: "Nim", kind: "save", at: 0, deadline: 0, targetSeen: true, fromSeen: false, body: burst, answer: { success: false, evasion: true, used: [] } };
    expect(describeAnswer(a, () => "Dexterity")).toBe("Ember Burst: Nim's Dexterity save vs DC 15, failed: 10 fire damage (Evasion).");
  });
});

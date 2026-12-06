import { describe, expect, it } from "vitest";
import { newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";

const reg = tableRegistry();
let t = 1_899_000_000_000;
const wiz = () => {
  const c = newCharacter({ id: "w", name: "W", race: "race:human", class: "class:wizard", abilities: { str: 8, dex: 14, con: 14, int: 18, wis: 12, cha: 10 } }, reg);
  c.classes = [{ class: "class:wizard", level: 10 }];
  c.hp = { current: 50, temp: 0 };
  c.spells = [
    { spell: "spell:hold-person", list: "wizard", prepared: true },
    { spell: "spell:fireball", list: "wizard", prepared: true },
  ];
  return new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
};

describe("29ag: a spell going off from Glyph of Warding", () => {
  it("spends no slot, no part of the turn, and takes no concentration (a tag shows its time)", () => {
    const l = wiz();
    l.record("castSpell", { spell: "spell:fireball", list: "wizard", level: 3, using: "slot" });
    expect(l.character.concentration).toBeUndefined();
    l.record("startCombat", {});
    const notes = l.record("castSpell", { spell: "spell:hold-person", list: "wizard", level: 3, using: "none", released: "Glyph of Warding" });
    expect(l.character.slotsUsed["3"]).toBe(1);
    expect(l.character.combat?.action).toBe(0);
    expect(l.character.concentration).toBeUndefined();
    expect(notes.join(" ")).toMatch(/goes off from Glyph of Warding: no slot spent now, and no concentration/);
    expect(l.character.effects.some((e) => /^Hold Person/.test(e.custom?.name ?? "") && e.rounds === 10)).toBe(true);
  });
  it("leaves the concentration you hold as it was", () => {
    const l = wiz();
    l.record("castSpell", { spell: "spell:hold-person", list: "wizard", level: 2, using: "slot" });
    l.record("castSpell", { spell: "spell:fireball", list: "wizard", level: 5, using: "none", released: "Glyph of Warding" });
    expect(l.character.concentration?.spell).toBe("spell:hold-person");
    expect(l.character.slotsUsed["5"] ?? 0).toBe(0);
  });
  it("an older cast without it is unchanged: the slot and the action are spent", () => {
    const l = wiz();
    l.record("startCombat", {});
    l.record("castSpell", { spell: "spell:hold-person", list: "wizard", level: 2, using: "slot" });
    expect(l.character.slotsUsed["2"]).toBe(1);
    expect(l.character.combat?.action).toBe(1);
    expect(l.character.concentration?.spell).toBe("spell:hold-person");
  });
});

import { describe, expect, it } from "vitest";
import { newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";

const reg = tableRegistry();
let t = 1_898_000_000_000;
const wiz = () => {
  const c = newCharacter({ id: "w", name: "W", race: "race:human", class: "class:wizard", abilities: { str: 8, dex: 14, con: 14, int: 18, wis: 12, cha: 10 } }, reg);
  c.classes = [{ class: "class:wizard", level: 10 }];
  c.hp = { current: 50, temp: 0 };
  c.spells = [{ spell: "spell:animate-objects", list: "wizard", prepared: true }];
  return new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
};

describe("29y: casting the same concentration spell again", () => {
  it("ends the first casting: what it summoned disappears, the new ones stay", () => {
    const l = wiz();
    l.record("castSpell", { spell: "spell:animate-objects", list: "wizard", level: 5, using: "slot" });
    l.record("summon", { spell: "spell:animate-objects", group: "a", concentration: true, creatures: [{ creature: "creature:animated-object-tiny", count: 2 }, { creature: "creature:animated-object-huge", count: 1 }] });
    expect(l.character.summons).toHaveLength(3);
    l.record("castSpell", { spell: "spell:animate-objects", list: "wizard", level: 5, using: "slot" });
    expect(l.character.summons).toHaveLength(0);
    expect(l.character.summons).toHaveLength(0);
    l.record("summon", { spell: "spell:animate-objects", group: "b", concentration: true, creatures: [{ creature: "creature:animated-object-small", count: 1 }] });
    expect(l.character.summons.map((s) => s.group)).toEqual(["b"]);
    expect(l.character.concentration?.spell).toBe("spell:animate-objects");
  });
  it("Animate Objects counts a Medium object as two, a Large as four, a Huge as eight", () => {
    expect(reg.find("summon:animate-objects", "summon")!.weights).toEqual({ "creature:animated-object-medium": 2, "creature:animated-object-large": 4, "creature:animated-object-huge": 8 });
  });
});

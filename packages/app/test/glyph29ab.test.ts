import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "@dnd/engine";
import { CharacterLog, HybridClock } from "@dnd/store";
import { tableRegistry } from "../../engine/test/helpers.js";

const reg = tableRegistry();
let t = 1_901_000_000_000;
const wiz = () => {
  const c = newCharacter({ id: "w", name: "W", race: "race:human", class: "class:wizard", abilities: { str: 10, dex: 16, con: 14, int: 16, wis: 10, cha: 10 } }, reg);
  c.classes = [{ class: "class:wizard", level: 7 }];
  c.spells = [{ spell: "spell:booming-blade", list: "wizard", prepared: true }];
  return new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
};

describe("29ab: a use that ends its own tag", () => {
  it("Booming Blade: rolling 'the target moved' ends the tag", () => {
    const l = wiz();
    l.record("castSpell", { spell: "spell:booming-blade", list: "wizard", level: 0, using: "none", selfEffect: true });
    expect(l.character.effects.some((e) => e.effect === "effect:booming-blade")).toBe(true);
    const notes = l.record("useAction", { action: "booming-blade-moved", rolled: 7 });
    expect(l.character.effects.some((e) => e.effect === "effect:booming-blade")).toBe(false);
    expect(notes.join(" ")).toMatch(/Booming Blade ends/);
  });
  it("what a written spell holds is kept on its tag (Glyph of Warding's stored spell)", () => {
    const l = wiz();
    l.record("addEffect", { instanceId: "g1", effect: "custom", custom: { name: "Glyph of Warding: Fireball", modifiers: [], text: "It goes off when: the chest is opened" }, inscribed: { spell: { spell: "spell:fireball", list: "wizard", level: 3 } } });
    expect(l.character.effects.find((e) => e.id === "g1")!.inscribed).toEqual({ spell: { spell: "spell:fireball", list: "wizard", level: 3 } });
    expect(derive(l.character, reg).effects.find((e) => e.instanceId === "g1")!.name).toBe("Glyph of Warding: Fireball");
  });
});

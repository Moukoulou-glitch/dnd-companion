import { describe, expect, it } from "vitest";
import { commandWord, derive, newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { FALLS_SINCE } from "../src/apply.js";
import { HybridClock } from "../src/clock.js";
import { CharacterLog } from "../src/log.js";

const reg = tableRegistry();
const fighter = (from = FALLS_SINCE) => {
  let t = from;
  const c = newCharacter({ id: "f", name: "F", race: "race:human", class: "class:fighter", abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 10 } }, reg);
  c.hp.current = derive(c, reg).hpMax.total;
  return new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
};
const on = (l: CharacterLog) => l.character.effects.map((e) => e.effect);

describe("dropping to 0 hit points", () => {
  it("is falling unconscious and prone; healed in a fight, one wakes prone; undone, as before", () => {
    const l = fighter();
    l.record("startCombat", {});
    const notes = l.record("damage", { amount: l.character.hp.current });
    expect(on(l)).toEqual(["condition:unconscious"]);
    expect(derive(l.character, reg).effects[0]!.includes.map((i) => i.id)).toContain("condition:prone");
    expect(notes.join(" ")).toContain("let go of what you're holding");
    l.record("heal", { amount: 4 });
    expect(on(l)).toEqual(["condition:prone"]);
  });
  it("out of a fight one just wakes", () => {
    const l = fighter();
    l.record("damage", { amount: l.character.hp.current });
    l.record("heal", { amount: 4 });
    expect(on(l)).toEqual([]);
  });
  it("an Animated Shield falls with its bearer, or once they're paralyzed", () => {
    for (const end of ["fall", "paralyzed"]) {
      const l = fighter();
      l.record("addItem", { instanceId: "s", item: "item:animated-shield" } as never);
      l.record("setItem", { instanceId: "s", equipped: true, attuned: true } as never);
      l.record("useAction", { action: "animated-shield" });
      expect(l.character.toggles).toContain("animated-shield");
      if (end === "fall") l.record("damage", { amount: l.character.hp.current });
      else l.record("addEffect", { instanceId: "p", effect: "condition:paralyzed" });
      expect(l.character.toggles).not.toContain("animated-shield");
    }
  });
  it("a fall from before this came is replayed as it was", () => {
    const l = fighter(FALLS_SINCE - 1_000_000);
    l.record("startCombat", {});
    l.record("damage", { amount: l.character.hp.current });
    l.record("heal", { amount: 4 });
    expect(on(l)).toEqual([]);
  });
});
describe("a Dancing Sword and an Animated Shield", () => {
  it("hover only once their word is spoken, as a bonus action, however the item was made", () => {
    const l = fighter();
    l.record("addItem", { instanceId: "s", item: "item:longsword", name: "Dancing Sword" } as never);
    l.record("setItem", { instanceId: "s", equipped: true, name: "Dancing Sword" } as never);
    const sheet = () => derive(l.character, reg);
    expect(sheet().actions.find((a) => a.id === "dancing-sword")).toMatchObject({ economy: "bonus" });
    expect(sheet().toggles.find((t) => t.name === "dancing-sword")).toMatchObject({ on: false });
    l.record("useAction", { action: "dancing-sword" });
    expect(l.character.toggles).toContain("dancing-sword");
  });
  it("one with its own action isn't given another", () => {
    const own = reg.find("item:animated-shield", "item")!;
    expect(commandWord([own.name], own.grant)).toBe(own.grant);
    expect(commandWord(["Longsword"], undefined)).toBeUndefined();
  });
});

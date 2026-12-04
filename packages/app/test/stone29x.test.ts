import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "@dnd/engine";
import { CharacterLog, HybridClock } from "@dnd/store";
import { tableRegistry } from "../../engine/test/helpers.js";
import { castLevels, damageOptions } from "../src/partyAsks";
import { stateLoops } from "../src/fx/triggers.js";

const reg = tableRegistry();
let t = 1_897_000_000_000;
const gnome = (slots = true) => {
  const c = newCharacter({ id: "g", name: "Gnome", race: "race:rock-gnome", class: "class:wizard", abilities: { str: 8, dex: 14, con: 14, int: 18, wis: 12, cha: 10 } }, reg);
  c.classes = [{ class: "class:wizard", level: 10, subclass: "subclass:order-of-scribes" }];
  c.hp = { current: 60, temp: 0 };
  c.choices["feature:heritage-thinking-stone"] = { "spells-1": ["spell:absorb-elements", "spell:shield", "spell:longstrider", "spell:mage-armor"], "spells-2": ["spell:misty-step", "spell:mirror-image", "spell:scorching-ray"] };
  c.spells = slots ? ["spell:absorb-elements", "spell:shield"].map((s) => ({ spell: s, list: "wizard", prepared: true })) : [];
  return new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
};

describe("29x: Thinking Stone spells as reactions", () => {
  it("the gnome's own list only stores them: not a way to cast Shield or Absorb Elements now", () => {
    const l = gnome(false);
    expect(castLevels(derive(l.character, reg), "spell:absorb-elements")).toEqual([]);
    expect(damageOptions(derive(l.character, reg), { parts: [{ amount: 10, type: "fire" }] })).not.toContain("absorb-elements");
  });
  it("an object holding it is a way, after your slots; its level is the stored one", () => {
    const l = gnome();
    l.record("castSpell", { spell: "spell:absorb-elements", list: "thinking-stone", level: 1, using: "extra", selfEffect: true });
    const ways = castLevels(derive(l.character, reg), "spell:absorb-elements");
    expect(ways[0]).toMatchObject({ using: "slot", list: "wizard", level: 1 });
    expect(ways.at(-1)).toMatchObject({ using: "scroll", level: 1, label: expect.stringMatching(/Thinking Stone/) });
    expect(damageOptions(derive(l.character, reg), { parts: [{ amount: 10, type: "fire" }] })).toContain("absorb-elements");
    expect(damageOptions(derive(l.character, reg), { parts: [{ amount: 10, type: "slashing" }] })).not.toContain("absorb-elements");
  });
  it("cast from the object with the damage's type: resistance to it, and the object is gone", () => {
    const l = gnome(false);
    l.record("castSpell", { spell: "spell:absorb-elements", list: "thinking-stone", level: 1, using: "extra", selfEffect: true });
    const w = castLevels(derive(l.character, reg), "spell:absorb-elements")[0]!;
    l.record("castSpell", { spell: "spell:absorb-elements", list: w.list, level: w.level, using: w.using, selfEffect: true, castingTime: "1 reaction", choice: "fire" });
    expect(derive(l.character, reg).defenses.resist).toContain("fire");
    expect(l.character.inventory.some((i) => i.scroll?.stored)).toBe(false);
    l.record("damage", { amount: 12, damageType: "fire" });
    expect(l.character.hp.current).toBe(54);
  });
});

describe("29x: Keoghtom's Ointment and Manifest Mind", () => {
  it("the ointment heals 2d8 + 2, ends poisoned and cures disease, on you or another", () => {
    const def = reg.find("item:keoghtoms-ointment", "item")!;
    expect(def.use).toMatchObject({ economy: "action", heal: { dice: "2d8", bonus: 2 }, removes: ["condition:poisoned"], curesDisease: true });
    expect(def.text).toBeUndefined();
    expect(reg.find("item:potion-of-vitality", "item")!.use?.curesDisease).toBe(true);
  });
  it("Manifest Mind switches on a state with its own loop", () => {
    const l = gnome();
    l.record("useAction", { action: "manifest-mind" });
    expect(l.character.toggles).toContain("manifest-mind");
    expect(derive(l.character, reg).toggles.find((x) => x.name === "manifest-mind")).toMatchObject({ on: true });
    expect(stateLoops(l.character).mind).toMatch(/sfx-ongoing-mind/);
  });
});

import { describe, expect, it } from "vitest";
import { Character } from "@dnd/schema";
import { armorMetal, derive, SHOCKING_METAL } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { spellAsAttack } from "../src/components/SpellsTab";

const reg = tableRegistry();
const wizard = (armor?: string) =>
  derive(
    Character.parse({
      id: "w", schemaVersion: 1, ruleset: "5e-2014", name: "W", abilities: { str: 10, dex: 14, con: 14, int: 16, wis: 10, cha: 10 }, race: "race:human",
      classes: [{ class: "class:wizard", level: 3 }],
      spells: ["spell:shocking-grasp", "spell:fire-bolt"].map((spell) => ({ spell, list: "wizard", prepared: false })),
      inventory: armor ? [{ id: "a", item: armor, quantity: 1, equipped: true, attuned: false }] : [],
      hp: { current: 20, temp: 0 },
    }),
    reg,
  );

describe("29q: melee spell attacks, and Shocking Grasp against metal armor", () => {
  it("a melee spell attack is a melee attack; a ranged one isn't", () => {
    const s = wizard();
    const grasp = s.spells.find((x) => x.id === "spell:shocking-grasp")!;
    const bolt = s.spells.find((x) => x.id === "spell:fire-bolt")!;
    expect(grasp.attackKind).toBe("melee");
    expect(bolt.attackKind).toBe("ranged");
    expect(spellAsAttack(grasp, 0).mode).toBe("melee");
    expect(spellAsAttack(bolt, 0).mode).toBe("ranged");
  });
  it("Shocking Grasp offers advantage against a target in metal armor; Fire Bolt doesn't", () => {
    const s = wizard();
    expect(s.spells.find((x) => x.id === "spell:shocking-grasp")!.attack!.suggestions.find((x) => x.label === SHOCKING_METAL)).toMatchObject({ apply: { mode: "advantage" } });
    expect(s.spells.find((x) => x.id === "spell:fire-bolt")!.attack!.suggestions.some((x) => x.label === SHOCKING_METAL)).toBe(false);
  });
  it("the armor worn, and whether it's metal", () => {
    expect(wizard().wornArmor).toBeUndefined();
    expect(wizard("item:chain-mail").wornArmor).toEqual({ name: "Chain Mail", metal: true });
    expect(wizard("item:chain-shirt").wornArmor?.metal).toBe(true);
    expect(wizard("item:breastplate").wornArmor?.metal).toBe(true);
    expect(wizard("item:elven-chain").wornArmor?.metal).toBe(true);
    expect(wizard("item:hide-armor").wornArmor?.metal).toBe(false);
    expect(wizard("item:studded-leather-armor").wornArmor?.metal).toBe(false);
    expect(wizard("item:padded-armor").wornArmor?.metal).toBe(false);
    // Armor the app can't tell about (an invented medium armor), and dragon scales.
    expect(armorMetal("item:x", "Bark Coat", "medium")).toBeUndefined();
    expect(armorMetal("item:y", "Dragon Scale Mail", "medium")).toBe(false);
  });
});

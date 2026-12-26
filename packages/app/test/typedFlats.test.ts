import { describe, expect, it } from "vitest";
import { Character } from "@dnd/schema";
import { derive } from "@dnd/engine";
import { composeDamage, noChoices, physicalDamageTotal, rollComposed, withCrit } from "@dnd/dice";
import { tableRegistry } from "../../engine/test/helpers.js";
import { recordOf } from "../src/rolls";

const reg = tableRegistry();
const sheet = (over: Record<string, unknown>) =>
  derive(Character.parse({ id: "m", schemaVersion: 1, ruleset: "5e-2014", name: "Mo", abilities: { str: 10, dex: 18, con: 14, int: 16, wis: 16, cha: 16 }, race: "race:human", hp: { current: 20, temp: 0 }, ...over }), reg);

describe("Q2: an option's flat damage has the option's type", () => {
  const hand = () => {
    const a = sheet({ classes: [{ class: "class:monk", subclass: "subclass:way-of-mercy", level: 4 }] }).attacks.find((x) => x.attackId === "martial-arts-bonus")!;
    return composeDamage(a.damage.dice, a.damage.type, a.damage.bonus, { ...noChoices, enabled: ["Hand of Harm"] });
  };
  it("Hand of Harm: the die and Wisdom are necrotic", () => {
    const wis = 3; // 16, and the human's +1 leaves it at +3
    const r = recordOf("x", "damage", rollComposed(hand(), [3, 1]));
    expect(r.byType).toEqual({ bludgeoning: 7, necrotic: 1 + wis });
    expect(r.total).toBe(11);
    expect(r.lines.filter((l) => l.source === "Hand of Harm").map((l) => [l.detail, l.total])).toContainEqual(["necrotic", 3]);
    // A critical doubles the dice, not Wisdom.
    expect(recordOf("x", "damage", rollComposed(withCrit(hand()), [3, 3, 1, 1])).byType).toEqual({ bludgeoning: 10, necrotic: 5 });
  });
  it("a flat alone (Genie's Wrath, Lifedrinker), with the app's dice or your own", () => {
    const base = { total: 3, parts: [{ label: "Strength", value: 3 }], dice: [], advantage: [], disadvantage: [], suggestions: [{ label: "Lifedrinker", effect: "+4", apply: { flat: 4, dice: [], damageType: "necrotic" } }] };
    const c = composeDamage("1d8", "slashing", base, { ...noChoices, enabled: ["Lifedrinker"] });
    expect(recordOf("x", "damage", rollComposed(c, [5])).byType).toEqual({ slashing: 8, necrotic: 4 });
    expect(recordOf("x", "damage", { ...rollComposed(c), physical: true }, physicalDamageTotal(c, 5)).byType).toEqual({ slashing: 8, necrotic: 4 });
    // Without a type of its own: the weapon's.
    const plain = composeDamage("1d8", "slashing", { ...base, suggestions: [{ label: "Dueling", effect: "+2", apply: { flat: 2, dice: [] } }] }, { ...noChoices, enabled: ["Dueling"] });
    expect(recordOf("x", "damage", rollComposed(plain, [5])).byType).toEqual({ slashing: 10 });
  });
});

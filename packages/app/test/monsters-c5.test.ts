import { describe, expect, it } from "vitest";
import { concentrationSave, legendaryResistance, monsterReactions, monsterSheet } from "../src/monsterAsks";
import { describeAnswer, type Ask } from "../src/partyAsks";

/** Invented stat blocks. */
const duelist = { abilities: { str: 12, dex: 16, con: 14, int: 10, wis: 10, cha: 10 }, reactions: [{ name: "Riposte Guard", text: "The duelist adds 3 to its AC against one melee attack that would hit it." }, { name: "Sidestep", text: "It moves 5 feet." }] };
const hexer = { abilities: { str: 8, dex: 12, con: 12, int: 17, wis: 10, cha: 10 }, traits: [{ name: "Spellcasting", text: "1st level (4 slots): magic missile, shield" }, { name: "Legendary Resistance (2/Day)", text: "Fails a save: succeeds instead." }] };

describe("C5: the monster's side", () => {
  it("Legendary Resistance from its stat block", () => {
    expect(legendaryResistance(hexer)).toBe(2);
    expect(legendaryResistance({ traits: [] })).toBeUndefined();
  });
  it("reactions that add to its AC, the Shield spell from its spellcasting, and the others to mark", () => {
    expect(monsterReactions(duelist)).toEqual([
      { name: "Riposte Guard", text: duelist.reactions[0]!.text, ac: 3 },
      { name: "Sidestep", text: "It moves 5 feet." },
    ]);
    expect(monsterReactions(hexer)).toEqual([{ name: "Shield (spell)", text: "+5 AC until the start of its next turn, a 1st-level slot.", ac: 5 }]);
  });
  it("concentration on damage: DC 10 or half the damage; incapacitated loses it", () => {
    const ms = monsterSheet({ name: "Hexer", ac: 12 }, hexer);
    expect(concentrationSave(ms, 8, 9)).toMatchObject({ dc: 10, total: 10, holds: true });
    expect(concentrationSave(ms, 30, 13)).toMatchObject({ dc: 15, total: 14, holds: false, text: "d20 13 +1 (CON 12 (+1)) = 14 vs DC 15 (half of 30): lost" });
    expect(concentrationSave(ms, 4, 20, ["Stunned"]).holds).toBe(false);
  });
  it("the player hears its reaction or Legendary Resistance by name", () => {
    const base = { id: "a", fromId: "c1", fromName: "Fotini", targetId: "m:1", targetName: "Duelist", at: 0, deadline: 0, targetSeen: true, fromSeen: false, turn: "done", seq: 1 } as const;
    const miss = { ...base, kind: "attack", body: { kind: "attack", what: "Longsword", ac: 0, melee: true }, moves: [{ side: "from", kind: "roll", roll: { total: 15, natural: 10, d20s: [10], crit: false, critAt: 20 } }], answer: { hit: false, used: [{ id: "monster-reaction", name: "Riposte Guard" }], health: "unhurt" } } as unknown as Ask;
    expect(describeAnswer(miss, (x) => x)).toBe("Longsword against Duelist: it misses (Duelist used Riposte Guard). Duelist is unhurt.");
    const lr = { ...base, targetName: "Hexer", kind: "save", body: { kind: "save", what: "Hold Person", ability: "wis", dc: 15 }, answer: { success: true, used: [{ id: "legendary-resistance", name: "Legendary Resistance" }], health: "hurt" } } as unknown as Ask;
    expect(describeAnswer(lr, () => "Wisdom")).toBe("Hold Person: Hexer succeeds on the Wisdom save (Hexer used Legendary Resistance). Hexer is hurt.");
  });
});

describe("Hitting back at a monster", () => {
  const sheet = (effects: { id: string; name: string; upcast?: { castLevel: number }; choice?: { value?: string } }[], tempHp: number) => ({ effects, tempHp }) as never;
  it("Armor of Agathys while there are temporary hit points; Fire Shield rolled, the other element", async () => {
    const { hitsBack } = await import("../src/monsterAsks");
    expect(hitsBack(sheet([{ id: "effect:armor-of-agathys", name: "Armor of Agathys", upcast: { castLevel: 2 } }], 6))).toEqual([{ name: "Armor of Agathys", amount: 10, type: "cold", how: "10" }]);
    expect(hitsBack(sheet([{ id: "effect:armor-of-agathys", name: "Armor of Agathys" }], 0))).toEqual([]);
    const rng = (() => { const q = [0.1, 0.9]; return () => q.shift() ?? 0.5; })();
    expect(hitsBack(sheet([{ id: "effect:fire-shield", name: "Fire Shield", choice: { value: "fire" } }], 0), rng)).toEqual([{ name: "Fire Shield", amount: 9, type: "cold", how: "2d8 [1, 8]" }]);
  });
});

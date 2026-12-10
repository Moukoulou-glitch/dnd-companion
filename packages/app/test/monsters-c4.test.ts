import { describe, expect, it } from "vitest";
import { afterDamage, conditionFrom, damageOnMonster, healthOf, monsterSave, monsterSheet, ruleCovers } from "../src/monsterAsks";
import { describeAnswer, type Ask } from "../src/partyAsks";

const seq = (...faces: number[]) => {
  let i = 0;
  return () => (faces[i++ % faces.length]! - 1) / 20 + 0.001;
};
/** An invented stat block: a stone warden. */
const warden = {
  abilities: { str: 18, dex: 8, con: 16, int: 6, wis: 12, cha: 6 },
  saves: { con: 6 },
  resist: ["fire", "bludgeoning, piercing, and slashing from nonmagical weapons"],
  immune: ["poison"],
  vulnerable: ["thunder"],
  conditionImmune: ["Poisoned", "petrified"],
  traits: [{ name: "Magic Resistance" }],
};

describe("C4: a monster's sheet for settling players' rolls", () => {
  const ms = monsterSheet({ name: "Warden", ac: 17 }, warden);
  it("saves: its own bonus where the stat block gives one, its ability modifier otherwise", () => {
    expect(ms.saves.con).toEqual({ bonus: 6, how: "save +6" });
    expect(ms.saves.dex).toEqual({ bonus: -1, how: "DEX 8 (−1)" });
    expect(ms.magicResistance).toBe(true);
    expect(ms.conditionImmune).toEqual(["poisoned", "petrified"]);
  });
  it("the DM's own creature: what they gave it", () => {
    const mine = monsterSheet({ name: "Mire Hag", ac: 13, custom: { saves: { dex: 2, wis: 4 }, resist: ["cold"], magicResistance: true } });
    expect(mine.saves.wis.bonus).toBe(4);
    expect(mine.saves.str).toEqual({ bonus: 0, how: "no save given (+0)" });
    expect(mine.resist).toEqual(["cold"]);
    expect(mine.magicResistance).toBe(true);
  });
  it("damage lines: a type, nonmagical weapons (not a magic weapon or a spell), damage from spells", () => {
    expect(ruleCovers("fire", "fire", {})).toBe(true);
    expect(ruleCovers("bludgeoning, piercing, and slashing from nonmagical weapons", "slashing", {})).toBe(true);
    expect(ruleCovers("bludgeoning, piercing, and slashing from nonmagical weapons", "slashing", { magical: true })).toBe(false);
    expect(ruleCovers("damage from spells", "fire", { fromSpell: true })).toBe(true);
    expect(ruleCovers("damage from spells", "fire", {})).toBe(false);
  });
  it("damage as it lands: immune none, resistant half (rounded down), vulnerable double", () => {
    const d = damageOnMonster([{ amount: 9, type: "slashing" }, { amount: 5, type: "poison" }, { amount: 7, type: "thunder" }], ms, {});
    expect(d.parts.map((p) => p.lands)).toEqual([4, 0, 14]);
    expect(d.total).toBe(18);
    expect(d.full).toBe(21);
    expect(d.parts[1]!.why).toBe("immune (poison)");
    // A magic sword: no resistance.
    expect(damageOnMonster([{ amount: 9, type: "slashing" }], ms, { magical: true }).total).toBe(9);
  });
  it("its save: Magic Resistance gives advantage against a spell; paralyzed fails Strength and Dexterity saves", () => {
    const s = monsterSave(ms, "con", 15, { spell: true }, [], seq(4, 11));
    expect(s).toMatchObject({ total: 17, d20s: [4, 11], success: true });
    expect(s.text).toBe("d20 4, 11 (advantage) +6 (save +6) = 17 vs DC 15: success; Magic Resistance");
    expect(monsterSave(ms, "con", 15, {}, [], seq(4)).success).toBe(false);
    const held = monsterSave(ms, "dex", 5, {}, ["Paralyzed"], seq(20));
    expect(held).toMatchObject({ success: false, autoFail: "paralyzed" });
  });
  it("hit points: temporary ones first; how hurt, as players see it", () => {
    expect(afterDamage(30, 5, 12)).toEqual({ hp: 23, temp: 0 });
    expect(afterDamage(4, 0, 12)).toEqual({ hp: 0, temp: 0 });
    expect([healthOf(40, 40), healthOf(30, 40), healthOf(20, 40), healthOf(10, 40), healthOf(0, 40)]).toEqual(["unhurt", "hurt", "bloodied", "near death", "down"]);
  });
  it("a save's effect becomes a condition chip, unless it's immune", () => {
    expect(conditionFrom({ effect: "condition:prone", name: "Prone" }, ms)).toEqual({ chip: "prone" });
    expect(conditionFrom({ effect: "condition:poisoned", name: "Poisoned" }, ms)).toEqual({ immune: "poisoned" });
    expect(conditionFrom({ effect: "effect:hold-person", name: "Hold Person" }, ms)).toEqual({ chip: "Hold Person" });
  });
});

describe("C4: what the player hears", () => {
  const base = { id: "a", fromId: "c1", fromName: "Fotini", targetId: "m:1", targetName: "Warden", at: 0, deadline: 0, targetSeen: true, fromSeen: false, turn: "done", seq: 1 } as const;
  const name = (a: string) => ({ str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" })[a]!;
  it("hit or miss and how hurt it is; never its AC, its save roll or its hit points", () => {
    const hit = { ...base, kind: "attack", body: { kind: "attack", what: "Longsword", ac: 0, melee: true }, moves: [{ side: "from", kind: "roll", roll: { total: 17, natural: 12, d20s: [12], crit: false, critAt: 20 } }], answer: { hit: true, used: [], health: "unhurt" } } as unknown as Ask;
    expect(describeAnswer(hit, name as never)).toBe("Longsword against Warden: it hits.");
    const miss = { ...hit, answer: { hit: false, used: [], health: "bloodied" } } as Ask;
    expect(describeAnswer(miss, name as never)).toBe("Longsword against Warden: it misses. Warden is bloodied.");
    const dmg = { ...base, kind: "damage", body: { kind: "damage", what: "Longsword", parts: [{ amount: 9, type: "slashing" }] }, answer: { used: [], taken: [{ amount: 4 }], health: "hurt" } } as unknown as Ask;
    expect(describeAnswer(dmg, name as never)).toBe("Longsword: Warden seems to shrug some of it off. Warden is hurt.");
    const save = { ...base, kind: "save", body: { kind: "save", what: "Hold Person", ability: "wis", dc: 15, effect: { instanceId: "i", effect: "effect:hold-person", name: "Hold Person", from: "Fotini" } }, answer: { success: false, used: [], health: "hurt" } } as unknown as Ask;
    expect(describeAnswer(save, name as never)).toBe("Hold Person: Warden fails the Wisdom save. Hold Person takes hold. Warden is hurt.");
  });
});

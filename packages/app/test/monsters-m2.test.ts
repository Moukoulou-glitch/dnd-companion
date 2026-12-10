import { describe, expect, it } from "vitest";
import { effectDefense, effectRoll, EFFECT_PRESETS, monsterRoll, monsterSheet, rollAttack, rollTerms } from "../src/monsterAsks";

const seq = (sides: number, ...faces: number[]) => {
  let i = 0;
  return () => (faces[i++ % faces.length]! - 1) / sides + 0.001;
};
const fx = (id: string) => {
  const p = EFFECT_PRESETS.find((x) => x.id === id)!;
  return { id: p.id, name: p.name, mods: p.mods, ...(p.condition ? { condition: p.condition } : {}) };
};
const ms = monsterSheet({ name: "Brute", ac: 13 }, { abilities: { str: 16, dex: 10, con: 14, int: 6, wis: 10, cha: 6 } });

describe("M2: effects on a monster", () => {
  it("dice and numbers on its rolls, each with its name", () => {
    expect(rollTerms([{ name: "Bless", value: "+1d4" }, { name: "Slow", value: "-2" }], seq(4, 3))).toEqual({ total: 1, text: "+ 1d4 [3] (Bless) − 2 (Slow)" });
    expect(effectRoll({ effects: [fx("bless"), fx("slow")] }, "save", "dex").terms).toEqual([
      { name: "Bless", value: "+1d4" },
      { name: "Slow", value: "-2" },
    ]);
    expect(effectRoll({ effects: [fx("slow")] }, "save", "wis").terms).toEqual([]);
  });
  it("its attacks: Bane's die, and disadvantage from its conditions", () => {
    const e = effectRoll({ effects: [fx("bane")], conditions: ["Poisoned"] }, "attack");
    expect(e.terms).toEqual([{ name: "Bane", value: "-1d4" }]);
    expect(e.modes).toEqual(["disadvantage"]);
    expect(rollAttack(5, "normal", seq(20, 12), undefined, { total: -2, text: "− 1d4 [2] (Bane)" })).toMatchObject({ roll: { total: 15 }, text: "d20 12 + 5 − 1d4 [2] (Bane) = 15" });
  });
  it("its AC and attacks against it: Shield of Faith, Slow, Faerie Fire, paralyzed", () => {
    const d = effectDefense({ effects: [fx("shield-of-faith"), fx("slow"), fx("faerie-fire")], conditions: ["paralyzed"] });
    expect(d).toMatchObject({ ac: 0, acWhy: ["+2 Shield of Faith", "−2 Slow"], attackers: "advantage" });
    expect(d.why).toContain("a hit from within 5 ft is a critical hit");
  });
  it("on its checks and saves: Haste's advantage on Dexterity saves, Bless on the total", () => {
    const r = monsterRoll(ms, { kind: "save", ability: "dex" }, { effects: [fx("haste"), fx("bless")], dc: 12 }, () => 0.5);
    expect(r.mode).toBe("advantage");
    expect(r.text).toMatch(/\(Bless\)/);
    expect(fx("hold-person").condition).toBe("paralyzed");
  });
});

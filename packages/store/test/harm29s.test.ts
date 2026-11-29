import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";

const reg = tableRegistry();
let t = 1_895_000_000_000;
const pc = (hp = 54) => {
  const c = newCharacter({ id: "h", name: "H", race: "race:human", class: "class:fighter", abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } }, reg);
  c.classes = [{ class: "class:fighter", level: 10 }];
  c.hp = { current: hp, temp: 0 };
  return new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
};
const max = (l: CharacterLog) => derive(l.character, reg).hpMax.total;
const harm = { name: "Harm", minutes: 60, disease: true, from: "Eleni's Harm" };

describe("29s: Harm", () => {
  it("can't take the target below 1 hit point", () => {
    const l = pc(30);
    l.record("damage", { amount: 49, damageType: "necrotic", magical: true, fromSpell: true, floor: 1 });
    expect(l.character.hp.current).toBe(1);
  });
  it("a failed save: the maximum drops by the necrotic damage taken for an hour, and the hit points stay within it", () => {
    const l = pc(54);
    const before = max(l);
    l.record("damage", { amount: 40, damageType: "necrotic", magical: true, fromSpell: true, floor: 1, maxHpCut: harm });
    expect(l.character.hp.current).toBe(14);
    expect(max(l)).toBe(before - 40);
    const e = l.character.effects.find((x) => x.custom?.name === "Harm")!;
    expect(e).toMatchObject({ minutes: 60, custom: { disease: true } });
    // Healing can't go past the lower maximum.
    l.record("heal", { amount: 200 });
    expect(l.character.hp.current).toBe(before - 40);
  });
  it("big damage: 1 hit point left, and a maximum that low keeps them at most there", () => {
    const l = pc(54);
    const before = max(l);
    l.record("damage", { amount: 70, damageType: "necrotic", magical: true, fromSpell: true, floor: 1, maxHpCut: harm });
    expect(l.character.hp.current).toBe(1);
    expect(max(l)).toBe(before - 70);
  });
  it("resistance: the maximum drops by what was taken, not what was rolled", () => {
    const l = pc(54);
    l.record("addEffect", { instanceId: "p", effect: "other:potion-resistance", choice: "necrotic" });
    const before = max(l);
    l.record("damage", { amount: 40, damageType: "necrotic", magical: true, fromSpell: true, floor: 1, maxHpCut: harm });
    expect(max(l)).toBe(before - 20);
  });
  it("what removes a disease ends it: the maximum is back", () => {
    const l = pc(54);
    const before = max(l);
    l.record("damage", { amount: 30, damageType: "necrotic", magical: true, fromSpell: true, floor: 1, maxHpCut: harm });
    l.record("addEffect", { instanceId: "lr", effect: "effect:lesser-restoration", choice: "A disease" });
    expect(l.character.effects.some((x) => x.custom?.name === "Harm")).toBe(false);
    expect(max(l)).toBe(before);
  });
});

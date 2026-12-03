import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";

const reg = tableRegistry();
let t = 1_897_000_000_000;
const pc = (hp = 40) => {
  const c = newCharacter({ id: "r", name: "R", race: "race:human", class: "class:fighter", abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } }, reg);
  c.classes = [{ class: "class:fighter", level: 5 }];
  c.hp = { current: hp, temp: 0 };
  return new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
};
const dead = () => {
  const l = pc(0);
  l.record("setField", { path: ["deathSaves", "failures"], value: 3 });
  return l;
};

describe("29u: back from the dead", () => {
  it("Revivify: 1 hit point, death saves cleared; not on someone alive", () => {
    const l = dead();
    l.record("revive", { how: "Fotini's Revivify", hp: 1 });
    expect(l.character.hp.current).toBe(1);
    expect(l.character.deathSaves).toEqual({ successes: 0, failures: 0 });
    l.record("revive", { how: "Again", full: true });
    expect(l.character.hp.current).toBe(1);
  });
  it("Raise Dead: −4 to attacks, saves and checks, one less each long rest", () => {
    const l = dead();
    const before = derive(l.character, reg).saves.con.total;
    l.record("revive", { how: "Fotini's Raise Dead", hp: 1, penalty: true });
    expect(derive(l.character, reg).saves.con.total).toBe(before - 4);
    expect(derive(l.character, reg).skills.athletics.total).toBe(derive(pc().character, reg).skills.athletics.total - 4);
    l.record("rest", { kind: "long" });
    expect(derive(l.character, reg).saves.con.total).toBe(before - 3);
    for (let i = 0; i < 3; i++) l.record("rest", { kind: "long" });
    expect(derive(l.character, reg).saves.con.total).toBe(before);
    expect(l.character.effects.some((e) => e.effect === "other:returned-from-death")).toBe(false);
  });
  it("Resurrection: all hit points", () => {
    const l = dead();
    l.record("revive", { how: "Resurrection", full: true, penalty: true });
    expect(l.character.hp.current).toBe(derive(l.character, reg).hpMax.total);
  });
  it("the dead can't be stabilized; healing says it doesn't bring them back", () => {
    const l = dead();
    l.record("stabilize", { how: "Spare the Dying" });
    expect(l.character.effects.some((e) => e.effect === "other:stable")).toBe(false);
    const r = l.record("heal", { amount: 5 });
    expect(JSON.stringify(r)).toMatch(/dead/i);
  });
});

describe("29u: Aura of the Guardian's damage", () => {
  it("can't be reduced: no resistance", () => {
    const l = pc(40);
    l.record("addEffect", { instanceId: "p", effect: "other:potion-resistance", choice: "necrotic" });
    l.record("damage", { amount: 20, damageType: "necrotic", magical: true, unreduced: true });
    expect(l.character.hp.current).toBe(20);
  });
  it("Harm taken by someone else: only the drop to the maximum stays on the target", () => {
    const l = pc(40);
    const before = derive(l.character, reg).hpMax.total;
    l.record("damage", { amount: 0, maxHpCut: { name: "Harm", minutes: 60, disease: true, amount: 33 } });
    expect(l.character.hp.current).toBe(Math.min(40, before - 33));
    expect(derive(l.character, reg).hpMax.total).toBe(before - 33);
  });
});

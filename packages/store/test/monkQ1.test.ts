import { describe, expect, it } from "vitest";
import { Character } from "@dnd/schema";
import { turnWarnings, derive } from "@dnd/engine";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";
import { tableRegistry } from "../../engine/test/helpers.js";

const reg = tableRegistry();
const item = (id: string, x: string) => ({ id, item: `item:${x}`, quantity: 1, equipped: true, attuned: false });
const monk = (more: Record<string, unknown> = {}, level = 3) => {
  let t = 1_700_000_000_000;
  const c = Character.parse({ id: "m", schemaVersion: 1, ruleset: "5e-2014", name: "Mo", abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 14, cha: 10 }, race: "race:shadar-kai", classes: [{ class: "class:monk", subclass: "subclass:way-of-mercy", level }], hp: { current: 24, temp: 0 }, inventory: [item("q", "quarterstaff"), item("l", "longsword")], ...more });
  return new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "p");
};
const fight = (l: CharacterLog) => {
  l.record("startCombat", {});
  l.record("startTurn", {});
};

describe("Q1: monk", () => {
  const bonus = (l: CharacterLog, attacked: string, itemInstanceId?: string) => {
    fight(l);
    l.record("useEconomy", { kind: "attack", attackWith: { attackId: attacked, melee: true, light: false, ...(itemInstanceId ? { itemInstanceId } : {}) } });
    const sheet = derive(l.character, reg);
    const b = sheet.attacks.find((a) => a.attackId === "martial-arts-bonus")!;
    return turnWarnings(l.character, sheet, { name: b.name, economy: "bonus", attack: true, weapon: { attackId: b.attackId, light: false, requires: b.requires! } } as never).filter((w) => /Martial Arts/.test(w));
  };
  it("the bonus unarmed strike follows a monk weapon, not a longsword (unless it's a kensei weapon), nor in armor", () => {
    expect(bonus(monk(), "item:quarterstaff", "q")).toEqual([]);
    expect(bonus(monk(), "martial-arts")).toEqual([]);
    expect(bonus(monk(), "item:longsword", "l")).toHaveLength(1);
    const kensei = { classes: [{ class: "class:monk", subclass: "subclass:way-of-the-kensei", level: 3 }], choices: { "feature:way-of-the-kensei-path-of-the-kensei": { "kensei-weapons": ["longsword", "light crossbow"] } } };
    expect(bonus(monk(kensei), "item:longsword", "l")).toEqual([]);
    expect(derive(monk(kensei).character, reg).attacks.find((a) => a.attackId === "item:longsword")!.ability).toBe("dex");
    expect(bonus(monk({ inventory: [item("q", "quarterstaff"), item("a", "leather-armor")] }), "item:quarterstaff", "q")).toHaveLength(1);
  });
  it("Blessing of the Raven Queen at 3rd: all damage halved until the next turn, once; a log from before still reads", () => {
    const l = monk();
    fight(l);
    l.record("useAction", { action: "raven-queen", choice: "ghostly" });
    l.record("endTurn", {});
    l.record("damage", { amount: 10, damageType: "bludgeoning" });
    expect(l.character.hp.current).toBe(19);
    // No type said: halved too.
    l.record("damage", { amount: 10 });
    expect(l.character.hp.current).toBe(14);
    expect(l.character.resourcesUsed["raven-queen"]).toBe(1);
    l.record("startTurn", {});
    l.record("damage", { amount: 4, damageType: "fire" });
    expect(l.character.hp.current).toBe(10);
    // As it was recorded before: the teleport alone, then the resistance as its own action.
    const old = monk();
    fight(old);
    old.record("useAction", { action: "raven-queen" });
    old.record("damage", { amount: 6, damageType: "fire" });
    expect(old.character.hp.current).toBe(18);
    old.record("useAction", { action: "raven-queen-ghostly" });
    old.record("damage", { amount: 6, damageType: "fire" });
    expect(old.character.hp.current).toBe(15);
    old.record("endTurn", {});
    old.record("startTurn", {});
    expect(old.character.toggles).toEqual([]);
  });
  it("ki points are no healing die, though Hand of Healing spends them", () => {
    const ki = derive(monk().character, reg).resources.find((r) => r.id === "ki")!;
    expect([ki.die, ki.effect]).toEqual([undefined, undefined]);
  });
});

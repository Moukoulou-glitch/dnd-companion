import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "@dnd/engine";
import { CharacterLog, HybridClock } from "@dnd/store";
import { tableRegistry } from "../../engine/test/helpers.js";
import { combatSummary } from "../src/combatSummary";
import type { RollRecord } from "../src/rolls";

const reg = tableRegistry();
let t = 1_899_000_000_000;
const roll = (r: Partial<RollRecord>): RollRecord => ({ id: String(Math.random()), at: t, title: "x", kind: "d20", total: 0, crit: false, fumble: false, physical: false, lines: [], ...r });

describe("29z: the end-of-combat summary", () => {
  it("adds up the fight between Start and End combat, and nothing from before it", () => {
    const c = newCharacter({ id: "f", name: "Fighter", race: "race:human", class: "class:fighter", abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } }, reg);
    c.classes = [{ class: "class:fighter", level: 5 }];
    c.hp = { current: 44, temp: 0 };
    c.inventory.push({ id: "p1", item: "item:potion-of-healing", quantity: 2, equipped: false, attuned: false } as never);
    const l = new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
    l.record("damage", { amount: 5 }); // before the fight: not counted
    const before = t;
    l.record("startCombat", {});
    l.record("startTurn", {});
    l.record("setTempHp", { amount: 6 });
    l.record("damage", { amount: 10, damageType: "slashing" });
    l.record("useAction", { action: "second-wind" });
    l.record("heal", { amount: 7 });
    l.record("useItem", { instanceId: "p1" });
    l.record("addEffect", { instanceId: "bl1", effect: "condition:poisoned" });
    l.record("endTurn", {});
    l.record("startTurn", {});
    l.record("damage", { amount: 40, damageType: "fire" });
    l.record("endCombat", {});
    const rolls = [
      roll({ at: before - 5000, kind: "damage", total: 99, mainType: "slashing" }),
      roll({ at: before + 2000, attack: true, crit: true, total: 25, title: "Longsword" }),
      roll({ at: before + 2500, kind: "damage", total: 14, title: "Longsword", mainType: "slashing", byType: { slashing: 14 } }),
      roll({ at: before + 3000, kind: "damage", total: 9, title: "Potion of Healing", mainType: "healing" }),
    ];
    const s = combatSummary(l.history, rolls, l.character, derive(l.character, reg), reg, [{ name: "Lyra", amount: 8, at: before + 4000 }])!;
    expect(s.rounds).toBe(2);
    expect(s.dealt.total).toBe(14);
    expect(s.attacks).toEqual({ made: 1, crits: 1, ones: 0 });
    // 10 slashing: 6 off temporary HP, 4 off HP; then 40 fire.
    expect(s.taken).toMatchObject({ total: 50, temp: 6, hits: 2, biggest: 40 });
    expect(s.healed.self).toBeGreaterThanOrEqual(7);
    expect(s.healed.tempGained).toBe(6);
    expect(s.healed.rolled).toBe(9);
    expect(s.healed.party).toEqual([{ name: "Lyra", amount: 8 }]);
    expect(s.used.map((x) => x.label)).toContain("Second Wind");
    expect(s.items).toEqual([{ label: "Potion of Healing", count: 1 }]);
    expect(s.still.find((x) => /Poisoned/.test(x.name))).toMatchObject({ fromFight: true });
  });
  it("no fight closed: nothing to show", () => {
    const c = newCharacter({ id: "g", name: "G", race: "race:human", class: "class:fighter", abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }, reg);
    const l = new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
    expect(combatSummary(l.history, [], l.character, derive(l.character, reg), reg)).toBeUndefined();
  });
});

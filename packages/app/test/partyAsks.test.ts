import { describe, expect, it } from "vitest";
import { attackDamage, attackHits, autoSave, describeAnswer, saveDamage, type Ask, type AskSave } from "../src/partyAsks";

const flame: AskSave = { kind: "save", what: "Sun Spark", ability: "dex", dc: 13, damage: [{ amount: 9, type: "radiant" }], onSuccess: "none" };
const ball: AskSave = { kind: "save", what: "Ember Burst", ability: "dex", dc: 15, damage: [{ amount: 7, type: "fire" }, { amount: 4, type: "cold" }], onSuccess: "half" };
const names = (ab: string) => ({ dex: "Dexterity", wis: "Wisdom" })[ab] ?? ab;

describe("29c: party asks", () => {
  it("a save's damage: all on a failure, half of the total on a success that halves, none otherwise", () => {
    expect(saveDamage(flame, false)).toEqual([{ amount: 9, type: "radiant" }]);
    expect(saveDamage(flame, true)).toEqual([]);
    // 11 halved is 5: 3 fire + 2 cold.
    expect(saveDamage(ball, true)).toEqual([{ amount: 3, type: "fire" }, { amount: 2, type: "cold" }]);
    expect(saveDamage({ ...ball, damage: [{ amount: 1, type: "fire" }] }, true)).toEqual([]);
  });
  it("an attack: a 20 always hits, a 1 never; Uncanny Dodge halves the total", () => {
    expect(attackHits({ total: 18, crit: false, natural: 12 }, 18)).toBe(true);
    expect(attackHits({ total: 18, crit: false, natural: 12 }, 23)).toBe(false);
    expect(attackHits({ total: 25, crit: false, natural: 1 }, 10)).toBe(false);
    expect(attackHits({ total: 21, crit: true, natural: 20 }, 30)).toBe(true);
    expect(attackDamage([{ amount: 9, type: "slashing" }], true)).toEqual([{ amount: 4, type: "slashing" }]);
    expect(attackDamage([{ amount: 9, type: "slashing" }], false)).toEqual([{ amount: 9, type: "slashing" }]);
  });
  it("the app's roll: a d20 (the higher with advantage) plus the bonus and its dice; a sure failure fails", () => {
    const seq = [0.5, 0.9, 0.25];
    let i = 0;
    const rng = () => seq[i++ % seq.length]!;
    const r = autoSave({ total: 3, dice: [{ label: "Bless", dice: "1d4" }], advantage: ["Danger Sense"], disadvantage: [] }, "Sun Spark: Dexterity save", 13, rng);
    // d20s 11 and 19 → 19, +3, Bless 1d4 → 2.
    expect(r.record.natural).toBe(19);
    expect(r.record.total).toBe(24);
    expect(r.success).toBe(true);
    expect(r.record.title).toBe("Sun Spark: Dexterity save (DC 13), rolled by the app");
    const held = autoSave({ total: 30, dice: [], advantage: [], disadvantage: [], autoFail: ["Paralyzed"] }, "x", 5, () => 0.99);
    expect(held.success).toBe(false);
  });
  it("says what happened, for both players", () => {
    const base = { id: "a", fromId: "f", fromName: "Lysa", targetId: "t", targetName: "Doran", kind: "save" as const, at: 0, deadline: 20000, targetSeen: true, fromSeen: false };
    const a: Ask = { ...base, body: flame, answer: { success: false, auto: true, roll: { id: "r", at: 0, title: "", kind: "d20", total: 8, crit: false, fumble: false, physical: false, lines: [] }, used: [] } };
    expect(describeAnswer(a, names as never)).toBe("Sun Spark: Doran's Dexterity save 8 vs DC 13, failed (rolled by the app): 9 radiant damage.");
    expect(describeAnswer({ ...a, answer: { countered: true, used: [{ id: "spell:counterspell", name: "Counterspell" }] } }, names as never)).toBe("Sun Spark: countered by Doran. Nothing happens.");
    const atk: Ask = { ...base, kind: "attack", body: { kind: "attack", what: "Longsword", total: 19, crit: false, natural: 14, ac: 18 }, answer: { ac: 23, hit: false, used: [{ id: "spell:shield", name: "Shield", said: "AC 23" }] } };
    expect(describeAnswer(atk, names as never)).toBe("Longsword against Doran: misses (AC 23). Doran used Shield (AC 23).");
  });
});

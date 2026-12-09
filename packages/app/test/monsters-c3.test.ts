import { describe, expect, it } from "vitest";
import { attackBody, attackStart, autoMove, conditionInText, damageInText, dmStep, rollAttack, rollDice, saveInText, saveOps, type TargetSheet } from "../src/monsterAsks";
import { decideNext, withMove, type Ask, type AskSave } from "../src/partyAsks";

/** Rolls these numbers in turn on dice of this many sides (a d20's by default). */
const seqOn = (sides: number, ...faces: number[]) => {
  let i = 0;
  return () => {
    const f = faces[i++ % faces.length]!;
    return (f - 1) / sides + 0.001;
  };
};
const seq = (...faces: number[]) => seqOn(20, ...faces);
const save = { total: 2, dice: [], advantage: [], disadvantage: [] };
const sheet = (extra: Partial<TargetSheet> = {}): TargetSheet => ({
  ac: { total: 15 },
  effects: [],
  spells: [],
  spellSlots: [],
  actions: [],
  resources: [],
  saves: { str: save, dex: save, con: save, int: save, wis: save, cha: save },
  ...extra,
});
const shieldSpell = { id: "spell:shield", name: "Shield", level: 1, castingTime: "1 reaction", ready: "prepared", cast: { slotLevels: [1] }, list: { id: "wizard" } };
const ask = (extra: Partial<Ask>): Ask => ({ id: "a1", fromId: "m:g1", fromName: "Goblin 1", targetId: "e1", targetName: "Eleni", kind: "attack", body: { kind: "attack", what: "Goblin 1's Scimitar", ac: 15, melee: true }, at: 0, deadline: 1000, targetSeen: false, fromSeen: false, turn: "target", moves: [], seq: 0, ...extra }) as Ask;

describe("C3: a monster's attack", () => {
  it("is a d20 plus its bonus (two with advantage, the higher counts); a 20 is a critical hit; Portent takes the d20's place", () => {
    expect(rollAttack(4, "normal", seq(12))).toMatchObject({ roll: { total: 16, natural: 12, d20s: [12], crit: false }, text: "d20 12 + 4 = 16" });
    expect(rollAttack(4, "advantage", seq(3, 20)).roll).toMatchObject({ total: 24, natural: 20, d20s: [3, 20], crit: true });
    expect(rollAttack(4, "disadvantage", seq(3, 20)).roll.natural).toBe(3);
    expect(rollAttack(4, "normal", seq(19), 2)).toMatchObject({ roll: { total: 6, natural: 2 }, text: "Portent 2 in place of the d20 + 4 = 6" });
  });
  it("its damage: dice and the bonus; a critical hit rolls the dice twice, not the bonus", () => {
    expect(rollDice("1d6", 2, false, seqOn(6, 4))).toEqual({ amount: 6, text: "1d6 [4] + 2" });
    expect(rollDice("1d6", 2, true, seqOn(6, 4, 5))).toEqual({ amount: 11, text: "2d6 [4, 5] + 2 (critical: dice twice)" });
  });
  it("asks the player only when they have something to use: before the roll, after it, or nothing (read against their AC)", () => {
    const at = { name: "Scimitar", kind: "melee" as const, toHit: 4, dice: "1d6", bonus: 2, type: "slashing" };
    const plain = sheet();
    const body = attackBody(at, plain);
    expect(body).toEqual({ kind: "attack", what: "Scimitar", ac: 15, melee: true });
    const hits = { total: 17, natural: 13, d20s: [13], crit: false, critAt: 20 };
    expect(attackStart(body, plain, hits)).toBe("none");
    const wizard = sheet({ spells: [shieldSpell], spellSlots: [{ level: 1, total: 2, used: 0 }] });
    expect(attackStart(body, wizard, hits)).toBe("after");
    // A miss anyway: nothing to ask.
    expect(attackStart(body, wizard, { ...hits, total: 9, natural: 5 })).toBe("none");
    const cleric = sheet({ actions: [{ id: "warding-flare", name: "Warding Flare", economy: "reaction", cost: { remaining: 2, amount: 1 } }] });
    expect(attackStart(body, cleric, hits)).toBe("before");
  });
  it("the monster has nothing to answer with: after the player's Shield the exchange ends, hit or miss", () => {
    const rolled = ask({ moves: [{ side: "from", kind: "roll", roll: { total: 17, natural: 13, d20s: [13], crit: false, critAt: 20 } }] });
    const shielded = withMove(rolled, "target", { kind: "after", shield: true, used: [{ id: "spell:shield", name: "Shield" }] });
    expect(decideNext(shielded, {})).toBe("done");
    // A party member's attack that now misses goes back to them (Precision Attack); a monster's doesn't.
    expect(decideNext({ ...shielded, fromId: "c1" }, {})).toBe("from");
  });
  it("the DM's app rolls once the player answered before the roll, and moves for them once their time is up", () => {
    expect(dmStep(ask({ turn: "from", moves: [{ side: "target", kind: "before", disadvantage: "Warding Flare" }] }), 0, 4000)).toBe("roll");
    expect(dmStep(ask({}), 3000, 4000)).toBe("none");
    expect(dmStep(ask({}), 6000, 4000)).toBe("auto");
    expect(dmStep(ask({ answer: { used: [] } }), 9000, 4000)).toBe("none");
    const rolled = ask({ moves: [{ side: "from", kind: "roll", roll: { total: 17, natural: 13, d20s: [13], crit: false, critAt: 20 } }] });
    expect(autoMove(rolled, sheet())).toMatchObject({ move: { kind: "pass", auto: true }, answer: { hit: true, ac: 15, auto: true } });
  });
});

describe("C3: a monster's save", () => {
  const net: AskSave = { kind: "save", what: "Goblin 1's Fire Breath", ability: "dex", dc: 13, damage: [{ amount: 22, type: "fire" }], onSuccess: "half", effect: { instanceId: "i1", effect: "condition:prone", name: "Prone", from: "Goblin 1", rounds: 2 } };
  it("reads the save, its damage and its condition from the stat block's text", () => {
    const text = "The dragon exhales fire in a 15-foot cone. Each creature in that area must make a DC 13 Dexterity saving throw, taking 22 (4d10) fire damage on a failed save, or half as much damage on a successful one.";
    expect(saveInText(text)).toEqual({ dc: 13, ability: "dex", onSuccess: "half" });
    expect(damageInText(text)).toEqual([{ dice: "4d10", bonus: 0, type: "fire" }]);
    expect(damageInText("Hit: 7 (1d8 + 3) piercing damage plus 7 (2d6) poison damage.")).toEqual([
      { dice: "1d8", bonus: 3, type: "piercing" },
      { dice: "2d6", bonus: 0, type: "poison" },
    ]);
    expect(saveInText("The target must succeed on a DC 11 Constitution saving throw or be poisoned for 1 minute.")).toEqual({ dc: 11, ability: "con", onSuccess: "none" });
    expect(conditionInText("must succeed on a DC 11 Constitution saving throw or be poisoned for 1 minute")).toBe("poisoned");
    expect(conditionInText("If the target is a creature, it must succeed on a DC 13 Strength saving throw or be knocked prone.")).toBe("prone");
    expect(conditionInText("The target is grappled (escape DC 13).")).toBe("grappled");
  });
  it("rolled by the DM's app from their sheet once their time is up; its damage and condition then go on from the DM's side", () => {
    const a = ask({ kind: "save", body: net });
    const fail = autoMove(a, sheet(), seq(3));
    expect(fail).toMatchObject({ move: { kind: "save", auto: true }, answer: { auto: true, success: false } });
    expect(saveOps(net, false)).toEqual([
      { type: "damage", payload: { amount: 22, damageType: "fire" } },
      { type: "addEffect", payload: { instanceId: "i1", effect: "condition:prone", from: "Goblin 1", rounds: 2 } },
      { type: "updateEffect", payload: { instanceId: "i1", dc: 13 } },
    ]);
    // A success: half, no condition; Evasion: none.
    expect(saveOps(net, true)).toEqual([{ type: "damage", payload: { amount: 11, damageType: "fire" } }]);
    expect(saveOps(net, true, true)).toEqual([]);
  });
});

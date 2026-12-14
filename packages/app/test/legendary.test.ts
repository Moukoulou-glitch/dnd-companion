import { beforeEach, describe, expect, it } from "vitest";
import { answerTurnEnd, bareName, costNow, legendaryCandidates, legendaryCost, legendaryOptions, noteTurns, resetTurnEnds, stillToAsk, turnEnds } from "../src/legendaryTurns";
import { changeSave, lrLeftOf } from "../src/monsterAsks";
import type { Encounter, EncounterEntry } from "../src/cloud";

const pc = (k: string): EncounterEntry => ({ key: k, kind: "pc", characterId: k, name: k.toUpperCase(), init: 10 });
const mon = (k: string, x: Partial<EncounterEntry> = {}): EncounterEntry => ({ key: k, kind: "monster", name: k, init: 12, hp: 50, maxHp: 50, ...x });
const enc = (turn: string | null, order: EncounterEntry[], round = 1): Encounter => ({ id: "e1", campaign: "Test", round, turn, startedAt: 0, seq: 1, order } as Encounter);

describe("L1: legendary actions at the end of another creature's turn", () => {
  beforeEach(() => resetTurnEnds());

  it("an option's cost from its name; a lower cost while it's below some hit points (as its text says)", () => {
    expect(legendaryCost("Claw")).toBe(1);
    expect(legendaryCost("Wing Attack (Costs 2 Actions)")).toBe(2);
    expect(bareName("Wing Attack (Costs 2 Actions)")).toBe("Wing Attack");
    const bite = { name: "Swipe (Costs 2 Actions)", text: "It makes one Swipe. While it is below 30 hit points, Swipe costs 1 legendary action.", cost: 2 };
    expect(costNow(bite, 31)).toBe(2);
    expect(costNow(bite, 29)).toBe(1);
    expect(legendaryOptions({ legendary: { count: 3, actions: [{ name: "Move", text: "It moves." }, { name: "Swipe (Costs 2 Actions)", text: "x" }] } }).map((o) => o.cost)).toEqual([1, 2]);
    expect(legendaryOptions(undefined)).toEqual([]);
  });

  it("who can: standing, some left, not the one whose turn ended, not stopped by a condition", () => {
    const order = [pc("a"), mon("wyrm", { laMax: 3, laLeft: 2 }), mon("spent", { laMax: 3, laLeft: 0 }), mon("down", { laMax: 3, laLeft: 3, hp: 0 }), mon("held", { laMax: 3, laLeft: 3, conditions: ["paralyzed"] }), mon("plain")];
    expect(legendaryCandidates({ order }, "a").map((x) => x.key)).toEqual(["wyrm"]);
    expect(legendaryCandidates({ order }, "wyrm")).toEqual([]);
  });

  it("a turn that moves on asks them once; answered, or the turn moving again, and it's gone; the first sight only notes", () => {
    const order = [pc("a"), pc("b"), mon("wyrm", { laMax: 3, laLeft: 3 })];
    noteTurns([enc("a", order)]);
    expect(turnEnds()).toEqual({});
    noteTurns([enc("b", order)]);
    expect(turnEnds().e1).toMatchObject({ ended: "a", endedName: "A", turn: "b" });
    expect(stillToAsk(enc("b", order), turnEnds().e1).map((x) => x.key)).toEqual(["wyrm"]);
    // The same poll again: no new question.
    noteTurns([enc("b", order)]);
    answerTurnEnd("e1", "wyrm");
    expect(stillToAsk(enc("b", order), turnEnds().e1)).toEqual([]);
    // Its own turn ending: not asked.
    noteTurns([enc("wyrm", order)]);
    noteTurns([enc("a", order, 2)]);
    expect(stillToAsk(enc("a", order, 2), turnEnds().e1)).toEqual([]);
    // Stale: the turn moved on since.
    noteTurns([enc("b", order, 2)]);
    expect(stillToAsk(enc("a", order, 2), turnEnds().e1)).toEqual([]);
    // The combat ends: forgotten.
    noteTurns([]);
    expect(turnEnds()).toEqual({});
  });
});

describe("L1: a save's roll changed, and Legendary Resistance on any failure", () => {
  const r = { total: 17, natural: 12, success: true, text: "d20 12 +5 = 17 vs DC 15: success" };
  it("Portent replaces the d20 (its bonus stays); a number added or taken away; judged against the DC again", () => {
    expect(changeSave(r, 15, { d20: 3, why: "Portent" })).toMatchObject({ total: 8, natural: 3, success: false });
    expect(changeSave(r, 15, { d20: 3, why: "Portent" }).text).toContain("Portent: d20 12 → 3 = 8 vs DC 15: failure");
    expect(changeSave(r, 15, { plus: -3, why: "Bane" })).toMatchObject({ total: 14, success: false });
    expect(changeSave({ ...r, success: false, total: 13, natural: 8 }, 15, { plus: 2, why: "Bless" })).toMatchObject({ total: 15, success: true });
    // An automatic failure stays one.
    expect(changeSave({ ...r, autoFail: "paralyzed" }, 15, { d20: 20, why: "Portent" }).success).toBe(false);
  });
  it("what it has left", () => {
    expect(lrLeftOf({ lrMax: 5, lrUsed: 2 })).toBe(3);
    expect(lrLeftOf({})).toBe(0);
  });
});

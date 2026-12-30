import { describe, expect, it } from "vitest";
import { newTurns } from "../src/beside";
import { turnSeen, turnSteps, turnsBegun } from "../src/turnFollow";

const order = ["pc:r", "m:g", "pc:c"].map((key) => ({ key }));
const at = (round: number, turn: string | null, key = "pc:c") => turnSeen({ id: "e", round, turn, order }, key);

describe("N1: following the DM's turns", () => {
  it("counts the turns begun", () => {
    expect(turnsBegun({ id: "e", round: 3, turn: "m:g", order }, "pc:r")).toBe(3);
    expect(turnsBegun({ id: "e", round: 3, turn: "m:g", order }, "pc:c")).toBe(2);
    expect(turnsBegun({ id: "e", round: 1, turn: null, order }, "pc:c")).toBe(0);
  });
  it("as it goes: its turn begins, then ends", () => {
    expect(turnSteps(at(1, "m:g"), at(1, "pc:c"), false, 0)).toEqual({ end: false, missed: 0, start: true });
    expect(turnSteps(at(1, "pc:c"), at(2, "pc:r"), true, 1)).toEqual({ end: true, missed: 0, start: false });
    // Ended by the player already.
    expect(turnSteps(at(1, "pc:c"), at(2, "pc:r"), false, 1)).toEqual({ end: false, missed: 0, start: false });
    expect(turnSteps(at(2, "pc:r"), at(2, "pc:r"), false, 1)).toEqual({ end: false, missed: 0, start: false });
  });
  it("a turn that came and went unseen", () => {
    expect(turnSteps(at(1, "m:g"), at(2, "m:g"), false, 0)).toEqual({ end: false, missed: 1, start: false });
    expect(turnSteps(at(2, "pc:r"), at(4, "pc:c"), false, 1)).toEqual({ end: false, missed: 2, start: true });
  });
  it("a whole round between two looks: its turn again", () => {
    expect(turnSteps(at(1, "pc:c"), at(2, "pc:c"), true, 1)).toEqual({ end: true, missed: 0, start: true });
    expect(turnSteps(at(1, "pc:c"), at(3, "pc:c"), true, 1)).toEqual({ end: true, missed: 1, start: true });
  });
  it("counted on another device already: not twice", () => {
    expect(turnSteps(at(1, "m:g"), at(3, "m:g"), false, 2)).toEqual({ end: false, missed: 0, start: false });
  });
  it("started early by its player: it's the turn that begins; other turns passing don't end it", () => {
    expect(turnSteps(at(1, "pc:r"), at(1, "m:g"), true, 1)).toEqual({ end: false, missed: 0, start: false });
    expect(turnSteps(at(1, "m:g"), at(1, "pc:c"), true, 1)).toEqual({ end: false, missed: 0, start: false });
    expect(turnSteps(at(1, "m:g"), at(2, "pc:r"), true, 1)).toEqual({ end: true, missed: 0, start: false });
  });
  it("the DM goes back and on again: one turn", () => {
    expect(turnSteps(at(1, "pc:c"), at(1, "m:g"), true, 1)).toEqual({ end: false, missed: 0, start: false });
    expect(turnSteps(at(1, "m:g"), at(1, "pc:c"), true, 1)).toEqual({ end: false, missed: 0, start: false });
  });
  it("opened for the first time in this combat: only its turn now", () => {
    expect(turnSteps(undefined, at(4, "m:g"), false, 0)).toEqual({ end: false, missed: 0, start: false });
    expect(turnSteps(undefined, at(4, "pc:c"), false, 0)).toEqual({ end: false, missed: 0, start: true });
  });
});

describe("S1: the turns of those beside a character", () => {
  const e = (round: number, turn: string | null) => ({ id: "e", campaign: "c", round, turn, startedAt: 0, seq: 1, order: ["pc:a", "s:a:g", "m:1"].map((key) => ({ key, kind: key.startsWith("s") ? ("summon" as const) : ("pc" as const), name: key, init: 1 })) });
  it("each counts once, seen or slept through; new in the order, only if it's its turn; the DM going back takes none", () => {
    expect(newTurns(e(1, "pc:a"), "s:a:g", undefined)).toEqual({ begun: 0, count: 0 });
    expect(newTurns(e(3, "m:1"), "s:a:g", undefined)).toEqual({ begun: 3, count: 0 });
    expect(newTurns(e(1, "s:a:g"), "s:a:g", undefined).count).toBe(1);
    expect(newTurns(e(1, "s:a:g"), "s:a:g", 0)).toEqual({ begun: 1, count: 1 });
    expect(newTurns(e(1, "m:1"), "s:a:g", 1).count).toBe(0);
    expect(newTurns(e(3, "m:1"), "s:a:g", 1).count).toBe(2);
    expect(newTurns(e(1, "pc:a"), "s:a:g", 1).count).toBe(0);
  });
});

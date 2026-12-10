import { describe, expect, it } from "vitest";
import { combineModes, conditionRoll, monsterRoll, monsterSheet } from "../src/monsterAsks";

const seq = (...faces: number[]) => {
  let i = 0;
  return () => (faces[i++ % faces.length]! - 1) / 20 + 0.001;
};
/** An invented stat block: a marsh stalker. */
const stalker = { abilities: { str: 14, dex: 16, con: 12, int: 6, wis: 13, cha: 8 }, saves: { dex: 5 }, skills: { stealth: 7, perception: 3 }, traits: [{ name: "Magic Resistance" }] };
const ms = monsterSheet({ name: "Stalker", ac: 14 }, stalker);

describe("M1: a monster's own checks and saves", () => {
  it("checks: a stat block skill's bonus, otherwise its ability modifier; saves: its own bonus", () => {
    expect(monsterRoll(ms, { kind: "check", ability: "dex", skill: "stealth" }, {}, seq(10))).toMatchObject({ total: 17, text: "d20 10 +7 (stealth +7) = 17" });
    expect(monsterRoll(ms, { kind: "check", ability: "str" }, {}, seq(10))).toMatchObject({ total: 12, text: "d20 10 +2 (STR 14 (+2)) = 12" });
    expect(monsterRoll(ms, { kind: "save", ability: "dex" }, { dc: 15 }, seq(10))).toMatchObject({ total: 15, success: true, text: "d20 10 +5 (save +5) = 15 vs DC 15: success" });
  });
  it("Magic Resistance against magic; its conditions; the DM's choice; advantage and disadvantage cancel out", () => {
    const mr = monsterRoll(ms, { kind: "save", ability: "wis" }, { magic: true, dc: 14 }, seq(4, 15));
    expect(mr).toMatchObject({ mode: "advantage", total: 16, success: true });
    expect(mr.text).toContain("Magic Resistance");
    expect(conditionRoll("check", "wis", ["Poisoned"]).mode).toBe("disadvantage");
    expect(conditionRoll("save", "dex", ["restrained"]).mode).toBe("disadvantage");
    expect(monsterRoll(ms, { kind: "save", ability: "dex" }, { dc: 2, conditions: ["stunned"] }, seq(20))).toMatchObject({ success: false, autoFail: "stunned" });
    expect(combineModes("advantage", "disadvantage")).toBe("normal");
    expect(monsterRoll(ms, { kind: "save", ability: "wis" }, { magic: true, mode: "disadvantage" }, seq(7)).mode).toBe("normal");
  });
});

import { describe, expect, it } from "vitest";
import { diceOf, multiattackCount, thrownRng } from "../src/monsterDice";
import { rollAttack, rollDice } from "../src/monsterAsks";

describe("L3: a monster's dice and its attacks a round", () => {
  it("the dice a formula rolls, twice on a critical hit", () => {
    expect(diceOf("1d8")).toEqual([8]);
    expect(diceOf("2d6+1d4")).toEqual([6, 6, 4]);
    expect(diceOf("1d6+3", true)).toEqual([6, 6]);
  });
  it("Multiattack's count from its words; 1 without one", () => {
    expect(multiattackCount([{ name: "Multiattack", text: "The beast makes three attacks, only one of which can be a Bite." }])).toBe(3);
    expect(multiattackCount([{ name: "Multiattack", text: "It makes two claw attacks." }])).toBe(2);
    expect(multiattackCount([{ name: "Multiattack", text: "It makes 4 attacks." }])).toBe(4);
    expect(multiattackCount([{ name: "Bite", text: "x" }])).toBe(1);
    expect(multiattackCount(undefined)).toBe(1);
  });
  it("3D dice off (or no screen): the app rolls, the rollers work as before", async () => {
    const rng = await thrownRng([20]);
    const r = rollAttack(5, "normal", rng);
    expect(r.roll.natural).toBeGreaterThanOrEqual(1);
    expect(r.roll.natural).toBeLessThanOrEqual(20);
    expect(rollDice("1d8", 2, false, await thrownRng(diceOf("1d8"))).amount).toBeGreaterThanOrEqual(3);
  });
});

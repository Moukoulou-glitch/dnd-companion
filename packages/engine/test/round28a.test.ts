import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "../src/index.js";
import { tableRegistry } from "./helpers.js";

const reg = tableRegistry();
const make = () => newCharacter({ id: "t", name: "T", race: "race:human", class: "class:wizard", abilities: { str: 10, dex: 14, con: 12, int: 16, wis: 12, cha: 10 } }, reg);
const on = (effect: string, choice?: string) => {
  const c = make();
  c.effects = [{ id: "e", effect, ...(choice ? { choice } : {}) } as never];
  return derive(c, reg);
};

describe("28a: spells the DM can put on a character", () => {
  it("are all there, Polymorph and True Polymorph among them", () => {
    for (const id of ["effect:polymorph", "effect:true-polymorph", "effect:bestow-cursed", "effect:feeblemind", "effect:hypnotic-pattern", "effect:banishment", "effect:moonbeam", "effect:silence", "effect:black-tentacles", "effect:mind-sliver"])
      expect(reg.find(id, "effect"), id).toBeTruthy();
  });
  it("work on the sheet", () => {
    const fm = on("effect:feeblemind");
    expect([fm.abilities.int.score.total, fm.abilities.cha.score.total]).toEqual([1, 1]);
    expect(on("effect:silence").defenses.immune).toContain("thunder");
    const cursed = on("effect:bestow-cursed", "wis");
    expect(cursed.saves.wis.disadvantage.length).toBeGreaterThan(0);
    expect(on("effect:hypnotic-pattern").speed.total).toBe(0);
  });
});

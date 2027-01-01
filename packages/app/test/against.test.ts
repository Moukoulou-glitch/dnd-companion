import { attackShouldHave } from "../src/monsterAsks";
import { describe, expect, it } from "vitest";
import { against, againstWhy } from "@dnd/vtt-contract";
import { againstSheet, againstSheetWhy, effectRoll } from "../src/monsterAsks";
import { effectOnMonster, leftBy, spent } from "../src/monsterEffects";

const A = "advantage", D = "disadvantage";
/** Every condition, and what it gives attacks from within 5 feet and from further off (PHB p. 290 to 292). */
const TABLE: [string, string[], string[]][] = [
  ["blinded", [A], [A]], ["charmed", [], []], ["deafened", [], []], ["frightened", [], []], ["grappled", [], []], ["incapacitated", [], []],
  ["invisible", [D], [D]], ["paralyzed", [A], [A]], ["petrified", [A], [A]], ["poisoned", [], []], ["prone", [A], [D]], ["restrained", [A], [A]], ["stunned", [A], [A]], ["unconscious", [A], [A, D]],
];
describe("attacks against someone, by what's on them", () => {
  it.each(TABLE)("%s, on a monster and on a sheet alike", (c, near, far) => {
    const want = near.length || far.length ? { near, far } : undefined;
    expect(against({ conditions: [c] })).toEqual(want);
    expect(againstSheet({ effects: [{ id: `condition:${c}` }] })).toEqual(want);
    expect(againstSheet({ effects: [{ id: "effect:x", includes: [{ id: `condition:${c}` }] }] })).toEqual(want);
  });
  it("restrained and prone: from 20 feet they cancel out, and each is named; from beside it, advantage", () => {
    const g = { conditions: ["restrained", "prone"] };
    expect(against(g)).toEqual({ near: [A], far: [A, D] });
    expect(againstWhy(g, false)).toEqual({ advantage: ["restrained"], disadvantage: ["prone, from more than 5 feet away"] });
    expect(againstWhy(g, true)).toEqual({ advantage: ["restrained", "prone, from within 5 feet"], disadvantage: [] });
  });
  it.each([["faerie-fire", A], ["guiding-bolt", A], ["irresistible-dance", A], ["blur", D], ["holy-aura", D], ["foresight", D]])("%s on a sheet", (id, mode) => {
    expect(againstSheet({ effects: [{ id: `effect:${id}` }] })).toEqual({ near: [mode], far: [mode] });
    expect(againstSheetWhy({ effects: [{ id: `effect:${id}` }] }, true)[mode as "advantage"]).toHaveLength(1);
  });
  it("Investiture of Wind turns aside what comes from afar alone", () => {
    expect(againstSheet({ effects: [{ id: "effect:investiture-of-wind" }] })).toEqual({ near: [], far: [D] });
  });
  it("Guiding Bolt on a monster: advantage to the next attack, whoever's, and that one takes it off", () => {
    const { effect } = leftBy({ id: "spell:guiding-bolt", name: "Guiding Bolt" }, "deos", "m:1")!;
    expect(effect).toMatchObject({ until: { key: "pc:deos", when: "end" }, next: "against", mods: { attackers: A } });
    expect(against({ effects: [effect] })).toEqual({ near: [A], far: [A] });
    expect(spent([effect, { id: "bless", name: "Bless" }], "against").map((e) => e.id)).toEqual(["bless"]);
    expect(leftBy({ id: "spell:guiding-bolt", name: "Guiding Bolt" }, "m:9", "m:1")!.effect.until!.key).toBe("m:9");
  });
  it("Vicious Mockery and Mind Sliver change the one roll they're for", () => {
    const vm = leftBy({ id: "spell:vicious-mockery", name: "Vicious Mockery" }, "b", "m:1")!.effect;
    expect(effectRoll({ effects: [vm] }, "attack").modes).toEqual([D]);
    expect(effectRoll({ effects: [vm] }, "save").modes).toEqual([]);
    const ms = leftBy({ id: "spell:mind-sliver", name: "Mind Sliver" }, "b", "m:1")!.effect;
    expect(effectRoll({ effects: [ms] }, "save", "wis").terms).toEqual([{ name: "Mind Sliver", value: "-1d4" }]);
  });
  it("put on by hand, it does the same; Blur turns attacks aside", () => {
    const def = (id: string, summary = "") => ({ kind: "effect", id: `effect:${id}`, name: id, category: "spell", modifiers: [], summary }) as never;
    expect(effectOnMonster(def("guiding-bolt"))).toMatchObject({ mods: { attackers: A }, next: "against" });
    expect(effectOnMonster(def("blur", "Attackers that rely on sight have disadvantage.")).mods!.attackers).toBe(D);
  });
});

describe("the DM's card says what the attack should have had", () => {
  it("by how near it was made; both together are a plain roll", () => {
    const both = { conditions: ["restrained", "prone"] };
    expect(attackShouldHave(both, true)).toBe("The attack should have had advantage: restrained, prone, from within 5 feet.");
    expect(attackShouldHave(both, false)).toBe("Advantage (restrained) and disadvantage (prone, from more than 5 feet away) cancel: a plain roll.");
    expect(attackShouldHave({ conditions: ["prone"] }, false)).toMatch(/^The attack should have had disadvantage/);
    expect(attackShouldHave({ conditions: [] }, true)).toBeUndefined();
  });
});

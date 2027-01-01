import { describe, expect, it } from "vitest";
import { HOUND, hounded, quarryChoice, quarryOf } from "../src/hound";
import { healthOf } from "../src/monsterAsks";
import type { AskSave } from "../src/partyAsks";

const c = (id: string) => ({ id: "never", effects: [{ id: "t", effect: "custom", companion: HOUND, choice: quarryChoice({ id, name: "Goblin 3" }) }] }) as never;
const save: AskSave = { kind: "save", what: "Fireball", ability: "dex", dc: 16, spell: { id: "spell:fireball", name: "Fireball", level: 3 } };
const at = (feet?: number) => async (from: string): Promise<Record<string, { feet: number }>> => (expect(from).toBe("never~c.hound-of-ill-omen"), feet === undefined ? {} : { "m:3": { feet } });

describe("the Hound of Ill Omen", () => {
  it("remembers whom it's after; one the app doesn't know has no id", () => {
    expect(quarryOf(c("m:3"))).toEqual({ effect: "t", id: "m:3", name: "Goblin 3" });
    expect(quarryOf(c(""))).toMatchObject({ id: "" });
    expect(quarryOf({ effects: [{ id: "t", effect: "custom", companion: HOUND }] } as never)).toBeUndefined();
    expect(quarryOf(undefined)).toBeUndefined();
  });
  it("within 5 feet of it, its summoner's spells are harder to save against: for that one alone, and by the map", async () => {
    expect(await hounded(c("m:3"), "m:3", save, at(5))).toEqual({ ...save, hindered: "Hound of Ill Omen" });
    for (const [who, near] of [["m:3", at(10)], ["m:3", at()], ["m:4", at(5)]] as const) expect(await hounded(c("m:3"), who, save, near)).toBe(save);
    // Not a spell's: no.
    const breath = { ...save, spell: undefined } as unknown as AskSave;
    expect(await hounded(c("m:3"), "m:3", breath, at(5))).toBe(breath);
    // No answer from the map isn't an error.
    expect(await hounded(c("m:3"), "m:3", save, async () => Promise.reject(new Error("down")))).toBe(save);
  });
  it("a party member picked as the one it's after", async () => {
    expect(await hounded(c("lyra"), "party:lyra", save, async () => ({ lyra: { feet: 5 } }))).toMatchObject({ hindered: "Hound of Ill Omen" });
  });
});
it("at full hit points with its temporary ones struck: grazed", () => {
  expect([healthOf(7, 7), healthOf(7, 7, true), healthOf(6, 7, true), healthOf(0, 7, true)]).toEqual(["unhurt", "grazed", "hurt", "down"]);
});

import { describe, expect, it } from "vitest";
import { newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";

const reg = tableRegistry();
let t = 1_896_000_000_000;
const clock = () => new HybridClock("t", () => (t += 1000));
const pc = () => {
  const c = newCharacter({ id: "p", name: "P", race: "race:human", class: "class:cleric", abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 16, cha: 10 } }, reg);
  c.classes = [{ class: "class:cleric", level: 5 }];
  c.hp = { current: 38, temp: 0 };
  c.concentration = { spell: "spell:bless", name: "Bless" } as never;
  return c;
};

describe("29v: what a change asked for stays with it in the history", () => {
  it("damage while concentrating: the check's DC is kept with the change, also when the history is rebuilt from the changes", () => {
    const start = pc();
    const l = new CharacterLog(structuredClone(start), reg, clock(), "party");
    l.record("damage", { amount: 24, damageType: "slashing" });
    expect(l.history.at(-1)!.prompts).toEqual([expect.objectContaining({ kind: "concentration", dc: 12, spell: "Bless" })]);
    // Another device building the character from the same changes sees the same thing to ask.
    const other = new CharacterLog(structuredClone(start), reg, clock(), "player", [...l.operations]);
    expect(other.history.at(-1)!.prompts).toEqual([expect.objectContaining({ kind: "concentration", dc: 12 })]);
  });
});

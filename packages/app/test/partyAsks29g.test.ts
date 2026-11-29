import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { describeAnswer, type Ask } from "../src/partyAsks.js";

const reg = tableRegistry();

describe("29g: save spells' effects on party members", () => {
  it("the new effects do what they say on a sheet", () => {
    const c = newCharacter({ id: "t", name: "T", race: "race:human", class: "class:fighter", abilities: { str: 14, dex: 12, con: 12, int: 10, wis: 10, cha: 10 } }, reg);
    c.effects = [
      { id: "a", effect: "effect:vicious-mockery" },
      { id: "b", effect: "effect:sunburst" },
      { id: "c", effect: "effect:rimes-binding-ice" },
    ] as never;
    c.inventory.push({ id: "ls", item: "item:longsword", quantity: 1, equipped: true, attuned: false } as never);
    const s = derive(c, reg);
    expect(s.attacks[0]?.attack.disadvantage.some((d) => /Vicious Mockery/.test(d))).toBe(true);
    expect(s.effects.map((e) => e.name)).toEqual(expect.arrayContaining(["Vicious Mockery", "Sunburst", "Rime's Binding Ice"]));
    expect(s.effects.find((e) => e.name === "Sunburst")?.turn?.save).toMatchObject({ ability: "con", ends: true });
    expect(s.speed.total).toBe(0);
    for (const id of ["effect:tashas-mind-whip", "effect:dissonant-whispers", "effect:sunbeam", "effect:maximilians-earthen-grasp"]) expect(reg.find(id, "effect")).toBeTruthy();
  });
  it("a notice says what it says", () => {
    const a: Ask = { id: "n", fromId: "t", fromName: "Doran", targetId: "f", targetName: "Lysa", kind: "notice", at: 0, deadline: 0, targetSeen: false, fromSeen: true, body: { kind: "notice", what: "Hold", text: "Doran: Wisdom save 14 against your Hold, succeeded: Hold ends." }, answer: { used: [] } };
    expect(describeAnswer(a, () => "")).toBe("Doran: Wisdom save 14 against your Hold, succeeded: Hold ends.");
  });
});

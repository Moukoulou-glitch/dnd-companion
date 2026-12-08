import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";

const reg = tableRegistry();
let t = 1_900_000_000_000;
const warlock = (pact: string, level = 3) => {
  const c = newCharacter({ id: "w", name: "Wyn", race: "race:human", class: "class:warlock", abilities: { str: 10, dex: 14, con: 14, int: 10, wis: 10, cha: 16 } }, reg);
  c.classes = [{ class: "class:warlock", level }];
  c.choices["feature:pact-boon"] = { option: [pact] };
  c.inventory = [];
  return new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
};
const pacts = (l: CharacterLog) => l.character.inventory.filter((i) => i.pact);

describe("29ai: pact items", () => {
  it("a talisman: worn, yours; a new one turns the old to ash", () => {
    const l = warlock("feature:pact-of-the-talisman");
    l.record("useAction", { action: "talisman-ceremony" });
    expect(pacts(l)).toEqual([expect.objectContaining({ item: "item:pact-talisman", equipped: true, pact: { kind: "talisman", owner: "w", ownerName: "Wyn" } })]);
    const notes = l.record("useAction", { action: "talisman-ceremony" });
    expect(pacts(l)).toHaveLength(1);
    expect(notes.join(" ")).toMatch(/old talisman turns to ash/);
  });
  it("a Book of Shadows: in the Items; and a warning while it's not", () => {
    const l = warlock("feature:pact-of-the-tome");
    expect(derive(l.character, reg).warnings.join(" ")).toMatch(/Book of Shadows/);
    l.record("useAction", { action: "book-of-shadows-ceremony" });
    expect(pacts(l)).toEqual([expect.objectContaining({ item: "item:book-of-shadows", pact: expect.objectContaining({ kind: "tome" }) })]);
    expect(derive(l.character, reg).warnings.join(" ")).not.toMatch(/Book of Shadows/);
  });
  it("a pact weapon: the melee weapon picked, in hand, proficient; the next one replaces it", () => {
    const l = warlock("feature:pact-of-the-blade");
    expect(derive(l.character, reg).actions.find((a) => a.id === "pact-weapon")?.choose?.options).toContain("Greatsword");
    l.record("useAction", { action: "pact-weapon", choice: "Greatsword" });
    expect(pacts(l)).toEqual([expect.objectContaining({ item: "item:greatsword", equipped: true })]);
    expect(derive(l.character, reg).attacks.find((a) => a.itemInstanceId === pacts(l)[0]!.id)).toMatchObject({ name: "Greatsword (pact weapon)", proficient: true });
    l.record("useAction", { action: "pact-weapon", choice: "Rapier" });
    expect(pacts(l).map((i) => i.item)).toEqual(["item:rapier"]);
  });
  it("a magic weapon bound by the ritual comes back instead of a new one; binding another breaks the first bond", () => {
    const l = warlock("feature:pact-of-the-blade");
    l.record("addItem", { instanceId: "fb", item: "item:flame-tongue-shortsword", quantity: 1 });
    l.record("addItem", { instanceId: "sw", item: "item:sun-blade", quantity: 1 });
    l.record("setItem", { instanceId: "fb", pact: { kind: "blade", owner: "w", ownerName: "Wyn" } });
    l.record("useAction", { action: "pact-weapon", choice: "Mace" });
    expect(l.character.inventory.find((i) => i.id === "fb")).toMatchObject({ equipped: true });
    expect(l.character.inventory.some((i) => i.item === "item:mace")).toBe(false);
    l.record("setItem", { instanceId: "sw", pact: { kind: "blade", owner: "w", ownerName: "Wyn" } });
    expect(l.character.inventory.find((i) => i.id === "fb")?.pact).toBeUndefined();
  });
  it("someone else's talisman, given with its owner: kept as theirs", () => {
    const l = warlock("feature:pact-of-the-chain");
    l.record("addItem", { instanceId: "g", item: "item:pact-talisman", quantity: 1 });
    l.record("setItem", { instanceId: "g", pact: { kind: "talisman", owner: "other", ownerName: "Never" } });
    expect(pacts(l)[0]?.pact).toEqual({ kind: "talisman", owner: "other", ownerName: "Never" });
  });
});

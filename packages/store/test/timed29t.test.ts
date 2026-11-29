import { describe, expect, it } from "vitest";
import { newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";

const reg = tableRegistry();
let t = 1_896_000_000_000;
const pc = () => {
  const c = newCharacter({ id: "x", name: "X", race: "race:human", class: "class:fighter", abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } }, reg);
  c.hp = { current: 20, temp: 0 };
  return new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
};

describe("29t: a party member's concentration spell keeps the caster's time", () => {
  it("doesn't count down on the target's turn or when time passes; the caster's app sets it", () => {
    const l = pc();
    l.record("addEffect", { instanceId: "b", effect: "effect:bless", from: "Deos's Bless", timedBy: "Deos's Bless" });
    l.record("addEffect", { instanceId: "own", effect: "effect:heroism", from: "Mine" });
    const bless = () => l.character.effects.find((e) => e.id === "b")!;
    expect(bless()).toMatchObject({ rounds: 10, timedBy: "Deos's Bless" });
    l.record("endTurn", {});
    expect(bless().rounds).toBe(10);
    // One that isn't kept by a caster counts down as before.
    expect(l.character.effects.find((e) => e.id === "own")!.rounds).toBe(9);
    l.record("passTime", { minutes: 1 });
    expect(bless().rounds).toBe(10);
    l.record("updateEffect", { instanceId: "b", rounds: 8, minutes: null });
    expect(bless().rounds).toBe(8);
  });
  it("an older effect without it counts down as before (older logs replay unchanged)", () => {
    const l = pc();
    l.record("addEffect", { instanceId: "b", effect: "effect:bless", from: "Deos's Bless" });
    l.record("endTurn", {});
    expect(l.character.effects[0]!.rounds).toBe(9);
  });
});

describe("29t: Lesser Restoration from a party member", () => {
  it("ends Harm (a disease) or Blinded, as picked", () => {
    const l = pc();
    l.record("damage", { amount: 10, damageType: "necrotic", magical: true, fromSpell: true, floor: 1, maxHpCut: { name: "Harm", minutes: 60, disease: true } });
    l.record("addEffect", { instanceId: "bl", effect: "condition:blinded" });
    l.record("addEffect", { instanceId: "lr1", effect: "effect:lesser-restoration", choice: "Blinded", from: "Deos's Lesser Restoration" });
    expect(l.character.effects.some((e) => e.effect === "condition:blinded")).toBe(false);
    expect(l.character.effects.some((e) => e.custom?.name === "Harm")).toBe(true);
    l.record("addEffect", { instanceId: "lr2", effect: "effect:lesser-restoration", choice: "A disease", from: "Deos's Lesser Restoration" });
    expect(l.character.effects.some((e) => e.custom?.name === "Harm")).toBe(false);
  });
});

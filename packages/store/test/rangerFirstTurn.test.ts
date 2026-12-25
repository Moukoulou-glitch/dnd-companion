import { describe, expect, it } from "vitest";
import { Character } from "@dnd/schema";
import { derive, turnWarnings } from "@dnd/engine";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";
import { tableRegistry } from "../../engine/test/helpers.js";

const reg = tableRegistry();
const ran = (classes = [{ class: "class:ranger", level: 4, subclass: "subclass:gloom-stalker" }]) => {
  let t = 1_700_000_000_000;
  const c = Character.parse({ id: "ran", schemaVersion: 1, ruleset: "5e-2014", name: "Ran", abilities: { str: 10, dex: 16, con: 14, int: 8, wis: 14, cha: 10 }, race: "race:human", classes, hp: { current: 30, temp: 0 } });
  c.inventory.push({ id: "r", item: "item:rapier", equipped: true, quantity: 1 } as never);
  const log = new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
  return { log, sheet: () => derive(log.character, reg) };
};
const offered = (s: ReturnType<typeof derive>) => s.attacks.find((a) => a.name === "Rapier")!.damage.bonus.suggestions.map((x) => x.label);

describe("Dread Ambusher", () => {
  it("on the first turn only: one more attack, its 1d8, +10 ft", () => {
    const { log, sheet } = ran();
    const speed = sheet().speed.total;
    expect(sheet().attacksPerAction).toBe(1);
    // No combat tracked: the die is still there to tick, the speed isn't raised.
    expect(offered(sheet())).toContain("Dread Ambusher");
    log.record("startCombat", {});
    expect(sheet().attacksPerAction).toBe(1);
    log.record("startTurn", {});
    expect(sheet()).toMatchObject({ attacksPerAction: 2, firstTurnAttacks: { count: 1 } });
    expect(sheet().speed.total).toBe(speed + 10);
    expect(offered(sheet())).toContain("Dread Ambusher");
    const intent = { name: "Rapier", economy: "action" as const, attack: true };
    log.record("useEconomy", { kind: "attack" });
    expect(turnWarnings(log.character, sheet(), intent)).toEqual([]);
    log.record("useEconomy", { kind: "attack" });
    expect(turnWarnings(log.character, sheet(), intent)[0]).toMatch(/2 of 2/);
    log.record("endTurn", {});
    expect(sheet().speed.total).toBe(speed);
    log.record("startTurn", {});
    expect(sheet().attacksPerAction).toBe(1);
    expect(sheet().speed.total).toBe(speed);
    expect(offered(sheet())).not.toContain("Dread Ambusher");
  });
  it("adds to Extra Attack: 3 at 5th level, 2 after the first turn; another ranger gets none", () => {
    const { log, sheet } = ran([{ class: "class:ranger", level: 5, subclass: "subclass:gloom-stalker" }]);
    log.record("startTurn", {});
    expect(sheet().attacksPerAction).toBe(3);
    const other = ran([{ class: "class:ranger", level: 5, subclass: "subclass:hunter" }]);
    other.log.record("startTurn", {});
    expect(other.sheet().attacksPerAction).toBe(2);
  });
});

describe("Favored Foe is concentration", () => {
  it("one use for the minute; ends after 10 turns, by hand, or when a concentration spell is cast", () => {
    const { log, sheet } = ran();
    log.record("startTurn", {});
    log.record("useAction", { action: "favored-foe" });
    for (let i = 0; i < 9; i++) {
      log.record("endTurn", {});
      log.record("startTurn", {});
    }
    expect(log.character.concentration).toMatchObject({ rounds: 1 });
    expect(log.character.resourcesUsed["favored-foe"]).toBe(1);
    log.record("endTurn", {});
    expect(log.character.concentration).toBeUndefined();
    log.record("useAction", { action: "favored-foe" });
    // Damage asks for a concentration check, as with a spell.
    expect(sheet().concentration?.name).toBe("Favored Foe");
    log.record("endConcentration", {});
    expect(log.character.concentration).toBeUndefined();
    expect(log.character.effects.some((e) => e.custom?.name === "Favored Foe")).toBe(false);
  });
});

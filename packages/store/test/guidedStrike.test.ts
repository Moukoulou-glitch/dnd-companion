import { describe, expect, it } from "vitest";
import { Character } from "@dnd/schema";
import { derive } from "@dnd/engine";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";
import { tableRegistry } from "../../engine/test/helpers.js";

const reg = tableRegistry();
function logFor(cls: string, sub: string, level: number) {
  let t = 1_700_000_000_000;
  const c = Character.parse({ id: "gs", schemaVersion: 1, ruleset: "5e-2014", name: "Gs", abilities: { str: 16, dex: 10, con: 14, int: 8, wis: 14, cha: 14 }, race: "race:human", classes: [{ class: cls, level, subclass: sub }], hp: { current: 28, temp: 0 } });
  return new CharacterLog(c, reg, new HybridClock("test", () => (t += 1000)), "player");
}

describe("L5: Guided Strike spends Channel Divinity", () => {
  for (const [cls, sub, id, lvl] of [["class:paladin", "subclass:oath-of-conquest", "guided-strike-paladin", 3], ["class:cleric", "subclass:war-domain", "guided-strike", 2]] as const) {
    it(`${sub}: the action costs Channel Divinity; using it spends one, in combat or not`, () => {
      const log = logFor(cls, sub, lvl);
      const a = () => derive(log.character, reg).actions.find((x) => x.id === id)!;
      expect(a()).toBeTruthy();
      expect(a().cost?.remaining).toBe(1);
      // No pre-roll "suggested" +10 any more (it was never spent): it is chosen after the roll.
      expect(JSON.stringify(reg.list("feature").filter((f) => /guided-strike/.test(f.id)).map((f) => (f as { grant?: { modifiers?: unknown } }).grant?.modifiers ?? null))).toBe("[null,null]");
      log.record("useAction", { action: id });
      expect(a().cost?.remaining).toBe(0);
      log.record("rest", { kind: "long" });
      expect(a().cost?.remaining).toBe(1);
      log.record("startCombat", {});
      log.record("startTurn", {});
      log.record("useAction", { action: id });
      expect(a().cost?.remaining).toBe(0);
    });
  }
});

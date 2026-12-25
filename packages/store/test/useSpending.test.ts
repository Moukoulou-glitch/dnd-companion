import { describe, expect, it } from "vitest";
import { Character } from "@dnd/schema";
import { derive } from "@dnd/engine";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";
import { tableRegistry } from "../../engine/test/helpers.js";

const reg = tableRegistry();
const pc = (cls: string, level: number, subclass: string, race = "race:human") => {
  let t = 1_700_000_000_000;
  const c = Character.parse({ id: "c", schemaVersion: 1, ruleset: "5e-2014", name: "C", abilities: { str: 16, dex: 14, con: 14, int: 14, wis: 14, cha: 16 }, race, classes: [{ class: cls, level, subclass }], hp: { current: 50, temp: 0 } });
  const log = new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
  return { log, sheet: () => derive(log.character, reg) };
};
const named = (re: RegExp) => reg.list("subclass").find((s) => re.test(s.id))! as { id: string; class: string };

describe("L9: features held by concentration", () => {
  for (const [re, level, id] of [[/archfey/, 14, "dark-delirium"], [/trickery/, 3, "invoke-duplicity"], [/glamour/, 6, "mantle-of-majesty"], [/draconic$|draconic-bloodline/, 18, "draconic-presence"]] as const) {
    it(`${id}: takes concentration for a minute; ending it switches its state off`, () => {
      const sub = named(re);
      const { log, sheet } = pc(sub.class, level, sub.id);
      const a = sheet().actions.find((x) => x.id === id)!;
      log.record("useAction", { action: id });
      expect(log.character.concentration).toMatchObject({ spell: `feature:${id}`, rounds: 10 });
      for (const t of a.toggles) expect(log.character.toggles).toContain(t);
      log.record("endConcentration", {});
      expect(log.character.effects).toEqual([]);
      for (const t of a.toggles) expect(log.character.toggles).not.toContain(t);
    });
  }
});

describe("L9: one more attack while it's on", () => {
  it("Invincible Conqueror (3) and Astral Barrage (3)", () => {
    for (const [re, level, id] of [[/oath-of-conquest/, 20, "invincible-conqueror"], [/astral-self/, 17, "awakened-astral-self"]] as const) {
      const sub = named(re);
      const { log, sheet } = pc(sub.class, level, sub.id);
      expect(sheet().attacksPerAction).toBe(2);
      log.record("useAction", { action: id });
      expect(sheet().attacksPerAction).toBe(3);
    }
  });
});

describe("L9: options that cost a use say so", () => {
  it("Power Surge spends one", () => {
    const sub = named(/war-magic/);
    const { sheet } = pc(sub.class, 6, sub.id);
    const f = reg.list("feature").find((x) => x.id === "feature:war-magic-power-surge") as { grant?: { modifiers?: { spends?: unknown }[] } };
    expect(f.grant?.modifiers?.[0]?.spends).toEqual({ resource: "power-surge", amount: 1 });
    expect(sheet().resources.some((r) => r.id === "power-surge")).toBe(true);
  });
});

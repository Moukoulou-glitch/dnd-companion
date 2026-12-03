import { describe, expect, it } from "vitest";
import { Character } from "@dnd/schema";
import { derive } from "../src/derive.js";
import { tableRegistry } from "./helpers.js";

const reg = tableRegistry();
const pc = (effects: unknown[]) =>
  derive(Character.parse({ id: "p", schemaVersion: 1, ruleset: "5e-2014", name: "P", abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, race: "race:human", classes: [{ class: "class:fighter", level: 1 }], hp: { current: 10, temp: 0 }, effects }), reg);

describe("29v: Guidance is used up by its d4", () => {
  it("is offered on checks and marked to go once that d4 is rolled, like Resistance", () => {
    const s = pc([{ id: "g", effect: "effect:guidance", rounds: 10 }, { id: "r", effect: "effect:resistance", rounds: 10 }]);
    expect(s.effects.find((e) => e.instanceId === "g")).toMatchObject({ usedUp: "Guidance" });
    expect(s.effects.find((e) => e.instanceId === "r")).toMatchObject({ usedUp: "Resistance" });
    expect(s.skills.athletics.suggestions.some((x) => x.label === "Guidance")).toBe(true);
  });
});

import { targetWarnings } from "../src/targets.js";
describe("29v: a fallen party member is still a target", () => {
  it("no 0-HP warning for a party member (Shield of Faith on an unconscious friend); still one for a companion", () => {
    const t = { id: "party:x", kind: "party" as const, name: "X", type: "humanoid", effects: [], hp: 0, max: 30 };
    expect(targetWarnings(t as never, {}, "Shield of Faith")).toEqual([]);
    expect(targetWarnings({ ...t, kind: "companion" } as never, {}, "Cure Wounds")[0]).toMatch(/0 hit points/);
  });
});

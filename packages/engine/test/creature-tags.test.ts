import { describe, expect, it } from "vitest";
import { CreatureDef } from "@dnd/schema";

const base = { kind: "creature", id: "creature:dm-test", name: "Test Wight", source: { pack: "dm-creatures" }, size: "Medium", type: "undead", ac: 14, hp: 30, speed: { walk: 30 }, abilities: { str: 12, dex: 12, con: 12, int: 10, wis: 10, cha: 10 }, cr: 2 };

describe("V1: a stat block's tags and legendary actions", () => {
  it("both are optional: older stat blocks still pass", () => {
    expect(CreatureDef.safeParse(base).success).toBe(true);
  });
  it("tags and legendary actions (how many a round, each option) pass; bad ones don't", () => {
    const ok = CreatureDef.safeParse({ ...base, tags: ["Homebrew", "Ero"], legendary: { count: 3, actions: [{ name: "Move", text: "It moves." }, { name: "Swipe (Costs 2 Actions)", text: "One claw." }] } });
    expect(ok.success).toBe(true);
    expect(CreatureDef.safeParse({ ...base, tags: [""] }).success).toBe(false);
    expect(CreatureDef.safeParse({ ...base, legendary: { count: 0, actions: [] } }).success).toBe(false);
  });
});

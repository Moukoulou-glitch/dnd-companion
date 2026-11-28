import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "../src/index.js";
import { tableRegistry } from "./helpers.js";

const reg = tableRegistry();

describe("26c: domain and oath spells", () => {
  it("a Life cleric at 7th has Death Ward and Guardian of Faith always prepared", () => {
    const c = newCharacter({ id: "l", name: "L", race: "race:human", class: "class:cleric", abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 16, cha: 10 } }, reg);
    c.classes = [{ class: "class:cleric", subclass: "subclass:life", level: 7 }];
    const ids = derive(c, reg).spells.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["spell:death-ward", "spell:guardian-of-faith"]));
  });

  it("every always-prepared subclass list gives two spells at each level it lists", () => {
    const bad: string[] = [];
    for (const sub of reg.list("subclass")) {
      for (const f of sub.features) {
        const id = typeof f === "string" ? f : f.feature;
        const def = reg.find(id, "feature");
        const spells = (def?.grant?.spells ?? []).filter((s) => s.casting === "always prepared");
        // Circle of the Land picks its terrain list (eight spells in one feature).
        if (spells.length && spells.length !== 2 && !id.startsWith("feature:circle-of-the-land-")) bad.push(`${sub.id} ${id}: ${spells.length}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

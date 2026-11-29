import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";

const reg = tableRegistry();

describe("29k: cover", () => {
  it("+2 or +5 on AC and Dexterity saves; only the best one counts", () => {
    const c = newCharacter({ id: "t", name: "T", race: "race:human", class: "class:fighter", abilities: { str: 14, dex: 12, con: 12, int: 10, wis: 10, cha: 10 } }, reg);
    const base = derive(c, reg);
    c.effects = [{ id: "a", effect: "other:half-cover" }] as never;
    const half = derive(c, reg);
    expect(half.ac.total - base.ac.total).toBe(2);
    expect(half.saves.dex.total - base.saves.dex.total).toBe(2);
    expect(half.saves.con.total).toBe(base.saves.con.total);
    c.effects = [{ id: "a", effect: "other:half-cover" }, { id: "b", effect: "other:three-quarters-cover" }] as never;
    const both = derive(c, reg);
    expect(both.ac.total - base.ac.total).toBe(5);
    expect(both.saves.dex.total - base.saves.dex.total).toBe(5);
    expect(reg.find("other:total-cover", "effect")).toBeTruthy();
  });
});

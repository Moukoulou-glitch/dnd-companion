import { describe, expect, it } from "vitest";
import { newCharacter, derive } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { conditionsOn, targetModes } from "../src/monsterAsks.js";

const reg = tableRegistry();
describe("what's on a target changes attacks against it", () => {
  it("a character's conditions, those a spell brings too", () => {
    const with1 = (effect: string) => ({ effects: derive({ ...newCharacter({ id: "w", name: "W", race: "race:human", class: "class:wizard", abilities: { str: 8, dex: 14, con: 14, int: 18, wis: 12, cha: 10 } } as never, reg), effects: [{ id: "e", effect }] } as never, reg).effects });
    expect(conditionsOn(with1("condition:restrained"))).toContain("restrained");
    expect(targetModes(with1("condition:restrained"))).toEqual(["advantage"]);
    expect(targetModes(with1("condition:prone"), true)).toEqual(["advantage"]);
    expect(targetModes(with1("condition:prone"), false)).toEqual(["disadvantage"]);
    expect(targetModes(with1("effect:hold-person"))).toEqual(["advantage"]);
    expect(targetModes(with1("effect:faerie-fire"))).toEqual(["advantage"]);
    expect(targetModes(with1("effect:bless"))).toEqual([]);
    expect(targetModes({ toggles: ["dodging"] })).toEqual(["disadvantage"]);
  });
});

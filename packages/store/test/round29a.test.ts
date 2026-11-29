import { describe, expect, it } from "vitest";
import { newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";

const reg = tableRegistry();

describe("29a: a concentration spell's effects on party members", () => {
  it("are linked, and cleared by spell", () => {
    const c = newCharacter({ id: "c", name: "C", race: "race:human", class: "class:cleric", abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 16, cha: 10 } }, reg);
    let t = 0;
    const l = new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
    l.record("partyLink", { add: { target: "party:k1", instance: "i1", spell: "spell:bless", name: "Bless" } });
    l.record("partyLink", { add: { target: "party:k2", instance: "i2", spell: "spell:shield-of-faith", name: "Shield of Faith" } });
    l.record("partyLink", { clear: ["spell:bless"] });
    expect(l.character.partyLinks).toEqual([{ target: "party:k2", instance: "i2", spell: "spell:shield-of-faith", name: "Shield of Faith" }]);
    l.record("partyLink", { clear: ["spell:shield-of-faith"] });
    expect(l.character.partyLinks).toBeUndefined();
  });
});

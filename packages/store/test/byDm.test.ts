import { describe, expect, it } from "vitest";
import { Character } from "@dnd/schema";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";
import { tableRegistry } from "../../engine/test/helpers.js";

const reg = tableRegistry();
describe("L7: notes put on a character by the DM", () => {
  it("say so, also ones from before (read from who wrote the change); the player's don't; 35,000 characters fit", () => {
    let t = 1_700_000_000_000;
    const c = Character.parse({ id: "n", schemaVersion: 1, ruleset: "5e-2014", name: "N", abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, race: "race:human", classes: [{ class: "class:fighter", level: 1 }], hp: { current: 10, temp: 0 } });
    const clock = new HybridClock("t", () => (t += 1000));
    const dm = new CharacterLog(c, reg, clock, "dm");
    dm.record("addNote", { title: "Recap", body: "Α".repeat(35000) });
    const player = new CharacterLog(c, reg, clock, "player", [...dm.operations]);
    player.record("addNote", { title: "Mine", body: "x" });
    expect(player.character.notes.map((n) => [n.title, !!n.byDm])).toEqual([["Mine", false], ["Recap", true]]);
    expect(() => Character.parse(player.character)).not.toThrow();
    expect(() => dm.record("addNote", { title: "", body: "Α".repeat(35001) })).toThrow();
  });
});

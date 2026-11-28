import { describe, expect, it } from "vitest";
import { newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";

const reg = tableRegistry();

describe("27f: the DM's Sending in the player's notes", () => {
  it("who it's from and the words can't be changed; colour and pin can", () => {
    const c = newCharacter({ id: "c", name: "C", race: "race:human", class: "class:fighter", abilities: { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 } }, reg);
    let t = 0;
    const l = new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
    l.record("addNote", { title: "Sending from Archmage Teliol", body: "Come at dusk.", category: "blue", fromDm: true });
    const id = l.character.notes[0]!.id;
    l.record("updateNote", { id, title: "Sending from my friend", body: "Stay home.", category: "gold", pinned: true });
    expect(l.character.notes[0]).toMatchObject({ title: "Sending from Archmage Teliol", body: "Come at dusk.", category: "gold", pinned: true, fromDm: true });
  });
});

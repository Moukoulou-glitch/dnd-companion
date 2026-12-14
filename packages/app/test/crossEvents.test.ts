import { describe, expect, it } from "vitest";
import { newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../../store/src/log.js";
import { HybridClock } from "../../store/src/clock.js";
import { receivedEvents, sentEvent, withReceived } from "../src/crossEvents";
import type { RollRecord } from "../src/rolls";

const reg = tableRegistry();
const names = { effectName: (e: string) => reg.find(reg.effectId(e), "effect")?.name };
let t = 1_900_000_000_000;
const clock = () => new HybridClock("t", () => (t += 1000));

function fighter() {
  return newCharacter({ id: "b", name: "Brin", race: "race:human", class: "class:fighter", abilities: { str: 15, dex: 12, con: 14, int: 10, wis: 10, cha: 8 } }, reg);
}

describe("V1: what one character does to another, in both characters' Recent rolls", () => {
  it("the one it was done to: each send from another character (or the DM) is one record, with the hit points it moved", () => {
    const b = new CharacterLog(fighter(), reg, clock(), "player");
    b.record("damage", { amount: 6, damageType: "slashing" });
    // A party member's healing and Bless, sent together (their app records them on a copy, as "party:<name>").
    const from = new CharacterLog(b.character, reg, clock(), "party:Aria");
    from.record("heal", { amount: 4 });
    from.record("addEffect", { instanceId: "bless-1", effect: "effect:bless" });
    b.merge([...from.operations]);
    // The player's own roll later: not from anyone else.
    b.record("setTempHp", { amount: 3 });
    // The DM ends the Bless.
    const dm = new CharacterLog(b.character, reg, clock(), "dm");
    dm.record("removeEffect", { instanceId: "bless-1" });
    b.merge([...dm.operations]);
    const got = receivedEvents(b.history, names);
    expect(got.map((r) => r.title)).toEqual(["From the DM: Bless ended", "From Aria: healed 4, Bless"]);
    const aria = got[1]!;
    expect(aria).toMatchObject({ kind: "event", total: 4, physical: false });
    // 12 hit points (10 + Constitution 2), 6 after the damage: 4 back.
    expect(aria.lines.at(-1)).toEqual({ source: "Hit points", detail: "6 → 10", total: 4 });
  });

  it("a save answered on this phone: its damage (from another character or a monster) and the caster's effect count too", () => {
    const b = new CharacterLog(fighter(), reg, clock(), "player");
    const n = { ...names, self: { id: "b", name: "Brin" }, sourceName: (s: string) => ({ a1: "Aria", "m:wolf": "Dire Wolf" })[s] };
    b.record("damage", { amount: 5, damageType: "radiant", source: "a1" });
    b.record("addEffect", { instanceId: "hp-1", effect: "effect:bless", from: "Aria's Bless" });
    b.record("damage", { amount: 3, damageType: "piercing", source: "m:wolf" });
    // Their own: a damage with no source, and an effect they put on themselves.
    b.record("damage", { amount: 1 });
    b.record("addEffect", { instanceId: "own", effect: "effect:bless", from: "Brin's Bless" });
    expect(receivedEvents(b.history, n).map((r) => r.title)).toEqual(["From Dire Wolf: 3 piercing damage", "From Aria: 5 radiant damage, Bless"]);
    // The DM's phone sends a monster's damage: by the monster's name.
    const dm = new CharacterLog(b.character, reg, clock(), "dm");
    dm.record("damage", { amount: 4, damageType: "slashing", source: "m:wolf" });
    b.merge([...dm.operations]);
    expect(receivedEvents(b.history, n)[0]!.title).toBe("From Dire Wolf: 4 slashing damage");
  });

  it("the one who did it: a record of what they sent (nothing for a change that isn't between characters)", () => {
    const sent = sentEvent("Brin", [{ type: "damage", payload: { amount: 7, damageType: "fire" } }], names)!;
    expect(sent).toMatchObject({ kind: "event", title: "To Brin: 7 fire damage", total: 7, byType: { fire: 7 } });
    expect(sentEvent("Brin", [{ type: "updateEffect", payload: { instanceId: "x" } }] as never, names)).toBeUndefined();
    expect(sentEvent("Brin", [{ type: "stabilize", payload: { how: "first aid" } }], names)!.title).toBe("To Brin: stable");
  });

  it("merged into the roll history by time, newest first", () => {
    const b = new CharacterLog(fighter(), reg, clock(), "player");
    const roll: RollRecord = { id: "r1", at: t + 500, title: "Attack", kind: "d20", total: 15, crit: false, fumble: false, physical: false, lines: [] };
    const from = new CharacterLog(b.character, reg, clock(), "party:Aria");
    from.record("heal", { amount: 2 });
    b.merge([...from.operations]);
    const list = withReceived([roll], b.history, names);
    expect(list.map((r) => r.id)).toEqual([`from:${from.operations[0]!.id}`, "r1"]);
    // Nothing received: the rolls as they are.
    expect(withReceived([roll], new CharacterLog(fighter(), reg, clock(), "player").history, names)).toEqual([roll]);
  });
});

import { describe, expect, it } from "vitest";
import { newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";

const reg = tableRegistry();
const make = () => {
  const c = newCharacter({ id: "c", name: "C", race: "race:human", class: "class:fighter", abilities: { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 } }, reg);
  let t = 0;
  return new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
};

describe("27b: the DM's campaign clock", () => {
  it("takes the clock and locks the calendar: no rests, new days or player changes move it; time passes still runs timers", () => {
    const l = make();
    l.record("setCalendar", { campaign: { kind: "mithiologio", minutes: 10000 } });
    expect(l.character.story.calendar).toMatchObject({ kind: "mithiologio", minutes: 10000, campaign: true });
    l.record("rest", { kind: "long", addDay: true });
    l.record("rest", { kind: "short" });
    l.record("passTime", { minutes: 60 });
    expect(l.character.story.calendar.minutes).toBe(10000);
    const notes = l.record("setCalendar", { add: 1440 });
    expect(notes.join(" ")).toMatch(/DM sets the date/);
    l.record("setCalendar", { kind: "normal", minutes: 5 });
    expect(l.character.story.calendar).toMatchObject({ kind: "mithiologio", minutes: 10000 });
    // A second long rest the same in-world day isn't warned under a campaign clock.
    expect(l.record("rest", { kind: "long" }).join(" ")).not.toMatch(/within 24 hours/);
    // The DM moves it; then stops the clock: the calendar is the player's again.
    l.record("setCalendar", { campaign: { kind: "mithiologio", minutes: 11440 } });
    expect(l.character.story.calendar.minutes).toBe(11440);
    l.record("setCalendar", { campaign: null });
    expect(l.character.story.calendar.campaign).toBeUndefined();
    l.record("setCalendar", { add: 60 });
    expect(l.character.story.calendar.minutes).toBe(11500);
  });
});

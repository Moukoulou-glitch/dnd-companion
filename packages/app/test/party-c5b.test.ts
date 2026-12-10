import { describe, expect, it } from "vitest";
import { newCharacter } from "@dnd/engine";
import { CharacterLog, HybridClock } from "@dnd/store";
import { tableRegistry } from "../../engine/test/helpers.js";
import { buildSummary, pcPart, type LogEntry } from "../src/fightSummary";
import { partyLines } from "../src/components/PartySummary";

const reg = tableRegistry();
let t = 1_899_000_000_000;

describe("C5b: the party's summary", () => {
  it("each character's part from their log over the fight (temporary hit points count), the rest from the combat log", () => {
    const c = newCharacter({ id: "f", name: "Fighter", race: "race:human", class: "class:fighter", abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } }, reg);
    c.classes = [{ class: "class:fighter", level: 5 }];
    c.hp = { current: 20, temp: 0 };
    const l = new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
    l.record("damage", { amount: 5 }); // before the fight
    const from = t + 500;
    l.record("setTempHp", { amount: 4 });
    l.record("damage", { amount: 10 }); // 4 temporary + 6
    l.record("useAction", { action: "second-wind" });
    l.record("heal", { amount: 3 });
    l.record("damage", { amount: 2, source: "w" }); // a party member's (the wizard's) spell
    l.record("damage", { amount: 38 }); // down
    const to = t + 500;
    l.record("damage", { amount: 3 }); // after the fight
    const part = pcPart("f", "Fighter", c, [...l.operations], reg, from, to);
    expect(part).toMatchObject({ taken: 10 + 12, takenHits: 3, healed: 3, downs: 1, hpEnd: 0, takenBy: { w: 2 } });
    expect(part.spent).toEqual(["Second Wind"]);

    const log: LogEntry[] = [
      { id: "1", at: 1, kind: "attack", text: "Fighter: Longsword against Ogre: a critical hit.", data: { from: "f", to: "m:o", crit: true } },
      { id: "2", at: 2, kind: "damage", text: "Fighter: Longsword: it lands.", data: { from: "f", to: "m:o", amount: 18 } },
      { id: "3", at: 3, kind: "damage", text: "Fighter: Longsword: it lands. Ogre is down.", data: { from: "f", to: "m:o", amount: 41, kill: true } },
      { id: "4", at: 4, kind: "attack", text: "Ogre: Greatclub against Fighter: it hits.", data: { from: "m:o", fromName: "Ogre", to: "f", toName: "Fighter", nat1: true } },
    ];
    const wizard = { id: "w", name: "Wizard", taken: 0, takenHits: 0, healed: 0, healingBy: {}, takenBy: {}, downs: 0, spent: [], hpEnd: 20, hpMax: 20 };
    const s = buildSummary({ campaign: "Έρω", round: 4, startedAt: 0, monsters: [{ key: "m:o", name: "Ogre", down: true }] }, [part, wizard], log, 60_000);
    expect(s.characters[1]).toMatchObject({ name: "Wizard", dealt: 0, dealtAllies: 2 });
    expect(s).toMatchObject({ rounds: 4, monstersDown: ["Ogre"], pcsDown: ["Fighter"] });
    expect(s.characters[0]).toMatchObject({ dealt: 59, dealtHits: 2, dealtAllies: 0, crits: 1, taken: 22 });
    expect(s.highlights).toEqual(["Critical hit: Fighter on Ogre.", "A natural 1: Ogre.", "The biggest hit: Fighter, 41 damage to Ogre.", "The killing blow on Ogre: Fighter."]);
    expect(partyLines(s)).toEqual([
      "The party (Έρω): 4 rounds",
      "Defeated: Ogre",
      "Dropped to 0: Fighter",
      "Fighter: dealt 59, took 22, healed others 0; spent Second Wind",
      "Wizard: dealt 0 (+2 to allies), took 0, healed others 0",
      ...s.highlights,
    ]);
  });
});

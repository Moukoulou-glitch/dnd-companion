import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { describeAnswer, type Ask } from "../src/partyAsks.js";

const reg = tableRegistry();

describe("29g: save spells' effects on party members", () => {
  it("the new effects do what they say on a sheet", () => {
    const c = newCharacter({ id: "t", name: "T", race: "race:human", class: "class:fighter", abilities: { str: 14, dex: 12, con: 12, int: 10, wis: 10, cha: 10 } }, reg);
    c.effects = [
      { id: "a", effect: "effect:vicious-mockery" },
      { id: "b", effect: "effect:sunburst" },
      { id: "c", effect: "effect:rimes-binding-ice" },
    ] as never;
    c.inventory.push({ id: "ls", item: "item:longsword", quantity: 1, equipped: true, attuned: false } as never);
    const s = derive(c, reg);
    expect(s.attacks[0]?.attack.disadvantage.some((d) => /Vicious Mockery/.test(d))).toBe(true);
    expect(s.effects.map((e) => e.name)).toEqual(expect.arrayContaining(["Vicious Mockery", "Sunburst", "Rime's Binding Ice"]));
    expect(s.effects.find((e) => e.name === "Sunburst")?.turn?.save).toMatchObject({ ability: "con", ends: true });
    expect(s.speed.total).toBe(0);
    for (const id of ["effect:tashas-mind-whip", "effect:dissonant-whispers", "effect:sunbeam", "effect:maximilians-earthen-grasp"]) expect(reg.find(id, "effect")).toBeTruthy();
  });
  it("a notice says what it says", () => {
    const a: Ask = { id: "n", fromId: "t", fromName: "Doran", targetId: "f", targetName: "Lysa", kind: "notice", at: 0, deadline: 0, targetSeen: false, fromSeen: true, body: { kind: "notice", what: "Hold", text: "Doran: Wisdom save 14 against your Hold, succeeded: Hold ends." }, answer: { used: [] } };
    expect(describeAnswer(a, () => "")).toBe("Doran: Wisdom save 14 against your Hold, succeeded: Hold ends.");
  });
});

describe("29i: features that reach others", () => {
  it("Help, Blessing of the Trickster, Call the Hunt, Cleansing Touch, Aura of Vitality, Celestial Resilience and Stabilize can target someone else", () => {
    const found = new Map<string, { others?: boolean }>();
    const walk = (x: unknown): void => {
      if (Array.isArray(x)) return x.forEach(walk);
      if (x && typeof x === "object") {
        const o = x as { id?: string; economy?: string; others?: boolean };
        if (o.id && o.economy) found.set(o.id, o);
        Object.values(o).forEach(walk);
      }
    };
    for (const kind of ["feature", "effect", "item", "race", "feat"] as const) walk(reg.list(kind));
    for (const id of ["common-help", "blessing-of-the-trickster", "call-the-hunt", "cleansing-touch", "aura-of-vitality-heal", "celestial-resilience", "common-stabilize-a-creature"]) expect(found.get(id)?.others, id).toBe(true);
  });
});

import { endsOnDamage } from "../src/partyAsks.js";

describe("29j: effects that end on damage", () => {
  it("is read from what the effect says", () => {
    const of = (id: string) => {
      const d = reg.find(id, "effect") as { summary?: string; reminders?: string[] };
      return { summary: d.summary ?? "", reminders: d.reminders ?? [] };
    };
    for (const id of ["effect:sleep", "effect:catnap", "effect:hypnotic-pattern", "effect:dominate-person"]) expect(endsOnDamage(of(id)), id).toBe(true);
    for (const id of ["effect:warding-bond", "effect:hold-person", "effect:bless"]) expect(endsOnDamage(of(id)), id).toBe(false);
    expect(endsOnDamage({ summary: "Undead within 30 ft … are turned for 1 minute (or until damaged).", reminders: [] })).toBe(true);
    expect(endsOnDamage({ summary: "Wisdom save or frightened with speed 0 for 1 minute (ends if damaged).", reminders: [] })).toBe(true);
  });
});

import { partyAuras } from "../src/partyAsks.js";

describe("29o: party auras on saves", () => {
  it("a conscious paladin's Aura of Protection (their Charisma, at least +1; 30 ft from 18th level), and the others as reminders", () => {
    const pal = { name: "Nikos", hp: 40, paladinLevel: 10, cha: 3, features: ["feature:aura-of-protection", "feature:aura-of-courage"] };
    expect(partyAuras([pal])).toEqual([
      { key: "Nikos:protection", fromName: "Nikos", name: "Aura of Protection", feet: 10, bonus: 3 },
      { key: "Nikos:courage", fromName: "Nikos", name: "Aura of Courage", feet: 10, blocks: "frightened", note: "you can't be frightened" },
    ]);
    expect(partyAuras([{ ...pal, hp: 0 }])).toEqual([]);
    expect(partyAuras([{ ...pal, paladinLevel: 18, cha: -1 }])[0]).toMatchObject({ feet: 30, bonus: 1 });
    // The real paladin's sheet has the feature.
    const c = newCharacter({ id: "p", name: "P", race: "race:human", class: "class:paladin", abilities: { str: 16, dex: 10, con: 14, int: 8, wis: 10, cha: 16 } }, reg);
    c.classes = [{ class: "class:paladin", level: 6 }];
    expect(derive(c, reg).features.map((f) => f.id)).toContain("feature:aura-of-protection");
  });
});

import { auraSuggestions } from "../src/partyAsks.js";

describe("29p: party auras everywhere", () => {
  it("aura spells active on a party member, and what they offer on your rolls", () => {
    const cleric = { name: "Eleni", hp: 30, paladinLevel: 0, cha: 0, features: [], effects: ["effect:aura-of-life", "effect:holy-aura", "effect:crusaders-mantle", "effect:aura-of-purity"] };
    const a = partyAuras([cleric]);
    expect(a.map((x) => x.name)).toEqual(["Aura of Life", "Aura of Purity", "Holy Aura", "Crusader's Mantle"]);
    expect(a.find((x) => x.name === "Aura of Life")).toMatchObject({ feet: 30, resist: ["necrotic"], regain1: true });
    // Unconscious, their spells still last (concentration ends them on their own sheet).
    expect(partyAuras([{ ...cleric, hp: 0 }]).length).toBe(4);
    const sv = auraSuggestions(a, "save");
    expect(sv.map((x) => [x.label, x.effect])).toEqual([["Eleni's Aura of Purity", "advantage"], ["Eleni's Holy Aura", "advantage"]]);
    expect(sv[1]?.reason).toBe("only if you're within 30 ft of Eleni");
    expect(auraSuggestions(a, "damage")).toEqual([{ label: "Eleni's Crusader's Mantle", effect: "+1d4 radiant", reason: "only if you're within 30 ft of Eleni", apply: { flat: 0, dice: ["1d4"], damageType: "radiant" } }]);
    expect(auraSuggestions(partyAuras([{ name: "Nikos", hp: 9, paladinLevel: 6, cha: 3, features: ["feature:aura-of-protection"] }]), "save")[0]).toMatchObject({ effect: "+3", apply: { flat: 3 } });
  });
});

import { describe, expect, it } from "vitest";
import { derive, metamagicFit, metamagicTooMany, distantRange, extendedTimer, newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";

const reg = tableRegistry();
let t = 1_820_000_000_000;
const sorcerer = (options: string[], level = 5) => {
  const c = newCharacter({ id: "s", name: "Test", race: "race:human", class: "class:sorcerer", abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 18 } }, reg);
  c.classes = [{ class: "class:sorcerer", level, subclass: "subclass:draconic" }];
  c.choices["feature:metamagic-1"] = { option: options.map((o) => `feature:metamagic-${o}-spell`) };
  c.spells = ["spell:fire-bolt", "spell:hold-person", "spell:mage-armor", "spell:fireball", "spell:haste", "spell:shield"].map((spell) => ({ spell, list: "sorcerer", prepared: false }));
  c.hp = { current: 30, temp: 0 };
  return new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
};
const points = (l: CharacterLog) => derive(l.character, reg).resources.find((r) => r.id === "sorcery-points")!.remaining;
const spell = (l: CharacterLog, id: string) => derive(l.character, reg).spells.find((x) => x.id === id)!;

describe("Metamagic as a spell is cast", () => {
  it("the sheet lists the options known and the points that pay for them", () => {
    const l = sorcerer(["quickened", "twinned"]);
    expect(derive(l.character, reg).metamagic?.options.map((o) => o.id)).toEqual(["quickened", "twinned"]);
    expect(derive(l.character, reg).metamagic?.pools).toEqual([{ resource: "sorcery-points", name: expect.any(String), remaining: 5 }]);
    expect(derive(l.character, reg).metamagic?.chaMod).toBe(4);
  });

  it("Quickened Spell: 2 points, cast with the bonus action and the action left free", () => {
    const l = sorcerer(["quickened", "twinned"]);
    l.record("startCombat", {});
    const said = l.record("castSpell", { spell: "spell:fireball", list: "sorcerer", level: 3, using: "slot", metamagic: ["quickened"] }).join(" ");
    expect(said).toMatch(/Quickened Spell: 2 sorcery points spent, 3 left/);
    expect(said).toMatch(/cast with your bonus action/);
    expect(points(l)).toBe(3);
    expect(l.character.combat?.bonus).toBe(1);
    expect(l.character.combat?.action).toBe(0);
  });

  it("Twinned Spell costs the slot's level; a cantrip costs 1", () => {
    const l = sorcerer(["quickened", "twinned"]);
    l.record("castSpell", { spell: "spell:hold-person", list: "sorcerer", level: 3, using: "slot", metamagic: ["twinned"] });
    expect(points(l)).toBe(2);
    l.record("castSpell", { spell: "spell:fire-bolt", list: "sorcerer", level: 0, using: "slot", metamagic: ["twinned"] });
    expect(points(l)).toBe(1);
  });

  it("too few points: spent down to zero and said, never blocked", () => {
    const l = sorcerer(["quickened", "twinned"]);
    l.record("castSpell", { spell: "spell:hold-person", list: "sorcerer", level: 3, using: "slot", metamagic: ["twinned"] });
    const said = l.record("castSpell", { spell: "spell:hold-person", list: "sorcerer", level: 2, using: "slot", metamagic: ["twinned", "quickened"] }).join(" ");
    expect(said).toMatch(/Only one Metamagic option per casting/);
    expect(said).toMatch(/4 sorcery points spent \(only 2 left: used anyway\)/);
    expect(points(l)).toBe(0);
  });

  it("Extended Spell doubles concentration and the effect's time, up to a day", () => {
    const l = sorcerer(["extended", "subtle"]);
    l.record("castSpell", { spell: "spell:haste", list: "sorcerer", level: 3, using: "slot", selfEffect: true, metamagic: ["extended"] });
    expect(l.character.concentration?.rounds).toBe(20);
    l.record("castSpell", { spell: "spell:mage-armor", list: "sorcerer", level: 1, using: "slot", selfEffect: true, metamagic: ["extended"] });
    const armor = l.character.effects.find((e) => e.effect === "effect:mage-armor");
    expect(armor?.minutes).toBe(960);
  });

  it("an old cast without metamagic is unchanged", () => {
    const l = sorcerer(["quickened"]);
    l.record("startCombat", {});
    const said = l.record("castSpell", { spell: "spell:fireball", list: "sorcerer", level: 3, using: "slot" }).join(" ");
    expect(said).not.toMatch(/sorcery point/);
    expect(points(l)).toBe(5);
    expect(l.character.combat?.action).toBe(1);
  });

  it("which options fit which spell", () => {
    const l = sorcerer(["quickened"]);
    const fit = (id: string, sp: string, targets?: number) => metamagicFit(id, spell(l, sp), { chaMod: 4, ...(targets !== undefined ? { targets } : {}) });
    expect(fit("quickened", "spell:fireball")).toBeTruthy();
    expect(fit("quickened", "spell:shield")).toBeUndefined();
    expect(fit("careful", "spell:fireball")).toMatch(/Up to 4 creatures/);
    expect(fit("careful", "spell:mage-armor")).toBeUndefined();
    expect(fit("twinned", "spell:hold-person", 1)).toBeTruthy();
    expect(fit("twinned", "spell:fireball")).toBeUndefined();
    expect(fit("extended", "spell:mage-armor")).toMatch(/8 hours → 16 hours/);
    expect(fit("extended", "spell:fire-bolt")).toBeUndefined();
    expect(fit("distant", "spell:mage-armor")).toMatch(/→ 30 feet/);
    expect(distantRange("150 feet")).toBe("300 feet");
    expect(distantRange("Self (20-foot radius)")).toBeUndefined();
    expect(extendedTimer({ minutes: 1440 })).toBeUndefined();
    expect(extendedTimer({ minutes: 1000 })).toEqual({ minutes: 1440 });
    expect(metamagicTooMany(["empowered", "quickened"])).toBeUndefined();
  });

  it("Metamagic Adept: its two options, paid from its own points first", () => {
    const c = newCharacter({ id: "f", name: "Adept", race: "race:human", class: "class:wizard", abilities: { str: 8, dex: 14, con: 14, int: 18, wis: 12, cha: 10 } }, reg);
    c.feats.push({ feat: "feat:metamagic-adept", from: "Test" });
    c.choices["feat:metamagic-adept"] = { options: ["Quickened Spell", "Subtle Spell"] };
    const sheet = derive(c, reg);
    expect(sheet.metamagic?.options.map((o) => `${o.id} ${o.from}`)).toEqual(["quickened Metamagic Adept", "subtle Metamagic Adept"]);
    expect(sheet.metamagic?.pools.map((p) => `${p.resource} ${p.remaining}`)).toEqual(["metamagic-adept-points 2"]);
  });

  it("Metamagic Adept's Empowered and Transmuted Spell work on the damage roll, paid from its points while it has some", () => {
    const c = newCharacter({ id: "w", name: "Adept", race: "race:human", class: "class:wizard", abilities: { str: 8, dex: 14, con: 14, int: 18, wis: 12, cha: 14 } }, reg);
    c.classes = [{ class: "class:wizard", level: 5, subclass: "subclass:evocation" }];
    c.feats.push({ feat: "feat:metamagic-adept", from: "Test" });
    c.choices["feat:metamagic-adept"] = { options: ["Empowered Spell", "Transmuted Spell"] };
    c.spells = [{ spell: "spell:fireball", list: "wizard", prepared: true }];
    const fb = derive(c, reg).spells.find((x) => x.id === "spell:fireball")!;
    expect(fb.damageBonus?.rerollOne).toEqual({ label: "Empowered Spell", count: 2, spends: { resource: "metamagic-adept-points", amount: 1 } });
    expect(fb.typeChoices?.find((x) => x.kind === "transmuted")?.cost).toEqual({ resource: "metamagic-adept-points", amount: 1 });
  });

  it("a sorcerer with Metamagic Adept: Empowered spends the Adept's points first, then sorcery points", () => {
    const l = sorcerer(["empowered", "quickened"]);
    const c = structuredClone(l.character);
    c.feats.push({ feat: "feat:metamagic-adept", from: "Test" });
    c.choices["feat:metamagic-adept"] = { options: ["Careful Spell", "Seeking Spell"] };
    const fb = () => derive(c, reg).spells.find((x) => x.id === "spell:fireball")!.damageBonus!.rerollOne!;
    expect(fb()).toMatchObject({ label: "Empowered Spell", count: 4, spends: { resource: "metamagic-adept-points", amount: 1 } });
    c.resourcesUsed["metamagic-adept-points"] = 2;
    expect(fb().spends).toEqual({ resource: "sorcery-points", amount: 1 });
    expect(derive(c, reg).metamagic?.options.map((o) => o.id)).toEqual(["careful", "empowered", "quickened", "seeking"]);
  });
});

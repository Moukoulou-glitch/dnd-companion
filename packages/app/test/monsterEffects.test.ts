import { describe, expect, it } from "vitest";
import { conditionsInText, coversGround, damageOnMonster, effectRoll, monsterDamage, monsterSheet, plainName, statSaves } from "../src/monsterAsks";
import { aboutIt, conditionsOf, effectOnMonster, givenBy, spellsWithout, without } from "../src/monsterEffects";
import { effectOps, type AskSave } from "../src/partyAsks";
import { tableRegistry } from "../../engine/test/helpers.js";

const reg = tableRegistry();
const fx = (id: string, on = {}) => effectOnMonster(reg.find(`effect:${id}`, "effect")!, on);

describe("R1: any effect on a monster", () => {
  it("what the app can apply is applied", () => {
    expect(fx("bless").mods).toMatchObject({ attack: "+1d4", save: "+1d4" });
    expect(fx("hold-person")).toMatchObject({ condition: "paralyzed", rounds: 10 });
    expect(fx("blindness-deafness", { choice: "Deafened" })).toMatchObject({ condition: "deafened", name: "Blindness/Deafness (Deafened)" });
    const big = fx("enlarge-reduce", { choice: "Enlarge" });
    expect(big.mods).toMatchObject({ damage: "+1d4", saveModes: { str: "advantage" }, checkModes: { str: "advantage" } });
    expect(effectRoll({ effects: [big] }, "save", "str").modes).toEqual(["advantage"]);
    expect(effectRoll({ effects: [big] }, "save", "dex").modes).toEqual([]);
    expect(fx("enlarge-reduce", { choice: "Reduce" }).mods).toMatchObject({ damage: "-1d4", saveModes: { str: "disadvantage" } });
    // At least 16: a goblin's 15 goes up by 1, a knight's 18 stays.
    expect(fx("barkskin", { ac: 15 }).mods?.ac).toBe(1);
    expect(fx("barkskin", { ac: 18 }).mods?.ac).toBeUndefined();
    const fire = monsterSheet({ name: "x", effects: [fx("protection-from-energy", { choice: "fire" })] });
    expect(damageOnMonster([{ amount: 9, type: "fire" }], fire, {}).total).toBe(4);
    expect(damageOnMonster([{ amount: 9, type: "cold" }], fire, {}).total).toBe(9);
    const skin = monsterSheet({ name: "x", effects: [fx("stoneskin")] });
    expect([damageOnMonster([{ amount: 9, type: "slashing" }], skin, {}).total, damageOnMonster([{ amount: 9, type: "slashing" }], skin, { magical: true }).total]).toEqual([4, 9]);
  });
  it("every effect of the pack makes one the server takes, said of the monster", () => {
    for (const d of reg.list("effect")) {
      const e = effectOnMonster(d, { ...(d.choice ? { choice: d.choice.options[0]! } : {}), ac: 12 });
      expect(e.name.length, d.id).toBeGreaterThan(0);
      expect(e.id.length, d.id).toBeLessThanOrEqual(60);
      expect(e.rounds === undefined || (e.rounds > 0 && e.rounds <= 1000), d.id).toBe(true);
      expect(e.mods?.note ?? "", d.id).not.toMatch(/\b[Yy]ours?\b|\b[Yy]ou\b|(?:^|[.;] )[Ii]t (?:take|have|make|gain|deal|cast)\b/);
      expect((e.mods?.note ?? "").length, d.id).toBeLessThanOrEqual(300);
    }
    expect(aboutIt("You glow: you can't hide, and your allies see you.")).toBe("It glows: it can't hide, and its allies see it.");
    expect(aboutIt("Attacks against you have advantage, and you also have disadvantage; you don't move and you can't take actions.")).toBe("Attacks against it have advantage, and it also has disadvantage; it doesn't move and it can't take actions.");
    expect(fx("holy-aura").mods?.note).toBe("Advantage on all saving throws, and attacks against it have disadvantage; a fiend or undead hitting it in melee may be blinded.");
  });
  it("spells with no effect of the app's are there by name, not the instantaneous ones, none twice", () => {
    const list = spellsWithout(reg.list("spell"), (id) => reg.has(id));
    expect(list.length).toBeGreaterThan(5);
    expect(list.some((x) => x.name === "Fireball" || x.name === "Bless")).toBe(false);
  });
  it("damage in a form: its hit points first, the rest on its own", () => {
    const m = { hp: 5, temp: 2, form: { was: { hp: 7 } } };
    expect(monsterDamage(m, 6)).toMatchObject({ hp: 1, temp: 0, down: false });
    expect(monsterDamage(m, 10)).toMatchObject({ hp: 0, over: 3, down: false, text: "0: back in its own form, 4 HP" });
    expect(monsterDamage(m, 30)).toMatchObject({ hp: 0, over: 23, down: true });
    expect(monsterDamage({ hp: 5 }, 9)).toMatchObject({ hp: 0, down: true });
  });
  it("the caster's pick comes with the effect, on a character too", () => {
    const b: AskSave = { kind: "save", what: "Polymorph", ability: "wis", dc: 15, effect: { instanceId: "i", effect: "effect:polymorph", name: "Polymorph", from: "x", form: { creature: "creature:frog", name: "Frog", kind: "polymorph" } } };
    expect(effectOps(b).at(-1)).toEqual({ type: "transform", payload: { kind: "polymorph", creature: "creature:frog", uses: 0, effect: "i" } });
  });
});

describe("E8h: two conditions at once", () => {
  const def = (id: string) => reg.find(`effect:${id}`, "effect")!;
  it("an effect gives all it has; who falls stays down", () => {
    expect(givenBy(fx("hypnotic-pattern"))).toEqual(["charmed", "incapacitated"]);
    expect(givenBy(fx("hideous-laughter"))).toEqual(["incapacitated"]);
    expect(conditionsOf(def("hideous-laughter")).falls).toBe(true);
    expect(conditionsOf(def("hypnotic-pattern")).falls).toBe(false);
    expect(givenBy(fx("hold-person"))).toEqual(["paralyzed"]);
    expect(fx("hold-person").also).toBeUndefined();
    expect(givenBy(fx("bless"))).toEqual([]);
  });
  it("every effect's conditions are all there, but prone", () => {
    for (const d of reg.list("effect")) {
      const all = (d.includes ?? []).filter((c) => c.startsWith("condition:")).map((c) => c.slice(10));
      const { lasting, falls } = conditionsOf(d);
      for (const c of all) expect(lasting.includes(c) || (c === "prone" && falls) || lasting[0] === "petrified", `${d.id} ${c}`).toBe(true);
    }
  });
  it("what it's immune to stays off; what works by a charm doesn't work at all", () => {
    expect(without(fx("hypnotic-pattern"), ["charmed"])).toEqual({ immune: ["charmed"] });
    const two = { id: "x", name: "x", condition: "blinded", also: ["deafened"] };
    expect(without(two, ["blinded"])).toEqual({ effect: { id: "x", name: "x", condition: "deafened" }, immune: ["blinded"] });
    expect(without(two, [])).toEqual({ effect: two, immune: [] });
  });
  it("a stat block's words may give two", () => {
    expect(conditionsInText("On a failed save, the target is blinded and deafened for 1 minute.")).toEqual(["blinded", "deafened"]);
    expect(conditionsInText("or become frightened for 1 minute.")).toEqual(["frightened"]);
    const b: AskSave = { kind: "save", what: "x", ability: "con", dc: 12, effect: { instanceId: "a", effect: "condition:blinded", name: "Blinded", from: "y" }, also: [{ instanceId: "b", effect: "condition:deafened", name: "Deafened", from: "y" }] };
    expect(effectOps(b).filter((o) => o.type === "addEffect").map((o) => o.payload.effect)).toEqual(["condition:blinded", "condition:deafened"]);
  });
});

describe("E8h: what a monster asks of everyone in a place", () => {
  const of = (name: string) => statSaves(reg.list("creature").find((c) => c.name === name)!, reg.list("spell"));
  it("each breath on its own", () => {
    const brass = of("Adult Brass Dragon");
    expect(brass.map((x) => plainName(x.name))).toEqual(expect.arrayContaining(["Fire Breath", "Sleep Breath", "Frightful Presence"]));
    const sleep = brass.find((x) => x.name === "Sleep Breath")!;
    expect(sleep.text).toMatch(/^The dragon exhales sleep/);
    expect(brass.find((x) => x.name === "Fire Breath")!.text).not.toMatch(/sleep/i);
    expect(coversGround(sleep)).toBe(true);
  });
  it("its spells that ask a save, by its own DC", () => {
    const mage = of("Archmage").filter((x) => x.spell);
    expect(mage.map((x) => x.name)).toEqual(expect.arrayContaining(["Lightning Bolt", "Cone of Cold", "Banishment"]));
    expect(mage.every((x) => x.dc === 17)).toBe(true);
    expect(mage.map((x) => x.name)).not.toContain("Counterspell");
    expect(coversGround(mage.find((x) => x.name === "Lightning Bolt")!)).toBe(true);
    expect(coversGround(mage.find((x) => x.name === "Banishment")!)).toBe(false);
  });
});

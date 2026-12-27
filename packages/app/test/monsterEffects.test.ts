import { describe, expect, it } from "vitest";
import { damageOnMonster, effectRoll, monsterDamage, monsterSheet } from "../src/monsterAsks";
import { aboutIt, effectOnMonster, spellsWithout } from "../src/monsterEffects";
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

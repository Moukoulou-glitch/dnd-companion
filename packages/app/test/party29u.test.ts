import { describe, expect, it } from "vitest";
import { Character } from "@dnd/schema";
import { derive } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { auraSuggestions, HELP_SECONDS, helperOptions, partyAuras } from "../src/partyAsks";

const reg = tableRegistry();
const mate = (toggles: string[]) => ({ name: "Half elf", hp: 50, paladinLevel: 0, cha: 4, features: [], effects: [], toggles });

describe("29u: what a party member switched on reaches the others", () => {
  it("Countercharm: advantage on saves against being charmed or frightened, within 30 ft", () => {
    const [a] = partyAuras([mate(["countercharm"])]);
    expect(a).toMatchObject({ name: "Countercharm", feet: 30, advSaves: ["charmed", "frightened"] });
    expect(auraSuggestions([a!], "save")[0]).toMatchObject({ label: "Half elf's Countercharm", effect: "advantage" });
    expect(partyAuras([mate([])])).toEqual([]);
    // Not while they're down.
    expect(partyAuras([{ ...mate(["countercharm"]), hp: 0 }])).toEqual([]);
  });
  it("Zealous Presence: advantage on attacks and saves; Emboldening Bond: +1d4; only if they picked you", () => {
    const z = partyAuras([mate(["zealous-presence"])]);
    expect(auraSuggestions(z, "attack")[0]).toMatchObject({ effect: "advantage" });
    expect(auraSuggestions(z, "attack")[0]!.reason).toMatch(/picked you/);
    const b = partyAuras([mate(["emboldening-bond"])]);
    expect(auraSuggestions(b, "save")[0]).toMatchObject({ effect: "+1d4", apply: { dice: ["1d4"] } });
    expect(auraSuggestions(b, "attack")[0]).toMatchObject({ effect: "+1d4" });
  });
});

describe("29u: helpers", () => {
  it("12 seconds to step in", () => expect(HELP_SECONDS).toBe(12));
  it("Spirit Shield only while raging", () => {
    const c = Character.parse({ id: "b", schemaVersion: 1, ruleset: "5e-2014", name: "B", abilities: { str: 16, dex: 14, con: 16, int: 8, wis: 10, cha: 10 }, race: "race:human", classes: [{ class: "class:barbarian", subclass: "subclass:ancestral-guardian", level: 6 }], hp: { current: 60, temp: 0 } });
    const sh = derive(c, reg);
    expect(helperOptions(sh, "damage", { toggles: ["raging"] })).toContain("spirit-shield");
    expect(helperOptions(sh, "damage", { toggles: [] })).not.toContain("spirit-shield");
  });
});

describe("29u: Martial Arts with a monk weapon", () => {
  it("a spear uses Dexterity (no armor, no shield); a warhammer doesn't", () => {
    const c = Character.parse({
      id: "m", schemaVersion: 1, ruleset: "5e-2014", name: "M", abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 15, cha: 10 }, race: "race:human",
      classes: [{ class: "class:monk", level: 5 }], hp: { current: 30, temp: 0 },
      inventory: [{ id: "s", item: "item:spear", quantity: 1, equipped: true, attuned: false }, { id: "w", item: "item:warhammer", quantity: 1, equipped: false, attuned: false }],
    });
    const sh = derive(c, reg);
    const spear = sh.attacks.find((a) => a.name === "Spear")!;
    expect(spear.ability).toBe("dex");
    expect(spear.damage.dice).toBe("1d6");
    expect(sh.attacks.find((a) => a.name === "Warhammer")!.ability).toBe("str");
    // A club's d4 grows to the Martial Arts die (1d6 at 5th level).
    c.inventory.push({ id: "c", item: "item:club", quantity: 1, equipped: false, attuned: false });
    expect(derive(c, reg).attacks.find((a) => a.name === "Club")!.damage.dice).toBe("1d6");
  });
});

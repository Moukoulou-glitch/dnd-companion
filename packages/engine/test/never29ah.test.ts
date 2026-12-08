import { describe, expect, it } from "vitest";
import { Character } from "@dnd/schema";
import { derive } from "../src/derive.js";
import { buildItems, choiceOptions } from "../src/build.js";
import { withCustom } from "../src/custom.js";
import { tableRegistry } from "./helpers.js";

const reg = tableRegistry();
const base = (extra: Record<string, unknown>) =>
  Character.parse({ id: "n", schemaVersion: 1, ruleset: "5e-2014", name: "N", abilities: { str: 8, dex: 14, con: 14, int: 8, wis: 10, cha: 16 }, race: "race:human", hp: { current: 30, temp: 0 }, ...extra });
// An invented homebrew spell (our own words).
const own = { id: "t1", name: "Glimmer Jab", level: 1, school: "Evocation", castingTime: "1 reaction", range: "30 feet", components: ["V"], duration: "Instantaneous", concentration: false, ritual: false, description: "A test spell." };
const fey = (spells: unknown[], picked?: string[]) =>
  base({
    classes: [{ class: "class:warlock", level: 4 }],
    feats: [{ feat: "feat:fey-touched", from: "Warlock 4" }],
    choices: { "feat:fey-touched": { ability: ["cha"], ...(picked ? { spell: picked } : {}) } },
    customSpells: [own],
    spells,
  });

describe("29ah: a homebrew spell for Fey Touched", () => {
  it("is offered among the 1st-level spell's options, with what of the feat's rules it doesn't meet", () => {
    const c = fey([]);
    const ch = reg.get("feat:fey-touched", "feat").choices!.find((x) => x.id === "spell")!;
    const o = choiceOptions(ch, withCustom(reg, c)).find((x) => x.value === "spell:custom-t1");
    expect(o?.detail).toMatch(/your own spell \(not divination or enchantment: your DM's call\)/);
  });
  it("picked, it's cast free once per long rest", () => {
    const s = derive(fey([], ["spell:custom-t1"]), reg);
    expect(s.spells.find((x) => x.id === "spell:custom-t1")?.cast.free).toMatchObject({ resource: "fey-touched-spell", name: "Fey Touched: Glimmer Jab" });
  });
  it("put on the Fey Touched list with nothing picked, it counts as the pick", () => {
    const c = fey([{ spell: "spell:custom-t1", list: "fey-touched", prepared: true }], []);
    expect(derive(c, reg).spells.find((x) => x.id === "spell:custom-t1")?.cast.free?.resource).toBe("fey-touched-spell");
    expect(buildItems(c, reg).find((i) => i.key === "feat:fey-touched|spell")).toMatchObject({ done: true, picked: ["spell:custom-t1"] });
  });
  it("a pick made stays the pick", () => {
    const c = fey([{ spell: "spell:custom-t1", list: "fey-touched", prepared: true }], ["spell:sleep"]);
    expect(buildItems(c, reg).find((i) => i.key === "feat:fey-touched|spell")?.picked).toEqual(["spell:sleep"]);
    expect(derive(c, reg).spells.find((x) => x.id === "spell:custom-t1")?.cast.free).toBeUndefined();
  });
});

describe("29ah: Pact of the Talisman's uses are a d4", () => {
  it("the resource rolls its d4", () => {
    const c = base({ classes: [{ class: "class:warlock", level: 3 }], choices: { "feature:pact-boon": { option: ["feature:pact-of-the-talisman"] } } });
    expect(derive(c, reg).resources.find((r) => r.id === "pact-of-the-talisman")?.die).toBe("d4");
  });
});

describe("29ah: Tentacle of the Deeps makes a melee spell attack", () => {
  const fathomless = (level: number, effects: unknown[] = []) => base({ classes: [{ class: "class:warlock", subclass: "subclass:the-fathomless", level }], effects });
  it("summoning it: your warlock spell attack, then 1d8 cold on a hit", () => {
    const a = derive(fathomless(4), reg).actions.find((x) => x.id === "tentacle-of-the-deeps")!;
    expect(a.attack).toMatchObject({ kind: "melee", damageType: "cold", list: "warlock" });
    expect(a.attack!.roll.total).toBe(5); // +2 proficiency, +3 Charisma
    expect(a.roll?.dice).toEqual(["1d8"]);
    expect(a.selfEffect).toBe("effect:tentacle-of-the-deeps");
  });
  it("its later attacks come with its tag (2d8 at warlock 10th), not before", () => {
    expect(derive(fathomless(4), reg).actions.some((x) => x.id === "tentacle-attack")).toBe(false);
    const a = derive(fathomless(10, [{ id: "t", effect: "effect:tentacle-of-the-deeps", rounds: 10 }]), reg).actions.find((x) => x.id === "tentacle-attack")!;
    expect(a.attack?.roll.total).toBe(7);
    expect(a.roll?.dice).toEqual(["2d8"]);
  });
});

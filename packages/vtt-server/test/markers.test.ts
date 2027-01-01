import { heldBy, tierOf } from "@dnd/vtt-contract";
import { describe, expect, it } from "vitest";
import { within, type Standing } from "../../vtt/src/shared/auras.js";
import { bare, castKey, driftOf, ofWhom } from "../../vtt/src/shared/casts.js";
import { orbitsOf } from "../../vtt/src/shared/circling.js";
import { deeds, Fx, lookOf, powerOf, staysAs, stirsAs } from "../../vtt/src/shared/fx.js";
import { signOf, SIGNS, statesOf } from "../../vtt/src/shared/signs.js";
import { lettingGo } from "../../vtt/src/useHeld.js";

describe("how it stands, as signs", () => {
  it("says who's at 0 hit points, and how", () => {
    expect(statesOf({ hp: 0, max: 7 })).toEqual(["unconscious", "prone"]);
    // A monster's are in its conditions, where the DM may take them off.
    expect(statesOf({ hp: 0, max: 7, fallen: false })).toEqual([]);
    expect(statesOf({ hp: 0, max: 20, saves: { failures: 1, stable: false } })).toEqual(["unconscious", "prone", "dying"]);
    expect(statesOf({ hp: 0, max: 20, saves: { failures: 0, stable: true } })).toEqual(["unconscious", "prone", "stable"]);
    expect(statesOf({ hp: 0, max: 20, saves: { failures: 3, stable: false } })).toEqual(["unconscious", "prone", "dead"]);
    expect(statesOf({ hp: 3, max: 20, saves: { failures: 0, stable: false } })).toEqual([]);
  });
  it("says what it keeps up and what's switched on, no longer than a sign may be", () => {
    expect(statesOf({ hp: 9, max: 9, concentration: "Moonbeam", on: ["Boots of Speed"] })).toEqual(["concentrating: Moonbeam", "on: Boots of Speed"]);
    expect(statesOf({ hp: 9, max: 9, on: ["x".repeat(90)] })[0]).toHaveLength(60);
  });
  it("gives each a picture of its own", () => {
    const all = ["dying", "stable", "dead", "concentrating: Web", "on: Boots of Speed", "on: Animated Shield", "on: Rage", "on: Winged Boots", "on: Something else"].map((s) => signOf(s).d);
    expect(new Set(all).size).toBe(all.length);
    expect(signOf("Exhaustion 3")).toBe(SIGNS.exhaustion);
    // Not taken for a condition by its name.
    expect(signOf("on: Stunned Look")).not.toBe(SIGNS.stunned);
  });
});

describe("what goes round it", () => {
  const item = (name: string, more = {}) => ({ names: ["", name], equipped: true, attuned: false, ...more });
  it("is a dancing sword and an animated shield once their word is spoken; ioun stones, worn", () => {
    expect(orbitsOf([item("Dancing Sword, longsword"), item("Animated Shield"), item("Longsword"), item("Shield")], ["animated-shield", "dancing-sword"])).toEqual([{ is: "sword" }, { is: "shield", lit: true }]);
    expect(orbitsOf([item("Rapier, Dancing"), item("Animated Shield")], [])).toEqual([]);
    expect(orbitsOf([item("Ioun Stone of Mastery", { equipped: false, attuned: true })], [])).toEqual([{ is: "stone", color: "#7fe0a0" }]);
    expect(orbitsOf([item("Dancing Sword", { equipped: false })], ["dancing-sword"])).toEqual([]);
  });
});

describe("a spell on the map with whose it is", () => {
  it("is still that spell", () => {
    const label = ofWhom("Spiritual Weapon", "Τεστ Δέος");
    expect(label).toBe("Spiritual Weapon - Τεστ Δέος");
    expect(bare(label)).toBe("Spiritual Weapon");
    expect(castKey("a", label)).toBe(castKey("a", "Spiritual Weapon"));
    expect(driftOf(ofWhom("Moonbeam", "Δέος"))?.feet).toBe(60);
    expect(staysAs(ofWhom("Moonbeam", "Δέος"))).toEqual({ as: "light", look: "moon" });
    expect(lookOf({ spell: ofWhom("Moonbeam", "Δέος") }).look).toBe("moon");
  });
  it("names whose aura one stands in, and counts two of the same once", () => {
    const aura = { name: "Aura of Protection", feet: 10, for: "allies" as const, color: "#f2c14e" };
    const of = (id: string, x: number, auras?: Standing["auras"]): Standing => ({ id, name: id.toUpperCase(), x, y: 25, size: 1, side: "hero", auras });
    const got = within([of("a", 25, [aura]), of("b", 75, [aura]), of("c", 125)], { type: "square", size: 50, x: 0, y: 0 } as never, "five");
    expect(got["c"]).toEqual([{ name: "Aura of Protection - A", color: "#f2c14e" }]);
  });
});

describe("what's seen of it", () => {
  it("knows a feature or an item by its name", () => {
    const styles = { "boots-of-speed": "speed", raging: "rage", "animated-shield": "ward", "winged-boots": "wings", "sacred-weapon": "holy", item: "arcane", "cloak-of-shadows": "shadow" };
    for (const [what, style] of Object.entries(styles)) expect([what, powerOf(what).style]).toEqual([what, style]);
    expect(powerOf("ignite-flame-tongue")).toEqual({ style: "blade", look: "fire" });
  });
  it("hears of what was switched on or used, not of what's done every turn or switched off", () => {
    const op = (id: string, type: string, payload: object) => ({ id, type, at: "1000-0000-a", payload });
    const is = [op("1", "useAction", { action: "boots-of-speed" }), op("2", "useAction", { action: "common-attack" }), op("3", "toggle", { name: "raging", on: true }), op("4", "toggle", { name: "raging", on: false }), op("5", "useItem", { instanceId: "x" }), op("6", "useAction", { action: "common-dodge" })];
    expect(deeds([], is, 1000)).toEqual([{ id: "1", act: "boots-of-speed" }, { id: "3", act: "raging" }, { id: "5", act: "item" }, { id: "6", act: "common-dodge" }]);
    expect(deeds(is, is, 1000)).toEqual([]);
  });
  it("tells how grand a blow was, not how much", () => {
    expect([1, 10, 11, 30, 31, 80, 100, 101].map(tierOf)).toEqual([1, 1, 2, 3, 4, 5, 6, 7]);
    expect(Fx.safeParse({ group: "g", act: "sneak", look: "dark", tier: 8 }).success).toBe(false);
  });
  it("stirs each aura its own way", () => {
    expect(["Twilight Sanctuary", "Storm Aura", "Aura of Conquest", "Antimagic Field", "Aura of Protection"].map(stirsAs)).toEqual(["stars", "wind", "mist", "runes", "motes"]);
  });
});

describe("whose spells still hold a monster", () => {
  const fight = (held: { by: string; name: string; from?: string }[]) => ({ id: "f", round: 1, turn: null, seq: 1, order: [{ key: "m:1", kind: "monster" as const, name: "Goblin 2", init: 1, held }] });
  const numbers = (concentration?: string) => new Map([["deos", { concentration } as never]]);
  it("is known by the spell's name, or by whose it is", () => {
    expect(heldBy({ name: "Web" }, "Web")).toBe(true);
    expect(heldBy({ name: "Restrained", from: "Δέος's Web" }, "Web")).toBe(true);
    expect(heldBy({ name: "Web" }, "Moonbeam")).toBe(false);
    expect(heldBy({ name: "Web" }, undefined)).toBe(false);
  });
  it("is let go once its caster keeps up something else, or nothing", () => {
    const web = { by: "deos", name: "Web" };
    expect(lettingGo(fight([web]), numbers("Web"))).toEqual([]);
    expect(lettingGo(fight([web, web]), numbers())).toEqual([{ character: "deos" }]);
    expect(lettingGo(fight([web]), numbers("Moonbeam"))).toEqual([{ character: "deos", keep: "Moonbeam" }]);
    // Not read yet: nothing's said of them.
    expect(lettingGo(fight([{ by: "other", name: "Web" }]), numbers())).toEqual([]);
  });
});

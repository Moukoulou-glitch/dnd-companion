import { describe, expect, it } from "vitest";
import { attackReach, beside, farther, pickedAs, reachIn, standsAs } from "../src/near.js";

describe("E6: how far everyone is", () => {
  it("reads how far an attack or a spell goes", () => {
    expect(reachIn("80/320 ft.")).toEqual({ feet: 80, long: 320, ranged: true });
    expect(reachIn("120 feet", true)).toEqual({ feet: 120, ranged: true });
    expect(reachIn("Touch")).toEqual({ feet: 5 });
    for (const x of ["Self", "Self (15-foot cone)", "Sight", "Unlimited", "Special", "", undefined]) expect(reachIn(x), x).toBeUndefined();
  });
  it("says who's past it: long range is a disadvantage, not a no; an unknown range says nothing", () => {
    const bow = reachIn("80/320 ft.");
    expect([80, 85, 320].map((f) => farther(f, bow))).toEqual([undefined, "long range (past 80 ft): disadvantage", "long range (past 80 ft): disadvantage"]);
    expect(farther(325, bow)).toBe("out of range (320 ft)");
    expect(farther(10, { feet: 5 })).toBe("out of reach (5 ft)");
    expect(farther(65, { feet: 60 })).toBe("out of range (60 ft)");
    expect(farther(999, undefined)).toBeUndefined();
  });
  it("a foe beside one who shoots is in the way; of one who strikes, isn't; one not on the map isn't known", () => {
    const foes = [{ id: "m:1", name: "Goblin" }, { id: "m:2", name: "Ogre" }];
    const near = { "m:2": { feet: 5 } };
    expect(beside(near, foes, { feet: 80, ranged: true })?.name).toBe("Ogre");
    expect(beside(near, foes, { feet: 5 })).toBeUndefined();
    expect(beside({}, foes, { feet: 80, ranged: true })).toBeUndefined();
  });
  it("an attack goes as far as its weapon or its stat block says", () => {
    const of = (mode: "melee" | "ranged" | "thrown", o: object = {}) => attackReach({ mode, properties: [], ...o });
    expect(of("ranged", { note: "Range 150 ft." })).toEqual({ reach: { feet: 150, ranged: true }, range: "range (150 ft)" });
    expect(of("ranged", { note: "Range 80/320 ft." })).toEqual({ reach: { feet: 80, long: 320, ranged: true }, range: "range (80/320 ft)" });
    expect(of("melee", { note: "Reach 10 ft." })).toEqual({ reach: { feet: 10 }, range: "reach (10 ft)" });
    expect([of("melee", { note: "Reach 5 ft. or range 30/120 ft." }).range, of("ranged", { note: "Reach 5 ft. or range 30/120 ft." }).range, of("ranged", { note: "Range range 150 ft." }).range]).toEqual(["reach (5 ft)", "range (30/120 ft)", "range (150 ft)"]);
    expect(of("thrown", { range: [20, 60] }).range).toBe("range (20/60 ft)");
    expect(of("melee", { properties: ["reach"] }).reach).toEqual({ feet: 10 });
    expect(of("melee").range).toBe("reach (5 ft)");
    expect(of("ranged", { reach: "60 ft.", note: "Sets fire to things within 5 ft." }).range).toBe("range (60 ft)");
    expect(of("melee", { note: "The target is pushed 15 ft." }).range).toBe("reach (5 ft)");
    expect(of("ranged")).toEqual({ reach: undefined, range: "range" });
  });
  it("from the token of whoever attacks, to the token of whoever is picked", () => {
    expect([standsAs("a"), standsAs("a", { summon: "g-1" }), standsAs("a", { companion: "wolf" })]).toEqual(["a", "a~s.g-1", "a~c.wolf"]);
    expect([pickedAs("a", { id: "party:b", party: true }), pickedAs("a", { id: "summon:g-1" }), pickedAs("a", { id: "wolf" })]).toEqual(["b", "a~s.g-1", "a~c.wolf"]);
  });
});

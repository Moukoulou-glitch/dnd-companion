import { describe, expect, it } from "vitest";
import { beside, farther, reachIn } from "../src/near.js";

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
});

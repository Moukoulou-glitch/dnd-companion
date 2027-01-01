import { describe, expect, it } from "vitest";
import { riderOf } from "../src/riders.js";

describe("what a spell leaves on its target for a moment", () => {
  it("the table's own, by id", () => {
    expect(riderOf({ id: "spell:guiding-bolt" })).toMatchObject({ mods: { attackers: "advantage" }, next: "against", until: { who: "caster", when: "end" } });
    expect(riderOf({ id: "spell:shocking-grasp" })).toMatchObject({ reaction: true, until: { who: "target", when: "start" } });
    expect(riderOf({ id: "spell:fire-bolt" })).toBeUndefined();
  });
  it("any other, by its own words", () => {
    const of = (t: string) => riderOf({ id: "spell:my-own", text: [t] });
    expect(of("On a hit, it takes 2d6 cold damage, and the next attack roll made against this target before the end of your next turn has advantage.")).toMatchObject({ mods: { attackers: "advantage" }, next: "against", until: { who: "caster", when: "end" } });
    expect(of("The target’s speed is reduced by 15 feet until the start of your next turn.")).toMatchObject({ mods: { speed: -15 }, until: { who: "caster", when: "start" } });
    expect(of("It has disadvantage on the next weapon attack roll it makes before the end of its next turn.")).toMatchObject({ mods: { attackMode: "disadvantage" }, next: "by", until: { who: "target", when: "end" } });
    expect(of("It must subtract 1d6 from the next saving throw it makes before the end of your next turn.")).toMatchObject({ mods: { save: "-1d6" }, next: "save" });
    expect(of("It can't take reactions until the end of its next turn.")).toMatchObject({ reaction: true, until: { who: "target", when: "end" } });
    expect(of("It can't regain hit points until the start of your next turn.")).toMatchObject({ until: { who: "caster", when: "start" } });
    expect(of("The target takes 3d6 damage and is knocked prone.")).toBeUndefined();
  });
});

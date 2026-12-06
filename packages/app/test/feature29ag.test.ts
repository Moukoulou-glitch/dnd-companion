import { describe, expect, it } from "vitest";
import { featureDamage, diceText } from "../src/featureDamage";

const roll = (label: string, extra: Record<string, unknown> = {}) => ({ roll: { dice: ["2d8"], flat: 0, label, ...extra } }) as never;

describe("29ag: a feature's damage rolled in the roll window", () => {
  it("takes the type from the label (Booming Blade: the target moved)", () => {
    expect(featureDamage(roll("thunder damage to the target, then the spell ends"))).toEqual({ dice: "2d8", type: "thunder" });
    expect(featureDamage(roll("Radiant damage"))).toEqual({ dice: "2d8", type: "radiant" });
  });
  it("takes the picked type when it can be one of several (Wrath of the Storm)", () => {
    expect(featureDamage(roll("damage", { types: ["lightning", "thunder"] }), "thunder")).toEqual({ dice: "2d8", type: "thunder" });
    expect(featureDamage(roll("damage", { types: ["lightning", "thunder"] }))).toBeUndefined();
    expect(featureDamage(roll("force damage", { types: ["force"] }))).toEqual({ dice: "2d8", type: "force" });
  });
  it("leaves alone what isn't damage of a known type", () => {
    expect(featureDamage(roll("damage prevented"))).toBeUndefined();
    expect(featureDamage(roll("healing or fire damage"))).toBeUndefined();
    expect(featureDamage(roll("damage of your weapon's type to each creature"))).toBeUndefined();
    expect(featureDamage(roll("fire damage", { table: ["a"] }))).toBeUndefined();
    expect(featureDamage({ ...(roll("fire damage") as object), heal: { dice: ["1d8"], flat: 0 } } as never)).toBeUndefined();
  });
  it("writes the dice with a flat number", () => {
    expect(diceText(["1d8"], 4)).toBe("1d8+4");
    expect(diceText(["2d8", "1d6"], -1)).toBe("2d8+1d6-1");
  });
});

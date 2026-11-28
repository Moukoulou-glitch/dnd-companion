import { describe, expect, it } from "vitest";
import { rollFormula } from "../src/partyRoll";

describe("28b: the party panel's rolls", () => {
  it("throws each die group, adds the flat numbers, doubles dice on a critical hit, never below 0", async () => {
    const thrown: string[] = [];
    const roll = async (f: string) => {
      thrown.push(f);
      return Number(f.split("d")[0]) * 3;
    };
    expect(await rollFormula("2d8 + 1d6 + 3", roll, "x")).toMatchObject({ total: 6 + 3 + 3 });
    expect(thrown).toEqual(["2d8", "1d6"]);
    expect((await rollFormula("1d8+2", roll, "x", true)).total).toBe(8);
    expect((await rollFormula("1d4-9", roll, "x")).total).toBe(0);
  });
});

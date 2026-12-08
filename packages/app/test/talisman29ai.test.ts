import { describe, expect, it } from "vitest";
import { helperOptions, HELPERS } from "../src/partyAsks";

describe("29ai: Rebuke of the Talisman", () => {
  it("is asked on its own, never among the helpers whose first answer counts", () => {
    expect(HELPERS["rebuke-of-the-talisman"]?.how).toBe("rebuke");
    const sheet = { actions: [{ id: "rebuke-of-the-talisman" }, { id: "interception" }] } as never;
    expect(helperOptions(sheet, "damage")).toEqual(["interception"]);
    expect(helperOptions(sheet, "after")).toEqual([]);
  });
});

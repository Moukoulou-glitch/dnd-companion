import { describe, expect, it } from "vitest";
import { describeDmOp, dmToast } from "../src/dmOps";

const names = (id: string) => ({ "effect:bless": "Bless" })[id];

describe("27d: what the DM did, for the player's toast", () => {
  it("names effects, damage, healing and temp HP, and adds what the sheet said", () => {
    expect(describeDmOp({ type: "addEffect", payload: { instanceId: "i", effect: "effect:bless" } } as never, names)).toBe("Bless");
    expect(describeDmOp({ type: "damage", payload: { amount: 7, damageType: "fire" } } as never, names)).toBe("7 fire damage");
    expect(dmToast("Δέος", [{ type: "heal", payload: { amount: 5 } }, { type: "setTempHp", payload: { amount: 3 } }] as never, ["Concentration: DC 10 Constitution save."], names)).toBe(
      "Your DM: healed 5, 3 temporary HP on Δέος. Concentration: DC 10 Constitution save.",
    );
    // The campaign clock alone isn't news of its own.
    expect(dmToast("Δέος", [{ type: "setCalendar", payload: {} }] as never, [], names)).toBe("Your DM changed Δέος.");
  });
});

import { describe, expect, it } from "vitest";
import { barCampaign, campaignsOf, foldedFrom, type DmPc } from "../src/components/DmCharacters";

const pc = (id: string, campaign: string, active = false): DmPc => ({ id, name: id, campaign, classes: "", hp: 1, max: 1, temp: 0, ac: 10, conditions: [], active });
const list = [pc("a", "Beta"), pc("b", "Alpha"), pc("c", ""), pc("d", "Gamma", true)];

describe("O1: the DM's campaigns", () => {
  it("in session first, then by name, none last", () => expect(campaignsOf(list)).toEqual(["Gamma", "Alpha", "Beta", ""]));
  it("the bar: the picked one; else the open character's, a fight's, one in session", () => {
    expect(barCampaign(list, "a", [], "Alpha")).toBe("Alpha");
    expect(barCampaign(list, "a", [], "Gone")).toBe("Beta");
    expect(barCampaign(list, "a", [], null)).toBe("Beta");
    expect(barCampaign(list, "c", [{ campaign: "Alpha", order: [] }])).toBe("Alpha");
    expect(barCampaign(list, "c", [])).toBe("Gamma");
    // No campaign at all: the bar is still there (its ☰ is the way to the characters).
    expect(barCampaign([pc("c", "")], "c", [])).toBe("");
    expect(barCampaign([], null, [])).toBeUndefined();
  });
  it("folded ones: anything unreadable is none", () => {
    expect(foldedFrom('["Alpha",""]')).toEqual(["Alpha", ""]);
    for (const x of [null, "", "{", "{}", "[1]"]) expect(foldedFrom(x)).toEqual([]);
  });
});

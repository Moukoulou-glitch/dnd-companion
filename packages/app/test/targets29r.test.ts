import { describe, expect, it } from "vitest";
import { derive, newCharacter, spellTargetCount, targetCountFromText } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { togglePick } from "../src/components/Party";

const reg = tableRegistry();
const sp = (id: string) => {
  const d = reg.get(id, "spell");
  return { id: d.id, level: d.level, range: d.range, text: d.text ?? [], higherLevels: d.higherLevels ?? [], ...(d.singleTarget ? { singleTarget: true } : {}) };
};

describe("29r: how many creatures a spell or feature takes", () => {
  it("one creature: Shield of Faith, Lesser Restoration, Cure Wounds, Toll the Dead (even upcast)", () => {
    for (const id of ["spell:shield-of-faith", "spell:lesser-restoration", "spell:cure-wounds", "spell:toll-the-dead", "spell:sacred-flame"]) {
      expect(spellTargetCount(sp(id)), id).toBe(1);
      expect(spellTargetCount(sp(id), 5), id).toBe(1);
    }
  });
  it("one more for each slot level above: Hold Person, Invisibility, Command; Bless from three", () => {
    expect(spellTargetCount(sp("spell:hold-person"), 2)).toBe(1);
    expect(spellTargetCount(sp("spell:hold-person"), 4)).toBe(3);
    expect(spellTargetCount(sp("spell:invisibility"), 3)).toBe(2);
    expect(spellTargetCount(sp("spell:command"), 3)).toBe(3);
    expect(spellTargetCount(sp("spell:bless"), 1)).toBe(3);
    expect(spellTargetCount(sp("spell:bless"), 2)).toBe(4);
  });
  it("an area or any number: no set count", () => {
    for (const id of ["spell:fireball", "spell:beacon-of-hope", "spell:sleep", "spell:spirit-guardians"]) expect(spellTargetCount(sp(id)) === undefined || spellTargetCount(sp(id))! > 6, id).toBe(true);
  });
  it("words the app reads (invented spells and features)", () => {
    expect(targetCountFromText("30 feet", ["A glimmer settles on a creature you can see within range."])).toEqual({ max: 1, perLevel: false });
    expect(targetCountFromText("Touch", ["You touch one willing creature; it glows."], ["You can target one additional creature for each slot level above 2nd."])).toEqual({ max: 1, perLevel: true });
    expect(targetCountFromText("60 feet", ["Up to four creatures of your choice feel warm."])).toEqual({ max: 4, perLevel: false });
    expect(targetCountFromText("60 feet", ["Each creature in a 20-foot radius must make a Dexterity saving throw."])).toBeUndefined();
    expect(targetCountFromText("", ["Choose one creature you can see within 30 feet: it must make a Wisdom saving throw."])).toEqual({ max: 1, perLevel: false });
  });
  it("picking: one creature replaces the last pick; at a higher limit, no more than it", () => {
    expect(togglePick(["a"], "b", 1)).toEqual(["b"]);
    expect(togglePick(["a"], "a", 1)).toEqual([]);
    expect(togglePick(["a", "b"], "c", 2)).toEqual(["a", "b"]);
    expect(togglePick(["a"], "c", 2)).toEqual(["a", "c"]);
    expect(togglePick(["a", "b"], "c")).toEqual(["a", "b", "c"]);
  });
});

describe("29r: cover on Dexterity saves", () => {
  it("half and three-quarters are offered on every Dexterity save; with cover on the sheet, only the better one, for the difference", () => {
    const c = newCharacter({ id: "t", name: "T", race: "race:human", class: "class:fighter", abilities: { str: 14, dex: 12, con: 12, int: 10, wis: 10, cha: 10 } }, reg);
    const none = derive(c, reg).saves.dex.suggestions.filter((x) => x.group === "cover");
    expect(none.map((x) => [x.label, x.apply.flat])).toEqual([["Half cover", 2], ["Three-quarters cover", 5]]);
    expect(derive(c, reg).saves.con.suggestions.some((x) => x.group === "cover")).toBe(false);
    c.effects = [{ id: "a", effect: "other:half-cover" }] as never;
    expect(derive(c, reg).saves.dex.suggestions.filter((x) => x.group === "cover").map((x) => [x.label, x.apply.flat])).toEqual([["Three-quarters cover", 3]]);
    c.effects = [{ id: "a", effect: "other:three-quarters-cover" }] as never;
    expect(derive(c, reg).saves.dex.suggestions.some((x) => x.group === "cover")).toBe(false);
  });
});

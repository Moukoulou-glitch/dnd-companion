import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "@dnd/engine";
import { tableRegistry } from "../../engine/test/helpers.js";
import { metamagicChoices } from "../src/components/Metamagic.js";

const reg = tableRegistry();
const sheetWith = (options: string[], used = 0) => {
  const c = newCharacter({ id: "s", name: "Test", race: "race:human", class: "class:sorcerer", abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 16 } }, reg);
  c.classes = [{ class: "class:sorcerer", level: 10, subclass: "subclass:draconic" }];
  c.choices["feature:metamagic-1"] = { option: options.slice(0, 2).map((o) => `feature:metamagic-${o}-spell`) };
  c.choices["feature:metamagic-2"] = { option: options.slice(2, 3).map((o) => `feature:metamagic-${o}-spell`) };
  c.spells = ["spell:fire-bolt", "spell:hold-person", "spell:fireball", "spell:shield", "spell:mage-armor"].map((spell) => ({ spell, list: "sorcerer", prepared: false }));
  if (used) c.resourcesUsed["sorcery-points"] = used;
  return derive(c, reg);
};
const offered = (sheet: ReturnType<typeof sheetWith>, id: string, level: number, how = {}) => metamagicChoices(sheet, sheet.spells.find((x) => x.id === id)!, level, how).map((x) => `${x.id} ${x.cost}`);

describe("Use Metamagic?: only the options that fit, with their costs", () => {
  it("Fireball: Quickened and Careful; not Twinned (an area)", () => {
    const s = sheetWith(["quickened", "twinned", "careful"]);
    expect(offered(s, "spell:fireball", 3)).toEqual(["careful 1", "quickened 2"]);
  });
  it("Hold Person at 2nd: Twinned for 2; at 3rd it takes two creatures, so no Twinned", () => {
    const s = sheetWith(["quickened", "twinned", "careful"]);
    expect(offered(s, "spell:hold-person", 2)).toEqual(["careful 1", "quickened 2", "twinned 2"]);
    expect(offered(s, "spell:hold-person", 3)).toEqual(["careful 1", "quickened 2"]);
  });
  it("Fire Bolt: Twinned for 1; Shield (a reaction): nothing to ask", () => {
    const s = sheetWith(["quickened", "twinned", "careful"]);
    expect(offered(s, "spell:fire-bolt", 0)).toEqual(["quickened 2", "twinned 1"]);
    expect(offered(s, "spell:shield", 1)).toEqual([]);
  });
  it("readied or cast with a reaction: no Quickened", () => {
    const s = sheetWith(["quickened", "twinned", "careful"]);
    expect(offered(s, "spell:fireball", 3, { readying: true })).toEqual(["careful 1"]);
  });
  it("no sorcery points left: no question", () => {
    const s = sheetWith(["quickened", "twinned", "careful"], 10);
    expect(offered(s, "spell:fireball", 3)).toEqual([]);
  });
  it("Distant and Extended on Mage Armor", () => {
    const s = sheetWith(["distant", "extended", "subtle"]);
    expect(metamagicChoices(s, s.spells.find((x) => x.id === "spell:mage-armor")!, 1, {}).map((x) => `${x.id}: ${x.detail}`)).toEqual([
      "distant: Range Touch → 30 feet.",
      "extended: Lasts 8 hours → 16 hours.",
      "subtle: No verbal or somatic components: cast unseen and unheard, even when you can't speak.",
    ]);
  });
});

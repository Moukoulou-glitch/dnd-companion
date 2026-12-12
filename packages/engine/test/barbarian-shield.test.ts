import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "../src/index.js";
import { tableRegistry } from "./helpers.js";

const reg = tableRegistry();
const barbarian = (sub?: string, level = 5) => {
  const c = newCharacter({ id: "b", name: "Test", race: "race:human", class: "class:barbarian", abilities: { str: 16, dex: 14, con: 14, int: 8, wis: 10, cha: 10 } }, reg);
  c.classes = [{ class: "class:barbarian", level, ...(sub ? { subclass: sub } : {}) }];
  return c;
};

describe("Barbarian: Reckless Attack and Frenzy; Shield Master; new items", () => {
  it("Reckless Attack is something to switch on, until your next turn starts", () => {
    const a = derive(barbarian(), reg).actions.find((x) => x.id === "reckless-attack");
    expect(a).toMatchObject({ economy: "free", toggles: ["reckless"], untilTurnStart: true });
  });
  it("a Berserker has Frenzy (switched on with the rage) and its bonus-action attack", () => {
    const ids = derive(barbarian("subclass:berserker"), reg).actions.map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(["rage", "frenzy", "frenzy-attack"]));
    expect(derive(barbarian(), reg).actions.some((x) => x.id === "frenzy")).toBe(false);
  });
  it("Shield Master: a shove as part of the Attack action, and the reaction to take no damage", () => {
    const c = barbarian();
    c.feats.push({ feat: "feat:shield-master", from: "Test" });
    const acts = derive(c, reg).actions;
    expect(acts.find((x) => x.id === "shield-master-shove")).toMatchObject({ economy: "free", withAttackAction: true, check: { skills: ["athletics"] } });
    expect(acts.find((x) => x.id === "shield-master-interpose")?.economy).toBe("reaction");
  });
  it("the Wind Fan casts gust of wind at DC 13; the Silver-Toothed Comb is there", () => {
    const fan = reg.find("item:wind-fan", "item")!;
    expect(fan.grant?.spells?.[0]).toMatchObject({ spell: "spell:gust-of-wind", dc: 13 });
    expect(fan.charges?.max).toBe(1);
    expect(reg.find("item:silver-toothed-comb", "item")?.magic?.rarity).toBe("uncommon");
    const c = barbarian();
    c.inventory.push({ id: "f", item: "item:wind-fan", quantity: 1, equipped: true, attuned: false });
    const sp = derive(c, reg).spells.find((x) => x.id === "spell:gust-of-wind");
    expect(sp?.save?.dc).toBe(13);
  });
});

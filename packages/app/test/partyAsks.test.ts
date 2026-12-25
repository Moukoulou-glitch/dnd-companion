import { describe, expect, it } from "vitest";
import { attackDamage, attackHits, autoSave, describeAnswer, saveDamage, type Ask, type AskSave } from "../src/partyAsks";

const flame: AskSave = { kind: "save", what: "Sun Spark", ability: "dex", dc: 13, damage: [{ amount: 9, type: "radiant" }], onSuccess: "none" };
const ball: AskSave = { kind: "save", what: "Ember Burst", ability: "dex", dc: 15, damage: [{ amount: 7, type: "fire" }, { amount: 4, type: "cold" }], onSuccess: "half" };
const names = (ab: string) => ({ dex: "Dexterity", wis: "Wisdom" })[ab] ?? ab;

describe("29c: party asks", () => {
  it("a save's damage: all on a failure, half of the total on a success that halves, none otherwise", () => {
    expect(saveDamage(flame, false)).toEqual([{ amount: 9, type: "radiant" }]);
    expect(saveDamage(flame, true)).toEqual([]);
    // 11 halved is 5: 3 fire + 2 cold.
    expect(saveDamage(ball, true)).toEqual([{ amount: 3, type: "fire" }, { amount: 2, type: "cold" }]);
    expect(saveDamage({ ...ball, damage: [{ amount: 1, type: "fire" }] }, true)).toEqual([]);
  });
  it("an attack: a 20 always hits, a 1 never; Uncanny Dodge halves the total", () => {
    expect(attackHits({ total: 18, crit: false, natural: 12 }, 18)).toBe(true);
    expect(attackHits({ total: 18, crit: false, natural: 12 }, 23)).toBe(false);
    expect(attackHits({ total: 25, crit: false, natural: 1 }, 10)).toBe(false);
    expect(attackHits({ total: 21, crit: true, natural: 20 }, 30)).toBe(true);
    // N1: a critical on a 19 must still reach the AC; a 20 made a normal hit still hits; a critical said without its die hits.
    expect(attackHits({ total: 21, crit: true, natural: 19 }, 30)).toBe(false);
    expect(attackHits({ total: 21, crit: true, natural: 19 }, 21)).toBe(true);
    expect(attackHits({ total: 21, crit: false, natural: 20 }, 30)).toBe(true);
    expect(attackHits({ crit: true }, 30)).toBe(true);
    expect(attackDamage([{ amount: 9, type: "slashing" }], true)).toEqual([{ amount: 4, type: "slashing" }]);
    expect(attackDamage([{ amount: 9, type: "slashing" }], false)).toEqual([{ amount: 9, type: "slashing" }]);
  });
  it("the app's roll: a d20 (the higher with advantage) plus the bonus and its dice; a sure failure fails", () => {
    const seq = [0.5, 0.9, 0.25];
    let i = 0;
    const rng = () => seq[i++ % seq.length]!;
    const r = autoSave({ total: 3, dice: [{ label: "Bless", dice: "1d4" }], advantage: ["Danger Sense"], disadvantage: [] }, "Sun Spark: Dexterity save", 13, rng);
    // d20s 11 and 19 → 19, +3, Bless 1d4 → 2.
    expect(r.record.natural).toBe(19);
    expect(r.record.total).toBe(24);
    expect(r.success).toBe(true);
    expect(r.record.title).toBe("Sun Spark: Dexterity save (DC 13), rolled by the app");
    const held = autoSave({ total: 30, dice: [], advantage: [], disadvantage: [], autoFail: ["Paralyzed"] }, "x", 5, () => 0.99);
    expect(held.success).toBe(false);
  });
  it("says what happened, for both players", () => {
    const base = { id: "a", fromId: "f", fromName: "Lysa", targetId: "t", targetName: "Doran", kind: "save" as const, at: 0, deadline: 20000, targetSeen: true, fromSeen: false };
    const a: Ask = { ...base, body: flame, answer: { success: false, auto: true, roll: { id: "r", at: 0, title: "", kind: "d20", total: 8, crit: false, fumble: false, physical: false, lines: [] }, used: [] } };
    expect(describeAnswer(a, names as never)).toBe("Sun Spark: Doran's Dexterity save 8 vs DC 13, failed (rolled by the app): 9 radiant damage.");
    expect(describeAnswer({ ...a, answer: { countered: true, used: [{ id: "spell:counterspell", name: "Counterspell" }] } }, names as never)).toBe("Sun Spark: countered by Doran. Nothing happens.");
    const atk: Ask = { ...base, kind: "attack", body: { kind: "attack", what: "Longsword", total: 19, crit: false, natural: 14, ac: 18 }, answer: { ac: 23, hit: false, used: [{ id: "spell:shield", name: "Shield", said: "AC 23" }] } };
    expect(describeAnswer(atk, names as never)).toBe("Longsword against Doran: misses (AC 23). Doran used Shield (AC 23).");
  });
});

import { attackState, decideNext, exchangeOptions, negated, withMove, type Move, type SheetLike } from "../src/partyAsks";

const wizard: SheetLike = {
  spells: [
    { id: "spell:shield", name: "Shield", level: 1, castingTime: "1 reaction", ready: "prepared", cast: { slotLevels: [1, 2, 3] }, list: { id: "wizard" } },
    { id: "spell:counterspell", name: "Counterspell", level: 3, castingTime: "1 reaction", ready: "prepared", cast: { slotLevels: [3] }, list: { id: "wizard" } },
  ],
  spellSlots: [{ level: 1, total: 4, used: 0 }, { level: 3, total: 2, used: 0 }],
  actions: [],
  resources: [],
};
const cleric: SheetLike = { spells: [], spellSlots: [], actions: [{ id: "warding-flare", name: "Warding Flare", economy: "reaction", cost: { remaining: 2, amount: 1 } }], resources: [] };
const fighter: SheetLike = { spells: [], spellSlots: [], actions: [], resources: [] };
const ask = (body: Ask["body"], moves: Move[] = []): Ask => ({ id: "a", fromId: "f", fromName: "Lysa", targetId: "t", targetName: "Doran", kind: body.kind, at: 0, deadline: 0, targetSeen: false, fromSeen: false, turn: "target", seq: 0, body, moves });
const roll = (total: number, natural: number, d20s = [natural]) => ({ total, natural, d20s, crit: natural === 20, critAt: 20 });

describe("29e: the exchange", () => {
  const mace = { kind: "attack" as const, what: "Mace", ac: 13 };
  it("a window opens only when that side has something for it", () => {
    expect(exchangeOptions(cleric, ask(mace), "target")).toEqual(["warding-flare"]);
    expect(exchangeOptions(wizard, ask(mace), "target")).toEqual([]);
    // After a roll that hits: Shield; after one that misses: nothing.
    expect(exchangeOptions(wizard, ask(mace, [{ side: "from", kind: "roll", roll: roll(15, 10) }]), "target")).toEqual(["shield"]);
    expect(exchangeOptions(wizard, ask(mace, [{ side: "from", kind: "roll", roll: roll(11, 6) }]), "target")).toEqual([]);
    expect(exchangeOptions(fighter, ask(mace, [{ side: "from", kind: "roll", roll: roll(15, 10) }]), "target")).toEqual([]);
  });
  it("Shield turns 15 against AC 13 into a miss; the attacker's Counterspell on it brings the hit back; countered back, it misses again", () => {
    let a = ask(mace, [{ side: "from", kind: "roll", roll: roll(15, 10) }]);
    a = withMove(a, "target", { kind: "after", shield: true, spell: { id: "spell:shield", name: "Shield", level: 1 }, used: [{ id: "spell:shield", name: "Shield" }] });
    expect(attackState(a)).toMatchObject({ ac: 18, hit: false });
    expect(decideNext(a, { target: wizard, from: wizard })).toBe("from");
    a = withMove(a, "from", { kind: "counter", spell: { id: "spell:counterspell", name: "Counterspell", level: 3 }, counter: { on: 1, level: 3, ok: true } });
    expect(attackState(a)).toMatchObject({ ac: 13, hit: true, shield: false });
    expect(decideNext(a, { target: wizard, from: wizard })).toBe("target");
    a = withMove(a, "target", { kind: "counter", spell: { id: "spell:counterspell", name: "Counterspell", level: 3 }, counter: { on: 2, level: 3, ok: true } });
    expect([...negated(a.moves!)]).toEqual([2]);
    expect(attackState(a)).toMatchObject({ ac: 18, hit: false });
    // Without a Counterspell left to answer with, it ends.
    expect(decideNext(a, { target: wizard, from: fighter })).toBe("done");
  });
  it("Warding Flare before the roll: the attacker rolls next with disadvantage; a DM skip ends it", () => {
    const a = withMove(ask(mace), "target", { kind: "before", disadvantage: "Doran's Warding Flare" });
    expect(attackState(a).disadvantage).toBe("Doran's Warding Flare");
    expect(decideNext(a, { target: cleric, from: fighter })).toBe("from");
    const sk = withMove(ask(mace), "target", { kind: "skip" });
    expect(decideNext(sk, {})).toBe("done");
    expect(attackState(sk)).toMatchObject({ skipped: true, hit: false });
  });
  it("the target's Lucky picks any of the attacker's d20s or its own; Cutting Words takes off its die", () => {
    const a = ask(mace, [
      { side: "from", kind: "roll", roll: roll(17, 14, [14, 5]) },
      { side: "target", kind: "after", lucky: { d20: 9, chosen: 5 }, cutting: { die: "d8", value: 3 } },
    ]);
    // 17 − 14 + 5 = 8, − 3 = 5.
    expect(attackState(a)).toMatchObject({ total: 5, natural: 5, hit: false });
  });
  it("a save: the target's Counterspell stands unless the caster counters it back; then the target saves", () => {
    const flame = { kind: "save" as const, what: "Sun Spark", ability: "dex" as const, dc: 13, spell: { id: "spell:sun-spark", name: "Sun Spark", level: 0 } };
    let a = withMove(ask(flame), "target", { kind: "counter", spell: { id: "spell:counterspell", name: "Counterspell", level: 3 }, counter: { on: -1, level: 3, ok: true } });
    expect(decideNext(a, { target: wizard, from: fighter })).toBe("done");
    expect(decideNext(a, { target: wizard, from: wizard })).toBe("from");
    a = withMove(a, "from", { kind: "counter", spell: { id: "spell:counterspell", name: "Counterspell", level: 3 }, counter: { on: 0, level: 3, ok: true } });
    expect(negated(a.moves!).has(-1)).toBe(false);
    expect(decideNext(a, { target: fighter, from: wizard })).toBe("target");
    expect(decideNext(withMove(a, "target", { kind: "save" }), {})).toBe("done");
  });
});

import { damageAfter, damageOptions } from "../src/partyAsks";

describe("29f: reactions that change numbers", () => {
  const mace = { kind: "attack" as const, what: "Mace", ac: 13, melee: true };
  const hit = { side: "from" as const, kind: "roll" as const, roll: roll(15, 10) };
  it("more AC, a sure miss, a critical made normal, a die off the roll", () => {
    expect(attackState(ask(mace, [hit, { side: "target", kind: "after", acBonus: [{ name: "Arcane Deflection", value: 2 }] }]))).toMatchObject({ ac: 15, hit: true });
    expect(attackState(ask(mace, [hit, { side: "target", kind: "after", acBonus: [{ name: "Defensive Duelist", value: 3 }] }]))).toMatchObject({ ac: 16, hit: false });
    expect(attackState(ask(mace, [hit, { side: "target", kind: "after", miss: "Illusory Self: it misses" }]))).toMatchObject({ hit: false });
    expect(attackState(ask(mace, [{ side: "from", kind: "roll", roll: roll(25, 20) }, { side: "target", kind: "after", noCrit: true }]))).toMatchObject({ crit: false, hit: true });
    expect(attackState(ask(mace, [hit, { side: "target", kind: "after", minus: [{ name: "Cosmic Omen", value: 3 }] }]))).toMatchObject({ total: 12, hit: false });
    const sheet: SheetLike = { ...fighter, actions: [{ id: "arcane-deflection", name: "Arcane Deflection", economy: "reaction" }, { id: "entropic-ward", name: "Entropic Ward", economy: "reaction", cost: { remaining: 1, amount: 1 } }] };
    expect(exchangeOptions(sheet, ask(mace), "target")).toEqual(["entropic-ward"]);
    expect(exchangeOptions(sheet, ask(mace, [hit]), "target")).toEqual(["arcane-deflection"]);
  });
  it("Magic Missile: it lands unless Shield stops it; Shield and Counterspell are all that's offered", () => {
    const mm = { kind: "attack" as const, what: "Arc Darts", ac: 0, missile: true, darts: 3, damage: [{ amount: 9, type: "force" }], spell: { id: "spell:arc-darts", name: "Arc Darts", level: 1 } };
    const start = ask(mm, [{ side: "from", kind: "roll", roll: roll(0, 0) }]);
    expect(attackState(start)).toMatchObject({ hit: true });
    expect(exchangeOptions({ ...wizard, actions: [{ id: "arcane-deflection", name: "Arcane Deflection", economy: "reaction" }] }, start, "target")).toEqual(["counterspell", "shield"]);
    expect(attackState(withMove(start, "target", { kind: "after", shield: true, spell: { id: "spell:shield", name: "Shield", level: 1 } }))).toMatchObject({ hit: false });
  });
  it("damage taken after reactions: halved types, amounts off, none", () => {
    const parts = [{ amount: 11, type: "fire" }, { amount: 6, type: "slashing" }];
    expect(damageAfter(parts, { halve: ["fire"] })).toEqual([{ amount: 5, type: "fire" }, { amount: 6, type: "slashing" }]);
    expect(damageAfter(parts, { off: 13 })).toEqual([{ amount: 4, type: "slashing" }]);
    expect(damageAfter(parts, { halve: "all", off: 2 })).toEqual([{ amount: 3, type: "fire" }, { amount: 3, type: "slashing" }]);
    expect(damageAfter(parts, { none: true })).toEqual([]);
    const goliath: SheetLike = { ...fighter, actions: [{ id: "stones-endurance", name: "Stone's Endurance", economy: "reaction", cost: { remaining: 1, amount: 1 } }, { id: "deflect-missiles", name: "Deflect Missiles", economy: "reaction" }, { id: "dampen-elements", name: "Dampen Elements", economy: "reaction" }] };
    expect(damageOptions(goliath, { parts: [{ amount: 7, type: "slashing" }] })).toEqual(["stones-endurance"]);
    expect(damageOptions(goliath, { parts: [{ amount: 7, type: "fire" }], ranged: true })).toEqual(["stones-endurance", "deflect-missiles", "dampen-elements"]);
    expect(damageOptions(fighter, { parts: [{ amount: 7 }] })).toEqual([]);
    expect(damageOptions({ ...wizard, spells: [...wizard.spells, { id: "spell:hellish-rebuke", name: "Hellish Rebuke", level: 1, castingTime: "1 reaction", ready: "prepared", cast: { slotLevels: [1] }, list: { id: "warlock" } }] }, { parts: [{ amount: 7 }] })).toEqual(["hellish-rebuke"]);
  });
});

describe("29l: Cutting Words on damage", () => {
  it("a bard with Bardic Inspiration left can cut the damage it takes", () => {
    const bard: SheetLike = { ...fighter, actions: [{ id: "cutting-words", name: "Cutting Words", economy: "reaction", cost: { remaining: 2, amount: 1 } }], resources: [{ id: "bardic-inspiration", name: "Bardic Inspiration", remaining: 2, die: "d8" }] };
    expect(damageOptions(bard, { parts: [{ amount: 9, type: "slashing" }] })).toContain("cutting-words");
    const spent: SheetLike = { ...bard, actions: [{ id: "cutting-words", name: "Cutting Words", economy: "reaction", cost: { remaining: 0, amount: 1 } }] };
    expect(damageOptions(spent, { parts: [{ amount: 9, type: "slashing" }] })).not.toContain("cutting-words");
    expect(damageAfter([{ amount: 9, type: "slashing" }], { off: 6 })).toEqual([{ amount: 3, type: "slashing" }]);
  });
});

import { passiveReturns } from "../src/partyAsks";

describe("29m: passive returns", () => {
  it("Armor of Agathys while its temp HP lasts, Fire Shield by its kind, the Tale of the Avenger by its die", () => {
    const fx = (effects: { id: string; name: string; choice?: { value?: string }; upcast?: { castLevel: number } }[]) => ({ effects });
    expect(passiveReturns(fx([{ id: "effect:armor-of-agathys", name: "Armor of Agathys", upcast: { castLevel: 3 } }]), 4)).toEqual([{ name: "Armor of Agathys", amount: 15, type: "cold" }]);
    expect(passiveReturns(fx([{ id: "effect:armor-of-agathys", name: "Armor of Agathys" }]), 0)).toEqual([]);
    expect(passiveReturns(fx([{ id: "effect:fire-shield", name: "Fire Shield", choice: { value: "cold" } }]), 0)).toEqual([{ name: "Fire Shield", dice: "2d8", type: "fire" }]);
    expect(passiveReturns(fx([{ id: "effect:fire-shield", name: "Fire Shield", choice: { value: "fire" } }]), 0)[0]?.type).toBe("cold");
    expect(passiveReturns(fx([{ id: "other:spirit-tale-avenger", name: "Tale of the Avenger", choice: { value: "d8" } }]), 0)).toEqual([{ name: "Tale of the Avenger", dice: "1d8", type: "force" }]);
  });
});

import { helperOptions } from "../src/partyAsks";

describe("29n: helpers", () => {
  it("what another party member could step in with, by stage", () => {
    const paladin: SheetLike = { ...fighter, actions: [{ id: "protection", name: "Protection", economy: "reaction" }, { id: "sentinel-at-deaths-door", name: "Sentinel at Death's Door", economy: "reaction", cost: { remaining: 1, amount: 1 } }, { id: "interception", name: "Interception", economy: "reaction" }] };
    expect(helperOptions(paladin, "before")).toEqual(["protection"]);
    expect(helperOptions(paladin, "after")).toEqual([]);
    expect(helperOptions(paladin, "after", { crit: true })).toEqual(["sentinel-at-deaths-door"]);
    expect(helperOptions(paladin, "damage")).toEqual(["interception"]);
    expect(helperOptions(fighter, "damage")).toEqual([]);
  });
});

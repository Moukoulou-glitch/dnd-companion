import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { derive, type ContentRegistry } from "@dnd/engine";
import { Character, Operation } from "@dnd/schema";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog, HybridClock, applyOperation } from "../src/index.js";

let reg: ContentRegistry;
beforeAll(() => void (reg = tableRegistry()));
/** A human ranger, with no senses of his own to be mistaken for the form's. */
const start = (more = {}, as = "beren") => Character.parse({ ...JSON.parse(readFileSync(new URL(`../../../content/fixtures/${as}.json`, import.meta.url), "utf8")), ...(as === "beren" ? { race: "race:human" } : {}), ...more });
function table(kind: string, creature: string, as?: string) {
  const log = new CharacterLog(start({}, as), reg, new HybridClock("t"), "dm");
  const say = (type: string, payload: unknown) => log.record(type as never, payload as never);
  if (kind) say("transform", { kind, creature: `creature:${creature}`, uses: 0 });
  let n = 0;
  return { log, say, put: (effect: string, more = {}) => say("addEffect", { instanceId: `e${++n}`, effect, from: "x", ...more }), end: (id = `e${n}`) => say("removeEffect", { instanceId: id }), hurt: (amount: number, damageType?: string, more = {}) => say("damage", { amount, ...(damageType ? { damageType } : {}), ...more }), sheet: () => derive(log.character, reg), shape: () => derive(log.character, reg).shape! };
}

describe("in a form: what's on you counts", () => {
  it("temporary hit points go first, and what's left over goes on once", () => {
    const t = table("wildshape", "brown-bear");
    const own = t.log.character.hp.current;
    t.say("setTempHp", { amount: 10 });
    t.hurt(5);
    expect([t.shape().hp.current, t.log.character.hp.temp]).toEqual([34, 5]);
    t.hurt(9);
    expect([t.shape().hp.current, t.log.character.hp.temp]).toEqual([30, 0]);
    expect(t.hurt(38).join(" ")).toContain("8 damage carries over");
    expect([t.shape(), t.log.character.hp.current]).toEqual([undefined, own - 8]);
    // Resistance to all damage: halved in the form, and not again after it.
    const r = table("wildshape", "brown-bear");
    r.put("effect:protective-bond");
    r.hurt(80);
    expect(r.log.character.hp.current).toBe(own - 6);
  });
  it("a log from before stays as it was played", () => {
    const at = (ms: number, id: string, type: string, payload: unknown) => Operation.parse({ id, characterId: "b", author: "dm", at: `${ms}-0000-t`, type, payload });
    const play = (ms: number) => [at(ms, "1", "transform", { kind: "wildshape", creature: "creature:brown-bear", uses: 0 }), at(ms, "2", "setTempHp", { amount: 10 }), at(ms, "3", "damage", { amount: 5 })].reduce((c, op) => applyOperation(c, op, reg).character, start());
    const [then, now] = [play(1_790_000_000_000), play(1_800_000_000_000)];
    expect([then.shape!.hp, then.hp.temp, now.shape!.hp, now.hp.temp]).toEqual([29, 10, 34, 5]);
  });
  it("AC: the spells on you, by the form's body", () => {
    const ac = (creature: string, ...on: [string, object?][]) => {
      const t = table("polymorph", creature);
      for (const [e, more] of on) t.put(e, more);
      return t.shape().ac;
    };
    expect(ac("brown-bear")).toBe(11);
    expect(ac("brown-bear", ["effect:shield-of-faith"])).toBe(13);
    expect(ac("brown-bear", ["effect:shield"], ["effect:haste"])).toBe(18);
    expect(ac("brown-bear", ["effect:slow"])).toBe(9);
    // 13 + the bear's Dexterity (0), the cat's (+2).
    expect([ac("brown-bear", ["effect:mage-armor"]), ac("cat", ["effect:mage-armor"])]).toEqual([13, 15]);
    // Never less than 16, with everything else counted.
    expect([ac("brown-bear", ["effect:barkskin"]), ac("brown-bear", ["effect:barkskin"], ["effect:shield-of-faith"]), ac("earth-elemental", ["effect:barkskin"])]).toEqual([16, 16, 17]);
    const t = table("polymorph", "brown-bear");
    t.put("effect:shield-of-faith");
    expect(t.shape().acNote).toContain("Shield of Faith +2");
    t.end();
    expect(t.shape().ac).toBe(11);
  });
  it("resistances: its own from nonmagical attacks, and those of spells on you; they don't add up", () => {
    const left = (creature: string, on: [string, object?] | undefined, amount: number, type: string, more = {}) => {
      const t = table("polymorph", creature);
      if (on) t.put(...on);
      const was = t.shape().hp.current;
      t.hurt(amount, type, more);
      return was - (t.shape()?.hp.current ?? 0);
    };
    expect(left("earth-elemental", undefined, 20, "slashing")).toBe(10);
    expect(left("earth-elemental", undefined, 20, "slashing", { magical: true })).toBe(20);
    expect(left("earth-elemental", undefined, 20, "poison")).toBe(0);
    expect(left("brown-bear", ["effect:protection-from-energy", { choice: "Fire" }], 10, "fire")).toBe(5);
    expect(left("brown-bear", ["effect:protection-from-energy", { choice: "Fire" }], 10, "cold")).toBe(10);
    expect(left("brown-bear", ["effect:stoneskin"], 10, "piercing")).toBe(5);
    expect(left("earth-elemental", ["effect:stoneskin"], 20, "slashing")).toBe(10);
  });
  it("Rage goes along with Wild Shape, not with Polymorph", () => {
    const taken = (kind: string) => {
      const t = table(kind, "brown-bear", "agaklis");
      const rage = derive(t.log.character, reg).actions.find((a) => a.id === "rage")!;
      t.say("useAction", { action: rage.id });
      t.hurt(10, "slashing");
      return 34 - t.shape().hp.current;
    };
    expect([taken("wildshape"), taken("polymorph")]).toEqual([5, 10]);
  });
  it("size and senses", () => {
    const t = table("polymorph", "brown-bear");
    expect([t.shape().size, t.shape().senseRanges ?? {}]).toEqual(["Large", {}]);
    t.put("effect:enlarge-reduce", { choice: "Enlarge" });
    expect([t.shape().size, t.shape().sizeWhy]).toEqual(["Huge", ["Enlarged: one size larger"]]);
    t.end();
    t.put("effect:enlarge-reduce", { choice: "Reduce" });
    expect(t.shape().size).toBe("Medium");
    t.end();
    expect(t.shape().size).toBe("Large");
    t.put("effect:darkvision");
    expect([t.shape().senseRanges, t.shape().senses]).toEqual([{ darkvision: 60 }, "darkvision 60 ft"]);
    t.put("effect:true-seeing");
    expect(t.shape().senseRanges).toEqual({ darkvision: 60, truesight: 120 });
    // His own darkvision stays with his own eyes.
    const elf = new CharacterLog(start({ race: "race:eladrin" }), reg, new HybridClock("t"), "dm");
    elf.record("transform", { kind: "wildshape", creature: "creature:brown-bear", uses: 0 } as never);
    expect(derive(elf.character, reg).shape!.senses).toBeUndefined();
  });
});

describe("spells that were only words", () => {
  it("True Seeing gives truesight; Stoneskin halves nonmagical blows, and no others", () => {
    const t = table("", "");
    t.put("effect:true-seeing");
    expect(t.sheet().senses).toEqual({ truesight: 120 });
    t.end();
    expect(t.sheet().senses).toEqual({});
    t.put("effect:stoneskin");
    const hp = () => t.log.character.hp.current;
    const took = (...a: Parameters<typeof t.hurt>) => { const was = hp(); t.hurt(...a); return was - hp(); };
    expect([took(10, "slashing"), took(6, "slashing", { magical: true }), took(4, "fire"), took(4)]).toEqual([5, 6, 4, 4]);
  });
});

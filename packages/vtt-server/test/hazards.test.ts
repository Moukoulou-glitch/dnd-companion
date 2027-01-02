import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Rule, acts, along, entered, inWords, lands, nearest, readsAsDice, roll, save, saveMode, seenBy, spellRule, stronger, type Rng } from "../../vtt/src/shared/hazards.js";

const thrown = (...n: number[]): Rng => () => n.shift()!;
const dir = join(import.meta.dirname, "../../../content/packs");
const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(d, f.name)) : f.name.endsWith(".json") ? [join(d, f.name)] : []));
interface Spell { kind: string; name: string; save?: { ability: string; onSuccess?: string }; text?: string[]; higherLevels?: string[] }
const spells = files(dir).flatMap((f) => ((JSON.parse(readFileSync(f, "utf8")) as { definitions?: Spell[] }).definitions ?? []).filter((d) => d.kind === "spell"));
const of = (name: string) => {
  const s = spells.find((x) => x.name === name)!;
  return spellRule({ save: s.save, text: s.text, higher: s.higherLevels });
};

describe("E7: areas that act", () => {
  it("read from a spell's own words: when, the save, the damage, the condition", () => {
    expect(of("Moonbeam")!.rule).toMatchObject({ enter: true, start: true, ability: "con", dice: "2d10", type: "radiant", half: true });
    expect(of("Spirit Guardians")!.rule).toMatchObject({ enter: true, start: true, ability: "wis", dice: "3d8", type: "radiant" });
    expect(of("Web")!.rule).toMatchObject({ enter: true, start: true, ability: "dex", condition: "restrained" });
    expect(of("Web")!.rule.dice).toBeUndefined();
    expect(of("Black Tentacles")!.rule).toMatchObject({ enter: true, start: true, ability: "dex", dice: "3d6", type: "bludgeoning", condition: "restrained" });
    expect(of("Stinking Cloud")!.rule).toMatchObject({ start: true, ability: "con" });
    expect(of("Stinking Cloud")!.rule.dice).toBeUndefined();
    expect(of("Grease")!.rule).toMatchObject({ enter: true, end: true, ability: "dex", condition: "prone" });
    expect(of("Cloudkill")!.rule).toMatchObject({ enter: true, start: true, ability: "con", dice: "5d8", type: "poison", half: true });
    expect(of("Insect Plague")!.rule).toMatchObject({ enter: true, end: true, dice: "4d10", type: "piercing" });
    for (const s of ["Fireball", "Arcane Eye", "Alarm", "Magic Circle", "Command", "Gaseous Form"]) expect(of(s), s).toBeUndefined();
    // Whatever it read can be kept.
    for (const s of spells) {
      const r = spellRule({ save: s.save, text: s.text, higher: s.higherLevels });
      if (r) expect(Rule.safeParse(r.rule).success, s.name).toBe(true);
    }
  });
  it("more dice from a higher slot", () => {
    const g = of("Spirit Guardians")!;
    expect(stronger(g.rule, g.more, 5).dice).toBe("5d8");
    expect(stronger(g.rule, g.more, 3).dice).toBe("3d8");
    expect(stronger(g.rule, g.more, undefined).dice).toBe("3d8");
  });
  it("coming in counts on the way too; one who was in already hasn't come in", () => {
    const pit = (s: { x: number }) => s.x >= 200 && s.x < 300;
    const at = (x: number) => ({ x, y: 0, size: 1 });
    expect(entered(pit, at(50), at(250), 100)).toBe(true);
    expect(entered(pit, at(50), at(550), 100)).toBe(true);
    expect(entered(pit, at(50), at(150), 100)).toBe(false);
    expect(entered(pit, at(250), at(250), 100)).toBe(false);
    expect(entered(pit, at(250), at(550), 100)).toBe(false);
    expect(along(at(0), { ...at(100), height: 20 }, 100).map((s) => [s.x, s.height])).toEqual([[25, 0], [50, 0], [75, 0], [100, 20]]);
    // Over a hill: as high over it as over the plain, so a pit up there is met, and a flier goes over it.
    const hill = (x: number) => (x >= 200 && x < 300 ? 70 : 0);
    const upThere = (s: { x: number; height?: number | undefined }) => pit(s) && s.height === 70;
    expect(entered(upThere, at(50), at(550), 100, hill)).toBe(true);
    expect(entered(upThere, { ...at(50), height: 20 }, { ...at(550), height: 20 }, 100, hill)).toBe(false);
  });
  it("how far one is from it", () => {
    expect(nearest({ from: { x: 0, y: 0 }, circle: 100 }, { x: 300, y: 0 }, false)).toEqual({ far: 200, at: { x: 100, y: 0 } });
    expect(nearest({ from: { x: 0, y: 0 }, corners: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] }, { x: 150, y: 50 }, false)).toEqual({ far: 50, at: { x: 100, y: 50 } });
    expect(nearest({ from: { x: 0, y: 0 }, circle: 100 }, { x: 5, y: 5 }, true).far).toBe(0);
  });
  it("a save rolled for one: its bonus, Magic Resistance, restrained; the paralyzed fail those of the body", () => {
    const r = { ability: "dex" as const, dc: 15, magical: true };
    expect(save(r, { bonus: 2 }, thrown(13))).toEqual({ success: true, text: "13 + 2 = 15" });
    expect(save(r, { bonus: -1 }, thrown(15))).toEqual({ success: false, text: "15 − 1 = 14" });
    expect(save(r, { bonus: 0, resistsMagic: true }, thrown(3, 16)).success).toBe(true);
    expect(save(r, { bonus: 0, conditions: ["Restrained"] }, thrown(16, 3)).success).toBe(false);
    expect(save(r, { bonus: 0, conditions: ["restrained"], resistsMagic: true }, thrown(16, 3)).text).toBe("16 + 0 = 16");
    expect(save(r, { bonus: 9, conditions: ["paralyzed"] }, thrown())).toEqual({ success: false, text: "paralyzed: it fails" });
    expect(save({ ...r, ability: "wis" }, { bonus: 9, conditions: ["paralyzed"] }, thrown(10)).success).toBe(true);
  });
  it("damage: rolled, halved, none", () => {
    expect(roll("2d6+3", thrown(4, 5))).toEqual({ total: 12, text: "2d6+3: 4 + 5 + 3" });
    expect([lands({ ability: "dex", half: true }, 13, true), lands({ ability: "dex" }, 13, true), lands({ ability: "dex", half: true }, 13, false), lands({}, 13, undefined)]).toEqual([6, 0, 13, 13]);
    expect(["8d6", "2d10+3", "5", "1d4 + 1d6"].every(readsAsDice)).toBe(true);
    expect(["", "d6", "8d6-1", "abc", "8d6 fire"].some(readsAsDice)).toBe(false);
    for (let i = 0; i < 200; i++) expect(roll("1d6").total).toBeGreaterThan(0);
  });
  it("what players may see of a trap: those who noticed it, and the screen they share; or everyone, when shown", () => {
    const rule = (found?: string[]) => ({ enter: true, trap: { dc: 14, feet: 10, ...(found ? { found } : {}) } });
    expect(seenBy({ rule: rule() }, ["a"])).toBe(false);
    expect(seenBy({ rule: rule(["b"]) }, ["a"])).toBe(false);
    expect(seenBy({ rule: rule(["b"]) }, ["a", "b"])).toBe(true);
    expect(seenBy({ rule: rule(["b"]) }, undefined)).toBe(true);
    expect(seenBy({ shown: true, rule: rule() }, [])).toBe(true);
    expect(acts({})).toBe(false);
    expect(inWords({ ability: "con", dc: 15, dice: "5d8", type: "poison", half: true })).toBe("DC 15 Constitution save, 5d8 poison damage (half on a success)");
  });
});

it("what a player rolls for a creature of theirs: another d20, or none at all", () => {
  expect(saveMode({ ability: "dex" }, { conditions: ["Restrained"] })).toEqual({ mode: "disadvantage", why: "restrained" });
  expect(saveMode({ ability: "con", magical: true }, { resistsMagic: true })).toEqual({ mode: "advantage", why: "Magic Resistance" });
  expect(saveMode({ ability: "dex", magical: true }, { conditions: ["restrained"], resistsMagic: true })).toEqual({});
  expect(saveMode({ ability: "str" }, { conditions: ["stunned"] })).toEqual({ fails: "stunned" });
  expect(saveMode({ ability: "wis" }, { conditions: ["stunned"] })).toEqual({});
});

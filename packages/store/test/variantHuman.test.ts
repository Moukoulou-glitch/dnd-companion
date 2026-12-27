import { describe, expect, it } from "vitest";
import { NO_PICK, alreadyOwned, buildItems, derive, featTaken, newCharacter, racePicks } from "@dnd/engine";
import { loadCharacter, tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog } from "../src/log.js";
import { HybridClock } from "../src/clock.js";

const reg = tableRegistry();
let t = 1_700_000_000_000;
const VH = "race:variant-human";
const make = (choices?: Record<string, Record<string, string[]>>, race = VH) =>
  newCharacter({ id: "v", name: "V", race, class: "class:fighter", abilities: { str: 15, dex: 14, con: 15, int: 8, wis: 10, cha: 8 }, ...(choices ? { choices } : {}) }, reg);
const item = (c: ReturnType<typeof make>, key: string) => buildItems(c, reg).find((i) => i.key === key);

describe("S1: Variant Human in the builder", () => {
  it("the +1s picked while building are on the sheet, with full hit points", () => {
    const c = make({ [VH]: { abilities: ["str", "con"] } });
    const s = derive(c, reg);
    expect([s.abilities.str.score.total, s.abilities.con.score.total, s.hpMax.total, c.hp.current]).toEqual([16, 16, 13, 13]);
    expect(item(c, `${VH}|abilities`)?.done).toBe(true);
  });
  it("a feat to pick, applied like any other; none on purpose; not asked of sheets brought in", () => {
    const log = new CharacterLog(make(), reg, new HybridClock("test", () => (t += 1000)), "player");
    expect(item(log.character, `${VH}|feat`)).toMatchObject({ need: 1, done: false });
    log.record("setChoice", { source: VH, choice: "feat", values: ["feat:alert"] });
    const s = derive(log.character, reg);
    expect(s.initiative.total).toBe(2 + 5);
    expect(s.features.filter((f) => f.id === "feat:alert")).toHaveLength(1);
    expect(item(log.character, `${VH}|feat`)?.done).toBe(true);
    // A feat with a pick of its own asks for it, exactly one.
    log.record("setChoice", { source: VH, choice: "feat", values: ["feat:athlete"] });
    expect(buildItems(log.character, reg).find((i) => i.source === "feat:athlete")).toMatchObject({ done: false, strict: true });
    log.record("setChoice", { source: VH, choice: "feat", values: [NO_PICK] });
    expect(item(log.character, `${VH}|feat`)?.done).toBe(true);
    expect(derive(log.character, reg).features.some((f) => f.id.startsWith("feat:"))).toBe(false);
    for (const old of ["agaklis", "elissaios"]) expect(item(loadCharacter(old as "agaklis"), `${VH}|feat`)).toBeUndefined();
  });
  it("the same feat again at a level is told, and counts once", () => {
    const c = make({ [VH]: { feat: ["feat:alert"] } });
    expect(featTaken(c, "feat:alert", undefined, reg)).toBe("You already have it (Variant Human).");
    c.feats.push({ feat: "feat:alert", from: "Fighter 4" } as never);
    const s = derive(c, reg);
    expect(s.initiative.total).toBe(2 + 5);
    expect(s.warnings.some((w) => /Alert is taken twice/.test(w))).toBe(true);
    const ch = reg.get(VH, "race").choices!.find((x) => x.id === "feat")!;
    expect(alreadyOwned(c, reg, VH, ch).get("feat:alert")).toBe("You already have it (Fighter 4).");
    expect(alreadyOwned(make({ [VH]: { feat: ["feat:alert"] } }), reg, VH, ch).size).toBe(0);
  });
  it("Tough from the race: hit points at 1st level", () => {
    const log = new CharacterLog(make(), reg, new HybridClock("test", () => (t += 1000)), "player");
    log.record("setChoice", { source: VH, choice: "feat", values: ["feat:tough"] });
    expect([log.character.hp.current, derive(log.character, reg).hpMax.total]).toEqual([14, 14]);
  });
  it("every race with increases to place has them in the builder", () => {
    expect(racePicks(reg, "race:half-elf").picks).toMatchObject([{ count: 2, amount: 1, from: ["str", "dex", "con", "int", "wis"] }]);
    expect(racePicks(reg, "race:dhampir").picks.map((p) => p.count)).toEqual([2, 1]);
    expect(racePicks(reg, "race:gem-dragonborn").ways?.options.map((o) => o.picks.map((p) => [p.count, p.amount]))).toEqual([[[1, 2], [1, 1]], [[3, 1]]]);
    expect(racePicks(reg, "race:human")).toEqual({ picks: [] });
    const c = make({ "race:gem-dragonborn": { asi: ["feature:ftd-dragonborn-asi-split"] }, "feature:ftd-dragonborn-asi-split": { plus2: ["str"], plus1: ["con"] } }, "race:gem-dragonborn");
    expect(derive(c, reg).abilities.str.score.total).toBe(17);
  });
});

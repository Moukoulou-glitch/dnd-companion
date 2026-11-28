import { describe, expect, it } from "vitest";
import { BG_SKILLS, NO_PICK, buildItems, choiceOptions, collectSources, derive, featureGroups, newCharacter } from "../src/index.js";
import { tableRegistry } from "./helpers.js";

const reg = tableRegistry();
const make = (background: string) =>
  newCharacter({ id: "t", name: "T", race: "race:human", class: "class:fighter", background, abilities: { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 } }, reg);
const bgItem = (c: ReturnType<typeof make>, choice: string) => buildItems(c, reg).find((i) => i.key === `${c.background}|${choice}`)!;

describe("25p: a background's skills are a choice", () => {
  it("an old save with no pick keeps the book's skills, and nothing is left to choose for them", () => {
    const c = make("background:folk-hero");
    const sheet = derive(c, reg);
    expect(sheet.skills.animalHandling.proficiency).toBe(1);
    expect(sheet.skills.survival.proficiency).toBe(1);
    const item = bgItem(c, BG_SKILLS);
    expect(item.done).toBe(true);
    expect(item.picked).toEqual(["animalHandling", "survival"]);
    expect(item.label).toContain("Animal Handling, Survival");
  });

  it("another skill can stand in for one of the book's", () => {
    const c = make("background:outlander");
    c.choices["background:outlander"] = { [BG_SKILLS]: ["animalHandling", "survival"] };
    const sheet = derive(c, reg);
    expect(sheet.skills.athletics.proficiency).toBe(0);
    expect(sheet.skills.animalHandling.proficiency).toBe(1);
  });

  it("\"No skill\" and \"No language\" leave nothing to choose and no warning", () => {
    const c = make("background:outlander");
    c.choices["background:outlander"] = { [BG_SKILLS]: ["survival", NO_PICK], languages: [NO_PICK], instrument: [NO_PICK] };
    const sheet = derive(c, reg);
    expect(sheet.skills.athletics.proficiency).toBe(0);
    expect(sheet.skills.survival.proficiency).toBe(1);
    expect(sheet.proficiencies.languages).not.toContain(NO_PICK);
    expect(sheet.proficiencies.tools).not.toContain(NO_PICK);
    expect(sheet.warnings.filter((w) => /Outlander/.test(w))).toEqual([]);
    for (const ch of [BG_SKILLS, "languages", "instrument"]) expect(bgItem(c, ch).done).toBe(true);
    expect(bgItem(c, BG_SKILLS).over).toBeUndefined();
  });

  it("an empty pick is still a choice to make", () => {
    const c = make("background:outlander");
    c.choices["background:outlander"] = { [BG_SKILLS]: [] };
    expect(bgItem(c, BG_SKILLS).done).toBe(false);
    expect(bgItem(c, "languages").done).toBe(false);
  });

  it("the picker marks the book's skills and offers \"No skill\" last; a custom background's choices offer it too", () => {
    const item = bgItem(make("background:folk-hero"), BG_SKILLS);
    const opts = choiceOptions(item.choice!, reg);
    expect(opts.find((o) => o.value === "survival")?.detail).toMatch(/own skill/);
    expect(opts.at(-1)).toMatchObject({ value: NO_PICK, label: "No skill" });
    const lang = bgItem(make("background:custom"), "skills");
    expect(choiceOptions(lang.choice!, reg).at(-1)?.label).toBe("No skill");
  });

  it("other sources' choices don't offer it", () => {
    const c = make("background:folk-hero");
    const fighter = buildItems(c, reg).find((i) => i.key === "class:fighter|skills")!;
    expect(choiceOptions(fighter.choice!, reg).some((o) => o.value === NO_PICK)).toBe(false);
  });
});

describe("26a: background extras", () => {
  it("ticked, they apply and sit with the background's features", () => {
    const c = make("background:custom");
    c.inventory = [{ id: "w", item: "item:longsword", quantity: 1, equipped: true, attuned: false }];
    c.extraFeatures = ["feature:bgx-haunted-memories", "feature:bgx-unwavering-resolve", "feature:bgx-confessor"];
    const sheet = derive(c, reg);
    const labels = (xs: { label: string }[]) => xs.map((x) => x.label);
    expect(labels(sheet.attacks[0]!.attack.suggestions)).toContain("Haunted Memories");
    expect(labels(sheet.saves.wis.suggestions)).toContain("Unwavering Resolve");
    for (const id of c.extraFeatures) expect(featureGroups(c, reg, collectSources(c, reg)).get(id)?.key).toBe("background");
  });
});

describe("26b: \"No language\" on every language choice", () => {
  it("a race's language: offered, done when picked, no warning", () => {
    const c = newCharacter({ id: "v", name: "V", race: "race:variant-human", class: "class:fighter", abilities: { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 } }, reg);
    const item = () => buildItems(c, reg).find((i) => i.key === "race:variant-human|language")!;
    expect(item().done).toBe(false);
    expect(choiceOptions(item().choice!, reg).at(-1)).toMatchObject({ value: NO_PICK, label: "No language" });
    c.choices["race:variant-human"] = { ...c.choices["race:variant-human"], language: [NO_PICK] };
    expect(item().done).toBe(true);
    const sheet = derive(c, reg);
    expect(sheet.proficiencies.languages).toEqual(["Common"]);
    expect(sheet.warnings.filter((w) => /language/i.test(w))).toEqual([]);
  });
});

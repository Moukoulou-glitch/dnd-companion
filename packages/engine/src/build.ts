import { activeFeatures } from "./sources.js";
import { expandedSpellLists, onClassList } from "./expanded.js";
import { withCustom } from "./custom.js";
import { ABILITIES, ABILITY_NAMES, Character, SKILL_NAMES, SKILLS, type Ability, type ChoiceDef, type Grant, type ClassDef, type ItemDef, type Skill } from "@dnd/schema";
import type { ContentRegistry } from "./registry.js";
import { collectSources, type Source } from "./sources.js";
import { derive, featureOrigins, schoolFreePicks } from "./derive.js";
import { NO_PICK, backgroundForBuild } from "./backgroundChoices.js";

/**
 * Building and levelling a character: what's still to choose, what each
 * choice can be, what a level brings, and a fresh level 1 character.
 * Everything here only reads; the choices are recorded as operations.
 */

export const LANGUAGES = [
  // In alphabetical order, as they are offered.
  "Abyssal",
  "Aquan",
  "Auran",
  "Celestial",
  "Common",
  "Deep Speech",
  "Draconic",
  "Druidic",
  "Dwarvish",
  "Elvish",
  "Giant",
  "Gnomish",
  "Goblin",
  "Halfling",
  "Ignan",
  "Infernal",
  "Language of Silence",
  "Orc",
  "Primordial",
  "Sylvan",
  "Terran",
  "Thieves' Cant",
  "Undercommon",
];

export const TOOLS = [
  "Alchemist's supplies",
  "Brewer's supplies",
  "Calligrapher's supplies",
  "Carpenter's tools",
  "Cartographer's tools",
  "Cobbler's tools",
  "Cook's utensils",
  "Glassblower's tools",
  "Jeweler's tools",
  "Leatherworker's tools",
  "Mason's tools",
  "Painter's supplies",
  "Potter's tools",
  "Smith's tools",
  "Tinker's tools",
  "Weaver's tools",
  "Woodcarver's tools",
  "Disguise kit",
  "Forgery kit",
  "Herbalism kit",
  "Navigator's tools",
  "Poisoner's kit",
  "Thieves' tools",
  "Dice set",
  "Playing card set",
  "Bagpipes",
  "Drum",
  "Dulcimer",
  "Flute",
  "Lute",
  "Lyre",
  "Horn",
  "Pan flute",
  "Shawm",
  "Viol",
];

/** The standard array and point-buy costs (PHB p. 13). */
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
export const POINT_BUY_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
export const POINT_BUY_BUDGET = 27;

/** Highest spell level a single class can cast at this class level. */
export function maxSpellLevel(def: ClassDef, level: number): number {
  const p = def.spellcasting?.progression;
  if (!p || p === "none" || level < (def.spellcastingFromLevel ?? 1)) return 0;
  if (p === "full") return Math.min(9, Math.ceil(level / 2));
  if (p === "pact") return Math.min(5, Math.ceil(level / 2));
  if (p === "half") return Math.min(5, Math.ceil(level / 4));
  return Math.min(4, Math.ceil((level - 2) / 4));
}

export interface ChoiceOption {
  value: string;
  label: string;
  /** A short line under the option (a feature's summary, a spell's level). */
  detail?: string;
}

/** One thing to choose while building or levelling: a choice, a subclass, an ASI, or spells to learn. */
export interface BuildItem {
  key: string;
  kind: "choice" | "subclass" | "asi" | "spells";
  /** Where it comes from: "Half-Elf", "Rogue", "Expertise", "Fighter 4". */
  sourceName: string;
  label: string;
  done: boolean;
  /** How many to pick and how many are picked. */
  need: number;
  picked: string[];
  /**
   * Tables bend the rules, so skills, expertise, languages, tools and spells
   * can be picked past the limit (with a warning). What feats give stays
   * strict: `strict` items can't go over.
   */
  strict?: boolean;
  /** More picked than the rules give. */
  over?: boolean;
  // For "choice":
  source?: string;
  choice?: ChoiceDef;
  // For "subclass", "asi" and "spells":
  class?: string;
  level?: number;
  // For "spells": which list and whether cantrips, known spells or a spellbook.
  list?: string;
  spellKind?: "cantrips" | "known" | "spellbook";
  maxLevel?: number;
  /** Spell choices limited to the slots the character has (Eldritch Knight): the highest slot level. */
  slotMax?: number;
  /** Spell choices with a school limit: how many may come from any school now. */
  freeSchool?: number;
}

const defChoices = (c: Character, reg: ContentRegistry, id: string): ChoiceDef[] => {
  const kind = id.split(":")[0];
  if (kind === "class") {
    const def = reg.find(id, "class");
    const first = c.classes[0]?.class === id;
    return (first ? def?.choices : def?.multiclassChoices) ?? [];
  }
  if (kind === "race") return reg.find(id, "race")?.choices ?? [];
  if (kind === "background") {
    const bg = reg.find(id, "background");
    return bg ? (backgroundForBuild(bg).choices ?? []) : [];
  }
  if (kind === "feat") return reg.find(id, "feat")?.choices ?? [];
  if (kind === "feature") return reg.find(id, "feature")?.choices ?? [];
  return [];
};

/** How many a choice asks for, for "countBy" choices read from the class table (invocations known). */
function countOf(c: Character, reg: ContentRegistry, ch: ChoiceDef): number {
  if (!ch.countBy) return ch.count;
  for (const cl of c.classes) {
    const table = reg.find(cl.class, "class")?.progression?.[ch.countBy];
    if (table) return table[cl.level - 1] ?? ch.count;
  }
  return ch.count;
}

/**
 * Everything to choose for this character as it stands: race, class,
 * background, feature and feat choices; subclasses due; ASIs due; spells to
 * learn. Each item says whether it's done, so the builder can show both.
 */
export function buildItems(c: Character, reg: ContentRegistry): BuildItem[] {
  // Your own spells and items too (a homebrew spell picked for Fey Touched).
  reg = withCustom(reg, c);
  const out: BuildItem[] = [];
  const seen = new Set<string>();
  // Feats and the features they bring (Magic Initiate's class pick) keep their numbers.
  const fromFeats = new Set<string>();
  const allSources = collectSources(c, reg);
  for (const f of [...c.feats, ...c.extras.filter((x) => x.kind === "feat").map((x) => ({ feat: x.value })), ...[...pickedFeats(c, reg, allSources).keys()].map((feat) => ({ feat }))]) {
    fromFeats.add(f.feat);
    const def = reg.find(f.feat, "feat");
    for (const id of def?.features ?? []) fromFeats.add(id);
    for (const ch of def?.choices ?? []) if (ch.kind === "feature") for (const v of c.choices[f.feat]?.[ch.id] ?? []) fromFeats.add(v);
  }
  const OVER_OK = new Set(["skill", "language", "tool", "spell"]);
  let sheet: ReturnType<typeof derive> | undefined;
  // Which class (and level) a feature's choice belongs to, so two "Fighting Style" picks can be told apart.
  const origins = featureOrigins(c, reg, allSources);
  for (const s of allSources) {
    if (s.common || seen.has(s.id) || !/^(race|class|background|feature|feat):/.test(s.id)) continue;
    seen.add(s.id);
    for (let ch of defChoices(c, reg, s.id)) {
      if (ch.newOnly && !c.builtInApp) continue;
      // Every language choice (race, class, feat, background) can be left empty on purpose: "No language".
      if (ch.kind === "language" && !ch.none) ch = { ...ch, none: true };
      let need = countOf(c, reg, ch);
      // A custom background: two tools or languages in any mix, and a feature written by hand counts as chosen.
      if (s.id === "background:custom") {
        const cb = c.customBackground ?? { languages: 1 };
        if (ch.id === "languages") need = cb.languages;
        if (ch.id === "tools") need = 2 - cb.languages;
        if (ch.id === "feature" && c.customBackground?.featureName) continue;
        if (!need) continue;
      }
      // A background's own skills count as picked until the player picks others.
      const picked0 = c.choices[s.id]?.[ch.id] ?? ch.defaults ?? [];
      // Fey Touched: your own spell put on its list counts as its pick.
      const picked = !picked0.length && ch.kind === "spell" ? spellPicks(c, reg, s.id, ch, ch.list ?? s.grant.spellcasting?.id) : picked0;
      // "No skill" / "No language" leaves the rest empty on purpose: nothing left to choose.
      const real = picked.filter((v) => v !== NO_PICK).length;
      const strict = !ch.open && (fromFeats.has(s.id) || !OVER_OK.has(ch.kind));
      // Spell lists named by another pick (Ritual Caster's class), and a level cap of half the character's level.
      if (ch.spells?.classesFrom || ch.spells?.upToHalfLevel) {
        const from = ch.spells.classesFrom ? c.choices[s.id]?.[ch.spells.classesFrom] : undefined;
        const lvl = c.classes.reduce((t, x) => t + x.level, 0);
        ch = { ...ch, spells: { ...ch.spells, ...(from?.length ? { classes: from } : {}), ...(ch.spells.upToHalfLevel ? { maxLevel: Math.ceil(lvl / 2) } : {}) } };
      }
      const item: BuildItem = { key: `${s.id}|${ch.id}`, kind: "choice", sourceName: s.id.startsWith("feature:") && origins.get(s.id) ? `${s.label} (${origins.get(s.id)})` : s.label, label: ch.label, done: picked.length >= need || (!!ch.none && picked.includes(NO_PICK)), need, picked, source: s.id, choice: ch, ...(strict ? { strict } : {}), ...(real > need && !ch.open ? { over: true } : {}) };
      if (ch.spells?.upToSlots || ch.orSpells?.upToSlots) {
        const slots = (sheet ??= derive(c, reg)).spellSlots.filter((x) => x.total > 0).map((x) => x.level);
        item.slotMax = slots.length ? Math.max(...slots) : 1;
      }
      if (ch.spells?.schoolLimit) item.freeSchool = schoolFreePicks(c, reg, ch.spells.schoolLimit.freeBy);
      out.push(item);
    }
  }

  c.classes.forEach((cl) => {
    const def = reg.find(cl.class, "class");
    if (!def) return;
    if (cl.level >= def.subclassLevel && reg.list("subclass").some((x) => x.class === def.id)) {
      out.push({
        key: `${def.id}|subclass`,
        kind: "subclass",
        sourceName: `${def.name} ${def.subclassLevel}`,
        label: def.subclassTitle ?? "Subclass",
        done: !!cl.subclass,
        need: 1,
        picked: cl.subclass ? [cl.subclass] : [],
        class: def.id,
        level: def.subclassLevel,
      });
    }
    if (c.asiBaseline) {
      const settled = c.asiBaseline[def.id] ?? 0;
      for (const lvl of def.asiLevels ?? []) {
        if (lvl > cl.level || lvl <= settled) continue;
        const rec = c.asi.find((a) => a.class === def.id && a.level === lvl);
        const asiOver = Object.keys(rec?.abilities ?? {}).some((a) => (sheet ??= derive(c, reg)).abilities[a as Ability]?.asiOver);
        out.push({
          ...(asiOver ? { over: true, strict: true } : {}),
          key: `${def.id}|asi|${lvl}`,
          kind: "asi",
          sourceName: `${def.name} ${lvl}`,
          label: "Ability Score Improvement or a feat",
          done: !!rec,
          need: 1,
          picked: rec ? [rec.feat ?? Object.entries(rec.abilities ?? {}).map(([a, n]) => `${a}+${n}`).join(", ")] : [],
          class: def.id,
          level: lvl,
        });
      }
    }
    const sc = def.spellcasting;
    if (!sc || cl.level < (def.spellcastingFromLevel ?? 1)) return;
    // Spells prepared without being in the spellbook aren't in it.
    const mine = c.spells.filter((x) => x.list === sc.id && !x.notInBook);
    const levelOf = (id: string) => reg.find(id, "spell")?.level ?? 1;
    const cantrips = mine.filter((x) => levelOf(x.spell) === 0).map((x) => x.spell);
    const leveled = mine.filter((x) => levelOf(x.spell) > 0).map((x) => x.spell);
    const maxLevel = maxSpellLevel(def, cl.level);
    const cantripCount = def.progression?.cantrips?.[cl.level - 1] ?? 0;
    if (cantripCount > 0) {
      out.push({ key: `${def.id}|cantrips`, kind: "spells", sourceName: def.name, label: "Cantrips known", done: cantrips.length >= cantripCount, need: cantripCount, picked: cantrips, class: def.id, list: sc.id, spellKind: "cantrips", maxLevel: 0, ...(cantrips.length > cantripCount ? { over: true } : {}) });
    }
    // Magical Secrets: those picks are among the spells known, so fewer are asked for here.
    const secrets = [...new Set(allSources.map((x) => x.id))].reduce((n, id) => n + (/^feature:/.test(id) ? defChoices(c, reg, id).filter((ch) => ch.inKnown === sc.id).reduce((t, ch) => t + ch.count, 0) : 0), 0);
    const known = Math.max(0, (def.progression?.spellsKnown?.[cl.level - 1] ?? 0) - secrets);
    if (known > 0) {
      out.push({ key: `${def.id}|known`, kind: "spells", sourceName: def.name, label: "Spells known", done: leveled.length >= known, need: known, picked: leveled, class: def.id, list: sc.id, spellKind: "known", maxLevel, ...(leveled.length > known ? { over: true } : {}) });
    } else if (def.id === "class:wizard") {
      const book = 6 + 2 * (cl.level - 1);
      out.push({ key: `${def.id}|spellbook`, kind: "spells", sourceName: def.name, label: "Spellbook", done: leveled.length >= book, need: book, picked: leveled, class: def.id, list: sc.id, spellKind: "spellbook", maxLevel });
    }
  });
  return out;
}

/**
 * A feature's spell picks (Fey Touched's 1st-level spell): the ones chosen, or, while none is, your own (homebrew)
 * spells you put on its spell list at the level it asks for (up to its count): those count as the pick.
 */
export function spellPicks(c: Character, reg: ContentRegistry, sourceId: string, ch: { id: string; kind: string; count: number; spells?: { level?: number; minLevel?: number; maxLevel?: number } }, list?: string): string[] {
  const chosen = c.choices[sourceId]?.[ch.id] ?? [];
  if (chosen.length || !list || ch.kind !== "spell") return chosen;
  const min = ch.spells?.level ?? ch.spells?.minLevel ?? 0;
  const max = ch.spells?.level ?? ch.spells?.maxLevel ?? 9;
  return c.spells
    .filter((i) => i.list === list && i.spell.startsWith("spell:custom-"))
    .map((i) => i.spell)
    .filter((id, n, all) => all.indexOf(id) === n)
    .filter((id) => {
      const d = reg.find(id, "spell");
      return !!d && d.level >= min && d.level <= max;
    })
    .slice(0, ch.count);
}

/** What a choice can be: skills, abilities, languages, tools, options, features or spells. */
export function choiceOptions(ch: ChoiceDef, reg: ContentRegistry, slotMax?: number): ChoiceOption[] {
  const opts = optionsOf(ch, reg, slotMax);
  if (!ch.none) return opts;
  // The book's own picks say so; "No skill" / "No language" comes last.
  const marked = ch.defaults ? opts.map((o) => (ch.defaults!.includes(o.value) ? { ...o, detail: "The background's own skill." } : o)) : opts;
  const what = ch.kind === "skill" || ch.kind === "language" || ch.kind === "tool" || ch.kind === "feat" ? ch.kind : "pick";
  return [...marked, { value: NO_PICK, label: `No ${what}`, detail: `Leave it out: nothing more to choose here.` }];
}

function optionsOf(ch: ChoiceDef, reg: ContentRegistry, slotMax?: number): ChoiceOption[] {
  const from = ch.from && ch.from.length ? ch.from : undefined;
  switch (ch.kind) {
    case "skill":
      return (from ?? SKILLS).map((s) => ({ value: s, label: SKILL_NAMES[s as Skill] ?? s }));
    case "ability":
      return (from ?? [...ABILITIES]).map((a) => ({ value: a, label: ABILITY_NAMES[a as Ability] ?? a }));
    case "language":
      return [...(from ?? LANGUAGES)].sort((x, y) => x.localeCompare(y)).map((l) => ({ value: l, label: l }));
    case "tool":
      return (from ?? TOOLS).map((t) => ({ value: t, label: t }));
    case "option":
      return (from ?? []).map((o) => ({ value: o, label: o.replace(/^./, (x) => x.toUpperCase()) }));
    case "feature":
      if (!from && ch.featuresOf === "background") {
        // Every background's feature, named with the background it comes from.
        return reg
          .list("background")
          .filter((b) => b.id !== "background:custom")
          .flatMap((b) =>
            b.features.map((id) => {
              const f = reg.find(id, "feature");
              return { value: id, label: f?.name ?? id, detail: `${b.name}${f?.summary ? ` · ${f.summary}` : ""}` };
            }),
          )
          .filter((o, i, all) => all.findIndex((x) => x.value === o.value) === i)
          .sort((a, b) => a.label.localeCompare(b.label));
      }
      return (from ?? []).map((id) => {
        const f = reg.find(id, "feature");
        return { value: id, label: f?.name ?? id, ...(f?.summary ? { detail: f.summary } : {}) };
      });
    case "spell": {
      if (from) {
        // A fixed list (Divine affinity), and what it may be swapped for later.
        const fixed = from.map((id) => {
          const d = reg.find(id, "spell");
          return { value: id, label: d?.name ?? id, ...(d ? { detail: `${d.level === 0 ? "Cantrip" : `Level ${d.level}`}, ${d.school.toLowerCase()}` } : {}) };
        });
        const or = ch.orSpells;
        if (!or) return fixed;
        const max = or.upToSlots && slotMax !== undefined ? slotMax : 9;
        const more = spellOptions(reg, or.classes, or.minLevel ?? 1, max)
          .filter((o) => !from.includes(o.value))
          .map((o) => ({ ...o, detail: `${o.detail} · ${or.note}` }));
        return [...fixed, ...more];
      }
      const lvl = ch.spells?.level;
      const max = Math.min(ch.spells?.maxLevel ?? 9, ch.spells?.upToSlots && slotMax !== undefined ? slotMax : 9);
      const opts0 = spellOptions(reg, ch.spells?.classes, lvl ?? ch.spells?.minLevel ?? 0, lvl ?? max, ch.spells?.schools, ch.spells?.ritual);
      // Your own (homebrew) spells of the right level: offered too, with what of the rules they don't meet (warn, never block).
      const own = reg
        .list("spell")
        .filter((d) => d.id.startsWith("spell:custom-") && d.level >= (lvl ?? ch.spells?.minLevel ?? 0) && d.level <= (lvl ?? max) && !opts0.some((o) => o.value === d.id))
        .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
        .map((d) => {
          const off = [
            ...(ch.spells?.schools && !ch.spells.schools.includes(d.school.toLowerCase()) ? [`not ${ch.spells.schools.join(" or ")}`] : []),
            ...(ch.spells?.classes ? [`not on the ${ch.spells.classes.map((x) => x.replace(/^class:/, "")).join(" or ")} list`] : []),
            ...(ch.spells?.ritual && !d.ritual ? ["not a ritual"] : []),
          ];
          return { value: d.id, label: d.name, detail: `${d.level === 0 ? "Cantrip" : `Level ${d.level}`}, ${d.school.toLowerCase()} · your own spell${off.length ? ` (${off.join(", ")}: your DM's call)` : ""}` };
        });
      const opts = [...opts0, ...own];
      // 1 action, bonus action or reaction, and no concentration (Thinking Stone).
      if (!ch.spells?.quick) return opts;
      return opts.filter((o) => {
        const d = reg.find(o.value, "spell");
        return !!d && !d.concentration && /^1 (action|bonus action|reaction)\b/i.test(d.castingTime);
      });
    }
    case "feat":
      return reg
        .list("feat")
        .filter((f) => !from || from.includes(f.id))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((f) => ({ value: f.id, label: f.name, ...(f.summary || f.prerequisite ? { detail: `${f.prerequisite && !/^prerequisite/i.test(f.summary ?? "") ? `Prerequisite: ${f.prerequisite.text}. ` : ""}${f.summary ?? ""}`.trim() } : {}) }));
  }
}

/** Spells from these class lists, between two levels, by level then name. */
export function spellOptions(reg: ContentRegistry, classes: string[] | undefined, minLevel: number, maxLevel: number, schools?: string[], ritual?: boolean, expanded: Map<string, Set<string>> = new Map()): ChoiceOption[] {
  return reg
    .list("spell")
    .filter(
      (s) =>
        s.level >= minLevel &&
        s.level <= maxLevel &&
        (!classes || onClassList(s, classes, expanded)) &&
        (!schools || schools.includes(s.school.toLowerCase())) &&
        (!ritual || s.ritual),
    )
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
    .map((s) => ({ value: s.id, label: s.name, detail: `${s.level === 0 ? "Cantrip" : `Level ${s.level}`}, ${s.school.toLowerCase()}` }));
}

/**
 * The classes whose spells make up a class's list for this character, and the
 * list's name: a Divine Soul sorcerer's list is sorcerer and cleric spells.
 */
export function spellListOf(c: Character | undefined, reg: ContentRegistry, classId: string): { classes: string[]; name: string; extra: string[] } {
  const own = classId.replace(/^class:/, "");
  const name = `${reg.find(classId, "class")?.name ?? own} spell list`;
  if (!c) return { classes: [own], name, extra: [] };
  // Tasha's expanded list for this class, when its feature is on.
  const extra = [...(expandedSpellLists(c, reg).get(own) ?? [])];
  for (const s of collectSources(c, reg)) {
    const add = s.grant.spellListAdds;
    if (add && add.list === own) return { classes: [own, ...add.classes.filter((x) => x !== own)], name: add.name, extra };
  }
  return { classes: [own], name, extra };
}

/** The spells a class can learn now: its list, up to the highest level it can cast. With several classes' spells, each says whose it is. */
export function classSpellOptions(reg: ContentRegistry, classId: string, kind: "cantrips" | "known" | "spellbook", maxLevel: number, c?: Character): ChoiceOption[] {
  const { classes } = spellListOf(c, reg, classId);
  const expanded = expandedSpellLists(c, reg);
  const opts = kind === "cantrips" ? spellOptions(reg, classes, 0, 0, undefined, undefined, expanded) : spellOptions(reg, classes, 1, Math.max(1, maxLevel), undefined, undefined, expanded);
  if (classes.length < 2) return opts;
  const cap = (x: string) => x.replace(/^./, (ch) => ch.toUpperCase());
  return opts.map((o) => {
    const on = reg.find(o.value, "spell")?.classes.filter((x) => classes.includes(x)) ?? [];
    return { ...o, detail: `${o.detail} · ${on.map(cap).join(", ")}` };
  });
}

/** What gaining a level in this class brings: features, subclass and ASI due, the hit die. */
export interface LevelGains {
  class: string;
  className: string;
  newLevel: number;
  hitDie: number;
  multiclass: boolean;
  features: { id: string; name: string; summary?: string }[];
  subclassDue: boolean;
  asiDue: boolean;
  /** Ability minimums not met, for multiclassing (a warning, never a block). */
  prerequisites: string[];
}

export function levelGains(c: Character, reg: ContentRegistry, classId: string): LevelGains | undefined {
  const def = reg.find(classId, "class");
  if (!def) return undefined;
  const cl = c.classes.find((x) => x.class === classId);
  const newLevel = (cl?.level ?? 0) + 1;
  const sub = cl?.subclass ? reg.find(cl.subclass, "subclass") : undefined;
  // What the new level brings, with Tasha's choices applied (Roving instead of a third favored terrain).
  const pool = [...def.features, ...(sub?.features ?? [])];
  const refs = [...activeFeatures(def.features, newLevel, c.optionalOff, pool, c.optionalBoth), ...(sub ? activeFeatures(sub.features, newLevel, c.optionalOff, pool, c.optionalBoth) : [])].filter((f) => f.level === newLevel);
  const features = refs.map((r) => {
    const f = reg.find(r.feature, "feature");
    return { id: r.feature, name: f?.name ?? r.feature, ...(f?.summary ? { summary: f.summary } : {}) };
  });
  return {
    class: classId,
    className: def.name,
    newLevel,
    hitDie: def.hitDie,
    multiclass: !cl,
    features,
    subclassDue: newLevel === def.subclassLevel,
    asiDue: (def.asiLevels ?? []).includes(newLevel),
    prerequisites: cl ? [] : multiclassIssues(c, reg, classId),
  };
}

/** Multiclassing needs the minimum scores of the new class and of every class you already have (PHB p. 163). */
export function multiclassIssues(c: Character, reg: ContentRegistry, classId: string, scores?: Record<Ability, number>): string[] {
  const out: string[] = [];
  let sheet: ReturnType<typeof derive> | undefined;
  const check = (id: string) => {
    const def = reg.find(id, "class");
    const p = def?.multiclassPrereq;
    if (!def || !p) return;
    const entries = Object.entries(p.abilities) as [Ability, number][];
    // Your scores as they stand: race, Ability Score Improvements, items and changes by hand all count.
    const ok = (a: Ability, n: number) => (scores?.[a] ?? (sheet ??= derive(c, reg)).abilities[a].score.total) >= n;
    const met = p.any ? entries.some(([a, n]) => ok(a, n)) : entries.every(([a, n]) => ok(a, n));
    if (!met) out.push(`${def.name} needs ${entries.map(([a, n]) => `${ABILITY_NAMES[a]} ${n}`).join(p.any ? " or " : " and ")}.`);
  };
  check(classId);
  for (const cl of c.classes) check(cl.class);
  return [...new Set(out)];
}

/** One set of increases a race lets the player place: "+1 to two abilities". */
export interface RacePick {
  source: string;
  choice: string;
  count: number;
  amount: number;
  from?: string[];
}
/** The race's increases to place, and ways to choose between (Fizban's dragonborn: +2 and +1, or three +1). */
export function racePicks(reg: ContentRegistry, raceId: string): { picks: RacePick[]; ways?: { source: string; choice: string; options: { id: string; name: string; picks: RacePick[] }[] } } {
  const of = (d: { id: string; grant?: Grant | undefined; choices?: ChoiceDef[] | undefined } | undefined): RacePick[] => {
    const list = d?.grant?.abilityChoice;
    return (!d || !list ? [] : Array.isArray(list) ? list : [list]).flatMap((a) => {
      const ch = d!.choices?.find((x) => x.id === a.choice && x.kind === "ability");
      return ch ? [{ source: d!.id, choice: ch.id, count: ch.count, amount: a.amount, ...(ch.from?.length ? { from: ch.from } : {}) }] : [];
    });
  };
  const race = reg.find(raceId, "race");
  const picks = [...of(race), ...(race?.features ?? []).flatMap((id) => of(reg.find(id, "feature")))];
  for (const ch of race?.choices ?? []) {
    if (ch.kind !== "feature") continue;
    const options = (ch.from ?? []).flatMap((id) => {
      const f = reg.find(id, "feature");
      const p = of(f);
      return f && p.length ? [{ id, name: f.name, picks: p }] : [];
    });
    if (options.length) return { picks, ways: { source: race!.id, choice: ch.id, options } };
  }
  return { picks };
}

/** A new level 1 character, at full hit points (the hit die plus Constitution, and any race bonus). */
/** Items for "any martial weapon" and the like: tagged by the SRD, or (for book items) known by their stats. */
export function itemsForTag(reg: ContentRegistry, tag: string): ItemDef[] {
  const byStats = (d: ItemDef): boolean => {
    const w = d.weapon;
    if (!w || d.magic) return false;
    const m = /^(simple|martial)(?:-(melee|ranged))?-weapons$/.exec(tag);
    if (m) return w.category === m[1] && (!m[2] || w.kind === m[2]);
    if (tag === "melee-weapons" || tag === "ranged-weapons") return w.kind === tag.split("-")[0];
    return false;
  };
  return reg
    .list("item")
    .filter((d) => d.tags?.includes(tag) || byStats(d))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Packs (Explorer's Pack) become what they hold, so rations and torches can be used one by one. */
export function unpack(reg: ContentRegistry, items: { item: string; quantity: number }[]): { item: string; quantity: number }[] {
  const out = new Map<string, number>();
  const add = (id: string, q: number) => out.set(id, (out.get(id) ?? 0) + q);
  for (const x of items) {
    const d = reg.find(x.item, "item");
    if (d?.contents?.length) for (const y of d.contents) add(y.item, y.quantity * x.quantity);
    else add(x.item, x.quantity);
  }
  return [...out].map(([item, quantity]) => ({ item, quantity }));
}

export function newCharacter(
  input: {
  id: string;
  name: string;
  race: string;
  class: string;
  abilities: Record<Ability, number>;
  /** The race's increases put on other abilities (Customizing Your Origin). */
  raceMoves?: Partial<Record<Ability, Ability>>;
  /** Picks already made in the builder (Variant Human's +1s), by source and choice. */
  choices?: Record<string, Record<string, string[]>>;
  background?: string;
  alignment?: string;
  player?: string;
  /** Starting equipment picked in the builder (packs are unpacked). */
  equipment?: { item: string; quantity: number }[];
  /** Things with no item in the content ("a letter from a dead colleague"), kept by name. */
  gear?: string[];
  gold?: number;
  },
  reg: ContentRegistry,
): Character {
  const c = Character.parse({
    id: input.id,
    schemaVersion: 1,
    ruleset: "5e-2014",
    name: input.name,
    ...(input.player ? { player: input.player } : {}),
    ...(input.alignment ? { alignment: input.alignment } : {}),
    abilities: input.abilities,
    race: input.race,
    ...(input.raceMoves && Object.entries(input.raceMoves).some(([a, b]) => a !== b) ? { raceMoves: Object.fromEntries(Object.entries(input.raceMoves).filter(([a, b]) => a !== b)) } : {}),
    ...(input.background ? { background: input.background } : {}),
    classes: [{ class: input.class, level: 1 }],
    ...(input.choices ? { choices: input.choices } : {}),
    hp: { current: 1, temp: 0 },
    asiBaseline: {},
    builtInApp: true,
  });
  // Starting equipment: armor and a shield are put on; everything else is carried.
  let n = 0;
  let armorOn = false;
  let shieldOn = false;
  for (const x of unpack(reg, input.equipment ?? [])) {
    const d = reg.find(x.item, "item");
    if (!d) continue;
    const wear = (d.category === "armor" && !armorOn) || (d.category === "shield" && !shieldOn);
    if (d.category === "armor" && wear) armorOn = true;
    if (d.category === "shield" && wear) shieldOn = true;
    c.inventory.push({ id: `start-${++n}`, item: d.id, quantity: x.quantity, equipped: wear, attuned: false });
  }
  if (input.gear?.length && reg.find("item:other-gear", "item"))
    for (const g of input.gear) c.inventory.push({ id: `start-${++n}`, item: "item:other-gear", quantity: 1, equipped: false, attuned: false, name: g.replace(/^./, (x) => x.toUpperCase()) });
  if (input.gold) c.currency.gp = (c.currency.gp ?? 0) + input.gold;
  c.hp.current = derive(c, reg).hpMax.total;
  return c;
}

/**
 * Options of a choice you already have from somewhere else, with why: a
 * fighting style another class gave you, a skill your background gives, a
 * language your race speaks. Worked out without this choice's own picks, so
 * what you picked here isn't counted against itself. Skills picked for
 * expertise count expertise; picks that turn into expertise when you already
 * have the skill (Athlete, Keen Mind) aren't filtered.
 */
export function alreadyOwned(c: Character, reg: ContentRegistry, source: string, ch: ChoiceDef): Map<string, string> {
  const out = new Map<string, string>();
  if (!["skill", "tool", "language", "feature", "feat"].includes(ch.kind)) return out;
  const without: Character = { ...c, choices: { ...c.choices, [source]: { ...(c.choices[source] ?? {}), [ch.id]: [] } } };
  let sheet: ReturnType<typeof derive>;
  try {
    sheet = derive(without, reg);
  } catch {
    return out;
  }
  const sources = collectSources(without, reg);
  if (ch.kind === "feat") {
    for (const f of reg.list("feat")) {
      const why = featTaken(without, f.id, undefined, reg);
      if (why) out.set(f.id, why);
    }
    return out;
  }
  const kindOf = /^(class|race|background|feat|feature):/.exec(source)?.[1] as "class" | "race" | "background" | "feat" | "feature" | undefined;
  const def = kindOf ? (reg.find(source, kindOf) as { grant?: { proficiencies?: { kind: string; target: unknown }[] }; startingGrant?: { proficiencies?: { kind: string; target: unknown }[] }; multiclassGrant?: { proficiencies?: { kind: string; target: unknown }[] } } | undefined) : undefined;
  const grantKind = [...(def?.grant?.proficiencies ?? []), ...(def?.startingGrant?.proficiencies ?? []), ...(def?.multiclassGrant?.proficiencies ?? [])].find((p) => typeof p.target === "object" && (p.target as { choice?: string }).choice === ch.id)?.kind;
  /** The first source that gives this proficiency, for the reason. */
  const from = (kind: string, value: string) =>
    sources.find((s) => (s.grant.proficiencies ?? []).some((p) => p.kind === kind && (typeof p.target === "string" ? p.target === value : (s.choices[p.target.choice] ?? []).includes(value))))?.label;
  if (ch.kind === "feature") {
    const origins = featureOrigins(without, reg, sources);
    for (const f of sheet.features) out.set(f.id, `You already have it (${origins.get(f.id) ?? f.name}).`);
  } else if (ch.kind === "skill") {
    if (grantKind === "skillOrExpertise") return out;
    const expertise = grantKind === "expertise";
    for (const sk of SKILLS) {
      const prof = sheet.skills[sk].proficiency;
      if (expertise ? prof === 2 : prof >= 1) {
        const by = from(expertise ? "expertise" : "skill", sk);
        out.set(sk, `You already have ${expertise ? "expertise in" : "proficiency in"} ${SKILL_NAMES[sk]}${by ? ` (${by})` : ""}.`);
      }
    }
  } else {
    const have = ch.kind === "tool" ? sheet.proficiencies.tools : sheet.proficiencies.languages;
    for (const v of have) {
      const by = from(ch.kind, v);
      out.set(v, `You already ${ch.kind === "tool" ? "have" : "speak"} ${v}${by ? ` (${by})` : ""}.`);
    }
  }
  return out;
}

/** Feats the rules let you take more than once (each time for something different). */
export const REPEATABLE_FEATS = new Set(["feat:elemental-adept"]);

/** Feats picked in a choice of the race or a feature (Variant Human, Human Above All), and the name of what gives each. */
export function pickedFeats(c: Character, reg: ContentRegistry, sources: Source[] = collectSources(c, reg)): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of sources) {
    if (!/^(race|background|feature|feat):/.test(s.id)) continue;
    for (const ch of defChoices(c, reg, s.id)) if (ch.kind === "feat") for (const v of s.choices[ch.id] ?? []) if (v !== NO_PICK && !out.has(v)) out.set(v, s.label);
  }
  return out;
}

/** Why a feat can't be taken again (you have it already, from where), or undefined. `from`: the pick being changed, not counted. */
export function featTaken(c: Character, featId: string, from?: string, reg?: ContentRegistry): string | undefined {
  if (REPEATABLE_FEATS.has(featId)) return undefined;
  const have = c.feats.find((f) => f.feat === featId && f.from !== from);
  if (have) return `You already have it${have.from ? ` (${have.from})` : ""}.`;
  const by = reg && pickedFeats(c, reg).get(featId);
  return by ? `You already have it (${by}).` : undefined;
}

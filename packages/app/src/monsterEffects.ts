import { durationTimer, riderOf } from "@dnd/engine";
import type { Ability, CreatureDef, EffectDef, SpellDef } from "@dnd/schema";
import type { EffectMods, MonsterEffect } from "./cloud";
import { EFFECT_PRESETS } from "./monsterAsks";

/**
 * R1: any effect or spell the app knows, put on a monster: what it changes on its rolls, AC and damage taken where the
 * app can apply it, its condition, its time, and the rest in words.
 */

const ABILITY = /^(str|dex|con|int|wis|cha)$/;
type Mode = "advantage" | "disadvantage";

const VERBS =
  "act affect appear attack become breathe cast change choose command dash deal descend do drop end enter fail fall finish follow gain give glow go grow have hear hit keep know land leave look lose make move pass perceive pick pursue receive regain regard resist return rise see shed sink spend stand start stay summon take touch track trigger turn understand use vanish wear".split(" ");
const AFTER = "against|near|around|behind|on|of|to|from|with|by|at|within|in|into|for|past|toward|towards";
const said = (v: string) => (v === "have" ? "has" : /(?:s|sh|ch|o)$/.test(v) ? `${v}es` : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ies` : `${v}s`);
const SUBJECT = new RegExp(`(\\b(?:${AFTER}) )?\\b([Yy])ou ((?:also|already|automatically|easily|again) )?(${VERBS.join("|")}|don't)\\b`, "g");

/** Its text speaks to a player ("You glow: attacks against you…"): said of the monster. */
export const aboutIt = (text: string, who = "it"): string => {
  const Who = who[0]!.toUpperCase() + who.slice(1);
  const its = who === "it" ? "its" : `${who}'s`;
  return text
    // "Attacks against you have advantage": you're not the one who has it.
    .replace(SUBJECT, (all, before: string | undefined, y: string, also: string | undefined, verb: string) => (before ? all : `${y === "Y" ? Who : who} ${also ?? ""}${verb === "don't" ? "doesn't" : said(verb)}`))
    .replace(/\b[Yy]ou(?:'re| are)\b/g, (m) => `${m[0] === "Y" ? Who : who}${who === "it" ? "'s" : " is"}`)
    .replace(/\byou were\b/g, `${who} was`)
    .replace(/\bYourself\b|\byourself\b/g, "itself")
    .replace(/\byours\b/g, `${its} own`)
    .replace(/\bYours?\b/g, its[0]!.toUpperCase() + its.slice(1))
    .replace(/\byour\b/g, its)
    .replace(/\bYou\b/g, Who)
    .replace(/\byou\b/g, who);
};

/** A reminder that only says the summary over again adds nothing. */
const repeats = (line: string, before: string): boolean => {
  const has = new Set(before.toLowerCase().match(/[\p{L}\d']+/gu) ?? []);
  const own = line.toLowerCase().match(/[\p{L}\d']+/gu) ?? [];
  return own.length > 0 && own.filter((w) => has.has(w)).length >= own.length * 0.9;
};

const dice = (v: string | number): string | undefined => {
  const s = String(v).replace(/\s+/g, "");
  return /^[+-]?(\d+d\d+|\d+)([+-](\d+d\d+|\d+))*$/.test(s) ? (/^[+-]/.test(s) ? s : `+${s}`) : undefined;
};
/** "13 + mod.dex" for this creature; undefined when it needs something a monster has no number for. */
function amount(v: string | number | undefined, creature?: Pick<CreatureDef, "abilities">): number | undefined {
  if (v === undefined) return undefined;
  let total = 0;
  for (const part of String(v).replace(/\s+/g, "").replace(/-/g, "+-").split("+").filter(Boolean)) {
    const neg = part.startsWith("-");
    const t = neg ? part.slice(1) : part;
    const ab = /^mod\.(str|dex|con|int|wis|cha)$/.exec(t);
    const n = ab ? (creature ? Math.floor(((creature.abilities[ab[1] as Ability] ?? 10) - 10) / 2) : undefined) : /^\d+$/.test(t) ? Number(t) : undefined;
    if (n === undefined) return undefined;
    total += neg ? -n : n;
  }
  return total;
}

export interface OnMonster {
  choice?: string;
  from?: string;
  by?: string;
  concentration?: boolean;
  rounds?: number;
  /** Its AC now and its stat block (Barkskin: at least 16; Mage Armor: its Dexterity). */
  ac?: number;
  creature?: Pick<CreatureDef, "abilities">;
}

/** What a spell that hit (or a save that failed) leaves on a monster for a moment, with who cast it: see `riderOf`. */
export function leftBy(spell: { id: string; name: string; text?: readonly string[] | undefined }, by: string, target: string, from?: string): { effect: MonsterEffect; reaction?: true } | undefined {
  const r = riderOf(spell);
  if (!r) return undefined;
  return {
    effect: { id: spell.id.replace(/^spell:/, "").slice(0, 60), name: spell.name.slice(0, 60), mods: r.mods, by, until: { key: r.until.who === "caster" ? (by.startsWith("m:") ? by : `pc:${by}`) : target, when: r.until.when }, ...(r.next ? { next: r.next } : {}), ...(from ? { from: from.slice(0, 60) } : {}) },
    ...(r.reaction ? { reaction: true as const } : {}),
  };
}
/** Without those that this one use spends. */
export const spent = (effects: readonly MonsterEffect[] | undefined, by: NonNullable<MonsterEffect["next"]>): MonsterEffect[] => (effects ?? []).filter((e) => e.next !== by);
const idOf = (id: string) => id.replace(/^effect:/, "");
/** The app's effect behind one on a monster (its id without "effect:"), when there is one. */
export const effectIds = (id: string): string[] => [`effect:${id}`, id];

export function effectOnMonster(def: EffectDef, on: OnMonster = {}): MonsterEffect {
  const id = idOf(def.id);
  const rounds = on.rounds ?? def.rounds ?? (def.minutes ? def.minutes * 10 : undefined);
  const base: MonsterEffect = {
    id,
    name: `${def.name}${on.choice ? ` (${on.choice})` : ""}`.slice(0, 60),
    ...(rounds && rounds <= 1000 ? { rounds } : {}),
    ...(on.from ? { from: on.from.slice(0, 60) } : {}),
    ...(on.by ? { by: on.by } : {}),
    ...(on.concentration ? { concentration: true } : {}),
  };
  const words = [def.summary, ...(def.reminders ?? [])].filter((x): x is string => !!x);
  const conditions = conditionsOf(def, on.choice).lasting;
  // One the app has in its own words for monsters (Slow, Faerie Fire).
  const preset = EFFECT_PRESETS.find((p) => p.id === id);
  if (preset && !on.choice) return { ...base, mods: preset.mods, ...(preset.condition ? { condition: preset.condition } : {}), ...(base.rounds ? {} : preset.rounds ? { rounds: preset.rounds } : {}) };

  // One that lasts a moment, put on by hand: what it does, as when it lands by itself.
  const brief = riderOf({ id });
  if (brief && !on.choice) return { ...base, mods: brief.mods, ...(brief.next ? { next: brief.next } : {}) };

  const mods: EffectMods = {};
  const add = (k: "attack" | "save" | "check" | "damage" | "dexSave", v: string | number | undefined) => {
    const d = v === undefined ? undefined : dice(v);
    if (d) mods[k] = `${mods[k] ?? ""}${d}`.slice(0, 20);
  };
  for (const m of def.modifiers ?? []) {
    const when = (m.when ?? {}) as Record<string, unknown>;
    if (when.choice !== undefined && when.choice !== on.choice) continue;
    // Only offered to a player as an option (Guidance on one check): left to its words.
    if (m.mode === "suggested" || when.text) continue;
    const sel = m.selector.replace("{choice}", (on.choice ?? "").toLowerCase());
    const mode: Mode | undefined = m.op === "advantage" || m.op === "disadvantage" ? m.op : undefined;
    const roll = /^roll\.(attack|save|check|damage)\.(.+)$/.exec(sel);
    if (sel === "stat.ac") {
      const n = amount(m.value as string | number | undefined, on.creature);
      if (n === undefined) continue;
      // At least that much (Barkskin, Mage Armor): the difference from the AC it has.
      const by = m.op === "acBase" ? Math.max(0, n - (on.ac ?? 10)) : m.op === "add" ? n : 0;
      if (by) mods.ac = Math.max(-10, Math.min(10, (mods.ac ?? 0) + by));
    } else if (roll) {
      const [, kind, what] = roll as unknown as [string, "attack" | "save" | "check" | "damage", string];
      const ab = ABILITY.test(what) ? (what as Ability) : undefined;
      const every = what === "*" || (kind === "attack" && what === "weapon.*") || (kind === "damage" && /^(\*|weapon\.\*)$/.test(what));
      if (m.op === "add") {
        if (every) add(kind, m.value as string | number);
        else if (kind === "save" && ab === "dex") add("dexSave", m.value as string | number);
      } else if (mode && kind !== "damage") {
        if (every) mods[`${kind}Mode`] = mode;
        else if (ab && kind === "save") mods.saveModes = { ...mods.saveModes, [ab]: mode };
        else if (ab && kind === "check") mods.checkModes = { ...mods.checkModes, [ab]: mode };
      }
    } else {
      const d = /^defense\.(resist|immune|vulnerable)\.(.+)$/.exec(sel);
      if (d) mods[d[1] as "resist"] = [...(mods[d[1] as "resist"] ?? []), d[2]!];
    }
  }
  const theirs = /attacks? (?:rolls? )?against (?:you|it) ha(?:ve|s) (advantage|disadvantage)/i.exec(words.join(" "));
  if (theirs && !conditions.length) mods.attackers = theirs[1]!.toLowerCase() as Mode;
  else if (id === "blur") mods.attackers = "disadvantage";
  const all = words.reduce((t, w) => (t && repeats(w, t) ? t : `${t} ${w}`.trim()), "");
  // A spell known only by its own text speaks to whoever cast it.
  const text = def.id.startsWith("spell:") ? aboutIt(all, "the caster") : aboutIt(all);
  const note = text.length > 300 ? `${text.slice(0, 297).replace(/\s+\S*$/, "")}…` : text;
  if (note) mods.note = note;
  return { ...base, ...(Object.keys(mods).length ? { mods } : {}), ...(conditions[0] ? { condition: conditions[0] } : {}), ...(conditions.length > 1 ? { also: conditions.slice(1, 5) } : {}) };
}

/**
 * The conditions an effect gives: those that last with it, and whether it falls. Who's knocked prone by it, or asleep,
 * stays down when it ends, till it stands up; an effect that is nothing but prone keeps it as its own.
 */
export function conditionsOf(def: Pick<EffectDef, "includes" | "includesByChoice">, choice?: string): { lasting: string[]; falls: boolean } {
  const all = [...new Set([...(def.includes ?? []), ...((choice && def.includesByChoice?.[choice]) || [])].flatMap((c) => (c.startsWith("condition:") ? [c.slice(10)] : [])))];
  // Stone holds faster than what came before it.
  if (all.includes("petrified")) return { lasting: ["petrified"], falls: false };
  const lasting = all.filter((c) => c !== "prone");
  return { lasting: lasting.length ? lasting : all, falls: all.includes("unconscious") || (all.includes("prone") && lasting.length > 0) };
}
/** All of an effect's conditions. */
export const givenBy = (e: Pick<MonsterEffect, "condition" | "also">): string[] => [...(e.condition ? [e.condition] : []), ...(e.also ?? [])];
/** With those it's immune to left out. None of it at all, when it works through a charm and it can't be charmed. */
export function without(e: MonsterEffect, immune: readonly string[]): { effect?: MonsterEffect; immune: string[] } {
  const all = givenBy(e);
  const out = all.filter((c) => immune.includes(c));
  if (!out.length) return { effect: e, immune: [] };
  if (out.includes("charmed") && all[0] === "charmed" && all.length > 1) return { immune: out };
  const [first, ...more] = all.filter((c) => !out.includes(c));
  const { condition: _c, also: _a, ...rest } = e;
  return { effect: { ...rest, ...(first ? { condition: first } : {}), ...(more.length ? { also: more } : {}) }, immune: out };
}

/** Spells with a time of their own that the app has no effect for: offered by name, with that time (Ray of Enfeeblement by the book's words). */
export function spellsWithout(spells: SpellDef[], has: (id: string) => boolean): EffectDef[] {
  return spells
    .filter((s) => !has(s.id.replace(/^spell:/, "effect:")) && !/^instantaneous/i.test(s.duration))
    .map((s) => {
      const t = durationTimer(s.duration);
      const text = (s as { summary?: string }).summary ?? s.text?.[0];
      return { kind: "effect", id: s.id, name: s.name, category: "spell", source: s.source, modifiers: [], reminders: [], includes: [], concentration: s.concentration, ...(t ?? {}), ...(text ? { summary: text.length > 220 ? `${text.slice(0, 217)}…` : text } : {}) } as unknown as EffectDef;
    });
}

/** A creature's numbers, as a form a monster takes. */
export const formOf = (d: Pick<CreatureDef, "id" | "name" | "ac" | "hp">, effect?: string) => ({ creature: d.id, name: d.name, ac: d.ac, hp: d.hp, ...(effect ? { effect } : {}) });

import { against, againstWhy } from "@dnd/vtt-contract";
import { ABILITIES, type Ability, type CreatureDef, type SpellDef } from "@dnd/schema";
import { bareName, legendaryOptions, type LegendaryOption } from "./legendaryTurns";
import type { Reach } from "./near";
import type { EffectMods, MonsterEffect } from "./cloud";
import { attackAnswer, attackHits, attackState, autoSave, coverOn, damageOptions, effectOps, exchangeOptions, hasEvasion, passiveReturns, saveDamage, saveDamageRules, withMove, type Ask, type AskAttack, type AskBody, type AskSave, type Move, type SheetLike } from "./partyAsks";

/**
 * C3: the DM's monsters act on players. A monster's attack is rolled on the DM's phone and read against the
 * character's AC, with the player's reactions (Shield, Uncanny Dodge) asked through the exchange the party already
 * uses; its damage lands with their reactions to taking it (Hellish Rebuke, Absorb Elements); its saves are asked
 * the same way, with a condition on a failure. A player who doesn't answer in time: the DM's app moves for them.
 */

export type Mode = "normal" | "advantage" | "disadvantage";

/** The conditions a sheet has, those that come with a spell or another condition too. */
export const conditionsOn = (sheet: { effects: readonly { id: string; includes?: readonly { id: string }[] }[] }) =>
  sheet.effects.flatMap((e) => [e, ...(e.includes ?? [])]).flatMap((e) => (e.id.startsWith("condition:") ? [e.id.slice(10)] : []));
/** What's on a sheet that changes attacks against it, besides conditions. `far`: only ranged ones. */
const AGAINST: Record<string, { name: string; mode: "advantage" | "disadvantage"; far?: true }> = {
  "effect:faerie-fire": { name: "Faerie Fire", mode: "advantage" },
  "effect:guiding-bolt": { name: "Guiding Bolt", mode: "advantage" },
  "effect:irresistible-dance": { name: "Irresistible Dance", mode: "advantage" },
  "effect:blur": { name: "Blur", mode: "disadvantage" },
  "effect:holy-aura": { name: "Holy Aura", mode: "disadvantage" },
  "effect:foresight": { name: "Foresight", mode: "disadvantage" },
  "effect:investiture-of-wind": { name: "Investiture of Wind", mode: "disadvantage", far: true },
};
const onSheet = (sheet: { effects: readonly { id: string; includes?: readonly { id: string }[] }[] }, near: boolean) => ({
  conditions: conditionsOn(sheet),
  effects: sheet.effects.flatMap((e) => ((a) => (a && !(a.far && near) ? [{ name: a.name, mods: { attackers: a.mode } }] : []))(AGAINST[e.id])),
});
/** What gives it, by name. */
export const againstSheetWhy = (sheet: Parameters<typeof onSheet>[0], near: boolean) => againstWhy(onSheet(sheet, near), near);
/** What attacks against a character have by what's on their sheet. */
export const againstSheet = (sheet: { effects: readonly { id: string; includes?: readonly { id: string }[] }[] }) =>
  ((near, far) => (near || far ? { near: near?.near ?? [], far: far?.far ?? [] } : undefined))(against(onSheet(sheet, true)), against(onSheet(sheet, false)));
/** What the target does or has on it that changes attacks against it: Reckless Attack (advantage), Dodge (disadvantage), its conditions. `near`: from within 5 feet. */
export function targetModes(sheet: { toggles?: string[]; effects?: readonly { id: string; includes?: readonly { id: string }[] }[] }, near = true): Mode[] {
  const t = sheet.toggles ?? [];
  return [...(againstSheet({ effects: sheet.effects ?? [] })?.[near ? "near" : "far"] ?? []), ...(t.includes("reckless") ? (["advantage"] as const) : []), ...(t.includes("dodging") ? (["disadvantage"] as const) : [])];
}

/** A monster's attack as the DM uses it: from its stat block, or typed for the DM's own creature. */
export interface MonsterAttack {
  name: string;
  kind: "melee" | "ranged";
  toHit: number;
  /** "1d6", "2d8+1d6"; the flat part is `bonus`. */
  dice: string;
  bonus: number;
  type?: string;
  /** More damage of its own type ("plus 7 (2d6) poison damage"). */
  extra?: { dice: string; bonus: number; type: string }[];
  /** E6: how far it goes, by its text. */
  reach?: Reach;
  /** One of its spells, cast at this level. */
  spell?: { id: string; name: string; level: number };
}

/** The sheet bits the DM's side needs: what the exchange reads, the AC and the saves. */
export type TargetSheet = SheetLike & {
  ac: { total: number };
  /** Temporary hit points now (C3+: Armor of Agathys hits back only while there are some). */
  tempHp?: number;
  /** Their toggles (raging: Spirit Shield). */
  toggles?: string[];
  effects: { id: string; includes?: { id: string }[] }[];
  saves: Record<Ability, { total: number; dice: { label: string; dice: string }[]; advantage: string[]; disadvantage: string[]; autoFail?: string[]; notes?: string[] }>;
};

const rand = (rng: () => number, sides: number) => 1 + Math.floor(rng() * sides);

/** The attack roll: a d20 (two with advantage or disadvantage, or the target's Portent in place of it) plus the bonus. */
export function rollAttack(toHit: number, mode: Mode, rng: () => number = Math.random, portent?: number, extra?: { total: number; text: string }): { roll: NonNullable<Move["roll"]>; text: string } {
  const a = rand(rng, 20);
  const b = mode === "normal" ? undefined : rand(rng, 20);
  let natural = b === undefined ? a : mode === "advantage" ? Math.max(a, b) : Math.min(a, b);
  const d20s = b === undefined ? [a] : [a, b];
  let how = b === undefined ? `d20 ${a}` : `d20 ${a}, ${b} (${mode})`;
  if (portent !== undefined) {
    natural = portent;
    how = `Portent ${portent} in place of the d20`;
  }
  // M2: its effects' dice and numbers (Bless +1d4, Bane −1d4).
  const total = natural + toHit + (extra?.total ?? 0);
  return { roll: { total, natural, d20s, crit: natural === 20, critAt: 20 }, text: `${how} ${toHit >= 0 ? "+" : "−"} ${Math.abs(toHit)}${extra?.text ? ` ${extra.text}` : ""} = ${total}` };
}

/** Rolls dice like "2d6+1d4" plus a flat bonus; a critical hit rolls the dice twice. With how it came. */
export function rollDice(dice: string, bonus: number, crit = false, rng: () => number = Math.random): { amount: number; text: string } {
  const bits: string[] = [];
  let amount = bonus;
  for (const part of dice.replace(/\s/g, "").split("+").filter(Boolean)) {
    const m = /^(\d*)d(\d+)$/i.exec(part);
    if (!m) {
      const n = Number(part);
      if (Number.isFinite(n)) {
        amount += n;
        bits.push(String(n));
      }
      continue;
    }
    const count = Number(m[1] || 1) * (crit ? 2 : 1);
    const faces = Array.from({ length: count }, () => rand(rng, Number(m[2])));
    amount += faces.reduce((x, y) => x + y, 0);
    bits.push(`${count}d${m[2]} [${faces.join(", ")}]`);
  }
  if (bonus) bits.push(String(bonus));
  return { amount: Math.max(0, amount), text: bits.join(" + ") + (crit ? " (critical: dice twice)" : "") };
}

/** A save in a stat block's text: "DC 13 Dexterity saving throw … half as much damage on a successful one". */
export function saveInText(text: string): { dc: number; ability: Ability; onSuccess: "half" | "none" } | undefined {
  const m = /DC\s*(\d+)\s+(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving throw/i.exec(text);
  if (!m) return undefined;
  const ability = ABILITIES.find((a) => m[2]!.toLowerCase().startsWith(a))!;
  return { dc: Number(m[1]), ability, onSuccess: /half as much damage|half damage/i.test(text) ? "half" : "none" };
}

/** The damage in a stat block's text: "22 (4d10) fire damage" → 4d10 fire; "7 (2d6) piercing damage plus 3 (1d6) poison damage". */
export function damageInText(text: string): { dice: string; bonus: number; type: string }[] {
  const out: { dice: string; bonus: number; type: string }[] = [];
  for (const m of text.matchAll(/\d+\s*\((\d+d\d+)\s*(?:([+−-])\s*(\d+))?\)\s*(\w+)\s+damage/gi)) {
    const bonus = m[3] ? Number(m[3]) * (m[2] === "+" ? 1 : -1) : 0;
    out.push({ dice: m[1]!, bonus, type: m[4]!.toLowerCase() });
  }
  return out;
}

export const CONDITION_IDS = ["blinded", "charmed", "deafened", "exhaustion", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious"];

/** The condition a failed save gives, as its text says ("or be poisoned", "is knocked prone", "becomes restrained"). */
export function conditionInText(text: string): string | undefined {
  const m = /\b(?:be|is|are|becomes?|knocked|falls?)\s+(?:\w+\s+)?(blinded|charmed|deafened|frightened|grappled|incapacitated|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious)\b/i.exec(text);
  return m?.[1]?.toLowerCase();
}

/** Every condition a failed save gives: "is charmed and incapacitated", "is blinded and deafened". */
export function conditionsInText(text: string): string[] {
  const first = conditionInText(text);
  if (!first) return [];
  const second = new RegExp(`\\b${first} and (?:is |are |becomes? |knocked )?(${CONDITION_IDS.filter((c) => c !== "exhaustion").join("|")})\\b`, "i").exec(text)?.[1]?.toLowerCase();
  return second && second !== first ? [first, second] : [first];
}
export interface StatSave {
  name: string;
  text: string;
  /** One of its spells, at the level it's known at. */
  spell?: SpellDef;
  dc?: number;
  /** A legendary action: what it costs. */
  legendary?: LegendaryOption;
  /** The action it's of, as its stat block names it ("Breath Weapons (Recharge 5–6)"): spent together. */
  of?: string;
  /** One of its lair's. */
  lair?: true;
}
/** "Breath Weapons … Fire Breath. The dragon exhales… Sleep Breath. The dragon exhales…": each on its own. */
function apart(name: string, text: string): StatSave[] {
  const heads = [...text.matchAll(/(?:^|[.\n]\s*)((?:[A-Z][\w'’-]+ ){1,3}(?:Breath|Ray|Gas))\. (?=[A-Z])/g)].map((m) => ({ name: m[1]!.trim(), from: m.index + m[0].length }));
  if (heads.length < 2) return [{ name, text }];
  return heads.map((h, i) => ({ name: h.name, text: text.slice(h.from, heads[i + 1] ? text.lastIndexOf(heads[i + 1]!.name, heads[i + 1]!.from) : undefined).trim() }));
}
/** What using it takes: it recharges on a d6, or is used so many times a day (or till a rest). */
export function useOf(name: string): { recharge: string } | { uses: number; rest?: true } | undefined {
  const d6 = /\(recharge (\d(?:\s*[–-]\s*\d)?)\)/i.exec(name)?.[1];
  if (d6) return { recharge: d6 };
  const day = /\((\d+)\/day\)/i.exec(name)?.[1];
  return day ? { uses: Number(day) } : /\(recharges? after an? [^)]*rest\)/i.test(name) ? { uses: 1, rest: true } : undefined;
}
/** What its name is without "(Recharge 5–6)", "(3/Day)". */
export const plainName = (name: string) => name.replace(/\s*\((?:recharges?|costs|\d+\/)[^)]*\)/gi, "").trim();
/** Everything in its stat block that asks a save: breaths, gazes; and its spells that do. */
export function statSaves(def: CreatureDef | undefined, spells: readonly SpellDef[]): StatSave[] {
  const all = [...(def?.traits ?? []), ...(def?.actions ?? []), ...(def?.bonusActions ?? []), ...(def?.reactions ?? [])];
  const own = all.flatMap((x) => apart(x.name, x.text).map((y) => ({ ...y, of: x.name }))).filter((x) => saveInText(x.text));
  const cast = all.filter((x) => /spellcasting/i.test(x.name)).flatMap((x): StatSave[] => {
    const dc = Number(/spell save DC (\d+)/i.exec(x.text)?.[1]);
    if (!dc) return [];
    const words = ` ${x.text.toLowerCase().replace(/[*_]/g, "").replace(/\([^)]*\)/g, " ").replace(/[^a-z'’/-]+/g, " ").replace(/’/g, "'")} `;
    const lists = x.text.split("\n").filter((l) => l.includes(":")).flatMap((l) => l.slice(l.indexOf(":") + 1).split(",")).map((n) => n.replace(/\([^)]*\)|[*_.]/g, "").trim().toLowerCase().replace(/’/g, "'"));
    return spells.filter((s) => s.save && lists.includes(s.name.toLowerCase()) && words.includes(s.name.toLowerCase().split(" ")[0]!)).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)).map((s) => ({ name: s.name, text: "", spell: s, dc }));
  });
  const more = [
    ...legendaryOptions(def).flatMap((o): StatSave[] => (saveInText(o.text) ? [{ name: bareName(o.name), text: o.text, legendary: o }] : [])),
    ...(def?.lair?.actions ?? []).flatMap((x): StatSave[] => (saveInText(x.text) ? [{ name: x.name, text: x.text, lair: true }] : [])),
  ];
  return [...own, ...more, ...cast];
}
/** "Each creature of its choice": its own side isn't caught unless it wants. */
export const choosy = (x: Pick<StatSave, "text">) => /\bof (?:its|his|her|their|the [\w' -]{1,40}?'s) choice\b|\beach enemy\b|\bhostile\b/i.test(x.text);
/** Whether it takes in everyone in a place: worth a shape on the map. */
export const coversGround = (x: StatSave) => (x.spell ? !!x.spell.area || /\bradius|cone|cube|line\b/i.test(x.spell.range) || /each (?:other )?creature/i.test(x.spell.text.join(" ")) : /\b(?:[5-9]|\d\d+)[- ](?:foot|feet|ft\.?)[- ](?:long )?(?:cone|line|radius|sphere|cube|cylinder)\b|\bline\b[^.]{0,40}?\d+ (?:feet|ft\.?) long/i.test(x.text) || /\beach (?:\w+ ){0,2}creature\b[^.]*? within \d+ f/i.test(x.text));

/** An ask as it will stand with these moves, to see what the target could use (no window: nothing to ask). */
export function probe(body: AskBody, moves: Omit<Move, "at">[] = []): Ask {
  return { id: "probe", fromId: "m:probe", fromName: "", targetId: "", targetName: "", kind: body.kind, body, at: 0, deadline: 0, targetSeen: false, fromSeen: false, turn: "target", moves, seq: 0 } as Ask;
}

/** The attack's ask body against this character: their AC as their sheet has it. */
export function attackBody(a: MonsterAttack, sheet: TargetSheet): AskAttack {
  // A spell is no weapon: a ranged one can't be deflected like an arrow.
  if (a.spell) return { kind: "attack", what: a.name, ac: sheet.ac.total, spell: a.spell, ...(a.kind === "melee" ? { melee: true } : {}) };
  return { kind: "attack", what: a.name, ac: sheet.ac.total, ...(a.kind === "melee" ? { melee: true } : { ranged: true }) };
}

/** The roll as a move, with the target's cover. */
export function rollMove(roll: NonNullable<Move["roll"]>, sheet: TargetSheet): Omit<Move, "side" | "at"> {
  const cover = coverOn(sheet);
  return { kind: "roll", roll, ...(cover ? { cover } : {}) };
}

/**
 * How the attack starts: the target has something for before the roll (Warding Flare, Portent): asked first,
 * the DM's app rolls once they've answered. Otherwise rolled at once; with something for after it (Shield,
 * Uncanny Dodge), asked; with nothing, read against their AC there and then (the ask goes to them already done).
 */
export function attackStart(body: AskAttack, sheet: TargetSheet, roll: NonNullable<Move["roll"]>): "before" | "after" | "none" {
  if (exchangeOptions(sheet, probe(body), "target").length) return "before";
  return exchangeOptions(sheet, probe(body, [{ side: "from", ...rollMove(roll, sheet) }]), "target").length ? "after" : "none";
}

/** What the DM's app does with one of its monsters' asks now: roll (after the target's before-move), move for a player whose time is up, or nothing. */
export function dmStep(a: Ask, now: number, grace: number): "roll" | "auto" | "none" {
  if (a.answer || a.turn === "done") return "none";
  const turn = a.turn ?? "target";
  if (turn === "from" && a.body.kind === "attack" && !attackState(a).rolled) return "roll";
  return now < a.deadline + grace ? "none" : "auto";
}

/** The move the DM's app makes for the target once their time is up: the save rolled from their sheet, or no reaction. */
export function autoMove(a: Ask, sheet: TargetSheet | undefined, rng: () => number = Math.random): { move: Omit<Move, "side" | "at">; answer: ReturnType<typeof attackAnswer> | { used: []; auto: true; roll?: unknown; success?: boolean; evasion?: true; taken?: { amount: number; type?: string }[] } } | undefined {
  const b = a.body;
  const turn = a.turn === "from" ? "from" : "target";
  if (b.kind === "save" && turn === "target") {
    if (!sheet) return undefined;
    const r = autoSave(sheet.saves[b.ability], `${b.what}: ${b.ability.toUpperCase()} save`, b.dc, rng);
    return { move: { kind: "save", auto: true }, answer: { used: [], auto: true, roll: r.record, success: r.success, ...(hasEvasion(sheet) ? { evasion: true as const } : {}) } };
  }
  const move: Omit<Move, "side" | "at"> = { kind: "pass", auto: true };
  if (b.kind === "attack") return { move, answer: attackAnswer(withMove(a, turn, move), { auto: true }) };
  if (b.kind === "damage") return { move, answer: { used: [], auto: true, taken: b.parts } };
  if (b.kind === "save") return { move, answer: { used: [], auto: true, success: false } };
  return undefined;
}

type Op = { type: string; payload: Record<string, unknown> };

/** Damage as the ops that record it (a monster's: magical only when the DM says so). */
export function damageOps(parts: { amount: number; type?: string }[], magical = false, source?: string): Op[] {
  // `source`: the monster's key (L1: its name in the character's Recent rolls).
  return parts.filter((p) => p.amount > 0).map((p) => ({ type: "damage", payload: { amount: p.amount, ...(p.type ? { damageType: p.type } : {}), ...(magical ? { magical: true } : {}), ...(source ? { source } : {}) } }));
}

/** What a save ask's answer puts on the character, when the DM's app ended it (the player's app does it otherwise). */
export function saveOps(b: AskSave, success: boolean, evasion = false, source?: string): Op[] {
  const parts = saveDamage(b, success, evasion);
  const dmg = parts.filter((p) => p.amount > 0).map((p) => ({ type: "damage", payload: { amount: p.amount, ...(p.type ? { damageType: p.type } : {}), ...(b.magical ? { magical: true } : {}), ...saveDamageRules(b, success), ...(source ? { source } : {}) } }));
  return [...dmg, ...(success ? [] : effectOps(b))];
}

/** Whether the damage gets its own moment for the player (Hellish Rebuke, Absorb Elements), or lands at once. */
export function damageAsks(sheet: TargetSheet, parts: { amount: number; type?: string }[], kind: "melee" | "ranged"): boolean {
  return damageOptions(sheet, { parts, ...(kind === "melee" ? { melee: true } : { ranged: true }) }).length > 0;
}

/** Whether the attack (as it stands now) hits, for the DM's list. */
export function attackOutcome(a: Ask): { hit: boolean; crit: boolean; halve: boolean; ac: number; total: number } {
  const st = attackState(a);
  const ans = a.answer as { hit?: boolean; halve?: boolean; ac?: number } | undefined;
  return { hit: ans?.hit ?? st.hit, crit: st.crit && (ans?.hit ?? st.hit), halve: !!(ans?.halve ?? st.halve), ac: ans?.ac ?? st.ac, total: st.total };
}

export { attackHits };

/* ───────────────────────── C4: players on the DM's monsters ───────────────────────── */

/** What settles a player's roll or damage on a monster: its saves, its damage rules, Magic Resistance. */
export interface MonsterSheet {
  name: string;
  ac: number;
  /** Its skill bonuses and ability scores (stat block), for checks. */
  skills?: Record<string, number>;
  abilities?: Partial<Record<Ability, number>>;
  saves: Record<Ability, { bonus: number; how: string }>;
  resist: string[];
  immune: string[];
  vulnerable: string[];
  conditionImmune: string[];
  magicResistance: boolean;
}

const mod = (score: number) => Math.floor((score - 10) / 2);
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n)}`;

/** The monster's sheet from its stat block, or from what the DM gave their own creature. */
export function monsterSheet(
  entry: { name: string; ac?: number; effects?: MonsterEffect[]; custom?: { saves?: Partial<Record<Ability, number>>; resist?: string[]; immune?: string[]; vulnerable?: string[]; conditionImmune?: string[]; magicResistance?: boolean } },
  def?: { abilities: Partial<Record<Ability, number>>; skills?: Record<string, number>; saves?: Partial<Record<Ability, number>>; resist?: string[]; immune?: string[]; vulnerable?: string[]; conditionImmune?: string[]; traits?: { name: string }[] },
): MonsterSheet {
  const c = entry.custom ?? {};
  // R1: what its effects make it resist (Stoneskin), besides its own.
  const also = (k: "resist" | "immune" | "vulnerable") => (entry.effects ?? []).flatMap((x) => x.mods?.[k] ?? []);
  const saves = Object.fromEntries(
    ABILITIES.map((a) => {
      const own = def?.saves?.[a] ?? c.saves?.[a];
      if (own !== undefined) return [a, { bonus: own, how: `save ${signed(own)}` }];
      const score = def?.abilities[a];
      return [a, score !== undefined ? { bonus: mod(score), how: `${a.toUpperCase()} ${score} (${signed(mod(score))})` } : { bonus: 0, how: "no save given (+0)" }];
    }),
  ) as MonsterSheet["saves"];
  return {
    name: entry.name,
    ac: entry.ac ?? 10,
    ...(def?.skills ? { skills: def.skills } : {}),
    ...(def?.abilities ? { abilities: def.abilities } : {}),
    saves,
    resist: [...(def?.resist ?? c.resist ?? []), ...also("resist")],
    immune: [...(def?.immune ?? c.immune ?? []), ...also("immune")],
    vulnerable: [...(def?.vulnerable ?? c.vulnerable ?? []), ...also("vulnerable")],
    conditionImmune: (def?.conditionImmune ?? c.conditionImmune ?? []).map((x) => x.toLowerCase()),
    magicResistance: def ? !!def.traits?.some((t) => /^magic resistance/i.test(t.name)) : !!c.magicResistance,
  };
}

/**
 * Whether one of its damage lines ("fire"; "bludgeoning, piercing, and slashing from nonmagical weapons";
 * "damage from spells") covers this damage. Silvered and adamantine weapons the app can't tell: the DM can change it.
 */
export function ruleCovers(rule: string, type: string | undefined, how: { magical?: boolean; fromSpell?: boolean }): boolean {
  const r = rule.toLowerCase();
  if (r === "all") return true;
  if (/damage from spells/.test(r)) return !!how.fromSpell;
  if (!type) return false;
  const t = type.toLowerCase();
  if (/nonmagical/.test(r)) return !how.magical && r.includes(t);
  return r.split(/,\s*|\s+and\s+/).map((x) => x.trim()).includes(t);
}

/** The damage as it lands on the monster: each part with its immunity, resistance or vulnerability, and why. */
export function damageOnMonster(parts: { amount: number; type?: string }[], ms: MonsterSheet, how: { magical?: boolean; fromSpell?: boolean }) {
  const out = parts.map((p) => {
    const by = (list: string[]) => list.find((r) => ruleCovers(r, p.type, how));
    const im = by(ms.immune);
    if (im) return { ...p, lands: 0, why: `immune (${im})` };
    let n = p.amount;
    const why: string[] = [];
    const rs = by(ms.resist);
    if (rs) {
      n = Math.floor(n / 2);
      why.push(`resistant (${rs})`);
    }
    const vu = by(ms.vulnerable);
    if (vu) {
      n *= 2;
      why.push(`vulnerable (${vu})`);
    }
    return { ...p, lands: n, why: why.join(", ") };
  });
  return { parts: out, total: out.reduce((n, p) => n + p.lands, 0), full: parts.reduce((n, p) => n + p.amount, 0) };
}

/** Conditions that make a Strength or Dexterity save fail on its own. */
const AUTO_FAIL = ["paralyzed", "petrified", "stunned", "unconscious"];

/** The monster's save, rolled: Magic Resistance gives advantage against a spell or a magical effect; its effects count (M2). */
export function monsterSave(ms: MonsterSheet, ability: Ability, dc: number, how: { magical?: boolean; spell?: boolean; disadvantage?: boolean }, conditions: string[] = [], rng: () => number = Math.random, effects: MonsterEffect[] = []) {
  // Heightened Spell: disadvantage on this save, with whatever else changes it.
  const r = monsterRoll(ms, { kind: "save", ability }, { magic: !!(how.magical || how.spell), conditions, dc, effects, ...(how.disadvantage ? { mode: "disadvantage" as const } : {}) }, rng);
  return { total: r.total, natural: r.natural, d20s: r.d20s, success: !!r.success, text: r.text, ...(r.autoFail ? { autoFail: r.autoFail } : {}) };
}

/** Hit points after damage: temporary ones first. */
export function afterDamage(hp: number, temp: number, amount: number): { hp: number; temp: number } {
  const fromTemp = Math.min(temp, amount);
  return { hp: Math.max(0, hp - (amount - fromTemp)), temp: temp - fromTemp };
}

/**
 * R1: damage on a monster that may be in another's form: the form's hit points go first; at 0 it's back in its own,
 * with what's left over (`over`, for the server) landing there. `down`: really at 0 hit points.
 */
export function monsterDamage(m: { hp?: number; temp?: number; form?: { was: { hp?: number } } }, amount: number): { hp: number; temp: number; over?: number; down: boolean; text: string } {
  const hp = m.hp ?? 0;
  const a = afterDamage(hp, m.temp ?? 0, amount);
  if (!m.form || a.hp > 0 || hp <= 0) return { ...a, down: a.hp === 0, text: String(a.hp) };
  const over = Math.max(0, amount - Math.min(m.temp ?? 0, amount) - hp);
  const own = Math.max(0, (m.form.was.hp ?? 0) - over);
  return { ...a, over, down: own === 0, text: `0: back in its own form, ${own} HP` };
}

/** How hurt it is, as players see it (the server's own words). */
export function healthOf(hp: number, max: number, /** Its temporary hit points took some of it. */ grazed = false): string {
  const m = Math.max(1, max);
  if (hp <= 0) return "down";
  if (hp >= m) return grazed ? "grazed" : "unhurt";
  if (hp <= m / 4) return "near death";
  if (hp <= m / 2) return "bloodied";
  return "hurt";
}

/** A save's effect on the monster as a condition chip: a condition by its name, or the effect's own name; none if it's immune. */
export function conditionFrom(effect: { effect: string; name: string } | undefined, ms: MonsterSheet): { chip?: string; immune?: string } {
  if (!effect) return {};
  const m = /^condition:(.+)$/.exec(effect.effect);
  const name = (m?.[1] ?? effect.name).toLowerCase();
  if (m && ms.conditionImmune.includes(name)) return { immune: name };
  return { chip: m ? name : effect.name };
}

/* ───────────────────────── C5: the monster's reactions, Legendary Resistance, concentration ───────────────────────── */

/** Legendary Resistance from its stat block: "Legendary Resistance (3/Day)". */
export function legendaryResistance(def: { traits?: { name: string }[] } | undefined): number | undefined {
  const m = def?.traits?.map((t) => /^legendary resistance\s*\((\d+)\/day\)/i.exec(t.name)).find(Boolean);
  return m ? Number(m[1]) : undefined;
}

/**
 * Its reactions that can turn a hit into a miss: one that adds to its AC (a Knight's Parry), and the Shield spell
 * when its spellcasting has it (+5). Other reactions are listed too, to mark as used.
 */
export function monsterReactions(def: { reactions?: { name: string; text: string }[]; traits?: { name: string; text: string }[] } | undefined): { name: string; text: string; ac?: number }[] {
  const out: { name: string; text: string; ac?: number }[] = (def?.reactions ?? []).map((r) => {
    const m = /adds?\s+(\d+)\s+to\s+its\s+AC/i.exec(r.text);
    return { name: r.name, text: r.text, ...(m ? { ac: Number(m[1]) } : {}) };
  });
  const casting = (def?.traits ?? []).find((t) => /spellcasting/i.test(t.name) && /\bshield\b/i.test(t.text));
  if (casting && !out.some((r) => /^shield$/i.test(r.name))) out.push({ name: "Shield (spell)", text: "+5 AC until the start of its next turn, a 1st-level slot.", ac: 5 });
  return out;
}

/** Its concentration save on taking damage: DC 10 or half the damage, a Constitution save (its d20 given). */
export function concentrationSave(ms: MonsterSheet, damage: number, d20: number, conditions: string[] = [], effects: MonsterEffect[] = []): { dc: number; total: number; holds: boolean; text: string } {
  const dc = Math.max(10, Math.floor(damage / 2));
  const s = ms.saves.con;
  // Its effects on saves (Bless, Bane), rolled once with the d20.
  const extra = rollTerms(effectRoll({ effects }, "save", "con").terms);
  const total = d20 + s.bonus + extra.total;
  const out = conditions.map((c) => c.toLowerCase()).some((c) => ["incapacitated", "paralyzed", "petrified", "stunned", "unconscious"].includes(c));
  const holds = damage <= 0 || (!out && total >= dc);
  return { dc, total, holds, text: damage <= 0 ? "no damage, no save" : `d20 ${d20} ${signed(s.bonus)} (${s.how})${extra.text ? ` ${extra.text}` : ""} = ${total} vs DC ${dc}${damage > 21 ? ` (half of ${damage})` : ""}: ${holds ? "holds" : "lost"}` };
}

/**
 * What hits back at a monster whose melee attack hits this character: Armor of Agathys (while they have temporary
 * hit points), Fire Shield, a Spirit-Tale Avenger. Rolled now, with how; each goes to the DM as damage to settle.
 */
export function hitsBack(sheet: TargetSheet & { effects: { id: string; name: string }[] }, rng: () => number = Math.random): { name: string; amount: number; type: string; how: string }[] {
  return passiveReturns(sheet as never, sheet.tempHp ?? 0).map((r) => {
    if (r.amount !== undefined) return { name: r.name, amount: r.amount, type: r.type, how: String(r.amount) };
    const d = rollDice(r.dice!, 0, false, rng);
    return { name: r.name, amount: d.amount, type: r.type, how: d.text };
  });
}

/* ───────────────────────── M1: the monster's own checks and saves ───────────────────────── */

/** Conditions that change a monster's check or save, as the app knows them. */
export function conditionRoll(kind: "check" | "save", ability: Ability, conditions: string[]): { mode: "advantage" | "disadvantage" | undefined; autoFail?: string; why: string[] } {
  const has = new Set(conditions.map((c) => c.toLowerCase()));
  const why: string[] = [];
  let dis = false;
  let autoFail: string | undefined;
  if (kind === "check" && has.has("poisoned")) (dis = true), why.push("poisoned: disadvantage on checks");
  if (kind === "check" && has.has("frightened")) (dis = true), why.push("frightened: disadvantage on checks (while it can see the source)");
  if (kind === "save" && ability === "dex" && has.has("restrained")) (dis = true), why.push("restrained: disadvantage on Dexterity saves");
  if (kind === "save" && (ability === "str" || ability === "dex")) {
    autoFail = AUTO_FAIL.find((c) => has.has(c));
    if (autoFail) why.push(`${autoFail}: fails Strength and Dexterity saves`);
  }
  return { mode: dis ? "disadvantage" : undefined, ...(autoFail ? { autoFail } : {}), why };
}

/** Two modes together: advantage and disadvantage cancel out. */
export function combineModes(...modes: (Mode | "advantage" | "disadvantage" | undefined)[]): Mode {
  const adv = modes.includes("advantage");
  const dis = modes.includes("disadvantage");
  return adv && !dis ? "advantage" : dis && !adv ? "disadvantage" : "normal";
}

/**
 * The monster's check (an ability, or a skill from its stat block) or save: its bonus and how, the d20s by the mode
 * (the DM's choice, Magic Resistance against magic, its conditions), and against a DC when there is one.
 */
export function monsterRoll(
  ms: MonsterSheet & { skills?: Record<string, number>; abilities?: Partial<Record<Ability, number>> },
  what: { kind: "check" | "save"; ability: Ability; skill?: string },
  opts: { mode?: Mode; magic?: boolean; conditions?: string[]; dc?: number; effects?: MonsterEffect[] } = {},
  rng: () => number = Math.random,
) {
  const cond = conditionRoll(what.kind, what.ability, opts.conditions ?? []);
  const mr = what.kind === "save" && ms.magicResistance && opts.magic;
  // M2: its effects (Bless, Bane, Slow's −2 on Dexterity saves, Haste's advantage).
  const fx = effectRoll({ effects: opts.effects ?? [] }, what.kind, what.ability);
  const mode = combineModes(opts.mode, cond.mode, mr ? "advantage" : undefined, ...fx.modes);
  let bonus: number;
  let how: string;
  if (what.kind === "save") ({ bonus, how } = ms.saves[what.ability]);
  else if (what.skill && ms.skills?.[what.skill] !== undefined) (bonus = ms.skills[what.skill]!), (how = `${what.skill} ${signed(bonus)}`);
  else {
    const score = ms.abilities?.[what.ability];
    bonus = score !== undefined ? mod(score) : what.ability === "dex" ? ms.saves.dex.bonus : 0;
    how = score !== undefined ? `${what.ability.toUpperCase()} ${score} (${signed(bonus)})` : `${what.ability.toUpperCase()} ${signed(bonus)}`;
  }
  const a = rand(rng, 20);
  const b = mode === "normal" ? undefined : rand(rng, 20);
  const natural = b === undefined ? a : mode === "advantage" ? Math.max(a, b) : Math.min(a, b);
  const extra = rollTerms(fx.terms, rng);
  const total = natural + bonus + extra.total;
  const success = opts.dc === undefined ? undefined : !cond.autoFail && total >= opts.dc;
  const reasons = [...(mr ? ["Magic Resistance"] : []), ...cond.why, ...fx.why];
  const text = `${b === undefined ? `d20 ${a}` : `d20 ${a}, ${b} (${mode})`} ${signed(bonus)} (${how})${extra.text ? ` ${extra.text}` : ""} = ${total}${opts.dc !== undefined ? ` vs DC ${opts.dc}: ${success ? "success" : "failure"}` : ""}${reasons.length ? `; ${reasons.join("; ")}` : ""}`;
  return { total, natural, d20s: b === undefined ? [a] : [a, b], mode, ...(success !== undefined ? { success } : {}), ...(cond.autoFail ? { autoFail: cond.autoFail } : {}), text };
}

/* ───────────────────────── M2: effects on monsters ───────────────────────── */


/** Effects the DM can put on a monster, with what they change (in our words). */
export const EFFECT_PRESETS: { id: string; name: string; rounds?: number; mods: EffectMods; /** The condition it gives, as a chip too. */ condition?: string }[] = [
  { id: "hold-person", name: "Hold Person", rounds: 10, condition: "paralyzed", mods: { note: "Paralyzed; a Wisdom save at the end of each of its turns ends it." } },
  { id: "hold-monster", name: "Hold Monster", rounds: 10, condition: "paralyzed", mods: { note: "Paralyzed; a Wisdom save at the end of each of its turns ends it." } },
  { id: "blindness-deafness", name: "Blindness/Deafness", rounds: 10, condition: "blinded", mods: { note: "Blinded (or deafened); a Constitution save at the end of each of its turns ends it." } },
  { id: "entangle", name: "Entangle", rounds: 10, condition: "restrained", mods: { note: "Restrained; a Strength check as an action frees it." } },
  { id: "web", name: "Web", rounds: 600, condition: "restrained", mods: { note: "Restrained; a Strength check as an action frees it." } },
  { id: "bless", name: "Bless", rounds: 10, mods: { attack: "+1d4", save: "+1d4" } },
  { id: "bane", name: "Bane", rounds: 10, mods: { attack: "-1d4", save: "-1d4" } },
  { id: "faerie-fire", name: "Faerie Fire", rounds: 10, mods: { attackers: "advantage", note: "Attacks against it have advantage; it can't be invisible." } },
  { id: "slow", name: "Slow", rounds: 10, mods: { ac: -2, dexSave: "-2", note: "Half speed, no reactions, one attack, and either an action or a bonus action." } },
  { id: "haste", name: "Haste", rounds: 10, mods: { ac: 2, dexSaveMode: "advantage", note: "Double speed and an extra action; lethargic for a turn when it ends." } },
  { id: "shield-of-faith", name: "Shield of Faith", rounds: 100, mods: { ac: 2 } },
  { id: "guidance", name: "Guidance", rounds: 10, mods: { check: "+1d4", note: "Once, on one check." } },
  { id: "resistance", name: "Resistance", rounds: 10, mods: { save: "+1d4", note: "Once, on one save." } },
  { id: "dodge", name: "Dodging", rounds: 1, mods: { attackers: "disadvantage", dexSaveMode: "advantage" } },
  { id: "reckless", name: "Reckless (attackers)", rounds: 1, mods: { attackers: "advantage" } },
  { id: "hex", name: "Hexed", rounds: 600, mods: { note: "Disadvantage on checks of the chosen ability; the hexer's hits deal 1d6 necrotic more." } },
  { id: "hunters-mark", name: "Hunter's Mark", rounds: 600, mods: { note: "The hunter's weapon hits deal 1d6 more." } },
];

/** What its conditions do to attacks (by it, and against it), as the app knows them. */
function conditionAttack(conditions: string[]): { mine?: "advantage" | "disadvantage"; theirs?: "advantage" | "disadvantage"; why: string[] } {
  const has = new Set(conditions.map((c) => c.toLowerCase()));
  const mine: ("advantage" | "disadvantage")[] = [];
  const theirs: ("advantage" | "disadvantage")[] = [];
  const why: string[] = [];
  for (const c of ["blinded", "poisoned", "prone", "restrained", "frightened"]) if (has.has(c)) (mine.push("disadvantage"), why.push(`${c}: disadvantage on its attacks${c === "frightened" ? " (source in sight)" : ""}`));
  if (has.has("invisible")) (mine.push("advantage"), theirs.push("disadvantage"), why.push("invisible: advantage on its attacks, disadvantage against it"));
  for (const c of ["blinded", "restrained", "paralyzed", "stunned", "unconscious", "petrified"]) if (has.has(c)) (theirs.push("advantage"), why.push(`${c}: attacks against it have advantage`));
  if (has.has("prone")) why.push("prone: melee attacks against it (within 5 ft) have advantage, ranged ones disadvantage");
  if (["paralyzed", "unconscious"].some((c) => has.has(c))) why.push("a hit from within 5 ft is a critical hit");
  const pick = (xs: ("advantage" | "disadvantage")[]) => (xs.length ? (combineModes(...xs) === "normal" ? undefined : (combineModes(...xs) as "advantage" | "disadvantage")) : undefined);
  return { ...(pick(mine) ? { mine: pick(mine)! } : {}), ...(pick(theirs) ? { theirs: pick(theirs)! } : {}), why };
}

/** Rolls the dice and numbers of effect terms ("+1d4", "-2"): their total, and how. */
export function rollTerms(terms: { name: string; value: string }[], rng: () => number = Math.random): { total: number; text: string } {
  let total = 0;
  const bits: string[] = [];
  for (const t of terms) {
    for (const m of t.value.replace(/\s/g, "").matchAll(/([+−-]?)(\d+d\d+|\d+)/g)) {
      const sign = m[1] === "-" || m[1] === "−" ? -1 : 1;
      const d = /^(\d+)d(\d+)$/.exec(m[2]!);
      let n: number;
      let how: string;
      if (d) {
        const faces = Array.from({ length: Number(d[1]) }, () => rand(rng, Number(d[2])));
        n = faces.reduce((x, y) => x + y, 0);
        how = `${m[2]} [${faces.join(", ")}]`;
      } else {
        n = Number(m[2]);
        how = String(n);
      }
      total += sign * n;
      bits.push(`${sign < 0 ? "−" : "+"} ${how} (${t.name})`);
    }
  }
  return { total, text: bits.join(" ") };
}

/** What its effects and conditions add to one kind of its rolls: the terms, the modes, and why. */
export function effectRoll(entry: { effects?: MonsterEffect[]; conditions?: string[] }, kind: "attack" | "save" | "check", ability?: Ability): { terms: { name: string; value: string }[]; modes: ("advantage" | "disadvantage")[]; why: string[] } {
  const terms: { name: string; value: string }[] = [];
  const modes: ("advantage" | "disadvantage")[] = [];
  const why: string[] = [];
  for (const e of entry.effects ?? []) {
    const m = e.mods ?? {};
    const t = kind === "attack" ? m.attack : kind === "save" ? m.save : m.check;
    if (t) terms.push({ name: e.name, value: t });
    if (kind === "save" && ability === "dex" && m.dexSave) terms.push({ name: e.name, value: m.dexSave });
    const mode = kind === "attack" ? m.attackMode : kind === "save" ? m.saveMode : m.checkMode;
    if (mode) (modes.push(mode), why.push(`${e.name}: ${mode}`));
    const some = ability && (kind === "save" ? m.saveModes?.[ability] : kind === "check" ? m.checkModes?.[ability] : undefined);
    if (some) (modes.push(some), why.push(`${e.name}: ${some}`));
    if (kind === "save" && ability === "dex" && m.dexSaveMode) (modes.push(m.dexSaveMode), why.push(`${e.name}: ${m.dexSaveMode} on Dexterity saves`));
  }
  if (kind === "attack") {
    const c = conditionAttack(entry.conditions ?? []);
    if (c.mine) (modes.push(c.mine), why.push(...c.why.filter((w) => w.includes("its attacks"))));
  }
  return { terms, modes, why };
}

/** Its AC with its effects (Slow −2, Shield of Faith +2), and what attacks against it have (Faerie Fire, its conditions). */
export function effectDefense(entry: { effects?: MonsterEffect[]; conditions?: string[] }): { ac: number; acWhy: string[]; attackers?: "advantage" | "disadvantage"; why: string[] } {
  let ac = 0;
  const acWhy: string[] = [];
  const modes: ("advantage" | "disadvantage")[] = [];
  const why: string[] = [];
  for (const e of entry.effects ?? []) {
    if (e.mods?.ac) (ac += e.mods.ac, acWhy.push(`${e.mods.ac > 0 ? "+" : "−"}${Math.abs(e.mods.ac)} ${e.name}`));
    if (e.mods?.attackers) (modes.push(e.mods.attackers), why.push(`${e.name}: attacks against it have ${e.mods.attackers}`));
  }
  const c = conditionAttack(entry.conditions ?? []);
  if (c.theirs) modes.push(c.theirs);
  why.push(...c.why.filter((w) => !w.includes("its attacks")));
  const m = modes.length ? combineModes(...modes) : "normal";
  return { ac, acWhy, ...(m !== "normal" ? { attackers: m as "advantage" | "disadvantage" } : {}), why };
}

/** What an attack against it should have had, and why, by how near it was made: an advantage and a disadvantage cancel, however many of each (PHB p. 173). */
export function attackShouldHave(entry: { effects?: MonsterEffect[]; conditions?: string[] }, near: boolean): string | undefined {
  const why = againstWhy(entry, near);
  const [up, down] = [why.advantage.join(", "), why.disadvantage.join(", ")];
  if (!up && !down) return undefined;
  if (up && down) return `Advantage (${up}) and disadvantage (${down}) cancel: a plain roll.`;
  return `The attack should have had ${up ? `advantage: ${up}` : `disadvantage: ${down}`}.`;
}

/* ───────────────────────── L1: a save's roll changed after it was made; Legendary Resistance on any failure ───────────────────────── */

/** How a roll changed: its d20 replaced (Portent, Silvery Barbs' reroll) and/or a number added or taken away (Bane, Cutting Words). */
export interface RollChange {
  d20?: number;
  plus?: number;
  why: string;
}

/**
 * The save with its roll changed: the d20 it kept replaced (its bonuses stay), a number on top, then success
 * against the DC again (an automatic failure, paralyzed on a Strength or Dexterity save, stays one).
 */
export function changeSave<T extends { total: number; natural: number; success: boolean; text: string; autoFail?: string }>(r: T, dc: number, ch: RollChange): T {
  const d20 = ch.d20 !== undefined ? Math.max(1, Math.min(20, Math.trunc(ch.d20))) : undefined;
  const total = (d20 !== undefined ? r.total - r.natural + d20 : r.total) + Math.trunc(ch.plus ?? 0);
  const bits = [d20 !== undefined ? `d20 ${r.natural} → ${d20}` : "", ch.plus ? `${ch.plus > 0 ? "+" : "−"}${Math.abs(Math.trunc(ch.plus))}` : ""].filter(Boolean).join(", ");
  const success = !r.autoFail && total >= dc;
  return { ...r, total, natural: d20 ?? r.natural, success, text: `${r.text} · ${ch.why.trim() || "Changed"}: ${bits} = ${total} vs DC ${dc}: ${success ? "success" : "failure"}` };
}

/** Legendary Resistance it has left (its uses a day, less those spent). */
export const lrLeftOf = (m: { lrMax?: number; lrUsed?: number }) => Math.max(0, (m.lrMax ?? 0) - (m.lrUsed ?? 0));

/** P2: what a monster really is, for the DM (players are told `name`). */
export const trueName = (m: { name: string; trueName?: string }): string => m.trueName ?? m.name;
/** Its name without its number: "Goblin 2" → Goblin. */
export const kindName = (m: { name: string; trueName?: string }): string => trueName(m).replace(/\s+\d+$/, "");

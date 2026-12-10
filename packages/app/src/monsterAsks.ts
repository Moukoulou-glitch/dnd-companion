import { ABILITIES, type Ability } from "@dnd/schema";
import { attackAnswer, attackHits, attackState, autoSave, coverOn, damageOptions, effectOps, exchangeOptions, hasEvasion, passiveReturns, saveDamage, saveDamageRules, withMove, type Ask, type AskAttack, type AskBody, type AskSave, type Move, type SheetLike } from "./partyAsks";

/**
 * C3: the DM's monsters act on players. A monster's attack is rolled on the DM's phone and read against the
 * character's AC, with the player's reactions (Shield, Uncanny Dodge) asked through the exchange the party already
 * uses; its damage lands with their reactions to taking it (Hellish Rebuke, Absorb Elements); its saves are asked
 * the same way, with a condition on a failure. A player who doesn't answer in time: the DM's app moves for them.
 */

export type Mode = "normal" | "advantage" | "disadvantage";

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
}

/** The sheet bits the DM's side needs: what the exchange reads, the AC and the saves. */
export type TargetSheet = SheetLike & {
  ac: { total: number };
  /** Temporary hit points now (C3+: Armor of Agathys hits back only while there are some). */
  tempHp?: number;
  /** Their toggles (raging: Spirit Shield). */
  toggles?: string[];
  effects: { id: string }[];
  saves: Record<Ability, { total: number; dice: { label: string; dice: string }[]; advantage: string[]; disadvantage: string[]; autoFail?: string[]; notes?: string[] }>;
};

const rand = (rng: () => number, sides: number) => 1 + Math.floor(rng() * sides);

/** The attack roll: a d20 (two with advantage or disadvantage, or the target's Portent in place of it) plus the bonus. */
export function rollAttack(toHit: number, mode: Mode, rng: () => number = Math.random, portent?: number): { roll: NonNullable<Move["roll"]>; text: string } {
  const a = rand(rng, 20);
  const b = mode === "normal" ? undefined : rand(rng, 20);
  let natural = b === undefined ? a : mode === "advantage" ? Math.max(a, b) : Math.min(a, b);
  const d20s = b === undefined ? [a] : [a, b];
  let how = b === undefined ? `d20 ${a}` : `d20 ${a}, ${b} (${mode})`;
  if (portent !== undefined) {
    natural = portent;
    how = `Portent ${portent} in place of the d20`;
  }
  const total = natural + toHit;
  return { roll: { total, natural, d20s, crit: natural === 20, critAt: 20 }, text: `${how} ${toHit >= 0 ? "+" : "−"} ${Math.abs(toHit)} = ${total}` };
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

/** An ask as it will stand with these moves, to see what the target could use (no window: nothing to ask). */
export function probe(body: AskBody, moves: Omit<Move, "at">[] = []): Ask {
  return { id: "probe", fromId: "m:probe", fromName: "", targetId: "", targetName: "", kind: body.kind, body, at: 0, deadline: 0, targetSeen: false, fromSeen: false, turn: "target", moves, seq: 0 } as Ask;
}

/** The attack's ask body against this character: their AC as their sheet has it. */
export function attackBody(a: MonsterAttack, sheet: TargetSheet): AskAttack {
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
export function damageOps(parts: { amount: number; type?: string }[], magical = false): Op[] {
  return parts.filter((p) => p.amount > 0).map((p) => ({ type: "damage", payload: { amount: p.amount, ...(p.type ? { damageType: p.type } : {}), ...(magical ? { magical: true } : {}) } }));
}

/** What a save ask's answer puts on the character, when the DM's app ended it (the player's app does it otherwise). */
export function saveOps(b: AskSave, success: boolean, evasion = false): Op[] {
  const parts = saveDamage(b, success, evasion);
  const dmg = parts.filter((p) => p.amount > 0).map((p) => ({ type: "damage", payload: { amount: p.amount, ...(p.type ? { damageType: p.type } : {}), ...(b.magical ? { magical: true } : {}), ...saveDamageRules(b, success) } }));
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
  entry: { name: string; ac?: number; custom?: { saves?: Partial<Record<Ability, number>>; resist?: string[]; immune?: string[]; vulnerable?: string[]; conditionImmune?: string[]; magicResistance?: boolean } },
  def?: { abilities: Partial<Record<Ability, number>>; skills?: Record<string, number>; saves?: Partial<Record<Ability, number>>; resist?: string[]; immune?: string[]; vulnerable?: string[]; conditionImmune?: string[]; traits?: { name: string }[] },
): MonsterSheet {
  const c = entry.custom ?? {};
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
    resist: def?.resist ?? c.resist ?? [],
    immune: def?.immune ?? c.immune ?? [],
    vulnerable: def?.vulnerable ?? c.vulnerable ?? [],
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

/** The monster's save, rolled: Magic Resistance gives advantage against a spell or a magical effect. */
export function monsterSave(ms: MonsterSheet, ability: Ability, dc: number, how: { magical?: boolean; spell?: boolean }, conditions: string[] = [], rng: () => number = Math.random) {
  const fails = (ability === "str" || ability === "dex") && conditions.map((c) => c.toLowerCase()).find((c) => AUTO_FAIL.includes(c));
  const s = ms.saves[ability];
  const adv = ms.magicResistance && (how.magical || how.spell);
  const a = rand(rng, 20);
  const b = adv ? rand(rng, 20) : undefined;
  const natural = b === undefined ? a : Math.max(a, b);
  const total = natural + s.bonus;
  const success = !fails && total >= dc;
  const text = `${b === undefined ? `d20 ${a}` : `d20 ${a}, ${b} (advantage: Magic Resistance)`} ${signed(s.bonus)} (${s.how}) = ${total} vs DC ${dc}${fails ? `; ${fails}: fails a ${ability.toUpperCase()} save on its own` : ""}`;
  return { total, natural, d20s: b === undefined ? [a] : [a, b], success, text, ...(fails ? { autoFail: fails } : {}) };
}

/** Hit points after damage: temporary ones first. */
export function afterDamage(hp: number, temp: number, amount: number): { hp: number; temp: number } {
  const fromTemp = Math.min(temp, amount);
  return { hp: Math.max(0, hp - (amount - fromTemp)), temp: temp - fromTemp };
}

/** How hurt it is, as players see it (the server's own words). */
export function healthOf(hp: number, max: number): string {
  const m = Math.max(1, max);
  if (hp <= 0) return "down";
  if (hp >= m) return "unhurt";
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
export function concentrationSave(ms: MonsterSheet, damage: number, d20: number, conditions: string[] = []): { dc: number; total: number; holds: boolean; text: string } {
  const dc = Math.max(10, Math.floor(damage / 2));
  const s = ms.saves.con;
  const total = d20 + s.bonus;
  const out = conditions.map((c) => c.toLowerCase()).some((c) => ["incapacitated", "paralyzed", "petrified", "stunned", "unconscious"].includes(c));
  const holds = damage <= 0 || (!out && total >= dc);
  return { dc, total, holds, text: damage <= 0 ? "no damage, no save" : `d20 ${d20} ${signed(s.bonus)} (${s.how}) = ${total} vs DC ${dc}${damage > 21 ? ` (half of ${damage})` : ""}: ${holds ? "holds" : "lost"}` };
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
  opts: { mode?: Mode; magic?: boolean; conditions?: string[]; dc?: number } = {},
  rng: () => number = Math.random,
) {
  const cond = conditionRoll(what.kind, what.ability, opts.conditions ?? []);
  const mr = what.kind === "save" && ms.magicResistance && opts.magic;
  const mode = combineModes(opts.mode, cond.mode, mr ? "advantage" : undefined);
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
  const total = natural + bonus;
  const success = opts.dc === undefined ? undefined : !cond.autoFail && total >= opts.dc;
  const reasons = [...(mr ? ["Magic Resistance"] : []), ...cond.why];
  const text = `${b === undefined ? `d20 ${a}` : `d20 ${a}, ${b} (${mode})`} ${signed(bonus)} (${how}) = ${total}${opts.dc !== undefined ? ` vs DC ${opts.dc}: ${success ? "success" : "failure"}` : ""}${reasons.length ? `; ${reasons.join("; ")}` : ""}`;
  return { total, natural, d20s: b === undefined ? [a] : [a, b], mode, ...(success !== undefined ? { success } : {}), ...(cond.autoFail ? { autoFail: cond.autoFail } : {}), text };
}

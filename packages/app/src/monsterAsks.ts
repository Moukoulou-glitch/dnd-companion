import { ABILITIES, type Ability } from "@dnd/schema";
import { attackAnswer, attackHits, attackState, autoSave, coverOn, damageOptions, effectOps, exchangeOptions, hasEvasion, saveDamage, saveDamageRules, withMove, type Ask, type AskAttack, type AskBody, type AskSave, type Move, type SheetLike } from "./partyAsks";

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

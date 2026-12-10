import type { Character, Operation } from "@dnd/schema";
import type { ContentRegistry } from "@dnd/engine";
import { derive } from "@dnd/engine";
import { applyOperation, HybridClock } from "@dnd/store";

/**
 * C5b: the end-of-combat summary, worked out on the DM's phone when the combat ends: rounds, who fell, each
 * character's damage dealt and taken, healing given and received, the highlights, and what they spent. Each
 * character's part comes from their own operation log over the combat (their hit points replayed op by op, so
 * temporary hit points and resistances count as they did); damage dealt to monsters and the highlights come from
 * the combat log the DM's settles wrote.
 */

/** One line of the combat log: the public text (monsters' numbers hidden), the DM's, and what the summary counts. */
export interface LogData {
  /** Who dealt it: a character id, or a monster key ("m:…"). */
  from?: string;
  fromName?: string;
  to?: string;
  toName?: string;
  /** Damage that landed (after its resistances), on a monster or a character. */
  amount?: number;
  crit?: boolean;
  nat1?: boolean;
  /** The blow that dropped it to 0. */
  kill?: boolean;
}
export interface LogEntry {
  id: string;
  at: number;
  kind: string;
  text: string;
  dmText?: string;
  data?: LogData;
}

export interface PcPart {
  id: string;
  name: string;
  /** Damage dealt to monsters (as the DM applied it) and how many hits that was. */
  dealt: number;
  dealtHits: number;
  /** Damage dealt to the others in the party (as it landed on them: their logs say who dealt it). */
  dealtAllies: number;
  /** Damage taken (hit points and temporary ones lost) and how many times. */
  taken: number;
  takenHits: number;
  /** Healing received, and given to others (a party member's healing on them, from their logs). */
  healed: number;
  healing: number;
  /** Dropped to 0 hit points this many times. */
  downs: number;
  crits: number;
  nat1s: number;
  /** Spell slots, features and resources used: "Fireball (3rd level)", "Action Surge". */
  spent: string[];
  hpEnd: number;
  hpMax: number;
}
export interface CombatSummary {
  campaign: string;
  rounds: number;
  startedAt: number;
  endedAt: number;
  monstersDown: string[];
  pcsDown: string[];
  characters: PcPart[];
  highlights: string[];
  /** The combat log as players saw it. */
  log: string[];
}

const ordinal = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);
const msOf = (at: string) => HybridClock.parse(at).ms;

/** One character's part: their ops over the combat, replayed from their snapshot. */
export function pcPart(id: string, name: string, snapshot: Character, ops: Operation[], reg: ContentRegistry, from: number, to: number): Omit<PcPart, "dealt" | "dealtHits" | "dealtAllies" | "crits" | "nat1s" | "healing"> & { healingBy: Record<string, number>; takenBy: Record<string, number> } {
  const sorted = [...ops].sort((a, b) => a.at.localeCompare(b.at));
  let c = snapshot;
  let taken = 0;
  let takenHits = 0;
  let healed = 0;
  let downs = 0;
  const healingBy: Record<string, number> = {};
  const takenBy: Record<string, number> = {};
  const spentOps: Operation[] = [];
  for (const op of sorted) {
    const before = c;
    try {
      c = applyOperation(c, op, reg).character;
    } catch {
      continue;
    }
    const t = msOf(op.at);
    if (t < from || t > to) continue;
    const hpB = before.hp.current + before.hp.temp;
    const hpA = c.hp.current + c.hp.temp;
    if (op.type === "damage" && !(op.payload as { companion?: string }).companion && hpA < hpB) {
      taken += hpB - hpA;
      takenHits += 1;
      // Who dealt it: its source (newer logs), or the party member who sent it ("party:<their character>").
      const by = (op.payload as { source?: string }).source ?? (op.author.startsWith("party:") ? op.author.slice(6) : undefined);
      if (by && by !== id) takenBy[by] = (takenBy[by] ?? 0) + (hpB - hpA);
    }
    if (op.type === "heal" && !(op.payload as { companion?: string }).companion && c.hp.current > before.hp.current) {
      const n = c.hp.current - before.hp.current;
      healed += n;
      // A party member's healing ("party:<their character>"); the player's own otherwise.
      const by = op.author.startsWith("party:") ? op.author.slice(6) : op.author === "dm" ? "dm" : id;
      healingBy[by] = (healingBy[by] ?? 0) + n;
    }
    if (before.hp.current > 0 && c.hp.current === 0) downs += 1;
    if (["castSpell", "useAction", "spendResource", "spendSlot", "useItem", "useCharge"].includes(op.type)) spentOps.push(op);
  }
  const sheet = derive(c, reg);
  const spent: string[] = [];
  for (const op of spentOps) {
    const p = op.payload as Record<string, unknown>;
    if (op.type === "castSpell") {
      const sp = reg.find(String(p.spell), "spell");
      const lv = Number(p.level);
      const using = String(p.using);
      if (using === "none" && lv === 0) continue;
      spent.push(`${sp?.name ?? String(p.spell).replace(/^spell:/, "")}${lv > 0 ? ` (${ordinal(lv)} level${using === "pact" ? ", pact slot" : using === "slot" ? "" : `, ${using}`})` : ""}`);
    } else if (op.type === "useAction") {
      const ax = sheet.actions.find((a) => a.id === p.action);
      // Only what's limited (a feature with uses); the basic actions (Dash, Attack) aren't spent.
      if (ax?.cost || (!ax && !/^(dash|dodge|disengage|help|hide|ready|search|attack)$/.test(String(p.action)))) spent.push(ax?.name ?? String(p.action));
    } else if (op.type === "spendResource") {
      const r = sheet.resources.find((x) => x.id === p.resource);
      spent.push(`${r?.name ?? String(p.resource)}${Number(p.amount ?? 1) > 1 ? ` ×${p.amount}` : ""}`);
    }
  }
  // The same use several times: counted ("Action Surge ×2").
  const counts = new Map<string, number>();
  for (const s of spent) counts.set(s, (counts.get(s) ?? 0) + 1);
  return { id, name, taken, takenHits, healed, healingBy, takenBy, downs, spent: [...counts].map(([s, n]) => (n > 1 ? `${s} ×${n}` : s)), hpEnd: c.hp.current, hpMax: sheet.hpMax.total };
}

/** The whole summary: the characters' parts with what the log adds (damage dealt, highlights), and who fell. */
export function buildSummary(
  e: { campaign: string; round: number; startedAt: number; monsters: { key: string; name: string; down: boolean }[] },
  parts: ReturnType<typeof pcPart>[],
  log: LogEntry[],
  endedAt: number,
): CombatSummary {
  const healingDone: Record<string, number> = {};
  for (const p of parts) for (const [by, n] of Object.entries(p.healingBy)) if (by !== p.id) healingDone[by] = (healingDone[by] ?? 0) + n;
  const characters: PcPart[] = parts.map(({ healingBy: _own, takenBy: _by, ...p }) => {
    const mine = log.filter((l) => l.data?.from === p.id);
    // Its hits on the DM's monsters (a monster's own lines, on characters, aren't theirs).
    const hits = mine.filter((l) => (l.data?.amount ?? 0) > 0 && (l.data?.to ?? "m:").startsWith("m:"));
    return {
      ...p,
      // Healing given to the others (a party member's on them, from their logs).
      healing: healingDone[p.id] ?? 0,
      dealt: hits.reduce((n, l) => n + (l.data!.amount ?? 0), 0),
      dealtHits: hits.length,
      dealtAllies: parts.filter((o) => o.id !== p.id).reduce((n, o) => n + (o.takenBy[p.id] ?? 0), 0),
      crits: mine.filter((l) => l.data?.crit).length,
      nat1s: mine.filter((l) => l.data?.nat1).length,
    };
  });
  const name = (id?: string, fallback?: string) => fallback ?? characters.find((c) => c.id === id)?.name ?? e.monsters.find((m) => m.key === id)?.name ?? "someone";
  const highlights: string[] = [];
  for (const l of log.filter((x) => x.data?.crit)) highlights.push(`Critical hit: ${name(l.data!.from, l.data!.fromName)} on ${name(l.data!.to, l.data!.toName)}.`);
  for (const l of log.filter((x) => x.data?.nat1)) highlights.push(`A natural 1: ${name(l.data!.from, l.data!.fromName)}.`);
  const biggest = [...log].filter((l) => (l.data?.amount ?? 0) > 0).sort((a, b) => (b.data!.amount ?? 0) - (a.data!.amount ?? 0))[0];
  if (biggest) highlights.push(`The biggest hit: ${name(biggest.data!.from, biggest.data!.fromName)}, ${biggest.data!.amount} damage to ${name(biggest.data!.to, biggest.data!.toName)}.`);
  for (const l of log.filter((x) => x.data?.kill)) highlights.push(`The killing blow on ${name(l.data!.to, l.data!.toName)}: ${name(l.data!.from, l.data!.fromName)}.`);
  return {
    campaign: e.campaign,
    rounds: e.round,
    startedAt: e.startedAt,
    endedAt,
    monstersDown: e.monsters.filter((m) => m.down).map((m) => m.name),
    pcsDown: characters.filter((c) => c.downs > 0).map((c) => (c.downs > 1 ? `${c.name} (${c.downs} times)` : c.name)),
    characters,
    highlights,
    log: log.map((l) => l.text).slice(-300),
  };
}

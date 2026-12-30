import type { Operation } from "@dnd/schema";
import type { HistoryEntry } from "@dnd/store";
import { describeDmOp } from "./dmOps";
import type { RollRecord } from "./rolls";

/**
 * V1: what one character does to another (heals, damages, gives or ends an effect, temporary hit points…) shows in
 * both characters' Recent rolls, with no roll in it. The one who did it keeps a record of it (sent); the one it was
 * done to finds it in their own log (the changes another character, or the DM, made to them), so nothing is written
 * to anyone else's roll history.
 */

/** The changes that are one character doing something to another (what a party member or the DM sends). */
const CROSS = new Set(["damage", "heal", "setTempHp", "addEffect", "removeEffect", "addItem", "transform", "stabilize", "revive", "spendResource"]);

type Named = {
  effectName: (id: string) => string | undefined;
  endedName?: (instanceId: string) => string | undefined;
  /** Who a damage's `source` or an effect's `from` is (a character's id, a monster's key "m:…"): their name. */
  sourceName?: (source: string) => string | undefined;
  /** This character (its own damage and effects are not from anyone else). */
  self?: { id: string; name: string };
};

/** A few words for one change: "7 fire damage", "healed 5", "Bless", "stable". */
export function crossLabel(op: Pick<Operation, "type" | "payload">, n: Named): string {
  const p = op.payload as Record<string, unknown>;
  switch (op.type) {
    case "stabilize":
      return "stable";
    case "revive":
      return p.full ? "back to life (all hit points)" : `back to life (${Number(p.hp ?? 1)} hit point${Number(p.hp ?? 1) === 1 ? "" : "s"})`;
    case "spendResource":
      return `one use of ${String(p.resource ?? "a feature").replace(/-/g, " ")}`;
    case "transform":
      return "a new form";
    default:
      return describeDmOp(op, n.effectName, n.endedName);
  }
}

/** The number to show for it: damage or healing or temporary hit points (0: none, an effect). */
const amountOf = (ops: Pick<Operation, "type" | "payload">[]) => ops.filter((o) => o.type === "damage" || o.type === "heal" || o.type === "setTempHp").reduce((t, o) => t + Number((o.payload as { amount?: number }).amount ?? 0), 0);

function record(id: string, at: number, title: string, ops: Pick<Operation, "type" | "payload">[], n: Named, hp?: { before: number; after: number }): RollRecord {
  const byType: Record<string, number> = {};
  for (const o of ops) if (o.type === "damage") {
    const p = o.payload as { amount?: number; damageType?: string };
    byType[p.damageType ?? "damage"] = (byType[p.damageType ?? "damage"] ?? 0) + Number(p.amount ?? 0);
  }
  return {
    id,
    at,
    title,
    kind: "event",
    total: amountOf(ops),
    crit: false,
    fumble: false,
    physical: false,
    lines: [
      ...ops.map((o) => ({ source: crossLabel(o, n), detail: "", total: o.type === "damage" || o.type === "heal" || o.type === "setTempHp" ? Number((o.payload as { amount?: number }).amount ?? 0) : 0 })),
      ...(hp && hp.before !== hp.after ? [{ source: "Hit points", detail: `${hp.before} → ${hp.after}`, total: hp.after - hp.before }] : []),
    ],
    ...(Object.keys(byType).length ? { byType } : {}),
  };
}

/** The record the one who did it keeps: "To Δέος: healed 8". Only changes between characters count (none: nothing). */
export function sentEvent(targetName: string, ops: Pick<Operation, "type" | "payload">[], n: Named, at = Date.now()): RollRecord | undefined {
  const mine = ops.filter((o) => CROSS.has(o.type));
  if (!mine.length) return undefined;
  const what = mine.map((o) => crossLabel(o, n)).filter(Boolean);
  return record(crypto.randomUUID(), at, `To ${targetName}: ${what.join(", ") || "a change"}`, mine, n);
}

/** "party:Ωφίλιος" → Ωφίλιος; "dm" → the DM. Anyone else (the player, their own phone): not from another character. */
const whoOf = (author: string) => (author.startsWith("party:") ? author.slice("party:".length) || "a party member" : author === "dm" ? "the DM" : undefined);

/**
 * Who did this change to the character, if someone else did: whoever sent it (a party member, the DM), or, for one
 * this phone recorded itself (a save answered here, its damage and effect taken), the damage's source or the
 * effect's caster. With a key that keeps one sender's changes together.
 */
function senderOf(op: Operation, n: Named): { who: string; key: string } | undefined {
  const p = op.payload as { source?: unknown; from?: unknown; companion?: unknown };
  const sent = whoOf(op.author);
  if (sent) {
    if (!CROSS.has(op.type)) return undefined;
    // The DM's monster's damage (sent by the DM's phone): by the monster's name.
    const by = op.type === "damage" && typeof p.source === "string" && p.source.startsWith("m:") ? n.sourceName?.(p.source) : undefined;
    return by ? { who: by, key: `src:${by}` } : { who: sent, key: op.author };
  }
  if (op.type === "damage" && typeof p.source === "string" && p.source && p.source !== n.self?.id && !p.companion) {
    const name = n.sourceName?.(p.source) ?? (p.source.startsWith("m:hz-") ? "the map" : p.source.startsWith("m:") ? "a monster" : undefined);
    return name ? { who: name, key: `src:${name}` } : undefined;
  }
  if (op.type === "addEffect" && typeof p.from === "string" && p.from && p.from !== n.self?.id) {
    const name = n.sourceName?.(p.from) ?? (/^(.+?)'s\s/.exec(p.from)?.[1] || undefined);
    if (!name || name === n.self?.name) return undefined;
    return { who: name, key: `src:${name}` };
  }
  return undefined;
}
const msOf = (at: string) => Number(at.slice(0, 13)) || 0;

/**
 * The changes others made to this character, from its log: one record for each send (the changes one sender made
 * together, within a few seconds), newest first. "From Ωφίλιος: healed 8", with the hit points they moved.
 */
export function receivedEvents(history: readonly HistoryEntry[], given: Named): RollRecord[] {
  // An effect ended by someone else: named by what put it on (in this log), when the caller can't say.
  const added = new Map<string, string>();
  for (const h of history)
    if (h.op.type === "addEffect") {
      const p = h.op.payload as { instanceId?: string; effect?: string; custom?: { name?: string } };
      if (p.instanceId) added.set(p.instanceId, p.custom?.name ?? given.effectName(String(p.effect)) ?? "an effect");
    }
  const n: Named = { ...given, endedName: (i) => given.endedName?.(i) ?? added.get(i) };
  const out: RollRecord[] = [];
  let group: { who: string; author: string; at: number; entries: HistoryEntry[] } | undefined;
  const flush = () => {
    if (!group) return;
    const ops = group.entries.map((h) => h.op);
    const hps = group.entries.flatMap((h) => (h.hp ? [h.hp] : []));
    const hp = hps.length ? { before: hps[0]!.before, after: hps.at(-1)!.after } : undefined;
    const what = ops.map((o) => crossLabel(o, n)).filter(Boolean);
    out.push(record(`from:${ops[0]!.id}`, group.at, `From ${group.who}: ${what.join(", ") || "a change"}`, ops, n, hp));
    group = undefined;
  };
  for (const h of history) {
    const from = senderOf(h.op, n);
    if (!from) {
      flush();
      continue;
    }
    const at = msOf(h.op.at);
    if (group && group.author === from.key && at - group.at < 5000) group.entries.push(h);
    else {
      flush();
      group = { who: from.who, author: from.key, at, entries: [h] };
    }
  }
  flush();
  return out.reverse();
}

/** The roll history with what others did to this character, newest first. */
export function withReceived(rolls: readonly RollRecord[], history: readonly HistoryEntry[], n: Named): RollRecord[] {
  const got = receivedEvents(history, n);
  if (!got.length) return [...rolls];
  return [...rolls, ...got].sort((a, b) => b.at - a.at);
}

import { useCallback, useEffect, useRef, useState } from "react";
import type { Ability } from "@dnd/schema";
import { Cloud, type PartyAsk } from "./cloud";
import type { RollRecord } from "./rolls";

/** How long the target's player has to answer, in seconds (the server holds the same). */
export const ASK_SECONDS = 20;
/** After the time is up, the caster's app waits this long more before rolling, so the target's own app goes first. */
export const ASK_GRACE_MS = 4000;

/** A spell behind an ask: Counterspell needs its level. */
export interface AskSpell {
  id: string;
  name: string;
  level: number;
}

/** A save a party member is asked to make: what happens on a failure and on a success. */
export interface AskSave {
  kind: "save";
  /** "Sacred Flame". */
  what: string;
  ability: Ability;
  dc: number;
  spell?: AskSpell;
  /** Damage on a failure, as rolled by the caster; on a success, half or none. */
  damage?: { amount: number; type?: string }[];
  onSuccess?: "half" | "none" | "other";
  magical?: boolean;
  /** An effect on a failure (Hold Person), with the caster's concentration when it has one. */
  effect?: { instanceId: string; effect: string; name: string; from: string; castLevel?: number; choice?: string; concentration?: boolean };
}

/** An attack on a party member: it hits as rolled unless a reaction changes that (Shield), and its damage can be halved (Uncanny Dodge). */
export interface AskAttack {
  kind: "attack";
  what: string;
  total: number;
  crit: boolean;
  natural?: number;
  ac: number;
  spell?: AskSpell;
}

export type AskBody = AskSave | AskAttack;

/** A reaction or feature used on an ask. */
export interface AskUsed {
  id: string;
  name: string;
  /** What it did, in a few words ("AC 23", "halves the damage", "the spell fails"). */
  said?: string;
}

export interface AskAnswer {
  /** Rolled by the app (the time ran out). */
  auto?: boolean;
  /** The save, as rolled. */
  roll?: RollRecord;
  success?: boolean;
  /** The target has Evasion (a Dexterity save for half damage: none on a success, half on a failure). */
  evasion?: boolean;
  /** Counterspell worked: nothing happens. */
  countered?: boolean;
  /** An attack: its AC after reactions, whether it hits, and whether the damage is halved. */
  ac?: number;
  hit?: boolean;
  halve?: boolean;
  used: AskUsed[];
}

export interface Ask extends PartyAsk {
  body: AskBody;
  answer?: AskAnswer;
}

/** The parts of the damage that land: all on a failure, half (rounded down) on a success that halves, none otherwise. */
export function saveDamage(body: AskSave, success: boolean, evasion = false): { amount: number; type?: string }[] {
  if (!body.damage) return [];
  // Evasion: a Dexterity save for half damage takes none on a success and half on a failure.
  const evades = evasion && body.ability === "dex" && body.onSuccess === "half";
  if (evades && success) return [];
  if (!success && !evades) return body.damage.filter((d) => d.amount > 0);
  if (!evades && body.onSuccess !== "half") return [];
  // Halved as one total, shared back over the types: each its half, the odd point to the first.
  const parts = body.damage.filter((d) => d.amount > 0);
  const half = Math.floor(parts.reduce((n, d) => n + d.amount, 0) / 2);
  const out = parts.map((d) => ({ amount: Math.floor(d.amount / 2), ...(d.type ? { type: d.type } : {}) }));
  if (out.length) out[0]!.amount += half - out.reduce((n, d) => n + d.amount, 0);
  return out.filter((d) => d.amount > 0);
}

/** An attack's damage after the target's reactions: halved as one total when it says so. */
export function attackDamage(parts: { amount: number; type?: string }[], halve: boolean): { amount: number; type?: string }[] {
  if (!halve) return parts;
  return saveDamage({ kind: "save", what: "", ability: "dex", dc: 0, damage: parts, onSuccess: "half" }, true);
}

/** Evasion on this sheet (a rogue's or monk's, or a ranger's Superior Hunter's Defense): its note on Dexterity saves. */
export function hasEvasion(sheet: { saves: { dex: { notes?: string[] } } }): boolean {
  return (sheet.saves.dex.notes ?? []).some((n) => /^Evasion\b/.test(n));
}

/** Whether an attack hits against this AC: a 20 always does, a 1 never. */
export function attackHits(a: Pick<AskAttack, "total" | "crit" | "natural">, ac: number): boolean {
  if (a.crit) return true;
  if (a.natural === 1) return false;
  return a.total >= ac;
}

/** A save rolled by the app: a d20 (two with advantage or disadvantage) plus the bonus and its dice (Bless). */
export function autoSave(
  base: { total: number; dice: { label: string; dice: string }[]; advantage: string[]; disadvantage: string[]; autoFail?: string[] },
  title: string,
  dc: number,
  rng: () => number = Math.random,
): { record: RollRecord; success: boolean } {
  const d = (sides: number) => 1 + Math.floor(rng() * sides);
  const adv = base.advantage.length > 0;
  const dis = base.disadvantage.length > 0;
  const a = d(20);
  const b = adv !== dis ? d(20) : undefined;
  const nat = b === undefined ? a : adv ? Math.max(a, b) : Math.min(a, b);
  const lines: RollRecord["lines"] = [{ source: b === undefined ? "d20" : adv ? "d20 with advantage" : "d20 with disadvantage", detail: b === undefined ? String(a) : `${a}, ${b}`, total: nat }];
  if (base.total) lines.push({ source: "Save bonus", detail: "", total: base.total });
  let total = nat + base.total;
  for (const p of base.dice) {
    const m = /^(\d*)d(\d+)$/.exec(p.dice.trim());
    if (!m) continue;
    const faces = Array.from({ length: Number(m[1] || 1) }, () => d(Number(m[2])));
    const n = faces.reduce((x, y) => x + y, 0);
    total += n;
    lines.push({ source: p.label, detail: faces.join(", "), total: n });
  }
  const failsAnyway = (base.autoFail ?? []).length > 0;
  if (failsAnyway) lines.push({ source: `Fails anyway: ${base.autoFail!.join(", ")}`, detail: "", total: 0 });
  const record: RollRecord = {
    id: crypto.randomUUID(),
    at: Date.now(),
    title: `${title} (DC ${dc}), rolled by the app`,
    kind: "d20",
    total,
    natural: nat,
    d20s: b === undefined ? [a] : [a, b],
    crit: false,
    fumble: false,
    physical: false,
    lines,
  };
  return { record, success: !failsAnyway && total >= dc };
}

/** "Sacred Flame: Dexterity save 9 vs DC 13, failed: 7 radiant damage." */
export function describeAnswer(a: Ask, abilityName: (ab: Ability) => string): string {
  const ans = a.answer;
  if (!ans) return `${a.targetName} hasn't answered yet.`;
  const evaded = ans.evasion && a.body.kind === "save" && a.body.ability === "dex" && a.body.onSuccess === "half" ? " (Evasion)" : "";
  const used = ans.used.length ? ` ${a.targetName} used ${ans.used.map((u) => (u.said ? `${u.name} (${u.said})` : u.name)).join(", ")}.` : "";
  if (ans.countered) return `${a.body.what}: countered by ${a.targetName}. Nothing happens.`;
  if (a.body.kind === "attack") {
    const hit = ans.hit ?? attackHits(a.body, ans.ac ?? a.body.ac);
    return `${a.body.what} against ${a.targetName}: ${hit ? (a.body.crit ? "a critical hit" : "hits") : "misses"} (AC ${ans.ac ?? a.body.ac}).${used}${hit && ans.halve ? " The damage is halved." : ""}`;
  }
  const b = a.body;
  const dmg = ans.success !== undefined ? saveDamage(b, ans.success, ans.evasion) : [];
  const dmgText = dmg.length ? `: ${dmg.map((d) => `${d.amount}${d.type ? ` ${d.type}` : ""}`).join(" + ")} damage` : b.damage && ans.success ? ": no damage" : "";
  const eff = b.effect && ans.success === false ? `, ${b.effect.name} takes hold` : "";
  const roll = ans.roll ? ` ${ans.roll.total}` : "";
  return `${b.what}: ${a.targetName}'s ${abilityName(b.ability)} save${roll} vs DC ${b.dc}, ${ans.success ? "succeeded" : "failed"}${ans.auto ? " (rolled by the app)" : ""}${dmgText}${evaded}${eff}.${used}`;
}

const api = new Cloud();

export interface PartyAsks {
  asks: Ask[];
  /** The server's clock minus this device's, so countdowns agree across phones. */
  skew: number;
  create: (from: string, target: string, body: AskBody) => Promise<Ask | string>;
  answer: (id: string, side: "target" | "from", answer: AskAnswer) => Promise<{ ask: Ask; accepted: boolean } | string>;
  seen: (id: string, side: "target" | "from") => Promise<void>;
  refresh: () => Promise<void>;
}

/**
 * Asks between party members: fetched every 3 seconds while the app is open and one of this device's
 * characters is in a campaign with someone else (and when the app comes back to the front).
 */
export function usePartyAsks(on: boolean): PartyAsks {
  const [asks, setAsks] = useState<Ask[]>([]);
  const [skew, setSkew] = useState(0);
  const busy = useRef(false);
  const refresh = useCallback(async () => {
    if (!on || busy.current) return;
    busy.current = true;
    try {
      const r = await api.asks();
      if (typeof r === "object") {
        setAsks(r.asks as Ask[]);
        setSkew(r.now - Date.now());
      }
    } finally {
      busy.current = false;
    }
  }, [on]);
  useEffect(() => {
    if (!on) {
      setAsks([]);
      return;
    }
    void refresh();
    const every = setInterval(() => document.visibilityState === "visible" && void refresh(), 3000);
    const visible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [on, refresh]);
  const merge = (a: Ask) => setAsks((list) => (list.some((x) => x.id === a.id) ? list.map((x) => (x.id === a.id ? a : x)) : [...list, a]));
  const create = useCallback(async (from: string, target: string, body: AskBody) => {
    const r = await api.ask(from, target, body.kind, body);
    if ("error" in r) return r.error;
    merge(r.ask as Ask);
    return r.ask as Ask;
  }, []);
  const answer = useCallback(async (id: string, side: "target" | "from", ans: AskAnswer) => {
    const r = await api.answerAsk(id, side, ans);
    if ("error" in r) return r.error;
    merge(r.ask as Ask);
    return { ask: r.ask as Ask, accepted: r.accepted };
  }, []);
  const seen = useCallback(async (id: string, side: "target" | "from") => {
    setAsks((list) => list.map((x) => (x.id === id ? { ...x, ...(side === "target" ? { targetSeen: true } : { fromSeen: true }) } : x)));
    await api.askSeen(id, side);
  }, []);
  return { asks, skew, create, answer, seen, refresh };
}

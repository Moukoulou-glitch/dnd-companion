import { useSyncExternalStore } from "react";
import type { CreatureDef } from "@dnd/schema";
import type { Encounter, EncounterEntry } from "./cloud";

/**
 * L1: legendary actions are taken at the end of another creature's turn. When the turn moves on, each legendary
 * creature still standing with some left (not the one whose turn it was) is asked: one of its options (its cost
 * taken off), or not now. Kept on this phone, for the DM, across the Combat page and the combat bubble.
 */

/** Its cost, from its name: "Bite (Costs 2 Actions)" → 2; otherwise 1. */
export function legendaryCost(name: string): number {
  const m = /\(costs?\s+(\d+)\s+actions?\)/i.exec(name);
  return m ? Math.max(1, Number(m[1])) : 1;
}

export interface LegendaryOption {
  name: string;
  text: string;
  cost: number;
}

/** Its legendary options, from its stat block (none: the DM's counter only, "one legendary action"). */
export function legendaryOptions(def: Pick<CreatureDef, "legendary"> | undefined): LegendaryOption[] {
  return (def?.legendary?.actions ?? []).map((a) => ({ name: a.name, text: a.text, cost: legendaryCost(a.name) }));
}

/** Conditions that stop it from taking any action (legendary ones too). */
const STOPPED = ["incapacitated", "paralyzed", "petrified", "stunned", "unconscious"];

/** Who can take a legendary action now that this creature's turn ended. */
export function legendaryCandidates(e: Pick<Encounter, "order">, ended: string): EncounterEntry[] {
  return e.order.filter((x) => x.kind === "monster" && x.key !== ended && (x.laMax ?? 0) > 0 && (x.laLeft ?? 0) > 0 && (x.hp ?? 0) > 0 && !(x.conditions ?? []).some((c) => STOPPED.includes(c.toLowerCase())));
}

export interface TurnEnd {
  /** The creature whose turn just ended, and its name. */
  ended: string;
  endedName: string;
  /** The turn it moved to, and the round (a newer move replaces this one). */
  turn: string;
  round: number;
  /** The legendary creatures already answered (used one, or not now). */
  done: string[];
}

const last = new Map<string, string | null>();
let pending: Record<string, TurnEnd> = {};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/**
 * The combats as last seen (the bubble's poll, the Combat page's): a turn that moved on since is a turn that ended.
 * The first sight of a combat only notes where it is.
 */
export function noteTurns(encounters: Pick<Encounter, "id" | "turn" | "round" | "order">[]): void {
  let changed = false;
  const ids = new Set(encounters.map((e) => e.id));
  for (const id of Object.keys(pending))
    if (!ids.has(id)) {
      const { [id]: _gone, ...rest } = pending;
      pending = rest;
      changed = true;
    }
  for (const id of [...last.keys()]) if (!ids.has(id)) last.delete(id);
  for (const e of encounters) {
    const was = last.get(e.id);
    last.set(e.id, e.turn);
    if (was === undefined || was === e.turn || !was || !e.turn) continue;
    pending = { ...pending, [e.id]: { ended: was, endedName: e.order.find((x) => x.key === was)?.name ?? "that creature", turn: e.turn, round: e.round, done: [] } };
    changed = true;
  }
  if (changed) emit();
}

/** A legendary creature answered (or all of them: `key` left out). */
export function answerTurnEnd(encId: string, key?: string): void {
  const p = pending[encId];
  if (!p) return;
  if (key === undefined) {
    const { [encId]: _gone, ...rest } = pending;
    pending = rest;
  } else pending = { ...pending, [encId]: { ...p, done: [...p.done, key] } };
  emit();
}

/** For tests: forget every combat. */
export function resetTurnEnds(): void {
  last.clear();
  pending = {};
  emit();
}

export const turnEnds = () => pending;

export function useTurnEnds(): Record<string, TurnEnd> {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pending,
  );
}

/** Who is still to be asked, for this combat as the DM sees it. */
export function stillToAsk(e: Pick<Encounter, "id" | "order" | "turn">, p: TurnEnd | undefined): EncounterEntry[] {
  if (!p || p.turn !== e.turn) return [];
  return legendaryCandidates(e, p.ended).filter((x) => !p.done.includes(x.key));
}

/** L1: an option's cost as it stands ("While she is below 60 hit points, Bite costs 1 legendary action"). */
export function costNow(o: LegendaryOption, hp: number): number {
  const m = /below (\d+) hit points,?[^.]*?\bcosts? (\d+) legendary actions?/i.exec(o.text);
  return m && hp < Number(m[1]) ? Math.max(1, Number(m[2])) : o.cost;
}
/**
 * A legendary action taken at the end of a turn, and paid there: asking its save afterwards, in the same turn, doesn't
 * take it again. Kept in the browser, since a window on the tabletop is another copy of the app.
 */
const PAID = "dnd-la-paid";
const paidFor = (e: Pick<Encounter, "id" | "round" | "turn">, key: string, name: string) => `${e.id}|${e.round}|${e.turn}|${key}|${bareName(name).toLowerCase()}`;
export function payLegendary(e: Pick<Encounter, "id" | "round" | "turn">, key: string, name: string): void {
  try {
    localStorage.setItem(PAID, paidFor(e, key, name));
  } catch {
    // Then it's asked for again: the DM sees it, and can take the tick off.
  }
}
export function legendaryPaid(e: Pick<Encounter, "id" | "round" | "turn">, key: string, name: string): boolean {
  try {
    return localStorage.getItem(PAID) === paidFor(e, key, name);
  } catch {
    return false;
  }
}
/** The option's name without its cost: "Bite (Costs 2 Actions)" → Bite. */
export const bareName = (n: string) => n.replace(/\s*\(costs?[^)]*\)/i, "").trim();


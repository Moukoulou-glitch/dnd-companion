/** What's left of a creature's turn, as the companion keeps it: a character's in its sheet, a monster's in the combat. */
import { z } from "zod";
import type { Fighter } from "@dnd/vtt-contract";

/** A character's turn, from its sheet. */
export const Turn = z.object({
  /** Its turn is open there (the player's app opens it when it hears of it). */
  on: z.boolean(),
  /** Its turns so far, by its own count. */
  round: z.number().int().min(0).max(10_000),
  /** Actions left (Action Surge adds one; an Attack action not finished counts), bonus action and reaction. */
  action: z.number().int().min(0).max(20),
  bonus: z.boolean(),
  reaction: z.boolean(),
  /** Feet moved and Dashes taken, by the sheet. */
  moved: z.number().int().min(0).max(100_000),
  dashes: z.number().int().min(0).max(1000),
});
export type Turn = z.infer<typeof Turn>;

export const KINDS = ["action", "bonus", "reaction"] as const;
export const Kind = z.enum(KINDS);
export type Kind = z.infer<typeof Kind>;
export const KIND_NAMES: Record<Kind, string> = { action: "Action", bonus: "Bonus action", reaction: "Reaction" };
/** What's still to be used: true; used: false; not said of: no word. */
export type Marks = Partial<Record<Kind, boolean>>;

interface Sheet {
  myTurn: boolean;
  round: number;
  action: number;
  extraActions: number;
  attacks: number;
  bonus: number;
  reaction: number;
  moved: number;
  dashes: number;
}
export const turnOf = (cb: Sheet, attacksPerAction: number): Turn => ({
  on: cb.myTurn,
  round: cb.round,
  action: Math.max(0, 1 + cb.extraActions - cb.action) + (cb.attacks > 0 && cb.attacks < attacksPerAction ? 1 : 0),
  bonus: cb.bonus === 0,
  reaction: cb.reaction === 0,
  moved: cb.moved,
  dashes: cb.dashes,
});
/** All of it on its own turn; between turns, only the reaction is any use. `round`: the combat's. */
export function marksOf(t: Turn | undefined, up: boolean, round: number): Marks | undefined {
  if (!t) return undefined;
  // Its turn has come, and its player's phone hasn't heard yet: what's there is of the turn before.
  if (up && !t.on && t.round < round) return { action: true, bonus: true, reaction: true };
  return up ? { action: t.action > 0, bonus: t.bonus, reaction: t.reaction } : { reaction: t.reaction };
}
export const monsterMarks = (used: Fighter["used"], up: boolean): Marks => ({ ...(up ? { action: !used?.action, bonus: !used?.bonus } : {}), reaction: !used?.reaction });
/** "Left: action, reaction". */
export const inWords = (m: Marks) => {
  const left = KINDS.filter((k) => m[k]).map((k) => KIND_NAMES[k].toLowerCase());
  return `Left: ${left.join(", ") || "nothing"}`;
};

/** A turn as counted on the map and on the sheet: what the last look at both had. */
export interface Paired {
  turn: string;
  spent: number;
  dash: number;
  dashes: number;
}
/**
 * What brings the map and the sheet together. Whichever changed since the last look is followed; at the first look,
 * the more dashes. The feet are the map's: at each move there, the sheet's become the same (never added twice).
 */
export function pair(last: Paired | undefined, turn: string, map: { spent: number; dash: number } | undefined, sheet: Pick<Turn, "moved" | "dashes">): { now: Paired; /** For the map. */ dash?: number; /** For the sheet. */ walk?: { moved: number; dashes: number } } {
  const was = last?.turn === turn ? last : undefined;
  const [d, c] = [map?.dash ?? 0, sheet.dashes];
  const dash = !was ? Math.max(d, c) : d !== was.dash ? d : c !== was.dashes ? c : d;
  const spent = map?.spent ?? 0;
  const moved = map && spent !== (was?.spent ?? 0) ? spent : sheet.moved;
  return { now: { turn, spent, dash: d, dashes: c }, ...(dash !== d ? { dash } : {}), ...(dash !== c || moved !== sheet.moved ? { walk: { moved, dashes: dash } } : {}) };
}

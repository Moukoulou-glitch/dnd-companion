/**
 * N1: a character's turns in the DM's combat, followed by its player's app. The app looks every few seconds, and a
 * phone sleeps: turns can begin and end between two looks. They still count (effects run down, the reaction is back).
 */
export interface TurnSeen {
  /** The combat, where it stood ("round:turn") and how many of this character's turns had begun. */
  e: string;
  now: string;
  mine: boolean;
  begun: number;
}
interface Fight {
  id: string;
  round: number;
  turn: string | null;
  order: { key: string }[];
}

/** How many of this one's turns have begun, by the DM's order (a turn it's on now counts). */
export function turnsBegun(e: Fight, key: string): number {
  const at = e.order.findIndex((o) => o.key === e.turn);
  const me = e.order.findIndex((o) => o.key === key);
  if (at < 0 || me < 0) return 0;
  return at >= me ? e.round : e.round - 1;
}
export const turnSeen = (e: Fight, key: string): TurnSeen => ({ e: e.id, now: `${e.round}:${e.turn ?? ""}`, mine: e.turn === key, begun: turnsBegun(e, key) });

export interface TurnSteps {
  /** End the turn that's open here. */
  end: boolean;
  /** Whole turns that came and went unseen. */
  missed: number;
  /** Its turn begins. */
  start: boolean;
}
/** What to do here, from what was seen last to now. `open`: its turn is open here; `taken`: turns counted here so far. */
export function turnSteps(was: TurnSeen | undefined, now: TurnSeen, open: boolean, taken: number): TurnSteps {
  const none = { end: false, missed: 0, start: false };
  if (!was || was.e !== now.e) return { ...none, start: now.mine && !open };
  if (was.now === now.now) return none;
  const diff = now.begun - was.begun;
  // The DM went back: a turn open here stays open (it comes round again, and counts once).
  if (diff < 0) return { ...none, start: now.mine && !open };
  // Open because its player started it before the DM got to it: it's the one that's beginning.
  const early = open && !was.mine;
  const end = open && (early ? diff > 0 && !now.mine : !now.mine || diff > 0);
  const missed = Math.max(0, Math.min(diff - (now.mine ? 1 : 0) - (early && !now.mine ? 1 : 0), now.begun - (now.mine ? 1 : 0) - taken, 20));
  return { end, missed, start: now.mine && (!open || end) };
}

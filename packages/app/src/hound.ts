/**
 * The Hound of Ill Omen (XGtE p. 50): it's sent after one creature. That one has disadvantage on saves against its
 * summoner's spells while the hound is within 5 feet of it, and when it drops to 0 hit points the hound is gone.
 */
import { besideId } from "@dnd/vtt-contract";
import type { Character } from "@dnd/schema";
import { nearNow } from "./near";
import type { AskBody } from "./partyAsks";

export const HOUND = "hound-of-ill-omen";
/** Kept as what was chosen when it was called: who (a character's id, a monster's key, or nothing for one the app doesn't have), and their name. */
export const quarryChoice = (t: { id: string; name: string }) => `${t.id}|${t.name}`;
export interface Quarry {
  /** The hound's own time on the sheet. */
  effect: string;
  id: string;
  name: string;
}
export function quarryOf(c: Pick<Character, "effects"> | undefined | null): Quarry | undefined {
  const e = c?.effects.find((x) => x.companion === HOUND);
  const cut = e?.choice?.indexOf("|") ?? -1;
  return e && cut >= 0 ? { effect: e.id, id: e.choice!.slice(0, cut), name: e.choice!.slice(cut + 1) } : undefined;
}
/** A save against a spell of its summoner's, by the one it's after: harder with the hound beside it, by the map. */
export async function hounded<B extends AskBody>(c: Pick<Character, "id" | "effects">, target: string, body: B, near = nearNow): Promise<B> {
  const q = quarryOf(c);
  const to = target.replace(/^party:/, "");
  if (body.kind !== "save" || !body.spell || !q?.id || q.id !== to) return body;
  const d = (await near(besideId(c.id, `c.${HOUND}`)).catch(() => ({}) as Awaited<ReturnType<typeof nearNow>>))[to];
  return d && d.feet <= 5 ? { ...body, hindered: "Hound of Ill Omen" } : body;
}

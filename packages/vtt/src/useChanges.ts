import { useRef, useState } from "react";
import { api, ApiError } from "./api";
import type { Change, Worked } from "./shared/numbers";
import { asError } from "./useLoaded";

/** Something sent to a character, as the DM reads it, till the next one. */
export interface Sent {
  character: string;
  text: string;
  notes: string[];
  /** What to undo (none: undone, or nothing changed). */
  ops: string[];
}
const hp = (g: { hp: number; temp: number }) => `${g.hp}${g.temp ? ` + ${g.temp}` : ""}`;

/**
 * What the DM does to a character from its token. The companion's rules work it out here; what's sent is the change
 * itself, added to the character's log, so nothing the player did meanwhile is lost and it can be undone.
 */
export function useChanges(campaign: string, work: (character: string, change: Change) => Promise<Worked | undefined>, now: () => void, failed: (e: ApiError) => void) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Sent>();
  const going = useRef(false);
  const once = async (go: () => Promise<boolean>): Promise<boolean> => {
    if (going.current) return false;
    going.current = true;
    setBusy(true);
    try {
      return await go();
    } catch (e) {
      failed(asError(e));
      return false;
    } finally {
      going.current = false;
      setBusy(false);
    }
  };
  const act = (character: string, name: string, change: Change) =>
    once(async () => {
      const w = await work(character, change);
      if (!w) throw new Error("This character can't be read here. Nothing was sent: change it in the Companion.");
      const what = change.do === "damage" ? `${change.amount}${change.type ? ` ${change.type}` : ""} damage` : change.do === "heal" ? `${change.amount} healing` : change.do === "temp" ? `${change.amount} temporary hit points` : change.on ? change.name : `no longer ${change.name}`;
      // An answer lost on the way: the same changes again, which count once.
      for (let tries = 1; w.ops.length; tries++) {
        try {
          await api.changeCharacter(campaign, character, w.ops);
          break;
        } catch (e) {
          if (tries === 3 || !(e instanceof ApiError) || !["offline", "companion-down", "error"].includes(e.code)) throw e;
          await new Promise((r) => setTimeout(r, 600 * tries));
        }
      }
      setSent({ character, text: `${name}: ${what}.${hp(w.before) === hp(w.after) ? "" : ` ${hp(w.before)} → ${hp(w.after)} HP.`}`, notes: w.notes, ops: w.ops.map((o) => o.id) });
      now();
      return true;
    });
  const undo = () =>
    once(async () => {
      if (!sent?.ops.length) return false;
      await api.takeBack(campaign, sent.character, sent.ops);
      setSent({ ...sent, text: `Undone: ${sent.text.split(".")[0]}.`, notes: [], ops: [] });
      now();
      return true;
    });
  return { act, undo, busy, sent };
}
export type Changes = ReturnType<typeof useChanges>;

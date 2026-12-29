/**
 * How far everyone is from someone, by the map on the tabletop: beside each one who may be a target, and said when an
 * attack or a spell doesn't reach. It warns and nothing more: the map may be behind the story.
 */
import { useEffect, useRef, useState } from "react";
import { MessagesApi } from "./cloud";
import { awake, onNews } from "./frame";

/** By a character's id or a monster's key. `up`: how much higher (lower: less than 0), in `feet` already. */
export type Near = Record<string, { feet: number; up?: number }>;
export const NOWHERE: Near = {};

/** How far an attack or a spell goes, in feet; `long`: past `feet`, at disadvantage. */
export interface Reach {
  feet: number;
  long?: number;
  /** A ranged attack: someone beside the one who makes it is in its way (PHB p. 195). */
  ranged?: boolean;
}
/** "80/320 ft.", "reach 10 ft.", "120 feet", "Touch". Nothing for "Self", "Sight" and the like. */
export function reachIn(text: string | undefined, ranged = false): Reach | undefined {
  if (!text) return undefined;
  if (/^\s*touch\b/i.test(text)) return { feet: 5 };
  if (/^\s*self\b/i.test(text)) return undefined;
  const two = /(\d+)\s*\/\s*(\d+)/.exec(text);
  if (two) return { feet: Number(two[1]), long: Number(two[2]), ranged: true };
  const one = /(\d+)\s*(?:-\s*)?f(?:ee|oo)?t/i.exec(text);
  return one ? { feet: Number(one[1]), ...(ranged ? { ranged } : {}) } : undefined;
}
/** What's to be said of someone so far away (none: it reaches them). */
export function farther(feet: number, r: Reach | undefined): string | undefined {
  if (!r || feet <= r.feet) return undefined;
  return r.long && feet <= r.long ? `long range (past ${r.feet} ft): disadvantage` : `out of ${r.feet <= 10 && !r.ranged ? "reach" : "range"} (${r.long ?? r.feet} ft)`;
}
/** Of these foes, one beside whoever makes a ranged attack. */
export const beside = (near: Near, foes: readonly { id: string; name: string }[], r: Reach | undefined) => (r?.ranged ? foes.find((f) => (near[f.id]?.feet ?? 99) <= 5) : undefined);

const api = new MessagesApi();
const EVERY_MS = 5000;
/** With no map open, or nobody of theirs on it. */
const NONE_MS = 60_000;
/** Those around `from` (none: nobody's asked), as they move. */
export function useNear(from: string | undefined): Near {
  const [near, setNear] = useState<{ from: string; of: Near }>();
  const busy = useRef(false);
  useEffect(() => {
    if (!from) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      if (busy.current) return;
      clearTimeout(timer);
      busy.current = true;
      let wait = EVERY_MS;
      try {
        if (awake()) {
          const r = await api.near(from);
          // An older server, or none: as if there were no map.
          const of = "error" in r ? null : r.near;
          if (!of) wait = NONE_MS;
          if (!gone) setNear((was) => (was?.from === from && JSON.stringify(was.of) === JSON.stringify(of ?? NOWHERE) ? was : { from, of: of ?? NOWHERE }));
        }
      } finally {
        busy.current = false;
        if (!gone) timer = setTimeout(() => void ask(), wait);
      }
    };
    void ask();
    const off = onNews("moved", () => void ask());
    return () => {
      gone = true;
      clearTimeout(timer);
      off();
    };
  }, [from]);
  return near && near.from === from ? near.of : NOWHERE;
}
/** Once, now (none: no map, or no answer). */
export async function nearNow(from: string): Promise<Near> {
  const r = await api.near(from);
  return "error" in r ? NOWHERE : (r.near ?? NOWHERE);
}

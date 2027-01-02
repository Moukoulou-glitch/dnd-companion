/**
 * How far everyone is from someone, by the map on the tabletop: beside each one who may be a target, and said when an
 * attack or a spell doesn't reach. It warns and nothing more: the map may be behind the story.
 */
import { useEffect, useRef, useState } from "react";
import { besideId, WEAPON } from "@dnd/vtt-contract";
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
/** How far a weapon's or a creature's attack goes, and in words. A stat block's own ("Range 150 ft.", "Reach 10 ft.") comes in its note. */
export function attackReach(a: { mode: "melee" | "ranged" | "thrown"; range?: [number, number] | undefined; properties: string[]; reach?: string | undefined; note?: string | undefined }): { reach: Reach | undefined; range: string } {
  if (a.range) return { reach: { feet: a.range[0], long: a.range[1], ranged: true }, range: `range (${a.range[0]}/${a.range[1]} ft)` };
  const far = a.mode !== "melee";
  // "Reach 5 ft. or range 30/120 ft.": the part for how it's made.
  const parts = (a.reach ?? (/^\s*(reach|range)\s/i.test(a.note ?? "") ? a.note : undefined))?.split(/\s+or\s+(?=range)/i) ?? [];
  const said = reachIn((far ? parts.at(-1) : parts[0])?.replace(/^(\s*(reach|range)\s+)+/i, ""), far);
  if (said) return { reach: said, range: `${far ? "range" : "reach"} (${said.feet}${said.long ? `/${said.long}` : ""} ft)` };
  // One that shoots, with nothing said of how far: not known, rather than 5 ft.
  if (far) return { reach: undefined, range: "range" };
  const feet = a.properties.includes("reach") ? 10 : 5;
  return { reach: { feet }, range: `reach (${feet} ft)` };
}
/** On the map: a character, or the one of theirs that attacks (as the tabletop names them, `besideId`). */
export const standsAs = (character: string, by?: { summon?: string | undefined; companion?: string | undefined }) => (by?.summon ? besideId(character, `s.${by.summon}`) : by?.companion ? besideId(character, `c.${by.companion}`) : character);
/** A Spiritual Weapon strikes from where it floats, those within 5 feet of it; till it's on the map, nothing's said. */
export const weaponStands = (character: string) => ({ from: besideId(character, WEAPON), reach: { feet: 5 } });
/** The same, of one picked as a target ("party:x", "summon:y", or a companion's own id). */
export const pickedAs = (character: string | undefined, t: { id: string; party?: unknown }) => (t.party ? t.id.replace(/^party:/, "") : !character ? t.id : t.id.startsWith("summon:") ? standsAs(character, { summon: t.id.slice(7) }) : standsAs(character, { companion: t.id }));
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
/** Who stands in a spell of theirs on the map, and who is there to be seen (none: no map, or not known yet), as they move. */
export function useCaught(from: string | undefined, spell: string): { inside?: string[]; seen: string[] } | undefined {
  const key = `${from} ${spell}`;
  /** Of which spell it's said: one just begun hasn't the last one's. */
  const [caught, setCaught] = useState<{ key: string; of?: { inside?: string[]; seen: string[] } | undefined }>();
  useEffect(() => {
    if (!from) return;
    let gone = false;
    let busy = false;
    const ask = async () => {
      if (busy || !awake()) return;
      busy = true;
      try {
        const r = await api.caught(from, spell);
        const c = "error" in r ? undefined : (r.caught ?? undefined);
        if (!gone) setCaught((was) => (was?.key === key && JSON.stringify(was.of) === JSON.stringify(c) ? was : { key, of: c }));
      } finally {
        busy = false;
      }
    };
    void ask();
    // Its area may still be on its way to the map.
    const t = setInterval(() => void ask(), 2500);
    const off = onNews("moved", () => void ask());
    return () => {
      gone = true;
      clearInterval(t);
      off();
    };
  }, [from, spell]);
  return from && caught?.key === key ? caught.of : undefined;
}
/** Once, now (none: no map, or no answer). */
export async function nearNow(from: string): Promise<Near> {
  const r = await api.near(from);
  return "error" in r ? NOWHERE : (r.near ?? NOWHERE);
}

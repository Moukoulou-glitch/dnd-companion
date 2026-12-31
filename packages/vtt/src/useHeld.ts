import { useEffect, useRef } from "react";
import { heldBy, type Fight } from "@dnd/vtt-contract";
import { api } from "./api";
import type { Numbers } from "./shared/numbers";

/** Their own app says so first; this is for when it's shut. */
const WAIT_MS = 5000;
/** Characters whose spells still hold a monster though they've stopped keeping them up: who, and what they keep now. */
export const lettingGo = (fight: Fight | null, numbers: ReadonlyMap<string, Numbers | "unread">): { character: string; keep?: string }[] =>
  [...new Set((fight?.order ?? []).flatMap((f) => (f.held ?? []).flatMap((h) => {
    const n = numbers.get(h.by);
    return n && n !== "unread" && !heldBy(h, n.concentration) ? [h.by] : [];
  })))].map((character) => ({ character, ...((k) => (k ? { keep: k } : {}))((numbers.get(character) as Numbers).concentration) }));

/** What a spell held on the combat's monsters ends as its caster stops keeping it up. The DM's page alone. */
export function useHeld(o: { campaign: string; fight: Fight | null; numbers: ReadonlyMap<string, Numbers | "unread"> }) {
  const now = useRef(o);
  now.current = o;
  const over = JSON.stringify(lettingGo(o.fight, o.numbers));
  useEffect(() => {
    if (over === "[]") return;
    const t = setInterval(() => {
      const { campaign, fight, numbers } = now.current;
      if (fight) for (const x of lettingGo(fight, numbers)) void api.fight(campaign, fight.id, { do: "release", ...x }).catch(() => undefined);
    }, WAIT_MS);
    return () => clearInterval(t);
  }, [over]);
}

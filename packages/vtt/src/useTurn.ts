import { useEffect, useRef } from "react";
import { pair, type Paired, type Turn } from "./shared/turns";

const WAIT_MS = 700;
/**
 * The feet and Dashes of the character whose turn it is, the same on the map and on its sheet. The DM's page alone
 * does it (it has the rules and may change a sheet), and one tab of it: two would each count the same step.
 */
export function useTurn(campaign: string, turn: string | undefined, who: string | undefined, sheet: Turn | undefined, map: { spent: number; dash: number } | undefined, dash: (n: number) => void, walk: (character: string, to: { moved: number; dashes: number }) => void) {
  const first = useRef(!("locks" in navigator));
  useEffect(() => {
    if (!("locks" in navigator)) return;
    const over = new AbortController();
    let done: () => void = () => undefined;
    navigator.locks
      .request(`tabletop-turn ${campaign}`, { signal: over.signal }, () => {
        first.current = true;
        return new Promise<void>((r) => (done = r));
      })
      .catch(() => undefined);
    return () => {
      first.current = false;
      over.abort();
      done();
    };
  }, [campaign]);
  const last = useRef<Paired>();
  const act = useRef({ dash, walk });
  act.current = { dash, walk };
  // The turn as both count it: the companion's own opens a moment after the combat's.
  const key = turn && who && sheet?.on ? `${turn} ${who} ${sheet.round}` : undefined;
  useEffect(() => {
    if (!key || !who || !sheet) return;
    const t = setTimeout(() => {
      if (!first.current) return;
      const r = pair(last.current, key, map, sheet);
      last.current = r.now;
      if (r.dash !== undefined) act.current.dash(r.dash);
      if (r.walk) act.current.walk(who, r.walk);
    }, WAIT_MS);
    return () => clearTimeout(t);
  }, [key, sheet?.dashes, map?.spent, map?.dash]);
}

import { useEffect, useRef, useState } from "react";
import { meets, type Body } from "./shared/movement";

interface Seen {
  turn: string;
  id: string;
  name: string;
  ends: { id: string; name: string }[];
}
/** One whose turn ended where someone else stands. */
export interface Crowded {
  id: string;
  name: string;
  with: string[];
}
/**
 * Whose turn ended in another's space, for as long as they're both there. `mover`: the one whose turn it is, when this
 * page counts its way; `ends`: whom it stands on now. The turn passes, and what was last seen of it is what counts.
 */
export function useEnded(turn: string | undefined, mover: { id: string; name: string } | undefined, ends: Seen["ends"], bodies: readonly Body[], cell: number): { crowded: Crowded[]; close: (id: string) => void } {
  const seen = useRef<Seen>();
  const [all, setAll] = useState<Seen[]>([]);
  useEffect(() => {
    const was = seen.current;
    seen.current = undefined;
    if (!turn) return setAll([]);
    if (was?.ends.length && was.turn !== turn) setAll((had) => [...had.filter((x) => x.id !== was.id), was]);
  }, [turn]);
  // After the one above: on the render where the turn passes, that one still has what the last turn left.
  useEffect(() => {
    if (turn && mover) seen.current = { turn, id: mover.id, name: mover.name, ends };
  });
  const crowded = all.flatMap((s): Crowded[] => {
    const me = bodies.find((b) => b.id === s.id);
    // Its own turn again: the way says it.
    if (!me || me.shares || mover?.id === s.id) return [];
    const still = s.ends.filter((e) => bodies.some((b) => b.id === e.id && !b.down && !b.shares && meets(me, b, cell)));
    return still.length ? [{ id: s.id, name: me.name, with: still.map((e) => e.name) }] : [];
  });
  return { crowded, close: (id) => setAll((had) => had.filter((x) => x.id !== id)) };
}

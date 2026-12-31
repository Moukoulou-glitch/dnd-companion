import { useEffect, useMemo, useRef } from "react";
import { besideId, besideRef, isThing, ownerOf, type BridgeCharacter, type Fight } from "@dnd/vtt-contract";
import { api } from "./api";
import { behind } from "./shared/besides";
import type { Numbers } from "./shared/numbers";
import type { Shown } from "./TokenLayer";

/** One beside a character who isn't on this map yet. */
export interface Away {
  /** `besideId`. */
  id: string;
  name: string;
  owner: string;
  whose: string;
  size: number;
}
/** Its player's app tells the combat first; this page does when that one sleeps. */
const TELL_MS = 2500;
/** Long enough for the newest copy of a sheet to be here: a token isn't taken off by an old one. */
const GONE_MS = 5000;
/** What floats ends with its spell. */
const THING_MS = 1200;

/**
 * S1: summoned creatures and companions on the map, by their characters' sheets: who could be placed, who has gone
 * (their tokens go too), and the combat told of them when nobody else does.
 */
export function useBesides({ campaign, tokens, characters, numbers, fight, remove, ready }: { campaign: string; tokens: Shown[]; characters: BridgeCharacter[]; numbers: ReadonlyMap<string, Numbers | "unread">; fight: Fight | null; remove: (id: string) => Promise<void>; ready: boolean }): Away[] {
  const read = (id: string) => {
    const n = numbers.get(id);
    return n && n !== "unread" ? n : undefined;
  };
  const away = useMemo(
    () =>
      !ready
        ? []
        : characters.flatMap((c) =>
            // Only beside one who is on this map.
            !tokens.some((t) => t.character === c.id)
              ? []
              : (read(c.id)?.beside?.all ?? []).flatMap((b): Away[] => {
                  const id = besideId(c.id, b.ref);
                  return b.hp > 0 && !tokens.some((t) => t.character === id) ? [{ id, name: b.name, owner: c.id, whose: c.name, size: b.size }] : [];
                }),
          ),
    [tokens, characters, numbers, ready],
  );

  const act = useRef({ remove, campaign });
  act.current = { remove, campaign };
  // Dismissed, or its spell ended.
  const goners = tokens.filter((t) => t.character && besideRef(t.character) && read(ownerOf(t.character)) && !read(t.character));
  const quick = goners.length > 0 && goners.every((t) => isThing(t.character));
  const gone = goners.map((t) => t.id).join();
  useEffect(() => {
    if (!gone) return;
    const timer = setTimeout(() => gone.split(",").forEach((id) => void act.current.remove(id).catch(() => undefined)), quick ? THING_MS : GONE_MS);
    return () => clearTimeout(timer);
  }, [gone, quick]);
  // At 0 hit points: down where it fell till the turn passes, so that a slip can be taken back; then it's off the map.
  const fallen = tokens.filter((t) => t.character && besideRef(t.character) && read(t.character)?.hp === 0).map((t) => t.id).join();
  const spot = fight?.turn ? `${fight.id} ${fight.round} ${fight.turn}` : "";
  const since = useRef(new Map<string, string>());
  useEffect(() => {
    const down = fallen ? fallen.split(",") : [];
    for (const id of since.current.keys()) if (!down.includes(id)) since.current.delete(id);
    for (const id of down) if (!since.current.has(id)) since.current.set(id, spot);
    const over = down.filter((id) => since.current.get(id) !== spot);
    if (!down.length) return;
    // No turns to wait for: a while.
    const timer = setTimeout(() => (spot ? over : down).forEach((id) => void act.current.remove(id).catch(() => undefined)), spot ? 300 : 4 * GONE_MS);
    return () => clearTimeout(timer);
  }, [fallen, spot]);

  const late = fight ? characters.flatMap((c) => (read(c.id) && behind(fight, c.id, read(c.id)!.beside?.lines ?? []) ? [{ character: c.id, lines: read(c.id)!.beside?.lines ?? [] }] : [])) : [];
  const telling = fight && late.length ? JSON.stringify([fight.id, late]) : "";
  useEffect(() => {
    if (!telling) return;
    let tries = 0;
    const go = () => {
      const [id, all] = JSON.parse(telling) as [string, typeof late];
      for (const l of all) void api.fight(act.current.campaign, id, { do: "beside", ...l }).catch(() => undefined);
      if (++tries < 3) timer = setTimeout(go, 4 * TELL_MS);
    };
    let timer = setTimeout(go, TELL_MS);
    return () => clearTimeout(timer);
  }, [telling]);
  return away;
}

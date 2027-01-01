import { useEffect, useState } from "react";
import { api } from "./api";
import type { Doc } from "./shared/doc";
import type { SeenHandout } from "./shared/handouts";

/** A player's page's words, read again when they're saved anew or when one it links to is given or taken back: what was there stays till then. `given`: they're here already. */
export function useWords(campaign: string, h: Pick<SeenHandout, "id" | "edition" | "words" | "links">, given?: Doc, from: typeof api.seenPage = api.seenPage): { words?: Doc; lost: boolean; again: () => void } {
  const [read, setRead] = useState<{ id: string; doc: Doc }>();
  const [lost, setLost] = useState(false);
  const [tries, setTries] = useState(0);
  const links = h.links.join();
  const here = !!given;
  useEffect(() => {
    setLost(false);
    if (here || !h.words) return setRead(undefined);
    const stop = new AbortController();
    from(campaign, h.id, stop.signal).then((p) => setRead({ id: h.id, doc: p.doc }), () => !stop.signal.aborted && setLost(true));
    return () => stop.abort();
  }, [campaign, h.id, h.edition, h.words, links, here, tries]);
  const words = given ?? (read?.id === h.id ? read.doc : undefined);
  return { ...(words ? { words } : {}), lost: lost && !words, again: () => setTries((n) => n + 1) };
}

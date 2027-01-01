import { useEffect, useState } from "react";
import { api } from "./api";
import { findIn } from "./shared/doc";
import type { Hit } from "./shared/handouts";

/** Those with every word of `q`, as it's typed: by name at once, in their words as soon as the room says. Nothing typed: none. */
export function useSearch<T extends { id: string; name: string }>(campaign: string, q: string, all: readonly T[]): { handout: T; where: Hit["where"]; bit: string }[] | undefined {
  const [found, setFound] = useState<{ q: string; hits: Hit[] }>();
  const asked = q.trim();
  useEffect(() => {
    if (!asked) return;
    const stop = new AbortController();
    const t = setTimeout(() => void api.searchHandouts(campaign, asked, stop.signal).then((r) => setFound({ q: asked, hits: r.hits }), () => undefined), 300);
    return () => {
      clearTimeout(t);
      stop.abort();
    };
  }, [campaign, asked]);
  if (!asked) return undefined;
  const hits: Hit[] = found?.q === asked ? found.hits : all.filter((h) => findIn(h.name, asked) !== undefined).map((h) => ({ id: h.id, where: "name", bit: "" }));
  return hits.flatMap(({ id, ...of }) => {
    const handout = all.find((h) => h.id === id);
    return handout ? [{ handout, ...of }] : [];
  });
}

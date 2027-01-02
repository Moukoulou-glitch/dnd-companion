import { useCallback, useEffect, useRef, useState } from "react";
import { besideRef, type Fight, type Looks } from "@dnd/vtt-contract";
import { api, ApiError } from "./api";
import { cutPicture, faceOf } from "./cutPicture";
import { webPicture } from "./webPicture";
import { wanted } from "./shared/faces";
import { hurt } from "./shared/numbers";
import type { TokenChange } from "./shared/table";
import type { Shown } from "./TokenLayer";

/** Asked again no sooner than this, when the DM comes back to this window (from the companion, perhaps). */
const AGAIN_MS = 5000;

/**
 * The pictures the DM keeps in the companion, by link, worn by the scene's tokens. This page fetches each once, from
 * the DM's own browser where the site lets it (imgur turns servers away), and gives the room its copy: players are told of a picture like
 * any other, never of a link or of what else there is.
 */
export function useFaces(campaign: string, tokens: Shown[], fight: Fight | null, ready: boolean, change: (id: string, c: TokenChange) => void, failed: (e: ApiError) => void) {
  const [looks, setLooks] = useState<Record<string, Looks>>({});
  const [kept, setKept] = useState<Record<string, string>>();
  /** So many asked for, come or not: on to the next. */
  const [tried, setTried] = useState(0);
  const at = useRef(0);
  const read = useCallback(async () => {
    if (Date.now() - at.current < AGAIN_MS) return;
    at.current = Date.now();
    // An older companion has none: nothing's lost by it.
    const [l, k] = await Promise.all([api.looks(campaign).catch(() => undefined), api.links(campaign).catch(() => undefined)]);
    if (l) setLooks((was) => (JSON.stringify(was) === JSON.stringify(l.looks) ? was : l.looks));
    if (k) setKept((was) => ({ ...was, ...k.links }));
    // What couldn't be fetched may be now.
    lost.current.clear();
  }, [campaign]);
  useEffect(() => {
    void read();
    const back = () => void (document.visibilityState === "visible" && read());
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [read]);

  const lost = useRef(new Set<string>());
  const going = useRef(new Set<string>());
  const say = useRef(failed);
  say.current = failed;
  const fetchOne = async (link: string, name: string) => {
    if (going.current.has(link) || lost.current.has(link)) return;
    going.current.add(link);
    try {
      const picture = await createImageBitmap(await webPicture(campaign, link));
      // What imgur gives for a picture that's gone.
      if (link.startsWith("https://i.imgur.com/") && picture.width === 161 && picture.height === 81) throw new Error("gone");
      try {
        const image = await cutPicture(campaign, picture, faceOf(picture));
        await api.keepLink(campaign, { link, image });
        setKept((was) => ({ ...was, [link]: image }));
      } finally {
        picture.close();
      }
    } catch {
      lost.current.add(link);
      say.current(new ApiError(`${name}'s picture couldn't be fetched from ${link}. If the link opens, its site doesn't let it be fetched: copy the picture there and press Ctrl+V here with the token picked. If not, change it in the Companion.`, "bad-file"));
    } finally {
      going.current.delete(link);
      setTried((n) => n + 1);
    }
  };
  const looksOf = (t: Shown) => looks[(t.character && besideRef(t.character) ? t.numbers?.of?.creature : t.character) ?? t.fighter?.creature ?? t.creature ?? ""];
  useEffect(() => {
    if (!kept || !ready) return;
    for (const t of tokens) {
      const f = t.fighter;
      const n = t.character ? t.numbers : undefined;
      // Its sheet isn't read yet: what's on isn't known.
      if (t.character && !n) continue;
      const active = f ? [...(f.effects ?? []), ...(f.conditions ?? []), ...(f.concentration ? [f.concentration] : []), ...hurt(f.hp ?? 0, f.maxHp ?? 1)] : (n?.active ?? []);
      const w = wanted(t, { own: looksOf(t), form: n?.form ? looks[n.form] : undefined, active, kept, masked: !!f?.trueName });
      if (!w) continue;
      if (w.link && !w.image) void fetchOne(w.link, t.name);
      else if (w.image !== t.image || w.face.by !== t.face?.by || w.face.slot !== t.face.slot) change(t.id, { image: w.image, face: w.face });
    }
    // The rest of theirs too, one after the other: a form taken in the middle of a fight shows at once.
    for (const t of tokens) {
      const l = looksOf(t);
      const next = l && [l.main, ...l.slots.map((s) => s.url)].find((x): x is string => !!x && !kept[x] && !lost.current.has(x));
      if (next) return void fetchOne(next, t.name);
    }
  }, [tokens, looks, kept, fight, ready, tried]);
  return { looksOf, kept: kept ?? {} };
}
export type FacesHand = ReturnType<typeof useFaces>;

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { changed, fitted, front, LEAST_H, LEAST_W, opened, type Win } from "./shared/windows";

const SIZE = "tabletop-window";
const room = () => ({ w: window.innerWidth, h: window.innerHeight });
/** The size the last one was given: the next opens as big. */
function size() {
  try {
    const s = JSON.parse(localStorage.getItem(SIZE) ?? "null") as { w?: unknown; h?: unknown } | null;
    if (typeof s?.w === "number" && typeof s.h === "number" && s.w >= LEAST_W && s.h >= LEAST_H) return { w: s.w, h: s.h };
  } catch {
    /* as if there were none */
  }
  return { w: 440, h: Math.min(720, window.innerHeight - 170) };
}

export function useWindows() {
  const [all, setAll] = useState<Win[]>([]);
  const frames = useRef(new Map<string, HTMLIFrameElement>());
  useEffect(() => {
    const fit = () => setAll((a) => a.map((w) => fitted(w, room())));
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  const open = useCallback((of: string, title: string) => setAll((a) => opened(a, of, title, size(), room())), []);
  const close = useCallback((of: string) => setAll((a) => a.filter((w) => w.of !== of)), []);
  const change = useCallback((of: string, c: Partial<Win>) => {
    setAll((a) => changed(a, of, c, room()));
    if (c.w && c.h)
      try {
        localStorage.setItem(SIZE, JSON.stringify({ w: c.w, h: c.h }));
      } catch {
        /* the next one opens as big as any */
      }
  }, []);
  const raise = useCallback((of: string) => setAll((a) => front(a, of)), []);
  /** Something was saved in the companion, or the combat changed: the windows ask for it now, and otherwise only while they're used. */
  const news = useCallback(() => {
    for (const f of frames.current.values()) f.contentWindow?.postMessage({ tabletop: "news" }, new URL(f.src).origin);
  }, []);
  return useMemo(() => ({ all, open, close, change, raise, news, frames: frames.current }), [all, open, close, change, raise, news]);
}
export type Windows = ReturnType<typeof useWindows>;

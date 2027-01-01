import { useEffect, useRef, type RefObject } from "react";
import type { MapView } from "./MapView";
import type { ToRoom } from "./shared/live";
import { typing } from "./useToolKeys";

/** "Look here", from this page: shown here at once, and told to the rest. `focus`: it brings everyone's map there (the DM's alone). */
export function pinger(view: RefObject<MapView | undefined>, say: (m: ToRoom) => unknown, dm: boolean) {
  return (x: number, y: number, focus: boolean) => {
    const all = focus && dm;
    view.current?.ping("", x, y, all);
    say({ type: "ping", x, y, ...(all ? { focus: true as const } : {}) });
  };
}
/** Q: a ping where the pointer is; with Shift, a focus one. Ctrl+Z: the last move back (none given: not now). By where the keys are, as on a Greek keyboard. */
export function useMapKeys(view: RefObject<MapView | undefined>, ping: ((x: number, y: number, focus: boolean) => void) | undefined, back: (() => void) | undefined, /** Ctrl+L: the map as the one picked sees it, and back. */ look?: () => void) {
  const now = useRef({ ping, back, look });
  now.current = { ping, back, look };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.altKey || e.repeat || e.defaultPrevented || typing(e)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const { ping, back, look } = now.current;
      if (e.code === "KeyL" && ctrl && !e.shiftKey && look) {
        // Not the browser's: it would go to the address.
        e.preventDefault();
        return look();
      }
      if (e.code === "KeyQ" && !ctrl && ping) {
        const p = view.current?.pointed();
        if (!p) return;
        e.preventDefault();
        ping(p.x, p.y, e.shiftKey);
      } else if (e.code === "KeyZ" && ctrl && !e.shiftKey && back) {
        e.preventDefault();
        back();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
}

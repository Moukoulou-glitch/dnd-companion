import { useEffect, useRef } from "react";

/**
 * Esc: first what's in hand on the map (MapView), then `close`: what's open beside it, whether there was anything.
 * In full screen the browser takes Esc for itself, unless asked not to (Chrome, Edge): then the last Esc leaves it.
 */
export function useEsc(full: boolean, close: () => boolean) {
  const go = useRef(close);
  go.current = close;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || document.querySelector("dialog[open]")) return;
      if (go.current()) e.preventDefault();
      else if (document.fullscreenElement) void document.exitFullscreen();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  useEffect(() => {
    const keys = (navigator as { keyboard?: { lock?(k: string[]): Promise<void>; unlock?(): void } }).keyboard;
    if (full) void keys?.lock?.(["Escape"]).catch(() => undefined);
    else keys?.unlock?.();
  }, [full]);
}

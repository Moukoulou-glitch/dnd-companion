import { useEffect, useRef, useState, type PointerEvent } from "react";
import { WARM, type Win } from "./shared/windows";
import type { Windows } from "./useWindows";

/** Past this without a word from inside, it isn't coming: most likely nobody's signed in to the companion here. */
const LATE_MS = 15_000;

function One({ win: w, url, hand, aside }: { win: Win; url: string; hand: Windows; aside?: boolean | undefined }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<"opening" | "ready" | "late">("opening");
  const [turn, setTurn] = useState(0);
  const [held, setHeld] = useState(false);
  /** What it was loaded with: told anything later, it opens that without loading again. */
  const [first] = useState(w.of);
  const src = `${url}?window=${encodeURIComponent(first)}`;
  const of = useRef(w.of);
  of.current = w.of;
  const tell = () => of.current !== first && frame.current?.contentWindow?.postMessage({ tabletop: "open", window: of.current }, new URL(url).origin);
  useEffect(() => {
    if (state === "ready") tell();
  }, [w.of, state]);
  useEffect(() => {
    const el = frame.current!;
    hand.frames.set(w.id, el);
    setState("opening");
    const late = setTimeout(() => setState((s) => (s === "opening" ? "late" : s)), LATE_MS);
    const said = (e: MessageEvent) => {
      if (e.source !== el.contentWindow || e.origin !== new URL(url).origin) return;
      const m = (e.data as { companion?: unknown } | null)?.companion;
      if (m === "ready" || m === "signed-out") setState(m === "ready" ? "ready" : "late");
    };
    // A click inside it says nothing to this page, but takes the keyboard there.
    const focus = () => document.activeElement === el && hand.raise(of.current);
    window.addEventListener("message", said);
    window.addEventListener("blur", focus);
    return () => {
      clearTimeout(late);
      window.removeEventListener("message", said);
      window.removeEventListener("blur", focus);
      hand.frames.delete(w.id);
    };
  }, [src, turn]);
  /** Held by its bar it moves, by its corner it grows. */
  const hold = (what: "move" | "size") => (e: PointerEvent<HTMLElement>) => {
    if (e.button || (what === "move" && (e.target as HTMLElement).closest("button"))) return;
    e.preventDefault();
    const el = e.currentTarget;
    const from = { x: e.clientX, y: e.clientY };
    el.setPointerCapture(e.pointerId);
    hand.raise(w.of);
    setHeld(true);
    const go = (m: globalThis.PointerEvent) => {
      const [dx, dy] = [m.clientX - from.x, m.clientY - from.y];
      hand.change(w.of, what === "move" ? { x: w.x + dx, y: w.y + dy } : { w: w.w + dx, h: w.h + dy });
    };
    const end = () => {
      setHeld(false);
      el.removeEventListener("pointermove", go);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
    };
    el.addEventListener("pointermove", go);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };
  return (
    <section className={`window${held ? " held" : ""}${aside ? " aside" : ""}`} hidden={!!w.small || w.of === WARM} aria-label={w.title} style={{ left: w.x, top: w.y, width: w.w, height: w.h, zIndex: 10 + w.z }}>
      <header onPointerDown={hold("move")} onDoubleClick={() => hand.change(w.of, { small: true })}>
        <strong className="grow">{w.title}</strong>
        <button type="button" aria-label="Make it small" title="Make it small" onClick={() => hand.change(w.of, { small: true })}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 17h12" />
          </svg>
        </button>
        <button type="button" aria-label="Close" title="Close" onClick={() => hand.close(w.of)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 7l10 10M17 7 7 17" />
          </svg>
        </button>
      </header>
      <div className="window-in">
        <iframe key={turn} ref={frame} src={src} title={`${w.title}, in the Companion`} allow="fullscreen; clipboard-write" />
        {state === "opening" && <p className="muted">Opening it in the Companion…</p>}
        {state === "late" && (
          <div className="window-late">
            <p>The Companion doesn't open here. Most likely this browser isn't signed in to it: open it once in its own tab, sign in, then try again.</p>
            <a className="btn" href={url} target="_blank" rel="noreferrer">
              Open the Companion
            </a>
            <button type="button" className="btn plainer" onClick={() => setTurn((n) => n + 1)}>
              Try again
            </button>
          </div>
        )}
      </div>
      <i className="window-corner" onPointerDown={hold("size")} title="Drag to change its size" />
    </section>
  );
}

/** The companion over the map: dragged by the bar, sized by the corner, made small to a name at the top, closed. */
export function CompanionWindows({ hand, url, aside }: { hand: Windows; url: string; /** Something's being set down on the map: seen through, and clicked through. */ aside?: boolean }) {
  const small = hand.all.filter((w) => w.small);
  return (
    <>
      {hand.all.map((w) => (
        <One key={w.id} win={w} url={url} hand={hand} aside={aside} />
      ))}
      {small.length > 0 && (
        <div className="window-tray" role="group" aria-label="Windows made small">
          {small.map((w) => (
            <span key={w.of}>
              <button type="button" title="Bring it back" onClick={() => hand.open(w.of, w.title)}>
                {w.title}
              </button>
              <button type="button" aria-label={`Close ${w.title}`} title="Close" onClick={() => hand.close(w.of)}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </>
  );
}

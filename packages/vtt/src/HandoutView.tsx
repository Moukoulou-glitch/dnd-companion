import { useEffect, useRef, useState } from "react";
import { api, imageUrl } from "./api";
import { DocView } from "./DocView";
import type { Doc } from "./shared/doc";
import type { SeenHandout } from "./shared/handouts";

/** A handout over the map: its picture, as big as there's room for, and its words. `doc`: as the DM is writing them; else they're asked for. */
export function HandoutView({ campaign, handout: h, doc, close }: { campaign: string; handout: SeenHandout; doc?: Doc; close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(0);
  const [read, setRead] = useState<Doc>();
  const [lost, setLost] = useState(0);
  const words = doc ?? read;
  useEffect(() => {
    if (doc || !h.words) return;
    const stop = new AbortController();
    setLost(0);
    // Saved again while it's before them: read again, what's there staying till then.
    api.seenPage(campaign, h.id, stop.signal).then((p) => setRead(p.doc), () => !stop.signal.aborted && setLost((n) => n + 1));
    return () => stop.abort();
  }, [campaign, h.id, h.edition, h.words, !doc]);
  const again = () => void api.seenPage(campaign, h.id).then((p) => (setRead(p.doc), setLost(0)), () => setLost((n) => n + 1));
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    // Before anyone else's Esc: this is what's on top.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      latest.current();
    };
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      was?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div className="handout-over" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className={h.picture ? "handout" : "handout letter"} ref={box} tabIndex={-1} role="dialog" aria-label={h.name}>
        <div className="handout-head">
          <h2>{h.name}</h2>
          <button className="plain" onClick={close}>
            Close
          </button>
        </div>
        {h.picture &&
          (failed % 2 ? (
            <button className="plain" onClick={() => setFailed(failed + 1)}>
              The picture didn't load. Try again
            </button>
          ) : (
            <img key={`${h.picture.id} ${failed}`} src={imageUrl(campaign, h.picture.id)} width={h.picture.width} height={h.picture.height} alt={h.name} onError={() => setFailed(failed + 1)} />
          ))}
        {!words && h.words && (lost ? <button className="plain" onClick={again}>Its words didn't load. Try again</button> : <p className="muted handout-text">…</p>)}
        {words && words.content.length > 0 && (
          <div className="handout-text">
            <DocView doc={words} />
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { imageUrl } from "./api";
import { DocView, toHeading } from "./DocView";
import type { Doc } from "./shared/doc";
import type { SeenHandout } from "./shared/handouts";
import { useWords } from "./useWords";

/**
 * A handout over the map: its picture, as big as there's room for, and its words. `doc`: as the DM is writing them; else
 * they're asked for. `all`: those its links may open, here in its place.
 */
export function HandoutView({ campaign, handout: first, doc, all, close }: { campaign: string; handout: SeenHandout; doc?: Doc; all?: SeenHandout[]; close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  /** Those opened from one another, the last one open. One taken back meanwhile is passed over. */
  const [way, setWay] = useState<{ id: string; at?: string }[]>([]);
  const left = way.filter((w) => all?.some((x) => x.id === w.id));
  const last = left.at(-1);
  const h = all?.find((x) => x.id === last?.id) ?? first;
  const [failed, setFailed] = useState(0);
  const { words, lost, again } = useWords(campaign, h, h === first ? doc : undefined);
  const at = last?.at;
  const shown = !!words;
  useEffect(() => {
    if (!last || !shown) return;
    if (!at || !toHeading(box.current, at)) box.current?.scrollTo(0, 0);
  }, [last?.id, at, shown]);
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
          {left.length > 0 && (
            <button className="plain" onClick={() => setWay(left.slice(0, -1))}>
              ← Back
            </button>
          )}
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
            <DocView doc={words} {...(all ? { follow: (id: string, at?: string) => setWay([...left, { id, ...(at ? { at } : {}) }]) } : {})} />
          </div>
        )}
      </div>
    </div>
  );
}

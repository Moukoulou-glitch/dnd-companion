import { useEffect, useRef, useState } from "react";
import { imageUrl } from "./api";
import type { SeenHandout } from "./shared/handouts";

/** A handout over the map: its picture, as big as there's room for, and its words. */
export function HandoutView({ campaign, handout: h, close }: { campaign: string; handout: SeenHandout; close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(0);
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
        {h.text && <p className="handout-text">{h.text}</p>}
      </div>
    </div>
  );
}

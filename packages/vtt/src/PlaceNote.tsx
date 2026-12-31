import type { Offer } from "./usePlaces";

/** Spells just cast that have a place on the map: where each goes is asked, once. */
export function PlaceNote({ offers, now, start, skip, cancel }: { offers: readonly Offer[]; /** The one in hand. */ now: Offer | undefined; start: (o: Offer) => void; skip: (key: string) => void; cancel: () => void }) {
  if (now)
    return (
      <div className="ended pushes" role="status">
        <div>
          <p>
            {now.placing.from ? `Click which way ${now.name} goes.` : `Click where ${now.name} goes.`} <span className="muted small">Alt: exactly there</span>
          </p>
          <button type="button" className="plain" onClick={cancel}>
            Cancel <kbd>Esc</kbd>
          </button>
        </div>
      </div>
    );
  if (!offers.length) return null;
  return (
    <div className="ended pushes" role="alert">
      {offers.map((o) => (
        <div key={o.key}>
          <p>
            <strong>{o.whose}</strong> cast {o.name}.
          </p>
          <button type="button" className="btn" onClick={() => start(o)}>
            Place it
          </button>
          <button type="button" className="plain" aria-label={`Don't place ${o.name}`} title="Not on the map, this time" onClick={() => skip(o.key)}>
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}

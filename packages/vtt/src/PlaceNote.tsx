import type { Offer } from "./usePlaces";

/** What's asked about: of the DM's page, or of a player's. */
export type Asked = Pick<Offer, "key" | "name" | "whose" | "aim" | "placed"> & { placing: { from?: unknown } };
/** Spells just cast that have a place on the map: where each goes is asked, once; one that strikes once may be moved till it does. */
export function PlaceNote<O extends Asked>({ offers, now, start, skip, cancel, mine = false }: { offers: readonly O[]; /** The one in hand. */ now: O | undefined; start: (o: O) => void; /** Not on the map; or off it again. */ skip: (o: O) => void; cancel: () => void; /** The player's own. */ mine?: boolean }) {
  if (now)
    return (
      <div className="ended pushes" role="status">
        <div>
          <p>
            {now.placing.from ? `Click which way ${now.name} goes.` : `Click where ${now.name} goes.`} <span className="muted small">Alt: exactly there. Red: past its range.</span>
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
            {o.placed ? (
              <>
                <strong>{o.name}</strong>
                {mine ? " is on the map: in the Companion, those in it are picked." : ` (${o.whose}) is on the map.`}
              </>
            ) : mine ? (
              <>
                Where does <strong>{o.name}</strong> go?
              </>
            ) : (
              <>
                <strong>{o.whose}</strong> cast {o.name}.
              </>
            )}
          </p>
          <button type="button" className={o.placed ? "plain" : "btn"} onClick={() => start(o)}>
            {o.placed ? "Move it" : "Place it"}
          </button>
          <button type="button" className="plain" aria-label={o.placed ? `Take ${o.name} away` : `Don't place ${o.name}`} title={o.placed ? "Take it away" : "Not on the map, this time"} onClick={() => skip(o)}>
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}

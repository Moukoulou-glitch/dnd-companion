import type { Area } from "./shared/areas";
import { burnsFor } from "./shared/fire";
import { SentNote } from "./SentNote";
import type { Changes } from "./useChanges";
import type { Fire } from "./useFire";

const squares = (n: number) => (n === 1 ? "one square" : `${n} squares`);
/** What caught fire, and what came of it. The DM's alone. */
export function FireNote({ fire, areas, changes }: { fire: Fire; areas: Area[]; changes: Changes }) {
  if (!fire.notes.length) return null;
  return (
    <div className="ended hazards" role="alert">
      {fire.notes.map((n) => {
        const a = areas.find((x) => x.id === n.area);
        return (
          <section key={n.id} className="blaze" aria-label={n.name}>
            {n.is === "lit" && (
              <>
                <p>
                  <strong>{n.name}</strong> catches fire: {squares(n.cells.length)}
                  {n.by ? ` (${n.by})` : ""}.
                </p>
                {a && burnsFor(a) && <p className="small">{burnsFor(a)} fire to whoever starts a turn in it. Burnt away in a round.</p>}
                <label className="row check">
                  <input type="checkbox" checked={!!a?.spreads} disabled={!a} onChange={(e) => fire.spread(n.area, e.target.checked)} />
                  <span title="Your ruling: the spell doesn't say so">It spreads each round</span>
                </label>
                <button type="button" className="btn" onClick={() => fire.undo(n.id)}>
                  Put it out
                </button>
              </>
            )}
            {n.is === "asks" && (
              <>
                <p>
                  <strong>{n.by}</strong> lies over {squares(n.cells.length)} of <strong>{n.name}</strong>. Has it gone off?
                </p>
                <button type="button" className="btn" onClick={() => fire.yes(n.id)}>
                  Burn {n.cells.length === 1 ? "it" : "them"}
                </button>
              </>
            )}
            {n.is === "wind" && (
              <>
                <p>
                  <strong>{n.by}</strong> reaches <strong>{n.name}</strong>: a strong wind carries it off.
                </p>
                <button type="button" className="btn" onClick={() => fire.yes(n.id)}>
                  Take it away
                </button>
              </>
            )}
            {n.is === "gone" && (
              <p>
                {squares(n.cells.length).replace(/^./, (c) => c.toUpperCase())} of <strong>{n.name}</strong> burnt away. If what held it up is gone, the rest falls.{n.freed?.length ? ` It holds ${n.freed.join(", ")} no more.` : ""}
              </p>
            )}
            <button type="button" className="plain" aria-label="Leave it" title="Leave it" onClick={() => fire.drop(n.id)}>
              ✕
            </button>
          </section>
        );
      })}
      {fire.notes.some((n) => n.freed?.length) && <SentNote changes={changes} on="fire" />}
    </div>
  );
}

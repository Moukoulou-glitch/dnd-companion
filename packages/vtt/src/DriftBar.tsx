import type { Drift } from "./shared/casts";
import type { WayDo } from "./shared/movement";

export interface Drifting {
  id: string;
  name: string;
  drift: Pick<Drift, "feet"> & { by?: string };
  spent: number;
  /** It has moved this turn. */
  moved: boolean;
}
/** How far what the one whose turn it is has sent about (a Spiritual Weapon, a Moonbeam) has gone this turn. It only says. */
export function DriftBar({ all, act }: { all: readonly Drifting[]; act: (token: string, what: WayDo) => void }) {
  if (!all.length) return null;
  return (
    <ul className="drifts" aria-label="What it moves about">
      {all.map((d) => {
        const over = d.spent - d.drift.feet;
        return (
          <li key={d.id}>
            <span className="grow">
              {d.name}{" "}
              <strong role="status" className={over > 0 ? "over" : ""}>
                {d.spent} of {d.drift.feet} ft
              </strong>
              {over > 0 ? <span className="muted small"> {over} over</span> : d.drift.by ? <span className="muted small block">Moved {/^at /.test(d.drift.by) ? d.drift.by : `with its caster's ${d.drift.by}`}</span> : null}
            </span>
            {d.moved && (
              <>
                <button type="button" className="plain" aria-label={`Take back ${d.name}`} title="Back to where it was before its last move" onClick={() => act(d.id, { do: "back" })}>
                  Take back
                </button>
                <button type="button" className="plain" aria-label={`Count ${d.name} from 0`} title="Counted from where it is now" onClick={() => act(d.id, { do: "again" })}>
                  From 0
                </button>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

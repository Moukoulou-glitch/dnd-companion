import { useEffect, useState } from "react";
import { SentNote } from "./SentNote";
import { inWords } from "./shared/hazards";
import type { Changes } from "./useChanges";
import type { Caught, Hazards } from "./useHazards";

const HOW = { enter: "comes into", start: "starts its turn in", end: "ends its turn in", trap: "is caught by" } as const;

/** Who is caught by what on the map: the save asked for or rolled, and what comes of it. The DM's alone. */
export function HazardNote({ hazards, changes }: { hazards: Hazards; changes: Changes }) {
  const { caught, found } = hazards;
  if (!caught.length && !found.length) return null;
  const traps = caught.filter((c) => c.is === "trap");
  const rest = caught.filter((c) => c.is !== "trap");
  const groups = new Map<string, Caught[]>();
  // Those caught at one time share one throw of the damage.
  for (const c of rest) {
    const k = `${c.area.id} ${c.hurt?.text ?? ""}`;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  return (
    <div className="ended hazards" role="alert">
      {found.map((f) => (
        <div key={f.id}>
          <p>
            <strong>{f.who}</strong> {f.several ? "notice" : "notices"} {f.name}. {f.several ? "Their players see" : "Their player sees"} it now.
          </p>
          <button type="button" className="plain" onClick={() => hazards.show(f.area)}>
            Show everyone
          </button>
          <Shut on={() => hazards.drop(f.id)} />
        </div>
      ))}
      {traps.map((c) => (
        <div key={c.id}>
          <p>
            <strong>{c.who}</strong> sets foot on <strong>{c.name}</strong>. <span className="small">{inWords(c.area.rule)}</span>
          </p>
          <button type="button" className="btn" onClick={() => hazards.spring(c.id)}>
            Set it off
          </button>
          <button type="button" className="plain" onClick={() => hazards.drop(c.id)}>
            Not now
          </button>
        </div>
      ))}
      {[...groups].map(([k, all]) => {
        const { rule } = all[0]!.area;
        const hurt = all[0]!.hurt;
        const ours = all.filter((c) => c.is === "open" && !c.player);
        return (
          <section key={k} aria-label={all[0]!.name}>
            <p>
              <strong>{all[0]!.name}</strong> <span className="small">{inWords(rule)}</span>
            </p>
            {hurt && all.some((c) => c.is !== "done") && <p className="small">Damage: {hurt.text === String(hurt.total) ? hurt.total : `${hurt.text} = ${hurt.total}`}</p>}
            {rule.text && <p className="small">{rule.text}</p>}
            {all.map((c) => (
              <Row key={c.id} c={c} hazards={hazards} />
            ))}
            {ours.length > 1 && (
              <button type="button" className="btn" onClick={() => hazards.throw(ours.map((c) => c.id))}>
                {rule.ability ? `Roll for these ${ours.length}` : `Damage these ${ours.length}`}
              </button>
            )}
          </section>
        );
      })}
      {caught.some((c) => c.is === "done") && <SentNote changes={changes} on="hazard" />}
      {rest.length > 1 && (
        <button type="button" className="plain" onClick={() => hazards.drop()}>
          Leave them all
        </button>
      )}
    </div>
  );
}
const Shut = ({ on }: { on: () => void }) => (
  <button type="button" className="plain" aria-label="Leave it" title="Leave it" onClick={on}>
    ✕
  </button>
);
function Row({ c, hazards }: { c: Caught; hazards: Hazards }) {
  const { rule } = c.area;
  const noDc = !!rule.ability && !rule.dc;
  return (
    <div className="caught">
      <p>
        <strong>{c.who}</strong> {HOW[c.how]} it{c.is === "done" ? `: ${c.said}` : "."}
        {c.is !== "done" && c.said && <span className="small block">{c.said}</span>}
        {c.hint && c.is === "open" && <span className="small block">It {c.hint}: change its damage from its token.</span>}
        {noDc && c.is === "open" && <span className="small block">Its DC isn't set: say how the save went, or set it in Areas.</span>}
      </p>
      {c.is === "asked" && (
        <>
          <Left until={c.ask?.until} />
          <button type="button" className="plain" title="Stop waiting: you say how it went" onClick={() => hazards.take(c.id)}>
            I'll say
          </button>
        </>
      )}
      {c.is === "open" && !rule.ability && (rule.dice || rule.condition) && (
        <button type="button" className="btn" onClick={() => hazards.settle(c.id, undefined)}>
          Apply
        </button>
      )}
      {c.is === "open" && rule.ability && (
        <span className="caught-do">
          {c.player && !noDc && (
            <button type="button" className="btn" onClick={() => hazards.ask(c.id)}>
              Ask
            </button>
          )}
          {c.bonus !== undefined && !noDc && (
            <button type="button" className={c.player ? "plain" : "btn"} title={`${c.bonus < 0 ? "−" : "+"}${Math.abs(c.bonus)} to the save`} onClick={() => hazards.throw([c.id])}>
              Roll
            </button>
          )}
          <button type="button" className="plain" onClick={() => hazards.settle(c.id, false)}>
            Failed
          </button>
          <button type="button" className="plain" onClick={() => hazards.settle(c.id, true)}>
            Saved
          </button>
        </span>
      )}
      {c.is !== "asked" && <Shut on={() => hazards.drop(c.id)} />}
    </div>
  );
}
function Left({ until }: { until: number | undefined }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const s = until ? Math.max(0, Math.ceil((until - now) / 1000)) : undefined;
  return <span className="small">{s === undefined ? "Asking…" : s ? `Asked: ${s} s` : "No answer yet"}</span>;
}

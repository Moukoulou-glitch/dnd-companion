import { awake } from "../frame";
import { useEffect, useRef, useState } from "react";
import { MessagesApi, type CombatLogLine } from "../cloud";
import type { CombatSummary as PartyFight } from "../fightSummary";

const api = new MessagesApi();

/** C5b: the party's part of an ended combat: rounds, who fell, each character's numbers, the highlights, the log. */
export function PartySummary({ s, me }: { s: PartyFight; me?: string }) {
  const mins = Math.max(1, Math.round((s.endedAt - s.startedAt) / 60000));
  return (
    <div className="party-summary">
      <p className="sub-head">The party · {s.campaign}</p>
      <p className="note">
        {s.rounds} {s.rounds === 1 ? "round" : "rounds"} · {mins} min at the table
      </p>
      {s.monstersDown.length > 0 && <p className="note">Defeated: {s.monstersDown.join(", ")}.</p>}
      {s.pcsDown.length > 0 && <p className="warn">Dropped to 0: {s.pcsDown.join(", ")}.</p>}
      <table className="party-table">
        <thead>
          <tr>
            <th />
            <th>Dealt</th>
            <th>Taken</th>
            <th>Healed others</th>
          </tr>
        </thead>
        <tbody>
          {s.characters.map((c) => (
            <tr key={c.id} className={c.id === me ? "me" : ""}>
              <th>{c.name}</th>
              <td>
                {c.dealt}
                {c.dealtHits ? <small> ({c.dealtHits})</small> : null}
                {c.dealtAllies ? <small className="warn"> +{c.dealtAllies} to allies</small> : null}
              </td>
              <td>
                {c.taken}
                {c.takenHits ? <small> ({c.takenHits})</small> : null}
              </td>
              <td>{c.healing}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note small-note">Dealt: damage on the DM's monsters as it landed (hits in brackets), and on the party as it landed on them. Taken: hit points lost, temporary ones too.</p>
      {s.highlights.length > 0 && (
        <>
          <p className="sub-head small">Highlights</p>
          <ul className="plain-list">
            {s.highlights.map((h, i) => (
              <li key={i}>{h}</li>
            ))}
          </ul>
        </>
      )}
      {s.characters.some((c) => c.spent.length) && (
        <>
          <p className="sub-head small">Spent</p>
          <ul className="plain-list">
            {s.characters
              .filter((c) => c.spent.length)
              .map((c) => (
                <li key={c.id}>
                  <b>{c.name}</b>: {c.spent.join(", ")}
                </li>
              ))}
          </ul>
        </>
      )}
      {s.log.length > 0 && (
        <details className="log-details">
          <summary>The combat log ({s.log.length})</summary>
          <ol className="combat-log">
            {s.log.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

/** The party's part as plain lines, for the fight's note (Backstory). */
export function partyLines(s: PartyFight): string[] {
  const lines = [`The party (${s.campaign}): ${s.rounds} ${s.rounds === 1 ? "round" : "rounds"}`];
  if (s.monstersDown.length) lines.push(`Defeated: ${s.monstersDown.join(", ")}`);
  if (s.pcsDown.length) lines.push(`Dropped to 0: ${s.pcsDown.join(", ")}`);
  for (const c of s.characters) lines.push(`${c.name}: dealt ${c.dealt}${c.dealtAllies ? ` (+${c.dealtAllies} to allies)` : ""}, took ${c.taken}, healed others ${c.healing}${c.spent.length ? `; spent ${c.spent.join(", ")}` : ""}`);
  for (const h of s.highlights) lines.push(h);
  return lines;
}

/** C5b: a combat's log while it runs: the public lines (the DM's own too, on the DM's page), polled while open. */
export function CombatLogView({ id, dm }: { id: string; dm?: boolean }) {
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<CombatLogLine[]>([]);
  const busy = useRef(false);
  useEffect(() => {
    if (!open) return;
    const load = async () => {
      if (busy.current) return;
      busy.current = true;
      const r = await api.combatLog(id);
      busy.current = false;
      if (!("error" in r)) setLines(r.log);
    };
    void load();
    const every = setInterval(() => awake() && void load(), 4000);
    return () => clearInterval(every);
  }, [open, id]);
  return (
    <details className="log-details" onToggle={(ev) => setOpen((ev.target as HTMLDetailsElement).open)}>
      <summary>Combat log{open && lines.length ? ` (${lines.length})` : ""}</summary>
      {open && !lines.length && <p className="note">Nothing yet.</p>}
      <ol className="combat-log">
        {[...lines].reverse().map((l) => (
          <li key={l.id} className={`log-${l.kind}`}>
            {l.text}
            {dm && l.dmText ? <small className="dm-line">{l.dmText}</small> : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

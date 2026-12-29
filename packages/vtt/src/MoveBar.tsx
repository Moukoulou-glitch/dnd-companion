import { useEffect, useState } from "react";
import { DASH_MAX, budget, warnings, type Budget, type Counted, type Mode, type Way, type WayDo } from "./shared/movement";

export const OK = 0x8fe3a5;
export const DASHING = 0xf2d27a;
export const OVER = 0xff8f8f;
/** Within what it has; with one Dash more; past that too. */
export const colourOf = (b: Budget) => (b.left === undefined || b.left >= 0 ? OK : b.dash ? DASHING : OVER);

const MODES: [Mode, string][] = [["walk", "Walk"], ["fly", "Fly"], ["climb", "Climb"], ["swim", "Swim"], ["crawl", "Crawl"], ["squeeze", "Squeeze"]];

/** What the one whose turn it is has spent of its movement, and what to do about it. It only says: nothing is stopped. */
export function MoveBar({ way, counted, speeds, high, notes = [], act, speed }: { way: Way | undefined; counted: Counted; speeds: Record<string, number> | undefined; /** Off the ground now. */ high: boolean; notes?: string[]; act: (what: WayDo) => void; /** The DM's, for a creature: its walking speed, typed. */ speed?: { value: number | undefined; set: (n: number | undefined) => void } | undefined }) {
  const b = budget(way, counted.spent, speeds, high);
  const last = way?.stops.length && way.stops.length > 1 ? way.stops.at(-1) : undefined;
  const why = [counted.rough ? `${counted.rough} for difficult ground or creatures in the way` : "", counted.slow ? `${counted.slow} for climbing, swimming, crawling or squeezing` : "", counted.halved ? `${counted.halved} for a halved speed (Spirit Guardians)` : ""].filter(Boolean);
  const warns = warnings(counted, way?.calm);
  const colour = `#${colourOf(b).toString(16).padStart(6, "0")}`;
  return (
    <div className="move" role="group" aria-label="Movement this turn">
      <div className="move-top">
        <strong role="status" style={{ color: colour }}>
          {b.all === undefined ? `${counted.spent} ft moved` : `${counted.spent} of ${b.all} ft`}
        </strong>
        <span className="muted small grow">{b.left === undefined ? "" : b.left >= 0 ? `${b.left} left` : b.dash ? `${-b.left} over: a Dash` : `${-b.left} over`}</span>
        <button type="button" className="chip" aria-pressed={!!way?.dash} title="Each Dash adds your speed. Click again to add one more; it goes back to none after the last." onClick={() => act({ do: "dash", dash: way?.dash ? (way.dash >= Math.min(3, DASH_MAX) ? 0 : way.dash + 1) : 1 })}>
          Dash{way && way.dash > 1 ? ` ×${way.dash}` : ""}
        </button>
        <button type="button" className="chip" aria-pressed={!!way?.calm} title="Its movement doesn't provoke opportunity attacks this turn" onClick={() => act({ do: "calm", calm: !way?.calm })}>
          Disengage
        </button>
      </div>
      {b.all !== undefined && b.all > 0 && (
        <div className="move-line" aria-hidden="true">
          <span style={{ width: `${Math.min(100, (100 * counted.spent) / b.all)}%`, background: colour }} />
        </div>
      )}
      {(why.length > 0 || notes.length > 0) && <p className="muted small">{[...(why.length ? [`With ${why.join(" and ")}`] : []), ...notes].join(". ")}.</p>}
      {warns.length > 0 && (
        <ul className="move-warn" role="status">
          {warns.map((w) => (
            <li key={w.long}>{w.long}</li>
          ))}
        </ul>
      )}
      {b.mode === "squeeze" && <p className="muted small">Squeezing: disadvantage on its attacks and Dexterity saves; attacks against it have advantage.</p>}
      <div className="move-do">
        <label className="grow">
          <span className="sr-only">How it moves</span>
          <select className="field" value={b.mode} onChange={(e) => act({ do: "how", how: e.target.value as Mode })}>
            {MODES.map(([m, text]) => (
              <option key={m} value={m}>
                {text}
                {speeds?.[m] !== undefined ? ` ${speeds[m]} ft` : m === "fly" && speeds ? " (no speed known)" : m !== "walk" && m !== "fly" ? ", costs double" : ""}
              </option>
            ))}
          </select>
        </label>
        {speed && <Speed {...speed} />}
      </div>
      {last && (
        <div className="move-do">
          <button type="button" className="plain" title="Back to where it was before its last move; its feet come back too (Ctrl+Z)" aria-keyshortcuts="Control+Z" onClick={() => act({ do: "back" })}>
            Take back <kbd>Ctrl Z</kbd>
          </button>
          <button type="button" className="plain" title="Pushed, teleported, or just put there: the last move costs nothing" aria-pressed={!!last.free} onClick={() => act({ do: "free" })}>
            {last.free ? "Count it" : "It was free"}
          </button>
          <button type="button" className="plain" title="Counted from where it stands now" onClick={() => act({ do: "again" })}>
            From 0
          </button>
        </div>
      )}
    </div>
  );
}
function Speed({ value, set }: { value: number | undefined; set: (n: number | undefined) => void }) {
  const text = value === undefined ? "" : String(value);
  const [typed, setTyped] = useState(text);
  useEffect(() => setTyped(text), [text]);
  const keep = () => {
    const n = Math.round(Number(typed));
    if (!typed.trim()) set(undefined);
    else if (n >= 0 && n <= 1000) n !== value && set(n);
    else setTyped(text);
  };
  return (
    <label className="move-speed">
      <span className="small muted">Speed</span>
      <input className="field short" inputMode="numeric" value={typed} placeholder="?" title="Its walking speed in feet. Empty: its stat block's." onChange={(e) => setTyped(e.target.value)} onBlur={keep} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
    </label>
  );
}

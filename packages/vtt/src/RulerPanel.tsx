import { over } from "./shared/ground";
import { useState } from "react";
import { inWords, scaleFrom, type Diagonals } from "./shared/measure";
import type { Grid } from "./shared/table";
import type { RulerHand } from "./useRuler";

/** With how high they are, which tells them apart. */
export const named = (t: { name: string; height?: number | undefined; ground?: number | undefined }) => `${t.name}${over(t) ? `, ${Math.abs(over(t))} ft ${over(t) > 0 ? "up" : "down"}` : ""}`;
const RANGES = [5, 10, 30, 60, 120];

/** The ruler's own few choices. `count`, `scale`: the DM's, for the whole campaign and for this map. */
export function RulerPanel({ hand, grid, count, scale, close }: { hand: RulerHand; grid: Grid; count?: (how: Diagonals) => void; scale?: (size: number) => void; close: () => void }) {
  const [feet, setFeet] = useState("");
  const { ruler, measured, range } = hand;
  const line = ruler && ruler.spots.length === 2 ? Math.hypot(ruler.spots[0]!.x - ruler.spots[1]!.x, ruler.spots[0]!.y - ruler.spots[1]!.y) : 0;
  const size = scaleFrom(line, Number(feet) || 0);
  const fits = Number.isFinite(size) && size >= 8 && size <= 4000;
  return (
    <section className="panel" aria-label="Ruler">
      <div className="panel-head">
        <h2>Ruler</h2>
        <button className="plain" onClick={close}>
          Close
        </button>
      </div>
      <p>Drag from one place to another. For a way round, click each corner, and the last one twice.</p>
      <p className="muted small">From a token it counts from its nearest side. Alt: exactly there. Esc clears it. The M key takes it up and puts it away.</p>
      {measured && (
        <p className="fits" role="status">
          {measured.beneath.last && `${measured.to ?? "Up there"}: `}
          <strong>{measured.whole} ft</strong>
          {measured.up !== 0 && ` (${measured.total} across, ${Math.abs(measured.up)} ${measured.up > 0 ? "up" : "down"})`}
          {!measured.up && measured.squares !== undefined && measured.straight !== measured.total && ` (${measured.straight} ft in a straight line)`}
        </p>
      )}
      {measured?.beneath.last && (
        <p className="fits">
          The ground there: <strong>{inWords(measured.beneath.last)}</strong>
        </p>
      )}
      {measured?.beneath.first && (
        <p className="fits">
          From the ground under {measured.from ?? "the start"}: <strong>{inWords(measured.beneath.first)}</strong>
        </p>
      )}
      {(["first", "last"] as const).map((which) => {
        const e = hand.ends[which] ?? (which === "last" && ruler?.spots.length === 1 && hand.ends.first ? { all: hand.ends.first.all.filter((t) => t.id !== hand.ends.first!.of), of: undefined } : undefined);
        return (
          e && (
            <label key={which} className="stack">
              <span>{which === "first" ? "Several stand there. From" : "To"}</span>
              <select className="field" value={e.of ?? ""} onChange={(x) => hand.swap(which, e.all.find((t) => t.id === x.target.value)!)}>
                {e.of === undefined && (
                  <option value="" disabled>
                    Whom?
                  </option>
                )}
                {e.all.map((t) => (
                  <option key={t.id} value={t.id}>
                    {named(t)}
                  </option>
                ))}
              </select>
            </label>
          )
        );
      })}
      <fieldset>
        <legend>A circle round where it starts</legend>
        <div className="chips">
          {RANGES.map((r) => (
            <button key={r} type="button" className="chip" aria-pressed={range === r} onClick={() => hand.setRange(range === r ? undefined : r)}>
              {r} ft
            </button>
          ))}
        </div>
        <label className="row">
          <span className="grow">Feet</span>
          <input className="field short" type="number" min={1} max={5000} value={range ?? ""} placeholder="None" onChange={(e) => hand.setRange(Math.min(5000, Math.max(0, Math.round(Number(e.target.value)))) || undefined)} />
        </label>
        {range && !ruler && <p className="muted small">Click a token, or any place.</p>}
      </fieldset>
      <label className="row check">
        <input type="checkbox" checked={hand.shared} onChange={(e) => hand.setShared(e.target.checked)} />
        <span>{count ? "Players see it too" : "The others see it too"}</span>
      </label>
      {count && hand.shared && <p className="muted small">They see where it starts and ends, also in the dark.</p>}
      {grid.type !== "none" &&
        (count ? (
          <label className="stack">
            <span>Counting, in this whole campaign</span>
            <select className="field" value={hand.diagonals} onChange={(e) => count(e.target.value as Diagonals)}>
              <option value="five">{grid.type === "square" ? "Every square 5 ft, slanting too (PHB)" : "Every hex 5 ft (PHB)"}</option>
              <option value="alternate">{grid.type === "square" ? "Slanting: 5, 10, 5, 10 ft (DMG option)" : "Every hex 5 ft; on squares, slanting 5, 10 (DMG option)"}</option>
              <option value="true">The line's own length, no squares</option>
            </select>
          </label>
        ) : (
          <p className="muted small">{hand.diagonals === "true" ? "Your DM counts the line's own length." : hand.diagonals === "alternate" && grid.type === "square" ? "Slanting squares count 5, then 10 ft." : grid.type === "square" ? "Every square is 5 ft, slanting too." : "Every hex is 5 ft."}</p>
        ))}
      {scale && grid.type === "none" && (
        <fieldset>
          <legend>This map's scale</legend>
          <p>{line ? "How long is the line you drew?" : "The map has no grid. Draw a line over something whose length you know, then write it here."}</p>
          <div className="row">
            <input className="field short" type="number" min={1} aria-label="Feet" placeholder="Feet" value={feet} onChange={(e) => setFeet(e.target.value)} />
            <button className="btn" disabled={!line || !fits} onClick={() => (scale(size), setFeet(""))}>
              Set the scale
            </button>
          </div>
          <p className="muted small">Tokens and lights go by it too: a Medium one becomes 5 ft across.</p>
        </fieldset>
      )}
    </section>
  );
}

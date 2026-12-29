import { auraTo, inAura, pastAura, type Standing } from "./shared/auras";
import type { Diagonals } from "./shared/measure";
import type { AuraTo, Grid, TokenChange } from "./shared/table";
import type { Shown } from "./TokenLayer";

const WHO: [AuraTo, string, string][] = [
  ["all", "Everyone sees", "Its auras show on the players' screens too"],
  ["dm", "Only you", "Its auras show on your map alone"],
  ["off", "Off", "Its auras aren't drawn"],
];
/** A token's auras: who sees them, and those standing in each, picked with one click. */
export function AuraPick({ token, nameOf, all, grid, diagonals, change, pick }: { token: Shown; nameOf: (id: string) => string; all: Standing[]; grid: Grid; diagonals: Diagonals; change: (c: TokenChange) => void; pick: (ids: string[]) => void }) {
  const me = all.find((s) => s.id === token.id);
  if (!me?.auras?.length) return null;
  const to = auraTo(token);
  return (
    <div className="auras" role="group" aria-label="Auras">
      {to !== "off" &&
        me.auras.map((a) => {
          const ids = inAura(a, me, all, grid, diagonals);
          const past = pastAura(a, me, all, grid.size);
          return (
            <div key={a.name}>
              <div className="row">
                <span className="grow">
                  <i className="aura-dot" style={{ background: a.color }} /> {a.name}, {a.feet} ft
                </span>
                <button type="button" className="plain" disabled={!ids.length} title={a.for === "foes" ? "The enemies in it" : a.for === "allies" ? "The allies in it" : "Everyone in it"} onClick={() => pick(ids)}>
                  {ids.length ? `Damage or conditions for ${ids.length}` : "Nobody in it"}
                </button>
              </div>
              {past.map((p) => (
                <p key={p.id} className="muted small">
                  {nameOf(p.id)} is {Math.abs(p.up)} ft {p.up > 0 ? "higher" : "lower"}: out of it
                </p>
              ))}
            </div>
          );
        })}
      <div className="chips" role="radiogroup" aria-label="Who sees its auras">
        {to === "off" && <span className="muted small">Auras:</span>}
        {WHO.map(([is, text, title]) => (
          <button key={is} type="button" className="chip" role="radio" aria-checked={to === is} aria-pressed={to === is} title={title} onClick={() => change({ aura: is })}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

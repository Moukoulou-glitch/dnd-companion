import type { CombatSummary } from "../combatSummary";

const ord = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);
const times = (n: number) => (n > 1 ? ` ×${n}` : "");

/** After End combat: the fight in numbers, then what was spent and what's still on you. */
export function CombatSummaryPanel({ summary: s, onAmmo, onClose }: { summary: CombatSummary; onAmmo?: () => void; onClose: () => void }) {
  const healedOthers = s.healed.companions + s.healed.party.reduce((n, p) => n + p.amount, 0);
  const types = Object.entries(s.dealt.byType)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  const lasting = s.still.filter((x) => x.fromFight);
  const before = s.still.filter((x) => !x.fromFight);
  return (
    <div className="fight-summary">
      <p className="note">
        {s.rounds ? `${s.rounds} ${s.rounds === 1 ? "turn" : "turns"} of yours` : "No turns tracked"}
        {s.minutes ? ` · ${s.minutes} min at the table` : ""}
        {s.attacks.made ? ` · ${s.attacks.made} attack ${s.attacks.made === 1 ? "roll" : "rolls"}` : ""}
        {s.attacks.crits ? `, ${s.attacks.crits} critical` : ""}
        {s.attacks.ones ? `, ${s.attacks.ones} natural 1${s.attacks.ones === 1 ? "" : "s"}` : ""}
        {s.saves ? ` · ${s.saves} ${s.saves === 1 ? "save" : "saves"}` : ""}
      </p>
      <div className="fight-tiles">
        <div className="fight-tile dealt">
          <span className="fight-num">{s.dealt.total}</span>
          <span className="fight-label">damage rolled</span>
        </div>
        <div className="fight-tile taken">
          <span className="fight-num">{s.taken.total}</span>
          <span className="fight-label">damage taken</span>
        </div>
        <div className="fight-tile healed">
          <span className="fight-num">{s.healed.self + healedOthers}</span>
          <span className="fight-label">hit points healed</span>
        </div>
      </div>

      <section>
        <h2 className="sub-head">Damage you rolled</h2>
        {s.dealt.rolls.length ? (
          <>
            {types.length > 1 && <p className="note">{types.map(([t, n]) => `${n} ${t}`).join(" · ")}</p>}
            <p className="note">
              Biggest: {s.dealt.rolls[0]!.title} ({s.dealt.rolls[0]!.total}). {s.dealt.rolls.length} damage {s.dealt.rolls.length === 1 ? "roll" : "rolls"} in all, yours and your creatures'; what landed is up to your targets' resistances and saves.
            </p>
          </>
        ) : (
          <p className="note">No damage rolled in the app.</p>
        )}
      </section>

      <section>
        <h2 className="sub-head">Damage you took</h2>
        {s.taken.total ? (
          <p className="note">
            {s.taken.total} in {s.taken.hits} {s.taken.hits === 1 ? "hit" : "hits"}
            {s.taken.temp ? ` (${s.taken.temp} of it off temporary hit points)` : ""}; the biggest {s.taken.biggest}. You fell as low as {s.taken.lowest} HP.
            {s.taken.down ? " You went down to 0." : ""}
          </p>
        ) : (
          <p className="note">None.</p>
        )}
        {s.deathSaves && (
          <p className="warn">
            Death saves on your sheet: {s.deathSaves.successes} successes, {s.deathSaves.failures} failures.
          </p>
        )}
      </section>

      <section>
        <h2 className="sub-head">Healing</h2>
        {s.healed.self || healedOthers || s.healed.tempGained || s.healed.rolled ? (
          <ul className="fight-list">
            {s.healed.self > 0 && <li>On you: {s.healed.self} hit points</li>}
            {s.healed.tempGained > 0 && <li>Temporary hit points gained: {s.healed.tempGained}</li>}
            {s.healed.party.map((p) => (
              <li key={p.name}>
                On {p.name}: {p.amount}
              </li>
            ))}
            {s.healed.companions > 0 && <li>On your companions: {s.healed.companions}</li>}
            {s.healed.rolled > 0 && <li>Healing dice rolled in all: {s.healed.rolled}</li>}
          </ul>
        ) : (
          <p className="note">None.</p>
        )}
      </section>

      <section>
        <h2 className="sub-head">Spells you cast</h2>
        {s.spells.length ? (
          <ul className="fight-list">
            {s.spells.map((x) => (
              <li key={`${x.name}-${x.level}-${x.how}`}>
                {x.name}
                {x.level > 0 ? ` (${ord(x.level)} level${x.how && x.how !== "slot" ? `, ${x.how}` : ""})` : x.how ? ` (${x.how})` : ""}
                {times(x.count)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="note">None.</p>
        )}
      </section>

      {(s.used.length > 0 || s.items.length > 0 || s.ammo.length > 0) && (
        <section>
          <h2 className="sub-head">What you used</h2>
          <ul className="fight-list">
            {s.used.map((x) => (
              <li key={`u-${x.label}`}>
                {x.label}
                {times(x.count)}
              </li>
            ))}
            {s.items.map((x) => (
              <li key={`i-${x.label}`}>
                {x.label}
                {times(x.count)}
              </li>
            ))}
            {s.ammo.map((x) => (
              <li key={`a-${x.label}`}>
                {x.label}: {x.count} shot
              </li>
            ))}
          </ul>
          {onAmmo && (
            <button className="big wide" onClick={onAmmo}>
              Pick up ammunition (half can be found)
            </button>
          )}
        </section>
      )}

      {s.summoned.length > 0 && (
        <section>
          <h2 className="sub-head">You summoned</h2>
          <p className="note">{s.summoned.join(", ")}</p>
        </section>
      )}

      <section>
        <h2 className="sub-head">Still on you</h2>
        {s.concentration || lasting.length || before.length ? (
          <ul className="fight-list">
            {s.concentration && (
              <li>
                Concentrating on {s.concentration.name}
                {s.concentration.left ? ` (${s.concentration.left})` : ""}
              </li>
            )}
            {lasting.map((x, i) => (
              <li key={`l-${i}`}>
                {x.name}
                {x.left ? ` (${x.left})` : ""} <span className="fight-new">from this fight</span>
              </li>
            ))}
            {before.map((x, i) => (
              <li key={`b-${i}`} className="fight-old">
                {x.name}
                {x.left ? ` (${x.left})` : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="note">Nothing.</p>
        )}
      </section>

      <p className="note">Saved in your notes too (Backstory, red).</p>
      <button className="big primary wide" onClick={onClose}>
        Done
      </button>
    </div>
  );
}

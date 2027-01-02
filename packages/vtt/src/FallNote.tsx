import { useState } from "react";
import { SentNote } from "./SentNote";
import type { Changes } from "./useChanges";
import type { Fall, Falls } from "./useFalls";

/** Who fell, and what it does to them: the DM says so, or changes it. */
export function FallNote({ falls, changes }: { falls: Falls; changes: Changes }) {
  return (
    <>
      {falls.falls.length > 0 && (
        <div className="ended pushes" role="alert">
          {falls.falls.map((f) => (
            <One key={f.id} fall={f} falls={falls} />
          ))}
        </div>
      )}
      <SentNote changes={changes} on="fall" />
    </>
  );
}
function One({ fall: f, falls }: { fall: Fall; falls: Falls }) {
  const [amount, setAmount] = useState(String(f.amount));
  const n = Math.max(0, Math.min(999, Math.trunc(Number(amount)) || 0));
  return (
    <div>
      <p>
        <strong>{f.name}</strong> falls {f.feet} ft. {f.text}
      </p>
      <input className="field fall-damage" type="number" inputMode="numeric" min={0} max={999} aria-label={`Damage of ${f.name}'s fall`} title="Less, for Slow Fall and the like" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <button type="button" className="btn" onClick={() => falls.settle(f.id, n)}>
        {n ? `${n} damage, prone` : "No damage"}
      </button>
      <button type="button" className="plain" aria-label={`Nothing comes of ${f.name}'s fall`} title="Nothing comes of it" onClick={() => falls.drop(f.id)}>
        ✕
      </button>
    </div>
  );
}

import { useState } from "react";
import { signOf } from "./shared/signs";

export const TYPES = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];
export const CONDITIONS = ["blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious"];

export type Hurt = { do: "damage"; amount: number; type?: string; magical?: boolean } | { do: "heal"; amount: number } | { do: "temp"; amount: number };

/** Damage, healing, temporary hit points: a number and a button. `typed`: the damage's type counts (a character's resistances). Stays as typed when it didn't go through. */
export function HurtForm({ busy = false, typed, onType, act }: { busy?: boolean; typed?: boolean; onType?: (type: string) => void; act: (h: Hurt) => Promise<boolean> }) {
  const [amount, setAmount] = useState("");
  const [type, setType] = useState("");
  const [magical, setMagical] = useState(false);
  const n = Math.min(5000, Math.max(0, Math.trunc(Number(amount)) || 0));
  const go = (h: Hurt) => {
    if (n && !busy) void act(h).then((ok) => ok && setAmount(""));
  };
  return (
    <form
      className="hurt"
      onSubmit={(e) => {
        e.preventDefault();
        go({ do: "damage", amount: n, ...(typed && type ? { type } : {}), ...(typed && magical ? { magical } : {}) });
      }}
    >
      <input className="field" type="number" inputMode="numeric" min={1} max={5000} placeholder="Amount" aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
      {typed && (
        <div className="hurt-type">
          <select className="field" aria-label="Damage type" value={type} onChange={(e) => (setType(e.target.value), onType?.(e.target.value))}>
            <option value="">Damage type: any</option>
            {TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <label className="check" title="Resistance to nonmagical damage doesn't apply">
            <input type="checkbox" checked={magical} onChange={(e) => setMagical(e.target.checked)} />
            <span>Magical</span>
          </label>
        </div>
      )}
      <button className="btn danger" disabled={!n || busy}>
        Damage
      </button>
      <button type="button" className="btn plainer" disabled={!n || busy} onClick={() => go({ do: "heal", amount: n })}>
        Heal
      </button>
      <button type="button" className="btn plainer" disabled={!n || busy} title="Temporary hit points don't add up" onClick={() => go({ do: "temp", amount: n })}>
        Temp
      </button>
    </form>
  );
}

export function Conditions({ on, busy = false, set }: { on: string[]; busy?: boolean; set: (name: string, on: boolean) => void }) {
  return (
    <details>
      <summary>Conditions{on.length ? `: ${on.join(", ")}` : ""}</summary>
      <div className="chips">
        {CONDITIONS.map((c) => (
          <button key={c} type="button" className="chip" aria-pressed={on.includes(c)} disabled={busy} onClick={() => set(c, !on.includes(c))}>
            <svg className="sign" viewBox="0 0 24 24" aria-hidden="true" style={{ background: `#${signOf(c).color.toString(16).padStart(6, "0")}` }}>
              <path d={signOf(c).d} />
            </svg>
            {c}
          </button>
        ))}
      </div>
    </details>
  );
}

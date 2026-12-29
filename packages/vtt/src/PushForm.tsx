import { useState } from "react";
import type { Shove } from "./shared/pushes";

/** The DM's own push or pull, from a token's menu: an arrow shows where it goes before it does. */
export function PushForm({ from, others, offer }: { /** Whose push it most likely is. */ from: string | undefined; others: { id: string; name: string }[]; offer: (from: string, shove: Shove) => void }) {
  const [feet, setFeet] = useState("10");
  const [by, setBy] = useState(from ?? others[0]?.id ?? "");
  if (!others.length) return null;
  const n = Math.round(Number(feet) / 5) * 5;
  const go = (toward: boolean) => offer(by, { feet: n, toward });
  return (
    <details className="push-form">
      <summary>Push or pull</summary>
      <div className="row">
        <input className="field" type="number" min={5} max={300} step={5} value={feet} aria-label="How many feet" onChange={(e) => setFeet(e.target.value)} />
        ft
        <select className="field" value={by} aria-label="By whom" onChange={(e) => setBy(e.target.value)}>
          {others.map((o) => (
            <option key={o.id} value={o.id}>
              by {o.name}
            </option>
          ))}
        </select>
      </div>
      <div className="row">
        <button type="button" className="plain" disabled={!(n >= 5 && n <= 300)} onClick={() => go(false)}>
          Push away
        </button>
        <button type="button" className="plain" disabled={!(n >= 5 && n <= 300)} onClick={() => go(true)}>
          Pull closer
        </button>
      </div>
    </details>
  );
}

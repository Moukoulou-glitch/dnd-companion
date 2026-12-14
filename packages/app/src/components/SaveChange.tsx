import { useState } from "react";
import type { RollChange } from "../monsterAsks";

/**
 * L1: the DM changes a save already rolled: its d20 replaced by a foretold one (Portent) or a reroll, or a number
 * added or taken away (Bane, Bless, Cutting Words). The save is judged again; a failure still gets Legendary Resistance.
 */
export function SaveChange({ onChange, label = "The roll changed (Portent, Bane…)" }: { onChange: (c: RollChange) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const [d20, setD20] = useState("");
  const [plus, setPlus] = useState("");
  const [why, setWhy] = useState("");
  const n = d20.trim() ? Math.trunc(Number(d20)) : undefined;
  const p = plus.trim() ? Math.trunc(Number(plus.replace("−", "-"))) : undefined;
  const okD20 = n === undefined || (Number.isFinite(n) && n >= 1 && n <= 20);
  const okPlus = p === undefined || (Number.isFinite(p) && Math.abs(p) <= 30);
  if (!open)
    return (
      <button className="link save-change-open" onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  return (
    <div className="save-change">
      <div className="row-gap">
        <label>
          d20 is <input type="number" inputMode="numeric" min={1} max={20} aria-label="The new d20" placeholder="—" value={d20} onChange={(ev) => setD20(ev.target.value)} />
        </label>
        <label>
          and <input inputMode="numeric" aria-label="Add or take away" placeholder="±0" value={plus} onChange={(ev) => setPlus(ev.target.value.replace(/[^0-9+−-]/g, "").slice(0, 4))} />
        </label>
      </div>
      <input className="search" aria-label="Why it changed" placeholder={n !== undefined ? "Portent" : "Bane, Bless, Cutting Words…"} value={why} maxLength={60} onChange={(ev) => setWhy(ev.target.value)} />
      <div className="enc-actions">
        <button className="big" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button
          className="big primary"
          disabled={(n === undefined && !p) || !okD20 || !okPlus}
          onClick={() => {
            onChange({ ...(n !== undefined ? { d20: n } : {}), ...(p ? { plus: p } : {}), why: why.trim() || (n !== undefined ? "Portent" : p! < 0 ? "Taken away" : "Added") });
            setOpen(false);
            setD20("");
            setPlus("");
            setWhy("");
          }}
        >
          Change it
        </button>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { HEIGHT_MAX, HEIGHT_MIN } from "./shared/table";

const within = (n: number) => Math.max(HEIGHT_MIN, Math.min(HEIGHT_MAX, Math.round(n)));

/** Feet from the scene's ground, by fives or typed. */
export function HeightField({ value, set, label = "Height from the ground (ft)" }: { value: number; set: (n: number) => void; label?: string }) {
  const [typed, setTyped] = useState(String(value));
  useEffect(() => setTyped(String(value)), [value]);
  const keep = () => {
    const n = typed.trim() === "" ? 0 : Number(typed);
    if (Number.isFinite(n) && within(n) !== value) set(within(n));
    else setTyped(String(value));
  };
  return (
    <div
      className="row height-row"
      onKeyDown={(e) => {
        if (e.key !== "PageUp" && e.key !== "PageDown") return;
        e.preventDefault();
        set(within(value + (e.key === "PageUp" ? 5 : -5)));
      }}
    >
      <span className="grow">{label}</span>
      <button type="button" className="chip" aria-label="5 feet lower" title="5 feet lower (Page Down)" onClick={() => set(within(value - 5))}>
        −
      </button>
      <input className="field short" inputMode="numeric" aria-label={label} value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={keep} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      <button type="button" className="chip" aria-label="5 feet higher" title="5 feet higher (Page Up)" onClick={() => set(within(value + 5))}>
        +
      </button>
    </div>
  );
}

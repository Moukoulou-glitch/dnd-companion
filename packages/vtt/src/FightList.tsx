import { Eye } from "./Eye";
import { useEffect, useRef, useState, type ReactNode } from "react";

export interface Row {
  key: string;
  name: string;
  init: number | null;
  /** What's said of it: its hit points to the DM, how hurt it looks to players. */
  note?: string;
  down?: boolean;
  out?: boolean;
  mine?: boolean;
  monster: boolean;
  /** Acts right after the one above it. */
  after?: boolean | undefined;
  /** Beside a character of theirs: theirs to play. */
  beside?: boolean | undefined;
  /** Its token, when there's one to find. */
  token?: string | null;
  /** The shared screen's: the token whose eyes it has to see through (null: none on this map). */
  eyes?: string | null | undefined;
}

/** The combat beside the map, in the order of its turns: one list for the DM and for players. */
export function FightList({ round, begun, turn, rows, find, through, see, children }: { round: number; begun: boolean; /** Whose turn, by key (none: not told). */ turn: string | null; rows: Row[]; find: (token: string) => void; /** Whose eyes the screen sees through now, by token. */ through?: string | null | undefined; see?: (token: string) => void; children?: ReactNode }) {
  const [open, setOpen] = useState(() => window.innerWidth >= 700);
  const now = rows.find((r) => r.key === turn);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // Not given back to React: in newer browsers scrolling answers with a promise.
    void list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [turn, open]);
  const says = !begun ? "Rolling initiative" : !now ? "The DM's turn" : now.mine && !now.beside ? "Your turn" : `${now.name}'s turn`;
  return (
    <section className={now?.mine && begun ? "fight yours" : "fight"} aria-label="Combat">
      <button className="fight-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="muted small">{begun ? `Round ${round}` : "Combat"}</span>
        <strong role="status">{says}</strong>
      </button>
      {open && (
        <ol ref={list}>
          {rows.map((r) => (
            <li key={r.key} aria-current={begun && r.key === turn ? "true" : undefined}>
              {see && <Eye open={!!r.eyes && r.eyes === through} name={r.name} disabled={!r.eyes} pick={() => see(r.eyes!)} />}
              <button className={`fighter${r.down || r.out ? " gone" : ""}${r.monster ? " monster" : ""}`} disabled={!r.token} title={r.token ? "Find it on the map" : "Not on the map"} onClick={() => r.token && find(r.token)}>
                <span className="init">{r.after ? "↳" : (r.init ?? "–")}</span>
                <span className="grow">{r.name}</span>
                <span className="muted small">{r.out ? "sits out" : r.note}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {open && children}
    </section>
  );
}

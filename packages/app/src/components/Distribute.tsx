import { useState } from "react";
import { NumberStep } from "./Adjust";

export interface Share {
  name: string;
  amount: number;
  me?: boolean;
  /** Who it goes to, picked from the creatures the app tracks ("other": one it doesn't). */
  target?: string;
}

/** A creature the app tracks, to pick in a box: the most it can take (Preserve Life: up to half its maximum), and why not. */
export interface DistTarget {
  id: string;
  name: string;
  sub?: string;
  cap?: number;
  /** A reason it can't have it (an undead or a construct): warned, not stopped. */
  warn?: string;
}

/**
 * Sharing out a pool of healing among creatures (Preserve Life: 5 × cleric
 * level): first how many creatures, then a box for each with how much it gets.
 */
export function DistributePanel({
  pool,
  what,
  note,
  myMax,
  onDone,
  max = 30,
  targets,
}: {
  pool: number;
  /** "hit points" */
  what: string;
  note?: string;
  /** The most you can give yourself (half your maximum minus what you have now). */
  myMax?: number;
  onDone: (shares: Share[]) => void;
  max?: number;
  /** The creatures to pick from (you, party members in session, companions); with "Someone else" for the rest. */
  targets?: DistTarget[];
}) {
  const [count, setCount] = useState<number | null>(null);
  const [pick, setPick] = useState(2);
  const [shares, setShares] = useState<Share[]>([]);
  if (count === null)
    return (
      <>
        <p className="question">Among how many creatures?</p>
        <p className="note">
          {pool} {what} to share out{note ? `. ${note}` : ""}.
        </p>
        <div className="group">
          <NumberStep label="Creatures" sub={`1 to ${max}`} value={pick} min={1} max={max} onChange={setPick} />
        </div>
        <button
          className="big primary wide"
          onClick={() => {
            const each = Math.floor(pool / pick);
            setShares(Array.from({ length: pick }, (_, i) => ({ name: "", amount: each + (i < pool - each * pick ? 1 : 0) })));
            setCount(pick);
          }}
        >
          Next
        </button>
      </>
    );
  const used = shares.reduce((t, s) => t + s.amount, 0);
  const left = pool - used;
  const set = (i: number, p: Partial<Share>) => setShares(shares.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const meOver = shares.some((s) => s.me && myMax !== undefined && s.amount > myMax);
  const tOf = (s: Share) => (s.target ? targets?.find((t) => t.id === s.target) : undefined);
  // Picked twice: one creature's share is one box.
  const twice = targets ? shares.some((s, i) => s.target && s.target !== "other" && shares.findIndex((x) => x.target === s.target) !== i) : false;
  const overs = shares.filter((s) => tOf(s)?.cap !== undefined && s.amount > tOf(s)!.cap!);
  return (
    <>
      <p className={`dist-left${left < 0 ? " bad" : ""}`} role="status">
        <b>{left}</b> of {pool} {what} left{left < 0 ? ": that's more than you have" : ""}
      </p>
      {note && <p className="note">{note}.</p>}
      <div className="dist-list">
        {shares.map((s, i) => (
          <div className={`dist-box${s.me ? " me" : ""}`} key={i}>
            <div className="dist-head">
              <span className="dist-n">{i + 1}</span>
              {targets ? (
                <select className="search" value={s.target ?? ""} aria-label={`Who gets share ${i + 1}`} onChange={(e) => set(i, { target: e.target.value, me: e.target.value === "me" })}>
                  <option value="">Who?</option>
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.cap !== undefined ? ` (up to ${t.cap})` : ""}
                    </option>
                  ))}
                  <option value="other">Someone else (not in the app)</option>
                </select>
              ) : null}
              {(!targets || s.target === "other") && <input
                className="search"
                placeholder={s.me ? "Me" : `Creature ${i + 1}`}
                value={s.me ? "Me" : s.name}
                disabled={s.me}
                maxLength={40}
                onChange={(e) => set(i, { name: e.target.value })}
                aria-label={`Name of creature ${i + 1}`}
              />}
              {!targets && myMax !== undefined && (i === 0 || s.me) && (
                <label className="dist-me">
                  <input type="checkbox" checked={!!s.me} onChange={(e) => set(i, { me: e.target.checked })} /> me
                </label>
              )}
            </div>
            <NumberStep label="Hit points" {...(tOf(s)?.cap !== undefined ? { sub: `${tOf(s)!.sub ? `${tOf(s)!.sub} · ` : ""}up to ${tOf(s)!.cap}` } : s.me && myMax !== undefined ? { sub: `you can take up to ${myMax}` } : {})} value={s.amount} min={0} max={pool} onChange={(n) => set(i, { amount: n })} />
            {tOf(s)?.warn && <p className="warn">{tOf(s)!.warn}</p>}
          </div>
        ))}
      </div>
      {meOver && !targets && <p className="over-banner">You'd go above half your hit point maximum; only {myMax} will be healed.</p>}
      {overs.length > 0 && <p className="over-banner">{overs.map((s) => `${tOf(s)!.name}: only ${tOf(s)!.cap} (up to half the hit point maximum)`).join("; ")}.</p>}
      {twice && <p className="warn">The same creature is picked twice: each box is one creature.</p>}
      <div className="big-actions">
        <button className="big" onClick={() => setCount(null)}>
          Back
        </button>
        <button className="big primary" disabled={used <= 0} onClick={() => onDone(shares.map((s, i) => ({ ...s, name: s.me ? "Me" : tOf(s)?.name ?? (s.name.trim() || `Creature ${i + 1}`) })).filter((s) => s.amount > 0))}>
          {left < 0 ? "Heal anyway" : "Heal"}
        </button>
      </div>
    </>
  );
}

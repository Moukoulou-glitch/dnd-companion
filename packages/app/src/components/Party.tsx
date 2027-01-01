import { useState } from "react";
import type { ContentRegistry, DerivedSheet } from "@dnd/engine";
import type { Character } from "@dnd/schema";
import { useCaught } from "../near";

export interface PartyEntry {
  id: string;
  name: string;
  character: Character;
  sheet: DerivedSheet;
  active?: boolean;
}

/**
 * Who else is in this character's campaign, and how they are: hit points, AC, conditions, concentration.
 * Only to see: spells, features, attacks and items reach them from their own places in the app.
 */
export function PartyInfo({ party, reg }: { party: PartyEntry[]; reg: ContentRegistry }) {
  if (!party.length) return <p className="note">No one else in this campaign yet: your DM puts characters in one with a Campaign tag.</p>;
  return (
    <>
      <p className="note">Your party. To heal, bless, attack or hand someone an item, do it from its own place (a spell, an action, an item): they're offered there as targets.</p>
      {party.some((p) => p.active === false) && <p className="warn">Not in session: you can see your party, but not target them until your DM starts the session.</p>}
      <div className="group">
        {party.map((p) => {
          const c = p.character;
          const s = p.sheet;
          const classes = c.classes.map((cl) => `${reg.find(cl.class, "class")?.name ?? cl.class} ${cl.level}`).join(" / ");
          const effects = s.effects.map((e) => e.name);
          return (
            <div key={p.id} className="row party-row">
              <div className="row-main">
                <div className="row-title">{c.name}</div>
                <div className="row-sub">{classes}</div>
                <div className="party-stats">
                  <span className={`tag${c.hp.current === 0 ? " danger-text" : ""}`}>
                    HP {c.hp.current}/{s.hpMax.total}
                    {c.hp.temp ? ` +${c.hp.temp}` : ""}
                  </span>
                  <span className="tag">AC {s.ac.total}</span>
                  {s.concentration && <span className="tag">◎ {s.concentration.name}</span>}
                </div>
                {effects.length > 0 && <div className="row-sub">{effects.join(", ")}</div>}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

/**
 * After casting a spell with a save (Command, Suggestion, Zone of Truth…): which party members must save against it.
 * Each is asked; the spell's effect lands on those who fail.
 */
/** One more picked, as far as `max` allows: with one creature only, the new pick replaces the old one; at the limit, nothing. */
export function togglePick(picked: string[], id: string, max?: number): string[] {
  if (picked.includes(id)) return picked.filter((x) => x !== id);
  if (max === 1) return [id];
  if (max !== undefined && picked.length >= max) return picked;
  return [...picked, id];
}

/** "Pick one" or "Pick up to N", for a spell or feature with a set number of targets. */
export function pickHint(max?: number): string {
  return max === undefined ? "" : max === 1 ? "One creature only." : `Up to ${max} creatures.`;
}

/** Those to pick from, by the map: who stands in it first; monsters nobody sees there left out. */
export function byMap<T extends { id: string }>(mates: T[], caught: { inside?: string[] | undefined; seen: string[] } | undefined): { inside: T[]; rest: T[] } {
  const there = caught ? mates.filter((m) => !m.id.startsWith("m:") || caught.seen.includes(m.id)) : mates;
  const inside = there.filter((m) => caught?.inside?.includes(m.id));
  return { inside, rest: there.filter((m) => !inside.includes(m)) };
}

export function SaveTargets({ from, spell, save, mates, onAsk, onNone, dc, max }: { /** Whose spell: for who stands in it on the map. */ from?: string; spell: string; save: string; mates: { id: string; name: string }[]; onAsk: (ids: string[], dc?: number) => void; onNone: () => void; dc?: { value: number; note?: string }; max?: number }) {
  const caught = useCaught(from, spell);
  const { inside, rest } = byMap(mates, caught);
  // Those in it are picked already, as they come and go, till someone picks otherwise.
  const [own, setOwn] = useState<string[]>();
  const offered = [...inside, ...rest].map((m) => m.id);
  const pick = (own ?? inside.map((m) => m.id)).filter((id) => offered.includes(id)).slice(0, max ?? 99);
  const setPick = (next: (p: string[]) => string[]) => setOwn(next(pick));
  const row = (m: { id: string; name: string }) => (
    <button key={m.id} className="tag" aria-pressed={pick.includes(m.id)} disabled={!pick.includes(m.id) && max !== undefined && max > 1 && pick.length >= max} onClick={() => setPick((p) => togglePick(p, m.id, max))}>
      {m.name}
    </button>
  );
  const [dcNow, setDc] = useState(dc?.value ?? 10);
  return (
    <>
      <p className="question">Who must save against {spell}?</p>
      <p className="note">{dc ? save.replace(/^DC \d+ /, `DC ${dcNow} `) : save}. Each party member you pick is asked to roll; on a failure it takes hold.{max !== undefined ? ` ${pickHint(max)}` : ""}</p>
      {dc && (
        <div className="row">
          <div className="row-main">
            <div className="row-title">Save DC</div>
            {dc.note && <div className="row-sub">{dc.note}</div>}
          </div>
          <button className="chip" onClick={() => setDc((n) => Math.max(1, n - 1))}>
            −
          </button>
          <span className="tag">{dcNow}</span>
          <button className="chip" onClick={() => setDc((n) => Math.min(40, n + 1))}>
            +
          </button>
        </div>
      )}
      {caught?.inside && <p className="sub-head">{inside.length ? "In it now, on the map" : "On the map, nobody seen stands in it now"}</p>}
      <div className="choice-grid">
        {(caught?.inside ? inside : rest).map(row)}
      </div>
      {caught?.inside && rest.length > 0 && (
        <>
          <p className="sub-head">Not in it</p>
          <div className="choice-grid">{rest.map(row)}</div>
        </>
      )}
      <button className="big primary wide" disabled={!pick.length} onClick={() => onAsk(pick, dc ? dcNow : undefined)}>
        {pick.length ? `Ask ${mates.filter((m) => pick.includes(m.id)).map((m) => m.name).join(", ")} to save` : "Pick who"}
      </button>
      <button className="link" onClick={onNone}>
        No one in the party
      </button>
    </>
  );
}

import { useState } from "react";
import type { ContentRegistry, DerivedSheet } from "@dnd/engine";
import type { Character } from "@dnd/schema";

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
export function SaveTargets({ spell, save, mates, onAsk, onNone, dc }: { spell: string; save: string; mates: { id: string; name: string }[]; onAsk: (ids: string[], dc?: number) => void; onNone: () => void; dc?: { value: number; note?: string } }) {
  const [pick, setPick] = useState<string[]>([]);
  const [dcNow, setDc] = useState(dc?.value ?? 10);
  return (
    <>
      <p className="question">Who must save against {spell}?</p>
      <p className="note">{dc ? save.replace(/^DC \d+ /, `DC ${dcNow} `) : save}. Each party member you pick is asked to roll; on a failure it takes hold.</p>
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
      <div className="choice-grid">
        {mates.map((m) => (
          <button key={m.id} className="tag" aria-pressed={pick.includes(m.id)} onClick={() => setPick((p) => (p.includes(m.id) ? p.filter((x) => x !== m.id) : [...p, m.id]))}>
            {m.name}
          </button>
        ))}
      </div>
      <button className="big primary wide" disabled={!pick.length} onClick={() => onAsk(pick, dc ? dcNow : undefined)}>
        {pick.length ? `Ask ${mates.filter((m) => pick.includes(m.id)).map((m) => m.name).join(", ")} to save` : "Pick who"}
      </button>
      <button className="link" onClick={onNone}>
        No one in the party
      </button>
    </>
  );
}

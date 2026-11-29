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

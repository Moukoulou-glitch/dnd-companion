import { useState } from "react";
import { METAMAGIC, metamagicCost, metamagicFit, metamagicTooMany, spellTargetCount, type DerivedSheet, type SpellResult } from "@dnd/engine";

export interface MetamagicChoice {
  id: string;
  name: string;
  cost: number;
  detail: string;
}

/**
 * The cast-time Metamagic options that fit this casting, with their costs. Empty: no step to ask
 * (none known, none fits, or no points left).
 */
export function metamagicChoices(sheet: DerivedSheet, sp: SpellResult, level: number, how: { castingTime?: string; readying?: boolean; asReaction?: boolean }): MetamagicChoice[] {
  const mm = sheet.metamagic;
  if (!mm || mm.pools.reduce((n, p) => n + p.remaining, 0) <= 0) return [];
  const targets = spellTargetCount(sp, level);
  return mm.options.flatMap((o) => {
    const def = METAMAGIC.find((m) => m.id === o.id);
    if (!def?.atCast) return [];
    // Readied (cast with the Ready action) or cast with your reaction (War Caster): its time can't change.
    if (o.id === "quickened" && (how.readying || how.asReaction)) return [];
    const detail = metamagicFit(o.id, sp, { chaMod: mm.chaMod, ...(targets !== undefined ? { targets } : {}), ...(how.castingTime ? { castingTime: how.castingTime } : {}) });
    return detail ? [{ id: o.id, name: o.name, cost: metamagicCost(o.id, level), detail: o.from === "Metamagic Adept" ? `${detail} (Metamagic Adept)` : detail }] : [];
  });
}

/** "Use Metamagic?": after the slot is picked, before the spell is cast. */
export function MetamagicStep({ spell, level, choices, points, preset = [], onDone }: { spell: string; level: number; choices: MetamagicChoice[]; points: number; preset?: string[]; onDone: (ids: string[]) => void }) {
  const [picked, setPicked] = useState<string[]>(preset.filter((id) => choices.some((c) => c.id === id)));
  const cost = choices.filter((c) => picked.includes(c.id)).reduce((n, c) => n + c.cost, 0);
  const tooMany = metamagicTooMany(picked);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <>
      <p className="question">Use Metamagic?</p>
      <p className="note">
        {spell}
        {level > 0 ? ` at level ${level}` : ""}. Sorcery points left: {points}.
      </p>
      <p className="row-sub">Tap to pick or unpick: picked ones are ticked.</p>
      <div className="mm-options" role="group" aria-label="Metamagic options">
        {choices.map((c) => {
          const on = picked.includes(c.id);
          return (
            <button key={c.id} className="mm-option" role="checkbox" aria-checked={on} onClick={() => toggle(c.id)}>
              <span className="mm-box" aria-hidden="true">{on ? "✓" : ""}</span>
              <span className="mm-text">
                <span className="mm-name">
                  {c.name} · {c.cost} point{c.cost === 1 ? "" : "s"}
                </span>
                <small>{c.detail}</small>
              </span>
              {on && <span className="mm-on">Picked</span>}
            </button>
          );
        })}
      </div>
      {tooMany && <p className="warn">{tooMany} You can still use them: your DM's call.</p>}
      {cost > points && <p className="warn">That's {cost} points; you have {points}. You can still use them: your DM's call.</p>}
      <button className="big primary wide" onClick={() => onDone(picked)}>
        {picked.length ? `Cast with ${choices.filter((c) => picked.includes(c.id)).map((c) => c.name).join(" + ")} (${cost} point${cost === 1 ? "" : "s"})` : `Cast ${spell}`}
      </button>
      {picked.length > 0 && (
        <button className="link" onClick={() => onDone([])}>
          No, cast as usual
        </button>
      )}
    </>
  );
}

/** Careful Spell (who succeeds automatically) and Heightened Spell (who has disadvantage), among those asked to save. */
export function MetamagicTargets({ spell, targets, others = [], careful, heightened, onDone }: { spell: string; targets: { id: string; name: string }[]; /** One's own side, not asked: in it as well, they may be kept safe. */ others?: { id: string; name: string }[]; careful?: number; heightened?: boolean; onDone: (r: { careful: string[]; heightened?: string }) => void }) {
  const [safe, setSafe] = useState<string[]>([]);
  const [hard, setHard] = useState<string | undefined>(undefined);
  return (
    <>
      {careful !== undefined && (
        <>
          <p className="question">Careful Spell: who succeeds on the save?</p>
          <p className="note">
            Up to {careful} creature{careful === 1 ? "" : "s"}: they succeed on {spell}'s save automatically, no roll.
          </p>
          {others.length > 0 && <p className="note">Your own side too, if they stand in it: those you pick are asked along with the rest.</p>}
          <div className="choice-grid">
            {[...targets.filter((t) => !t.id.startsWith("m:")), ...others, ...targets.filter((t) => t.id.startsWith("m:"))].map((t) => (
              <button
                key={t.id}
                className="tag"
                aria-pressed={safe.includes(t.id)}
                disabled={!safe.includes(t.id) && safe.length >= careful}
                onClick={() => {
                  setSafe((p) => (p.includes(t.id) ? p.filter((x) => x !== t.id) : [...p, t.id]));
                  if (hard === t.id) setHard(undefined);
                }}
              >
                {t.name}
              </button>
            ))}
          </div>
        </>
      )}
      {heightened && (
        <>
          <p className="question">Heightened Spell: who has disadvantage?</p>
          <p className="note">One target, on its first save against {spell}.</p>
          <div className="choice-grid">
            {targets
              .filter((t) => !safe.includes(t.id))
              .map((t) => (
                <button key={t.id} className="tag" aria-pressed={hard === t.id} onClick={() => setHard(hard === t.id ? undefined : t.id)}>
                  {t.name}
                </button>
              ))}
          </div>
        </>
      )}
      <button className="big primary wide" onClick={() => onDone({ careful: safe, ...(hard ? { heightened: hard } : {}) })}>
        Ask for the saves
      </button>
    </>
  );
}

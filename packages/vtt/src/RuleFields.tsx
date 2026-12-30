import { useEffect, useState } from "react";
import type { BridgeCharacter } from "@dnd/vtt-contract";
import { CONDITIONS, TYPES } from "./HurtForm";
import { ABILITIES, ABILITY_WORDS, readsAsDice, type Rule, type SaveAbility } from "./shared/hazards";

/** What an area does by itself to those in it; or a trap, which players don't see. */
export function RuleFields({ rule, characters, set }: { rule: Rule | undefined; characters: BridgeCharacter[]; set: (r: Rule | undefined) => void }) {
  const r = rule ?? {};
  const kind = !rule ? "none" : rule.trap ? "trap" : "hazard";
  /** Whatever's undefined is taken off. */
  const put = (c: { [K in keyof Rule]?: Rule[K] | undefined }) => set(Object.fromEntries(Object.entries({ ...r, ...c }).filter(([, v]) => v !== undefined && v !== false && v !== "")) as Rule);
  const trap = (c: { [K in keyof NonNullable<Rule["trap"]>]?: NonNullable<Rule["trap"]>[K] | undefined }) => put({ trap: Object.fromEntries(Object.entries({ ...r.trap!, ...c }).filter(([, v]) => v !== undefined && v !== false)) as NonNullable<Rule["trap"]> });
  const to = (k: string) => {
    if (k === "none") return set(undefined);
    const { trap: _, enter, start, end, ...does } = r;
    set(k === "trap" ? { ...does, enter: true, trap: { dc: 15, feet: 10, once: true } } : { ...does, ...(enter || start || end ? { ...(enter ? { enter } : {}), ...(start ? { start } : {}), ...(end ? { end } : {}) } : { enter: true, start: true }), auto: true });
  };
  return (
    <fieldset className="rule">
      <legend>What it does</legend>
      <div className="chips" role="radiogroup" aria-label="What it does">
        {[["none", "Nothing"], ["hazard", "Acts by itself"], ["trap", "Hidden trap"]].map(([k, text]) => (
          <button key={k} type="button" className="chip" role="radio" aria-checked={kind === k} aria-pressed={kind === k} onClick={() => kind !== k && to(k!)}>
            {text}
          </button>
        ))}
      </div>
      {rule && (
        <>
          {kind === "hazard" && (
            <div className="chips" role="group" aria-label="When">
              {([["enter", "Comes in"], ["start", "Starts a turn"], ["end", "Ends a turn"]] as const).map(([k, text]) => (
                <button key={k} type="button" className="chip" aria-pressed={!!r[k]} onClick={() => put({ [k]: !r[k] })}>
                  {text}
                </button>
              ))}
            </div>
          )}
          {rule.trap && (
            <>
              <div className="row">
                <Num text="Noticed by passive Perception" value={rule.trap.dc} min={1} max={40} set={(n) => trap({ dc: n ?? 15 })} />
                <Num text="From (ft)" value={rule.trap.feet} min={5} max={500} step={5} set={(n) => trap({ feet: n ?? 10 })} />
              </div>
              <Num text="Catches everyone within (ft of its middle)" value={rule.trap.burst} min={5} max={500} step={5} none="Only who sets it off" set={(n) => trap({ burst: n })} />
              <label className="row check">
                <input type="checkbox" checked={!!rule.trap.once} onChange={(e) => trap({ once: e.target.checked })} />
                <span>Goes off once</span>
              </label>
              {!!rule.trap.found?.length && (
                <p className="small">
                  Noticed by {rule.trap.found.map((id) => characters.find((c) => c.id === id)?.name ?? "someone").join(", ")}.{" "}
                  <button type="button" className="link" onClick={() => trap({ found: undefined })}>
                    Forget it
                  </button>
                </p>
              )}
              {rule.trap.sprung && (
                <p className="small">
                  It has gone off.{" "}
                  <button type="button" className="link" onClick={() => trap({ sprung: undefined })}>
                    Set it again
                  </button>
                </p>
              )}
            </>
          )}
          <div className="row">
            <label className="stack grow">
              <span>Save</span>
              <select className="field" value={r.ability ?? ""} onChange={(e) => put({ ability: (e.target.value || undefined) as SaveAbility | undefined })}>
                <option value="">None</option>
                {ABILITIES.map((a) => (
                  <option key={a} value={a}>
                    {ABILITY_WORDS[a]}
                  </option>
                ))}
              </select>
            </label>
            {r.ability && <Num text="DC" value={r.dc} min={1} max={40} none="?" set={(n) => put({ dc: n })} />}
          </div>
          <div className="row">
            <DiceField value={r.dice} set={(dice) => put({ dice })} />
            <label className="stack grow">
              <span>Type</span>
              <select className="field" value={r.type ?? ""} onChange={(e) => put({ type: e.target.value || undefined })}>
                <option value="">Any</option>
                {TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          </div>
          {r.dice && r.ability && (
            <label className="row check">
              <input type="checkbox" checked={!!r.half} onChange={(e) => put({ half: e.target.checked })} />
              <span>Half on a success</span>
            </label>
          )}
          <label className="row check">
            <input type="checkbox" checked={!!r.magical} onChange={(e) => put({ magical: e.target.checked })} />
            <span>Magical</span>
          </label>
          <label className="stack">
            <span>Condition{r.ability ? " on a failure" : ""}</span>
            <select className="field" value={r.condition ?? ""} onChange={(e) => put({ condition: e.target.value || undefined })}>
              <option value="">None</option>
              {CONDITIONS.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <Words value={r.text ?? ""} set={(text) => put({ text: text || undefined })} />
          <label className="stack">
            <span>For</span>
            <select className="field" value={r.who ?? ""} onChange={(e) => put({ who: (e.target.value || undefined) as Rule["who"] })}>
              <option value="">Anyone</option>
              <option value="heroes">The characters and those beside them</option>
              <option value="foes">The combat's monsters</option>
            </select>
          </label>
          {r.ability && (
            <label className="row check">
              <input type="checkbox" checked={!!r.auto} onChange={(e) => put({ auto: e.target.checked })} />
              <span>{kind === "trap" ? "Once it goes off, players are asked for the save at once" : "Players are asked for the save at once"}, on their phones</span>
            </label>
          )}
        </>
      )}
    </fieldset>
  );
}
function Num({ text, value, min, max, step = 1, none, set }: { text: string; value: number | undefined; min: number; max: number; step?: number; none?: string; set: (n: number | undefined) => void }) {
  const is = value === undefined ? "" : String(value);
  const [typed, setTyped] = useState(is);
  useEffect(() => setTyped(is), [is]);
  return (
    <label className="stack grow">
      <span>{text}</span>
      <input
        className="field"
        type="number"
        min={min}
        max={max}
        step={step}
        value={typed}
        placeholder={none}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={() => {
          const n = Math.round(Number(typed));
          if (!typed.trim() && none !== undefined) return value !== undefined && set(undefined);
          if (n >= min && n <= max) return n !== value && set(n);
          setTyped(is);
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
    </label>
  );
}
function DiceField({ value, set }: { value: string | undefined; set: (d: string | undefined) => void }) {
  const [typed, setTyped] = useState(value ?? "");
  useEffect(() => setTyped(value ?? ""), [value]);
  const bad = !!typed.trim() && !readsAsDice(typed);
  return (
    <label className="stack grow">
      <span>Damage</span>
      <input className="field" value={typed} placeholder="8d6, 2d10+3" aria-invalid={bad} title={bad ? "Dice as 8d6 or 2d10+3" : undefined} onChange={(e) => setTyped(e.target.value)} onBlur={() => (bad ? setTyped(value ?? "") : typed.trim() !== (value ?? "") && set(typed.trim() || undefined))} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
    </label>
  );
}
function Words({ value, set }: { value: string; set: (t: string) => void }) {
  const [typed, setTyped] = useState(value);
  useEffect(() => setTyped(value), [value]);
  return (
    <label className="stack">
      <span>What else, for you to read</span>
      <input className="field" value={typed} maxLength={300} placeholder="It falls 10 ft" onChange={(e) => setTyped(e.target.value)} onBlur={() => typed.trim() !== value && set(typed.trim())} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
    </label>
  );
}

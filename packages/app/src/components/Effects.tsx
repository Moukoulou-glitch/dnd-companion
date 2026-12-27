import { aboutIt, spellsWithout } from "../monsterEffects";
import { NumberStep } from "./Adjust";
import { ChangesEditor, changeValid, changesToModifiers, describeChanges, emptyChange, type ChangeDraft } from "./ChangesEditor";
import { RichText } from "./Conditions";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { facesOrRoll } from "../dice/quick";
import { skipThrow } from "../diceBox";
import type { ContentRegistry, EffectResult } from "@dnd/engine";
import { ABILITY_NAMES, type Ability, type EffectDef, type Modifier, type OperationType } from "@dnd/schema";
import { formatMinutes } from "../time";

type Act = (type: OperationType, payload: unknown, label: string) => void;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * One counted save (Contagion, Flesh to Stone: three of a kind decides). Records it; three
 * successes end the effect, three failures set its next stage, or return the stages to pick from.
 */
export function tallySave(act: Act, e: EffectResult, saved: boolean, by = "save"): { outcome: "counted" | "ends" | "fails"; pick?: string[] } {
  const t = e.turn?.save?.tally;
  if (!t) return { outcome: "counted" };
  const ok = (e.turn?.saves?.ok ?? 0) + (saved ? 1 : 0);
  const fail = (e.turn?.saves?.fail ?? 0) + (saved ? 0 : 1);
  if (ok >= t.need) {
    act("removeEffect", { instanceId: e.instanceId }, `${e.name}: ${plural(ok, "success", "successes")}, it ends.`);
    return { outcome: "ends" };
  }
  if (fail >= t.need) {
    if (t.failChoice) {
      act("updateEffect", { instanceId: e.instanceId, choice: t.failChoice, saves: null }, `${e.name}: ${t.failText ?? `${plural(fail, "failure", "failures")}. Now ${t.failChoice}.`}`);
      return { outcome: "fails" };
    }
    act("updateEffect", { instanceId: e.instanceId, saves: { ok, fail } }, `${e.name}: ${t.failText ?? plural(fail, "failure", "failures")}`);
    return { outcome: "fails", pick: t.failPick ?? [] };
  }
  act("updateEffect", { instanceId: e.instanceId, saves: { ok, fail } }, `${e.name}: the ${by} ${saved ? "succeeded" : "failed"}. ${plural(ok, "success", "successes")}, ${plural(fail, "failure", "failures")} (${t.need} of either decides).`);
  return { outcome: "counted" };
}

/** The counted saves on an effect's card: pips, a success or failure by hand, and the stage to pick after the failures. */
function TallySection({ e, act, close }: { e: EffectResult; act: Act; close: () => void }) {
  const t = e.turn!.save!.tally!;
  const ok = e.turn?.saves?.ok ?? 0;
  const fail = e.turn?.saves?.fail ?? 0;
  const [pick, setPick] = useState<string[] | null>(fail >= t.need && t.failPick ? t.failPick : null);
  const mark = (saved: boolean) => {
    const r = tallySave(act, e, saved, "save (by hand)");
    if (r.outcome === "ends") close();
    else if (r.pick?.length) setPick(r.pick);
  };
  const pips = (n: number, kind: "ok" | "fail") =>
    Array.from({ length: t.need }, (_, i) => (
      <span key={i} className={`tally-pip ${kind}${i < n ? " on" : ""}`} aria-hidden="true">
        {kind === "ok" ? "✓" : "✗"}
      </span>
    ));
  return (
    <div className="tally">
      <p className="sub-head small">Saves counted ({t.need} of either decides)</p>
      <div className="tally-row" aria-label={`${ok} of ${t.need} successes`}>
        <span className="tally-label">Successes</span>
        {pips(ok, "ok")}
      </div>
      <div className="tally-row" aria-label={`${fail} of ${t.need} failures`}>
        <span className="tally-label">Failures</span>
        {pips(fail, "fail")}
      </div>
      {pick ? (
        <>
          <p className="note">{t.failText ?? "Three failures."} Which one?</p>
          <div className="chips">
            {pick.map((p) => (
              <button key={p} className="chip" onClick={() => (act("updateEffect", { instanceId: e.instanceId, choice: p, saves: null }, `${e.name}: ${p}.`), setPick(null))}>
                {p}
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="confirm" style={{ padding: 0 }}>
          <button className="big" onClick={() => mark(true)}>
            + A success
          </button>
          <button className="big" onClick={() => mark(false)}>
            + A failure
          </button>
          {(ok > 0 || fail > 0) && (
            <button className="link" onClick={() => act("updateEffect", { instanceId: e.instanceId, saves: null }, `${e.name}: the count starts again.`)}>
              Start the count again
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function effectChipLabel(e: EffectResult, hideTime = false): string {
  let s = e.name;
  if (e.level !== undefined) s += ` ${e.level}`;
  if (e.counter) s += e.counter.strike ? ` (${e.counter.left} left)` : ` ×${e.counter.left}`;
  if (e.choice?.value) s += `: ${ABILITY_NAMES[e.choice.value as Ability] ? optionName(e.choice.value).slice(0, 3) : e.choice.value}`;
  if (e.upcast && e.upcast.castLevel > e.upcast.baseLevel) s += ` (lvl ${e.upcast.castLevel})`;
  if (hideTime) return s;
  if (e.rounds !== undefined) s += ` (${e.rounds})`;
  else if (e.minutes !== undefined) s += ` (${formatMinutes(e.minutes)})`;
  else if (e.untilRest) s += e.untilRest === "short" ? " (until rest)" : " (until long rest)";
  return s;
}

const optionName = (o: string) => ABILITY_NAMES[o as Ability] ?? o;

/** Active effects in the status strip; tap one for details, or + to add. */
export function EffectChips({
  effects,
  onOpen,
  onAdd,
  concentration,
  onConcentration,
  onCondition,
  onParty,
}: {
  /** Others of your campaign to target (a spell, an attack, an item): opens the party panel. */
  onParty?: () => void;
  effects: EffectResult[];
  onOpen: (e: EffectResult) => void;
  onCondition: (id: string) => void;
  onAdd: () => void;
  concentration?: { name: string; rounds?: number | undefined; minutes?: number | undefined } | undefined;
  onConcentration: () => void;
}) {
  return (
    <div className="switches effects" role="group" aria-label="Conditions and effects">
      {concentration && (
        <button className="chip conc" onClick={onConcentration} aria-label={`Concentrating on ${concentration.name}. Details`}>
          ◎ {concentration.name}
          {concentration.rounds !== undefined ? ` (${concentration.rounds})` : concentration.minutes !== undefined ? ` (${formatMinutes(concentration.minutes)})` : ""}
        </button>
      )}
      <button className="chip add" onClick={onAdd} aria-label="Add a condition or effect">
        + Effect
      </button>
      {onParty && (
        <button className="chip add party" onClick={onParty} aria-label="Target someone in your party">
          ⚔ Party
        </button>
      )}
      {effects.map((e) => (
        <button
          key={e.instanceId}
          className={`chip ${e.category}`}
          onClick={() => onOpen(e)}
          aria-label={`${e.name}${e.level ? ` level ${e.level}` : ""}${e.rounds !== undefined ? `, ${e.rounds} rounds left` : ""}. Details`}
        >
          {/* The concentration chip already shows the time of a spell you're concentrating on. */}
          {effectChipLabel(e, e.concentration && concentration?.name === e.name)}
        </button>
      ))}
      {[...new Map(effects.flatMap((e) => e.includes).filter((x) => !effects.some((e) => e.id === x.id)).map((x) => [x.id, x])).values()].map((x) => (
        <button key={x.id} className="chip condition" onClick={() => onCondition(x.id)} aria-label={`${x.name}, from another effect. Details`}>
          {x.name}
        </button>
      ))}
    </div>
  );
}

/** One active effect: what it does, what to remember, its rounds or level, and Remove. */
export function EffectPanel({ e, act, close, onRelease, onTurn, written }: { e: EffectResult; act: Act; close: () => void; onRelease?: () => void; onTurn?: () => void; /** A spell put in writing (Glyph of Warding): its lines as rows, no exhaustion. */ written?: boolean }) {
  return (
    <>
      {e.turn && onTurn && (
        <button className="big primary wide" style={{ marginBottom: 10 }} onClick={onTurn}>
          {e.turn.when === "caster" ? `It burns you: ${e.turn.damage?.dice ?? ""} ${e.turn.damage?.type ?? ""}` : e.turn.save ? `Its ${e.turn.when === "start" ? "start" : "end"}-of-turn ${e.turn.save.check ? "check" : "save"} now` : `Its ${e.turn.when === "start" ? "start" : "end"}-of-turn damage now`}
          <span className="sub">{e.turn.when === "caster" ? "when the caster uses it" : "also asked when your turn " + (e.turn.when === "start" ? "starts" : "ends") + " in combat"}</span>
        </button>
      )}
      {e.from && <p className="row-sub">From {e.from}</p>}
      {onRelease && (
        <>
          <p className="note">
            {e.release?.spell
              ? "When the trigger happens, release the spell with your reaction. If your concentration breaks first, or your next turn starts, it's lost."
              : "When the trigger happens, take it with your reaction, or let it go. It ends when your next turn starts."}
          </p>
          <button className="big primary wide" style={{ marginBottom: 10 }} onClick={onRelease}>
            {e.release?.spell ? "Release it now (reaction)" : "The trigger happened: do it (reaction)"}
          </button>
        </>
      )}
      {e.restAfter && (
        <button
          className="big primary wide"
          style={{ marginBottom: 10 }}
          onClick={() => {
            act("removeEffect", { instanceId: e.instanceId }, `${e.name} ends.`);
            act("rest", { kind: e.restAfter!.kind, minutes: e.restAfter!.minutes, by: e.name }, `${e.restAfter!.label}: ${e.name} gives a ${e.restAfter!.kind} rest.`);
            close();
          }}
        >
          {e.restAfter.label}
          <span className="sub">the benefits of a {e.restAfter.kind} rest</span>
        </button>
      )}
      {e.disease && !e.resistsCures && <p className="note">A disease: Lay on Hands, Lesser Restoration and other cures end it.</p>}
      {e.resistsCures && (
        <div className="confirm" style={{ marginBottom: 10 }}>
          <button className="big" onClick={() => act("addEffect", { instanceId: crypto.randomUUID(), effect: "other:aleriasa-suppressed", minutes: 7200 }, `${e.name} suppressed for 5 days.`)}>
            An ordinary cure
            <span className="sub">suppressed for 5 days, its exhaustion gone meanwhile</span>
          </button>
          <button
            className="big primary"
            onClick={() => {
              act("removeEffect", { instanceId: e.instanceId }, `${e.name} cured for good.`);
              close();
            }}
          >
            Cured for good
            <span className="sub">a 6th-level cure, or a healer powerful enough</span>
          </button>
        </div>
      )}
      {e.untilRest && <p className="note">Ends at your next {e.untilRest === "short" ? "rest (short or long)" : "long rest"}.</p>}
      {e.summary && written ? (
        <div className="written-lines">
          {e.summary.split("\n").filter(Boolean).map((l, i) => {
            const m = /^([^:]{2,40}): (.+)$/.exec(l);
            return (
              <div key={i} className="written-line">
                {m ? (
                  <>
                    <b>{m[1]}</b>
                    {m[2]}
                  </>
                ) : (
                  l
                )}
              </div>
            );
          })}
        </div>
      ) : (
        e.summary && (
          <p style={{ whiteSpace: "pre-line" }}>
            <RichText text={e.summary} />
          </p>
        )
      )}
      {e.changes && e.changes.length > 0 && (
        <ul className="plain-list">
          {describeChanges(e.changes).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {e.includes.length > 0 && (
        <p className="note">
          Brings with it: <RichText text={e.includes.map((x) => x.name).join(", ")} />
        </p>
      )}
      {e.levelNotes && (
        <>
          <p className="sub-head">Levels</p>
          <ol className="levels">
            {e.levelNotes.map((n, i) => (
              <li key={n} data-on={(e.level ?? 0) > i}>
                <RichText text={n} />
              </li>
            ))}
          </ol>
        </>
      )}
      {e.reminders.length > 0 && (
        <>
          <p className="sub-head">Remember</p>
          <ul className="reminders">
            {e.reminders.map((r) => (
              <li key={r}>
                <RichText text={r} />
              </li>
            ))}
          </ul>
        </>
      )}
      {e.concentration && <p className="note">Needs the caster's concentration. Remove it if they lose concentration.</p>}
      {e.counter && <CounterSection e={e} counter={e.counter} act={act} close={close} />}
      {e.turn?.save?.tally && <TallySection e={e} act={act} close={close} />}
      {e.choice && (
        <>
          <p className="sub-head">{e.choice.label}{e.choice.value ? "" : ": choose one"}</p>
          <div className="choice-grid">
            {e.choice.options.map((o) => (
              <button
                key={o}
                className="tag"
                aria-pressed={e.choice!.value === o}
                onClick={() => act("updateEffect", { instanceId: e.instanceId, choice: o }, `${e.name}: ${optionName(o)}.`)}
              >
                {optionName(o)}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="group" style={{ marginTop: 12 }}>
        {e.upcast && (
          <div className="row">
            <div className="row-main">
              <div className="row-title">Cast at level</div>
              <div className="row-sub">Set the slot level it was cast with</div>
            </div>
            <div className="stepper">
              <button
                aria-label="Lower slot level"
                disabled={e.upcast.castLevel <= e.upcast.baseLevel}
                onClick={() => act("updateEffect", { instanceId: e.instanceId, castLevel: e.upcast!.castLevel - 1 }, `${e.name}: level ${e.upcast!.castLevel - 1}.`)}
              >
                −
              </button>
              <span>{e.upcast.castLevel}</span>
              <button
                aria-label="Raise slot level"
                disabled={e.upcast.castLevel >= 9}
                onClick={() => act("updateEffect", { instanceId: e.instanceId, castLevel: e.upcast!.castLevel + 1 }, `${e.name}: level ${e.upcast!.castLevel + 1}.`)}
              >
                +
              </button>
            </div>
          </div>
        )}
        {e.minutes !== undefined && (
          <div className="row">
            <div className="row-main">
              <div className="row-title">Time left</div>
              <div className="row-sub">Rests and "Time passes" count it down</div>
            </div>
            <div className="stepper">
              <button
                aria-label="Less time"
                onClick={() => {
                  const step = e.minutes! > 60 ? 60 : 10;
                  const next = e.minutes! - step;
                  if (next <= 0) {
                    act("removeEffect", { instanceId: e.instanceId }, `${e.name} ended.`);
                    close();
                  } else act("updateEffect", { instanceId: e.instanceId, minutes: next }, `${e.name}: ${formatMinutes(next)}.`);
                }}
              >
                −
              </button>
              <span style={{ minWidth: "4.5em" }}>{formatMinutes(e.minutes)}</span>
              <button
                aria-label="More time"
                onClick={() => {
                  const next = e.minutes! + (e.minutes! >= 60 ? 60 : 10);
                  act("updateEffect", { instanceId: e.instanceId, minutes: next }, `${e.name}: ${formatMinutes(next)}.`);
                }}
              >
                +
              </button>
            </div>
          </div>
        )}
        {e.resistsCures && (
          <div className="row">
            <div className="row-main">
              <div className="row-title">{e.suppressed ? "Suppressed now" : "Active"}</div>
              <div className="row-sub">Ordinary cures only suppress it. A stronger cure ends it for good.</div>
            </div>
          </div>
        )}
        {((e.id === "custom" && !written && !/^Your spell/.test(e.from ?? "")) || e.exhaustion !== undefined) && (
          <NumberStep
            label="Exhaustion levels"
            sub="Added to any you already have"
            value={e.exhaustion ?? 0}
            min={0}
            max={6}
            onChange={(n) => n !== (e.exhaustion ?? 0) && act("updateEffect", { instanceId: e.instanceId, exhaustion: n }, `${e.name}: ${n ? `exhaustion ${n}` : "no exhaustion"}.`)}
          />
        )}
        {e.level !== undefined && (
          <div className="row">
            <div className="row-main row-title">Level</div>
            <div className="stepper">
              <button
                aria-label="Lower level"
                onClick={() =>
                  e.level! <= 1
                    ? (act("removeEffect", { instanceId: e.instanceId }, `${e.name} removed.`), close())
                    : act("updateEffect", { instanceId: e.instanceId, level: e.level! - 1 }, `${e.name} ${e.level! - 1}.`)
                }
              >
                −
              </button>
              <span>{e.level}</span>
              <button
                aria-label="Raise level"
                disabled={e.level >= (e.maxLevel ?? 6)}
                onClick={() => act("updateEffect", { instanceId: e.instanceId, level: e.level! + 1 }, `${e.name} ${e.level! + 1}.`)}
              >
                +
              </button>
            </div>
          </div>
        )}
        {e.untilTurnStart && (
          <div className="row">
            <div className="row-main">
              <div className="row-title">One round</div>
              <div className="row-sub">It ends when your next turn starts.</div>
            </div>
          </div>
        )}
        {e.minutes === undefined && !e.untilTurnStart && !e.untilRest && (
        <div className="row">
          <div className="row-main">
            <div className="row-title">Rounds left</div>
            <div className="row-sub">{e.rounds === undefined ? "Until removed" : "Counts down at the end of your turn"}</div>
          </div>
          <div className="stepper">
            <button
              aria-label="One round less"
              disabled={e.rounds === undefined || e.rounds <= 1}
              onClick={() => act("updateEffect", { instanceId: e.instanceId, rounds: (e.rounds ?? 2) - 1 }, `${e.name}: ${(e.rounds ?? 2) - 1} rounds.`)}
            >
              −
            </button>
            <span>{e.rounds ?? "∞"}</span>
            <button
              aria-label="One round more"
              onClick={() => act("updateEffect", { instanceId: e.instanceId, rounds: (e.rounds ?? 0) + 1 }, `${e.name}: ${(e.rounds ?? 0) + 1} rounds.`)}
            >
              +
            </button>
          </div>
        </div>
        )}
      </div>
      {e.rounds !== undefined && !e.untilTurnStart && (
        <button className="link" onClick={() => act("updateEffect", { instanceId: e.instanceId, rounds: null }, `${e.name} lasts until removed.`)}>
          Keep it until I remove it
        </button>
      )}
      <button
        className="big damage wide"
        style={{ marginTop: 12 }}
        onClick={() => {
          act("removeEffect", { instanceId: e.instanceId }, `${e.name} removed.`);
          close();
        }}
      >
        Remove {e.name}
      </button>
    </>
  );
}

type Duration = "removed" | "rounds" | "minutes" | "hours" | "short" | "long";

/**
 * A custom effect for DM rulings and anything not in the pack: one or more
 * changes the sheet applies, how long it lasts (rounds, minutes, hours, until a
 * short or long rest, or until removed), and the player's own description.
 */
function CustomBuilder({ act, close, registry }: { act: Act; close: () => void; registry: ContentRegistry }) {
  const [name, setName] = useState("");
  const [changes, setChanges] = useState<ChangeDraft[]>([emptyChange()]);
  const [text, setText] = useState("");
  const [duration, setDuration] = useState<Duration>("removed");
  const [amount, setAmount] = useState("");
  // Conditions it puts on you, and whether it's a disease (cures end it).
  const [conds, setConds] = useState<string[]>([]);
  const [disease, setDisease] = useState(false);
  const [exhaustion, setExhaustion] = useState(0);
  const conditionDefs = registry.list("effect").filter((d) => d.category === "condition" && d.id !== "condition:exhaustion");
  const mods = changesToModifiers(changes, name.trim() || "Custom");
  const needsAmount = duration === "rounds" || duration === "minutes" || duration === "hours";
  // Something to apply or something to say, and every row either complete or empty-valued.
  const ready = !!name.trim() && (mods.length > 0 || !!text.trim() || conds.length > 0 || disease || exhaustion > 0) && changes.every((d) => changeValid(d) || (d.kind === "bonus" && !d.value)) && (!needsAmount || Number(amount) > 0);

  const create = () => {
    const payload: Record<string, unknown> = {
      instanceId: crypto.randomUUID(),
      effect: "custom",
      custom: { name: name.trim(), modifiers: mods, ...(text.trim() ? { text: text.trim() } : {}), ...(conds.length ? { includes: conds } : {}), ...(disease ? { disease: true } : {}), ...(exhaustion ? { exhaustion } : {}) },
    };
    const n = Number(amount);
    if (duration === "rounds") payload.rounds = n;
    if (duration === "minutes") payload.minutes = n;
    if (duration === "hours") payload.minutes = n * 60;
    if (duration === "short" || duration === "long") payload.untilRest = duration;
    act("addEffect", payload, `${name.trim()} added.`);
    close();
  };

  return (
    <>
      <input className="search" placeholder="Name, e.g. High ground" value={name} onChange={(e) => setName(e.target.value)} aria-label="Effect name" />
      <p className="sub-head">Changes</p>
      <ChangesEditor value={changes} onChange={setChanges} />
      <p className="sub-head">Conditions it puts on you</p>
      <div className="types wrap" role="group" aria-label="Conditions">
        {conditionDefs.map((d) => (
          <button key={d.id} className="switch" aria-pressed={conds.includes(d.id)} aria-checked={conds.includes(d.id)} onClick={() => setConds((c) => (c.includes(d.id) ? c.filter((x) => x !== d.id) : [...c, d.id]))}>
            {d.name}
          </button>
        ))}
      </div>
      <div className="group" style={{ marginTop: 8 }}>
        <NumberStep label="Exhaustion levels" sub="Added to any you already have, while it lasts" value={exhaustion} min={0} max={6} onChange={setExhaustion} />
      </div>
      <label className="row check" style={{ marginTop: 8 }}>
        <input type="checkbox" checked={disease} onChange={() => setDisease(!disease)} />
        <div className="row-main">
          <div className="row-title">It's a disease</div>
          <div className="row-sub">Lay on Hands, Lesser Restoration, Physician's Touch, Heroes' Feast and the like can cure it.</div>
        </div>
      </label>
      <p className="sub-head">How long</p>
      <div className="types wrap" role="radiogroup" aria-label="How long">
        {([
          ["removed", "Until removed"],
          ["rounds", "Rounds"],
          ["minutes", "Minutes"],
          ["hours", "Hours"],
          ["short", "Until a short rest"],
          ["long", "Until a long rest"],
        ] as const).map(([k, l]) => (
          <button key={k} className="switch" role="radio" aria-checked={duration === k} aria-pressed={duration === k} onClick={() => setDuration(k)}>
            {l}
          </button>
        ))}
      </div>
      {needsAmount && (
        <input className="search" inputMode="numeric" placeholder={`How many ${duration}`} value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} aria-label={`How many ${duration}`} />
      )}
      <p className="note">“Until a short rest” ends at any rest; “until a long rest” only at a long one.</p>
      <p className="sub-head">Description (optional)</p>
      <textarea className="story-text" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="In your words: shown on its card, not applied by the sheet" aria-label="Description" />
      <button className="big primary wide" disabled={!ready} onClick={create}>
        Add effect
      </button>
    </>
  );
}

/** Pick a condition or spell from the pack, or build a custom effect. */
export function AddEffectPanel({
  registry,
  act,
  close,
  onTransform,
  onPick,
  onSpecial,
  already = [],
  transforms = false,
  monster = false,
}: {
  /** R1: for a monster: also what's for the caster alone (Mirror Image), spells the app has only by name, no level to pick. */
  monster?: boolean;
  /** With onPick: Polymorph, True Polymorph and the like are offered too (the DM picks the form next). */
  transforms?: boolean;
  registry: ContentRegistry;
  act: Act;
  close: () => void;
  onTransform?: (d: EffectDef) => void;
  /** Put the effect on someone else (a summoned creature) instead of you; a spell that grows with its level (Aid) asks the level. */
  onPick?: (d: EffectDef, choice?: string, slotLevel?: number) => void;
  /** An effect that opens its own panel instead of going on (a Sending to you: the message and your answer). */
  onSpecial?: Record<string, () => void>;
  /** Effects already on that creature: a spell can't go on it twice (its effects don't add up). */
  already?: string[];
}) {
  const [tab, setTab] = useState<"condition" | "spell" | "other" | "custom">(monster ? "spell" : "condition");
  const [q, setQ] = useState("");
  /** An effect with a choice (Bardic Inspiration's die, Hexed's ability) asks for it before it's added. */
  const [picking, setPicking] = useState<string | null>(null);
  const add = (d: EffectDef, choice?: string, slotLevel?: number) => {
    // Polymorph, True Polymorph: which creature? The effect goes on with the form.
    if (onPick) return onPick(d, choice, slotLevel);
    if (onSpecial?.[d.id]) return onSpecial[d.id]!();
    if (d.transform && onTransform) return onTransform(d);
    act("addEffect", { instanceId: crypto.randomUUID(), effect: d.id, ...(choice ? { choice } : {}) }, `${d.name}${choice ? ` (${optionName(choice)})` : ""} added.`);
    close();
  };
  // Effects someone or something else puts on you; caster-only ones (Hex, Hunter's Mark) come from casting.
  const all = useMemo(() => [...registry.list("effect").filter((d) => (monster || !d.selfOnly) && !(onPick && d.transform && !transforms)), ...(monster ? spellsWithout(registry.list("spell"), (id) => registry.has(id)) : [])].sort((a, b) => (monster ? a.name.localeCompare(b.name) : 0)), [registry, onPick, transforms, monster]);
  // Every word must match: the name, and on Other also what it does ("paladin aura", "potion fire").
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = all.filter((d: EffectDef) => {
    // R1: on a monster a search looks in all three, by name first of all.
    if (monster && words.length) return words.every((w) => d.name.toLowerCase().includes(w));
    if (d.category !== tab) return false;
    const hay = (tab === "spell" ? d.name : `${d.name} ${d.summary ?? ""}`).toLowerCase();
    return words.every((w) => hay.includes(w));
  });

  return (
    <>
      <div className="segmented small" role="tablist">
        {(
          [
            ["condition", "Conditions"],
            ["spell", "Spells"],
            ["other", "Other"],
            ["custom", "Custom"],
          ] as const
        ).filter(([id]) => !onPick || id !== "custom").map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} aria-checked={tab === id} onClick={() => {
              setTab(id);
              setQ("");
            }}>
            {label}
          </button>
        ))}
      </div>
      {tab === "custom" ? (
        <CustomBuilder act={act} close={close} registry={registry} />
      ) : (
        <>
          <input className="search" type="search" placeholder={monster ? "Search every spell, condition and effect" : tab === "spell" ? "Search spells" : tab === "condition" ? "Search conditions" : "Search by name or what it does"} value={q} onChange={(e) => setQ(e.target.value)} />
          {words.length > 0 && !list.length && <p className="note">Nothing matches “{q.trim()}”.</p>}
          <div className={monster ? "group short-rows" : "group"}>
            {list.map((d) => {
              // The same spell twice on one creature: the second doesn't add anything, so it isn't offered.
              const on = d.category === "spell" && already.includes(d.id);
              // A spell that grows with its level, put on someone else: at which level (Aid at 3rd: +10).
              const levels = onPick && d.upcast && !monster ? Array.from({ length: 10 - d.upcast.baseLevel }, (_, i) => d.upcast!.baseLevel + i) : undefined;
              return (
              <Fragment key={d.id}>
                <button className="row" disabled={on} aria-disabled={on} onClick={() => (on ? undefined : d.choice || levels ? setPicking(picking === d.id ? null : d.id) : add(d))}>
                  <div className="row-main">
                    <div className="row-title">{d.name}</div>
                    {on ? <div className="row-sub">Already on it: the same spell doesn't add up. Change or end the one it has.</div> : d.summary && <div className="row-sub">{!monster ? d.summary : d.id.startsWith("spell:") ? d.summary : aboutIt(d.summary)}</div>}
                  </div>
                  {on ? <span className="tag">On</span> : d.rounds && <span className="tag">{d.rounds} {d.rounds === 1 ? "round" : "rounds"}</span>}
                </button>
                {levels && !d.choice && picking === d.id && (
                  <div className="pick-inline">
                    <p className="sub-head">Cast at level</p>
                    <div className="choice-grid">
                      {levels.map((l) => (
                        <button key={l} className="big" onClick={() => add(d, undefined, l)}>
                          {l}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {d.choice && picking === d.id && (
                  <div className="pick-inline">
                    <p className="sub-head">{d.choice.label}</p>
                    <div className="choice-grid">
                      {d.choice.options.map((o) => (
                        <button key={o} className="big" onClick={() => add(d, o)}>
                          {optionName(o)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </Fragment>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

/**
 * What an effect counts (Mirror Image's duplicates): how many are left, the
 * d20 to roll when you're attacked, and − / + to count them by hand.
 */
function CounterSection({ e, counter, act, close }: { e: EffectResult; counter: NonNullable<EffectResult["counter"]>; act: Act; close: () => void }) {
  const [d20, setD20] = useState<number | null>(null);
  const [throwing, setThrowing] = useState(false);
  const alive = useRef(true);
  const inAir = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (inAir.current) skipThrow();
    };
  }, []);
  const word = counter.label.toLowerCase();
  const one = word.replace(/s$/, "");
  const set = (n: number) => {
    setD20(null);
    act("updateEffect", { instanceId: e.instanceId, count: n }, n < counter.left ? `${e.name}: a ${one} destroyed, ${n} left.` : `${e.name}: ${n} ${word}.`);
    if (n === 0 && counter.endsAtZero) close();
  };
  const roll = async () => {
    setD20(null);
    setThrowing(true);
    inAir.current = true;
    try {
      const [v] = await facesOrRoll(1, 20, true, { source: e.name });
      if (alive.current && v) setD20(v);
    } finally {
      inAir.current = false;
      if (alive.current) setThrowing(false);
    }
  };
  const hitsDuplicate = d20 !== null && counter.need !== undefined && d20 >= counter.need;
  // Guardian of Faith: each strike takes the damage dealt off what's left (half on a save).
  const strike = counter.strike;
  if (strike) {
    const deal = (n: number, saved: boolean) => {
      const dealt = Math.min(counter.left, n);
      const left = counter.left - dealt;
      act("updateEffect", { instanceId: e.instanceId, count: left }, `${e.name}: ${dealt} ${strike.type} damage${saved ? " (saved)" : ""}, ${left} left.`);
      if (left === 0 && counter.endsAtZero) close();
    };
    const half = Math.floor(strike.amount / 2);
    return (
      <div className="counter-box">
        <div className="row">
          <div className="row-main">
            <div className="row-title">{counter.label}</div>
            <div className="row-sub">
              {strike.amount} {strike.type} damage, {ABILITY_NAMES[strike.save as keyof typeof ABILITY_NAMES] ?? strike.save} save{strike.dc ? ` DC ${strike.dc}` : ""} for half. It vanishes at {counter.start} dealt.
            </div>
          </div>
          <span className="counter-left">{counter.left}</span>
        </div>
        <div className="meter" aria-hidden="true">
          <span style={{ width: `${(counter.left / counter.start) * 100}%` }} />
        </div>
        <div className="big-actions">
          <button className="big primary" disabled={counter.left <= 0} onClick={() => deal(strike.amount, false)}>
            Failed the save: {Math.min(strike.amount, counter.left)}
          </button>
          <button className="big" disabled={counter.left <= 0} onClick={() => deal(half, true)}>
            Saved: {Math.min(half, counter.left)}
          </button>
        </div>
        <NumberStep value={counter.left} min={0} max={counter.start} label={`${counter.label}, by hand`} onChange={(n) => set(n)} />
      </div>
    );
  }
  return (
    <div className="counter-box">
      <div className="row">
        <div className="row-main">
          <div className="row-title">{counter.label} left</div>
          {counter.need !== undefined && counter.left > 0 && (
            <div className="row-sub">
              Attacked? Roll a d20: {counter.need} or higher and the attack targets a {one} instead{counter.ac !== undefined ? ` (AC ${counter.ac})` : ""}.
            </div>
          )}
        </div>
        <div className="stepper">
          <button aria-label={`One ${one} fewer`} disabled={counter.left <= 0} onClick={() => set(counter.left - 1)}>
            −
          </button>
          <span className="counter-left">{counter.left}</span>
          <button aria-label={`One ${one} more`} disabled={counter.left >= counter.start} onClick={() => set(counter.left + 1)}>
            +
          </button>
        </div>
      </div>
      {counter.use && (
        <button
          className="big wide primary"
          disabled={counter.left <= 0}
          onClick={() => {
            const n = counter.left - 1;
            act("updateEffect", { instanceId: e.instanceId, count: n }, `${e.name}: ${counter.use!.label.toLowerCase()}, ${n} left.`);
            if (counter.use!.heal > 0) act("heal", { amount: counter.use!.heal }, `${e.name}: healed ${counter.use!.heal}.`);
            if (n === 0 && counter.endsAtZero) close();
          }}
        >
          {counter.use.label}
          {counter.use.heal > 0 ? <span className="sub">heals {counter.use.heal}</span> : null}
        </button>
      )}
      {counter.use?.bonus && (
        <button
          className="big wide"
          disabled={counter.left <= 0}
          onClick={() => {
            const n = counter.left - 1;
            const total = counter.use!.heal + counter.use!.bonus!.reduce((t, b) => t + b.value, 0);
            act("updateEffect", { instanceId: e.instanceId, count: n }, `${e.name}: ${counter.use!.label.toLowerCase()}, ${n} left.`);
            act("heal", { amount: total }, `${e.name}: healed ${total} (${counter.use!.bonus!.map((b) => b.label).join(", ")}).`);
            if (n === 0 && counter.endsAtZero) close();
          }}
        >
          {counter.use.label}, with {counter.use.bonus.map((b) => b.label).join(" and ")}
          <span className="sub">heals {counter.use.heal + counter.use.bonus.reduce((t, b) => t + b.value, 0)}, if your table allows it</span>
        </button>
      )}
      <div className="pips" aria-hidden="true">
        {Array.from({ length: counter.start }, (_, i) => (
          <span key={i} className={i < counter.left ? "pip on" : "pip"} />
        ))}
      </div>
      {counter.need !== undefined && counter.left > 0 && (
        <>
          {d20 !== null && (
            <p className={`counter-roll ${hitsDuplicate ? "yes" : "no"}`} role="status">
              <strong>{d20}</strong>{" "}
              {hitsDuplicate
                ? `— the attack targets a ${one}${counter.ac !== undefined ? ` (AC ${counter.ac})` : ""}. If it hits, the ${one} is destroyed.`
                : `— under ${counter.need}: the attack targets you as normal.`}
            </p>
          )}
          <div className="big-actions">
            <button className="big" disabled={throwing} onClick={() => void roll()}>
              {throwing ? "Rolling…" : d20 === null ? "I'm attacked: roll d20" : "Roll again"}
            </button>
            {hitsDuplicate && (
              <button className="big primary" onClick={() => set(counter.left - 1)}>
                It hit: destroy a {one}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

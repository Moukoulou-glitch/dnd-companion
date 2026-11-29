import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DerivedSheet, RollBreakdown, SpellResult } from "@dnd/engine";
import { ABILITY_NAMES, type OperationType } from "@dnd/schema";
import { attackHits, ASK_SECONDS, autoSave, describeAnswer, hasEvasion, saveDamage, type Ask, type AskAnswer, type AskUsed } from "../partyAsks";
import type { RollRecord } from "../rolls";

/** Seconds left on an ask, by the server's clock. */
export function useSecondsLeft(deadline: number, skew: number): number {
  const [now, setNow] = useState(() => Date.now() + skew);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + skew), 250);
    return () => clearInterval(t);
  }, [skew]);
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

export function Countdown({ deadline, skew, label }: { deadline: number; skew: number; label?: string }) {
  const left = useSecondsLeft(deadline, skew);
  return (
    <div className="ask-timer" role="timer" aria-label={`${left} seconds left`}>
      <div className="ask-timer-bar" style={{ width: `${(left / ASK_SECONDS) * 100}%` }} />
      <span>{label ? `${label}: ` : ""}{left} s</span>
    </div>
  );
}

/** Ways to cast a reaction spell now: each slot level that has a slot left, a pact slot, or none needed. */
function castOptions(sp: SpellResult, sheet: DerivedSheet): { level: number; using: "slot" | "pact" | "none" | "free"; label: string }[] {
  if (sp.level === 0 || sp.cast.atWill) return [{ level: sp.level, using: "none", label: "Cast" }];
  const out: { level: number; using: "slot" | "pact" | "none" | "free"; label: string }[] = [];
  if (sp.cast.free && sp.cast.free.remaining > 0) out.push({ level: sp.cast.free.level ?? sp.level, using: "free", label: `${sp.cast.free.name}` });
  for (const s of sheet.spellSlots) if (s.level >= sp.level && s.total - s.used > 0 && sp.cast.slotLevels.includes(s.level)) out.push({ level: s.level, using: "slot", label: `Level ${s.level} slot` });
  if (sp.cast.pact && sp.cast.pact.remaining > 0) out.push({ level: sp.cast.pact.level, using: "pact", label: `Pact slot (level ${sp.cast.pact.level})` });
  return out;
}

export interface AskRollProps {
  title: string;
  base: RollBreakdown;
  dc: number;
  dcLabel: string;
  /** The roll as it counts (after Bless, Lucky…), and whether it reached the DC. */
  onDone: (record: RollRecord | undefined, passed: boolean) => void;
}

/**
 * A party member's save or attack, on the target's phone: 20 seconds to roll the save (or the app rolls it)
 * and to use a reaction (Counterspell, Shield, Uncanny Dodge, any other the character has).
 */
export function AskPrompt({
  ask,
  skew,
  sheet,
  hp,
  act,
  renderRoll,
  onAnswer,
}: {
  ask: Ask;
  skew: number;
  sheet: DerivedSheet;
  hp?: string;
  act: (type: OperationType, payload: unknown, said?: string) => void;
  renderRoll: (p: AskRollProps) => ReactNode;
  onAnswer: (answer: AskAnswer) => void;
}) {
  const b = ask.body;
  const evades = b.kind === "save" && b.ability === "dex" && b.onSuccess === "half" && hasEvasion(sheet);
  const left = useSecondsLeft(ask.deadline, skew);
  const [used, setUsed] = useState<AskUsed[]>([]);
  const [ac, setAc] = useState(b.kind === "attack" ? b.ac : 0);
  const [halve, setHalve] = useState(false);
  const [see, setSee] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [counter, setCounter] = useState<{ step: "level" } | { step: "check"; level: number; using: string } | null>(null);
  const done = useRef(false);
  const answer = (a: AskAnswer) => {
    if (done.current) return;
    done.current = true;
    onAnswer(a);
  };
  const usedNow = () => usedRef.current;
  const usedRef = useRef<AskUsed[]>([]);
  usedRef.current = used;
  const acRef = useRef(ac);
  acRef.current = ac;
  const halveRef = useRef(halve);
  halveRef.current = halve;

  // Out of time: the app rolls the save, or the attack lands as it is.
  useEffect(() => {
    if (left > 0 || done.current) return;
    if (b.kind === "save") {
      const r = autoSave(sheet.saves[b.ability], `${b.what}: ${ABILITY_NAMES[b.ability]} save`, b.dc);
      answer({ auto: true, roll: r.record, success: r.success, used: usedNow() });
    } else {
      answer({ auto: true, ac: acRef.current, hit: attackHits(b, acRef.current), halve: halveRef.current, used: usedNow() });
    }
  }, [left]);

  const spells = sheet.spells.filter((sp) => /^1 reaction/i.test(sp.castingTime) && sp.ready !== "not prepared" && castOptions(sp, sheet).length > 0);
  const actions = sheet.actions.filter((a) => a.economy === "reaction" && !a.id.startsWith("common-") && !a.spells?.length && (!a.cost || a.cost.remaining >= a.cost.amount));
  const counterspell = b.spell ? spells.find((sp) => sp.id === "spell:counterspell") : undefined;
  const used1 = (id: string) => used.some((u) => u.id === id);
  const cast = (sp: SpellResult, level: number, using: string, said?: string) => {
    act("castSpell", { spell: sp.id, list: sp.list.id, level, using, selfEffect: ["spell:shield", "spell:absorb-elements"].includes(sp.id), castingTime: "1 reaction" }, `${sp.name} cast as a reaction.`);
    setUsed((u) => [...u, { id: sp.id, name: sp.name, ...(said ? { said } : {}) }]);
  };
  const countered = (level: number, how: string) => {
    const all = [...used, { id: "spell:counterspell", name: "Counterspell", said: how }];
    answer({ countered: true, used: all, ...(b.kind === "attack" ? { hit: false, ac } : {}) });
  };

  const who = `${ask.fromName}`;
  const head =
    b.kind === "save"
      ? `${who} casts ${b.what} at ${ask.targetName}: a DC ${b.dc} ${ABILITY_NAMES[b.ability]} saving throw.`
      : `${who} attacks ${ask.targetName} with ${b.what}: ${b.crit ? "a critical hit" : `${b.total} to hit`} against AC ${b.ac}.`;
  const stakes =
    b.kind === "save"
      ? [
          b.damage?.length && evades ? `Evasion: ${saveDamage(b, false, true).reduce((n, d) => n + d.amount, 0)} damage on a failure (half), none on a success.` : "",
          b.damage?.length && !evades ? `On a failure: ${b.damage.map((d) => `${d.amount}${d.type ? ` ${d.type}` : ""}`).join(" + ")} damage${b.onSuccess === "half" ? `; on a success, half (${saveDamage(b, true).reduce((n, d) => n + d.amount, 0)})` : b.onSuccess === "none" ? "; none on a success" : ""}.` : "",
          b.effect ? `On a failure: ${b.effect.name}.` : "",
        ].filter(Boolean).join(" ")
      : attackHits(b, ac)
        ? `It hits${ac !== b.ac ? ` even against AC ${ac}` : ""}.${halve ? " Its damage will be halved." : ""}`
        : `It misses now (AC ${ac}).`;

  return (
    <div className="ask-prompt" role="dialog" aria-label="Asked to roll">
      <div className="ask-card">
        <p className="sub-head small">For {ask.targetName}{hp ? ` · ${hp}` : ""}</p>
        <h3 className="ask-head">{head}</h3>
        {stakes && <p className="note">{stakes}</p>}
        <Countdown deadline={ask.deadline} skew={skew} label={b.kind === "save" ? "Roll before the app does" : "Time to react"} />

        {counter?.step === "check" && counterspell?.check && b.spell ? (
          renderRoll({
            title: `Counterspell against ${b.spell.name}`,
            base: counterspell.check.roll,
            dc: 10 + b.spell.level,
            dcLabel: `${ABILITY_NAMES[counterspell.check.ability]} check (your spellcasting ability)`,
            onDone: (_r, passed) => {
              setCounter(null);
              if (passed) countered(counter.level, `level ${counter.level}, the check succeeded`);
              else setUsed((u) => [...u, { id: "spell:counterspell", name: "Counterspell", said: "the check failed" }]);
            },
          })
        ) : rolling && b.kind === "save" ? (
          renderRoll({
            title: `${b.what}: ${ABILITY_NAMES[b.ability]} save`,
            base: sheet.saves[b.ability],
            dc: b.dc,
            dcLabel: `${ABILITY_NAMES[b.ability]} save against ${who}'s ${b.what}`,
            onDone: (r, passed) => answer({ ...(r ? { roll: r } : {}), success: passed, used: usedNow() }),
          })
        ) : (
          <>
            {(spells.length > 0 || actions.length > 0) && <p className="sub-head small">Reactions</p>}
            {counter?.step === "level" && counterspell && b.spell && (
              <div className="choice-grid">
                {castOptions(counterspell, sheet).map((o) => (
                  <button
                    key={`${o.using}-${o.level}`}
                    className="tag use"
                    onClick={() => {
                      act("castSpell", { spell: counterspell.id, list: counterspell.list.id, level: o.level, using: o.using, selfEffect: false, castingTime: "1 reaction" }, `Counterspell at level ${o.level}.`);
                      if (o.level >= b.spell!.level) countered(o.level, `level ${o.level}`);
                      else setCounter({ step: "check", level: o.level, using: o.using });
                    }}
                  >
                    {o.label}
                    <small>{o.level >= b.spell!.level ? "it fails" : `check, DC ${10 + b.spell!.level}`}</small>
                  </button>
                ))}
                <button className="tag" onClick={() => setCounter(null)}>
                  Not now
                </button>
              </div>
            )}
            {!counter && (
              <div className="choice-grid">
                {spells.map((sp) => {
                  const opts = castOptions(sp, sheet);
                  const isCounter = sp.id === "spell:counterspell";
                  if (isCounter && !b.spell) return null;
                  const isShield = sp.id === "spell:shield" && b.kind === "attack";
                  return (
                    <button
                      key={sp.id}
                      className="tag use"
                      disabled={used1(sp.id)}
                      onClick={() => {
                        if (isCounter) return setCounter({ step: "level" });
                        const o = opts[0]!;
                        if (isShield) {
                          cast(sp, o.level, o.using, `AC ${ac + 5}`);
                          setAc(ac + 5);
                          return;
                        }
                        cast(sp, o.level, o.using);
                      }}
                    >
                      {sp.name}
                      <small>{used1(sp.id) ? "used" : isCounter ? `against ${b.spell!.name} (level ${b.spell!.level})` : isShield ? `+5 AC: ${ac + 5}` : opts[0]!.label}</small>
                    </button>
                  );
                })}
                {actions.map((a) => {
                  const dodge = a.id === "uncanny-dodge" && b.kind === "attack";
                  return (
                    <button
                      key={a.id}
                      className="tag use"
                      disabled={used1(a.id)}
                      onClick={() => {
                        act("useAction", { action: a.id }, `${a.name} used.`);
                        setUsed((u) => [...u, { id: a.id, name: a.name, ...(dodge ? { said: see ? "halves the damage" : "halves the damage, without seeing the attacker" } : {}) }]);
                        if (dodge) setHalve(true);
                      }}
                    >
                      {a.name}
                      <small>{used1(a.id) ? "used" : dodge ? "halve the damage" : a.cost ? `${a.cost.remaining} ${a.cost.name} left` : a.source}</small>
                    </button>
                  );
                })}
              </div>
            )}
            {b.kind === "attack" && actions.some((a) => a.id === "uncanny-dodge") && (
              <>
                <label className="row check">
                  <input type="checkbox" checked={see} onChange={() => setSee(!see)} />
                  <div className="row-main">
                    <div className="row-title">I can see {ask.fromName}</div>
                    <div className="row-sub">Uncanny Dodge needs an attacker you can see.</div>
                  </div>
                </label>
                {!see && <p className="warn">Not ticked: Uncanny Dodge may not apply. Your DM decides.</p>}
              </>
            )}
            {used.length > 1 && <p className="warn">That's more than one reaction: a creature gets one reaction a round. Your DM decides.</p>}
            {used.length > 0 && (
              <p className="note">
                Used: {used.map((u) => (u.said ? `${u.name} (${u.said})` : u.name)).join(", ")}.{" "}
                {used.some((u) => !["spell:shield", "uncanny-dodge", "spell:counterspell"].includes(u.id)) ? `${who} sees it; your DM rules what it changes.` : ""}
              </p>
            )}
            {b.kind === "save" ? (
              <div className="big-actions">
                <button className="big primary" onClick={() => setRolling(true)}>
                  Roll the {ABILITY_NAMES[b.ability]} save
                </button>
                <button
                  className="big"
                  onClick={() => {
                    const r = autoSave(sheet.saves[b.ability], `${b.what}: ${ABILITY_NAMES[b.ability]} save`, b.dc);
                    answer({ roll: { ...r.record, title: r.record.title.replace(", rolled by the app", "") }, success: r.success, used });
                  }}
                >
                  Let the app roll it
                </button>
              </div>
            ) : (
              <button className="big primary wide" onClick={() => answer({ ac, hit: attackHits(b, ac), halve, used })}>
                {used.length ? "Done" : "No reaction"}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** The caster's side: each target's countdown, then what happened. */
export function AskWait({ asks, skew }: { asks: (Ask | undefined)[]; skew: number }) {
  return (
    <div className="group">
      {asks.map((a, i) =>
        !a ? null : (
          <div className="row" key={a.id ?? i}>
            <div className="row-main">
              <div className="row-title">{a.targetName}</div>
              {a.answer ? (
                <div className={`row-sub ${a.answer.countered || (a.body.kind === "save" && a.answer.success) ? "" : "danger-text"}`}>{describeAnswer(a, (ab) => ABILITY_NAMES[ab])}</div>
              ) : (
                <>
                  <div className="row-sub">Waiting for {a.targetName}'s player: the app rolls for them when the time is up.</div>
                  <Countdown deadline={a.deadline} skew={skew} />
                </>
              )}
            </div>
          </div>
        ),
      )}
    </div>
  );
}

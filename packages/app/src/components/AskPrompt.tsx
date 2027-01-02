import { besideRoll, besideTotal } from "../besideSaves";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DerivedSheet, RollBreakdown, SpellResult } from "@dnd/engine";
import { ABILITY_NAMES, type Ability, type OperationType } from "@dnd/schema";
import { coverOn, foretold, HELP_SECONDS, type PartyAura, HELPERS, type AskBoon, type AskHelp, type HelpUse, AFTER_AC, AFTER_MINUS, AFTER_MISS, BEFORE_DISADVANTAGE, DAMAGE_REDUCE, HIT_BACK, ON_DAMAGE_OTHER, damageAfter, damageOptions, rollAmount, SAVE_RESCUE, ASK_SECONDS, attackState, autoSave, castLevels, type CastWay, counterable, ELEMENTS, describeAnswer, exchangeOptions, hasEvasion, saveDamage, withMove, type Ask, type AskAnswer, type AskAttack, type AskSave, type AskUsed, type Move } from "../partyAsks";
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

export function Countdown({ deadline, skew, label, total = ASK_SECONDS }: { deadline: number; skew: number; label?: string; total?: number }) {
  const left = useSecondsLeft(deadline, skew);
  return (
    <div className="ask-timer" role="timer" aria-label={`${left} seconds left`}>
      <div className="ask-timer-bar" style={{ width: `${Math.min(100, (left / total) * 100)}%` }} />
      <span>{label ? `${label}: ` : ""}{left} s</span>
    </div>
  );
}

/** The ways worth a button: the first from your own casting (a free use or the lowest slot), and each object or scroll. */
export function wayChoices(ways: CastWay[]): CastWay[] {
  const own = ways.find((w) => w.using !== "scroll");
  return [...(own ? [own] : []), ...ways.filter((w) => w.using === "scroll")];
}

/** Casts a reaction spell the way picked (a slot, or the object holding it): Shield and Absorb Elements go on you. */
export function castReaction(act: (type: OperationType, payload: unknown, said?: string) => void, sheet: DerivedSheet, id: string, w: CastWay, choice?: string) {
  const sp = sheet.spells.find((x) => x.id === id && x.list.id === w.list) ?? sheet.spells.find((x) => x.id === id)!;
  act("castSpell", { spell: sp.id, list: w.list, level: w.level, using: w.using, selfEffect: ["spell:shield", "spell:absorb-elements"].includes(sp.id), castingTime: "1 reaction", ...(choice ? { choice } : {}) }, `${sp.name} cast as a reaction${w.using === "scroll" ? `, ${w.label.toLowerCase()}` : ""}${choice ? `: ${choice}` : ""}.`);
}

export interface AskRollProps {
  title: string;
  base: RollBreakdown;
  dc: number;
  dcLabel: string;
  /** The roll as it counts (after Bless, Lucky…), and whether it reached the DC. */
  onDone: (record: RollRecord | undefined, passed: boolean) => void;
}

/** What this phone sends for a move: the move, and for a save the roll that ends it. */
export type MoveOut = (move: Omit<Move, "side" | "at">, extra?: Partial<AskAnswer>) => void;

/**
 * One side's turn in a party exchange (29e), on that side's phone.
 * Target: before an attack roll (Warding Flare, Portent, Counterspell on a spell attack), after it (Shield,
 * Lucky, Cutting Words, Uncanny Dodge, any reaction), and a save (Counterspell, then the roll). Attacker or
 * caster ("from"): answering the target's spell (Counterspell on Shield or on their Counterspell).
 * The time runs out: the app passes (or rolls the save).
 */
export function AskPrompt({
  ask,
  side = "target",
  skew,
  sheet,
  hp,
  act,
  renderRoll,
  onMove,
  embedded,
  extraNote,
  auras = [],
}: {
  /** Party members' auras you may be inside (Aura of Protection): ticked, their bonus goes on your save. */
  auras?: PartyAura[];
  ask: Ask;
  side?: "target" | "from";
  skew: number;
  sheet: DerivedSheet;
  hp?: string;
  act: (type: OperationType, payload: unknown, said?: string) => void;
  renderRoll: (p: AskRollProps) => ReactNode;
  onMove: MoveOut;
  /** Inside the attack roll (the attacker's turn): no overlay. */
  embedded?: boolean;
  extraNote?: ReactNode;
}) {
  const b = ask.body as AskSave | AskAttack;
  const moves = ask.moves ?? [];
  const evades = b.kind === "save" && b.ability === "dex" && b.onSuccess === "half" && hasEvasion(sheet);
  // A Dexterity save: the cover you have against it (only the best counts, with any on your sheet).
  const [cover, setCover] = useState<0 | 2 | 5 | "total">(0);
  const coverAdd = b.kind === "save" && b.ability === "dex" && cover !== "total" ? Math.max(0, cover - coverOn(sheet)) : 0;
  // Inside a party member's aura: ticked by you (only you know where you stand).
  const [inAura, setInAura] = useState<string[]>([]);
  const auraParts = auras.filter((x) => x.bonus && inAura.includes(x.key)).map((x) => ({ label: `${x.fromName}'s ${x.name}`, value: x.bonus! }));
  // Advantage from an aura you're inside (Holy Aura; Aura of Purity against the conditions it names).
  const auraAdv = auras.filter((x) => x.advSaves && inAura.includes(x.key) && (!x.advAbilities || (b.kind === "save" && x.advAbilities.includes(b.ability)))).map((x) => `${x.fromName}'s ${x.name}`);
  // A die from one (Emboldening Bond: +1d4).
  const auraDice = auras.filter((x) => x.die && inAura.includes(x.key)).map((x) => ({ label: `${x.fromName}'s ${x.name}`, dice: x.die! }));
  const saveBase = (ab: Ability) => {
    // Cover is picked above for an asked save, not among the roll's options.
    const base = { ...sheet.saves[ab], suggestions: sheet.saves[ab].suggestions.filter((x) => x.group !== "cover") };
    const extra = [...(coverAdd ? [{ label: cover === 5 ? "Three-quarters cover" : "Half cover", value: coverAdd }] : []), ...auraParts];
    const withExtra = extra.length ? { ...base, total: base.total + extra.reduce((n, x) => n + x.value, 0), parts: [...base.parts, ...extra] } : base;
    const withDice = auraDice.length ? { ...withExtra, dice: [...withExtra.dice, ...auraDice] } : withExtra;
    const withAdv = auraAdv.length ? { ...withDice, advantage: [...withDice.advantage, ...auraAdv] } : withDice;
    // Heightened Spell: disadvantage on this, the first save against the spell.
    const against = b.kind === "save" ? [...(b.heightened ? [`${ask.fromName}'s Heightened Spell`] : []), ...(b.hindered ? [b.hindered] : [])] : [];
    return against.length ? { ...withAdv, disadvantage: [...withAdv.disadvantage, ...against] } : withAdv;
  };
  // The ones that can count on this save (Watcher's Will: only on Intelligence, Wisdom and Charisma saves).
  const shownAuras = auras.filter((x) => (x.bonus || x.advSaves || x.blocks || x.die) && (!x.advAbilities || (b.kind === "save" && x.advAbilities.includes(b.ability))));
  const left = useSecondsLeft(ask.deadline, skew);
  const st = b.kind === "attack" ? attackState(ask) : undefined;
  const phase: "before" | "after" | "save" | "answer" = side === "from" ? "answer" : b.kind === "save" ? "save" : !st!.rolled ? "before" : "after";
  // The target's choices after the roll, sent together with "Done".
  const [pending, setPending] = useState<Omit<Move, "side" | "at">>({ kind: "after", used: [] });
  const [see, setSee] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [counter, setCounter] = useState<{ step: "level" } | { step: "check"; level: number; using: string } | null>(null);
  const [lucky, setLucky] = useState<number | null>(null);
  const [portentPick, setPortentPick] = useState(false);
  const sent = useRef(false);
  const send: MoveOut = (m, extra) => {
    if (sent.current) return;
    sent.current = true;
    onMove(m, extra);
  };
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const somethingPending = () => !!(pendingRef.current.shield || pendingRef.current.lucky || pendingRef.current.cutting || pendingRef.current.halve || pendingRef.current.used?.length);

  // Out of time: the app rolls the save, or sends what was chosen, or passes.
  useEffect(() => {
    if (left > 0 || sent.current) return;
    if (phase === "save" && b.kind === "save" && failed) send({ kind: "save", auto: true }, { ...(failed.r ? { roll: failed.r } : {}), success: false });
    else if (phase === "save" && b.kind === "save" && b.careful) send({ kind: "save", auto: true, used: [{ id: "careful-spell", name: "Careful Spell", said: "succeeds automatically" }] }, { success: true });
    else if (phase === "save" && b.kind === "save") {
      const r = autoSave(saveBase(b.ability), `${b.what}: ${ABILITY_NAMES[b.ability]} save`, b.dc);
      send({ kind: "save", auto: true }, { auto: true, roll: r.record, success: r.success });
    } else if (phase === "after" && somethingPending()) send(pendingRef.current);
    else send({ kind: "pass", auto: true });
  }, [left]);

  const opts = exchangeOptions(sheet, ask, side);
  const target = counterable(ask, side);
  const counterspell = sheet.spells.find((sp) => sp.id === "spell:counterspell");
  // Reaction spells to cast now (once each, however many lists or objects have it); Absorb Elements and Hellish Rebuke come when damage lands.
  const reactionSpells = [...new Map(sheet.spells.filter((sp) => /^1 reaction/i.test(sp.castingTime) && !["spell:counterspell", "spell:shield", "spell:absorb-elements", "spell:hellish-rebuke"].includes(sp.id) && castLevels(sheet, sp.id).length > 0).map((sp) => [sp.id, sp])).values()];
  const reactionActions = sheet.actions.filter((a) => a.economy === "reaction" && !a.id.startsWith("common-") && !a.spells?.length && ![...Object.keys(DAMAGE_REDUCE), ...HIT_BACK, ...ON_DAMAGE_OTHER, ...BEFORE_DISADVANTAGE, ...Object.keys(AFTER_AC), ...Object.keys(AFTER_MISS), ...AFTER_MINUS, "sentinel-at-deaths-door", "uncanny-dodge", "cutting-words", "lucky"].includes(a.id) && (!a.cost || a.cost.remaining >= a.cost.amount));
  const preview = st && phase === "after" ? attackState(withMove(ask, "target", pending)) : st;
  const usedNow = pending.used ?? [];
  const addUsed = (u: AskUsed, more: Partial<Move> = {}) => setPending((p) => ({ ...p, ...more, used: [...(p.used ?? []), u] }));
  const isUsed = (id: string) => usedNow.some((u) => u.id === id);
  const castNow = (id: string, w: CastWay) => castReaction(act, sheet, id, w);
  const counterDone = (level: number, ok: boolean, check?: number) => {
    if (!target) return;
    const dc = 10 + target.spell.level;
    send({ kind: "counter", spell: { id: "spell:counterspell", name: "Counterspell", level }, counter: { on: target.on, level, ok, ...(check !== undefined ? { check, dc } : {}) }, used: [{ id: "spell:counterspell", name: "Counterspell", said: ok ? `stops ${target.spell.name}` : `the check failed against ${target.spell.name}` }] });
  };

  // A failed save: Arcane Deflection (+4) or the Ring of Evasion (a Dexterity save succeeds) can still turn it.
  const [failed, setFailed] = useState<{ r?: RollRecord } | null>(null);
  const rescues = b.kind === "save" ? Object.entries(SAVE_RESCUE).filter(([id, x]) => (!x.ability || x.ability === b.ability) && sheet.actions.some((a) => a.id === id && (!a.cost || a.cost.remaining >= a.cost.amount))) : [];
  const saved = (r: RollRecord | undefined, passed: boolean) => {
    if (!passed && rescues.length) return setFailed({ ...(r ? { r } : {}) });
    send({ kind: "save" }, { ...(r ? { roll: r } : {}), success: passed });
  };
  const who = side === "target" ? ask.fromName : ask.targetName;
  const lastOther = [...moves].reverse().find((m) => m.side !== side);
  const head =
    side === "from"
      ? target
        ? `${ask.targetName} casts ${target.spell.name}${target.on === -1 ? "" : ` against your ${b.what}`}.`
        : `${ask.targetName} answered your ${b.what}.`
      : b.kind === "save"
        ? ask.fromId.startsWith("m:hz-") ? `${b.what}, on the map: ${ask.targetName} makes a DC ${b.dc} ${ABILITY_NAMES[b.ability]} saving throw.` : `${ask.fromName} ${b.spell ? "casts" : "uses"} ${b.what} ${b.spell ? "at" : "on"} ${ask.targetName}: a DC ${b.dc} ${ABILITY_NAMES[b.ability]} saving throw.`
        : b.kind === "attack" && b.missile
          ? `${ask.fromName} fires ${b.darts ?? 1} dart${(b.darts ?? 1) === 1 ? "" : "s"} of ${b.what} at ${ask.targetName}: ${(b.damage ?? []).reduce((n, d) => n + d.amount, 0)} force damage. Shield stops them all.`
        : phase === "before"
          ? `${ask.fromName} is about to attack ${ask.targetName} with ${b.what}.`
          : `${ask.fromName} attacks ${ask.targetName} with ${b.what}: ${preview!.crit ? "a critical hit" : `${preview!.total} to hit`} against AC ${preview!.ac}.`;
  const stakes =
    b.kind === "save"
      ? [
          b.damage?.length && evades ? `Evasion: ${saveDamage(b, false, true).reduce((n, d) => n + d.amount, 0)} damage on a failure (half), none on a success.` : "",
          b.damage?.length && !evades ? `On a failure: ${b.damage.map((d) => `${d.amount}${d.type ? ` ${d.type}` : ""}`).join(" + ")} damage${b.onSuccess === "half" ? `; on a success, half (${saveDamage(b, true).reduce((n, d) => n + d.amount, 0)})` : b.onSuccess === "none" ? "; none on a success" : ""}.` : "",
          b.effect ? `On a failure: ${[b.effect, ...(b.also ?? [])].map((x) => x.name).join(" and ")}.` : "",
        ].filter(Boolean).join(" ")
      : phase === "before"
        ? `Before the roll: anything you use now applies to it.${st?.disadvantage ? ` Disadvantage: ${st.disadvantage}.` : ""}`
        : phase === "after" && preview
          ? b.kind === "attack" && b.missile
            ? preview.hit
              ? "The darts hit unless Shield stops them."
              : "Shield stops the darts."
            : preview.hit
            ? `It hits${preview.ac !== b.ac ? ` even against AC ${preview.ac}` : ""}.${preview.halve ? " Its damage will be halved." : ""}`
            : `It misses now (${preview.total} against AC ${preview.ac}).`
          : "";
  const history = moves.flatMap((m) => (m.used ?? []).map((u) => `${m.side === "target" ? ask.targetName : ask.fromName}: ${u.name}${u.said ? ` (${u.said})` : ""}${m.auto ? ", by the app" : ""}`));

  const counterBlock =
    target && counterspell && opts.includes("counterspell") ? (
      counter?.step === "check" && counterspell.check ? (
        renderRoll({
          title: `Counterspell against ${target.spell.name}`,
          base: counterspell.check.roll,
          dc: 10 + target.spell.level,
          dcLabel: `${ABILITY_NAMES[counterspell.check.ability]} check (your spellcasting ability)`,
          onDone: (r, passed) => counterDone(counter.level, passed, r?.total),
        })
      ) : counter?.step === "level" ? (
        <div className="choice-grid">
          {castLevels(sheet, counterspell.id).map((o) => (
            <button
              key={`${o.list}-${o.using}-${o.level}`}
              className="tag use"
              onClick={() => {
                castNow(counterspell.id, o);
                if (o.level >= target.spell.level) counterDone(o.level, true);
                else setCounter({ step: "check", level: o.level, using: o.using });
              }}
            >
              {o.label}
              <small>{o.level >= target.spell.level ? `${target.spell.name} fails` : `check, DC ${10 + target.spell.level}`}</small>
            </button>
          ))}
          <button className="tag" onClick={() => setCounter(null)}>
            Not now
          </button>
        </div>
      ) : (
        <button className="tag use" onClick={() => setCounter({ step: "level" })}>
          Counterspell
          <small>against {target.spell.name} (level {target.spell.level})</small>
        </button>
      )
    ) : null;

  const skipButton = side === "target" && (
    <button className="link" onClick={() => send({ kind: "skip", used: [{ id: "dm-skip", name: "DM allows to skip" }] }, { skipped: true })}>
      DM allows to skip: nothing happens
    </button>
  );

  const body = (
    <>
      <p className="sub-head small">
        {side === "target" ? `For ${ask.targetName}` : `${ask.fromName}'s turn`}
        {hp ? ` · ${hp}` : ""}
      </p>
      <h3 className="ask-head">{head}</h3>
      {stakes && <p className="note">{stakes}</p>}
      {history.length > 0 && <p className="note">So far: {history.join("; ")}.</p>}
      {extraNote}
      <Countdown deadline={ask.deadline} skew={skew} label={phase === "save" ? "Roll before the app does" : "Time to answer"} />

      {failed && b.kind === "save" ? (
        <>
          <p className="warn">
            Failed: {failed.r?.total ?? "?"} against DC {b.dc}.
          </p>
          <div className="choice-grid">
            {rescues.map(([id, x]) => {
              const name = sheet.actions.find((a) => a.id === id)!.name;
              const total = (failed.r?.total ?? 0) + (x.plus ?? 0);
              const ok = !!x.succeed || total >= b.dc;
              return (
                <button
                  key={id}
                  className="tag use"
                  onClick={() => {
                    act("useAction", { action: id }, `${name} used.`);
                    const r = failed.r ? { ...failed.r, total: x.plus ? total : failed.r.total, lines: [...failed.r.lines, { source: name, detail: x.succeed ? "the save succeeds" : "", total: x.plus ?? 0 }] } : undefined;
                    send({ kind: "save", used: [{ id, name, said: x.succeed ? "the save succeeds" : `+${x.plus}: ${total}` }] }, { ...(r ? { roll: r } : {}), success: ok });
                  }}
                >
                  {name}
                  <small>{x.succeed ? "the save succeeds" : `+${x.plus}: ${total}, ${ok ? "a success" : "still a failure"}`}</small>
                </button>
              );
            })}
          </div>
          <button className="big primary wide" onClick={() => send({ kind: "save" }, { ...(failed.r ? { roll: failed.r } : {}), success: false })}>
            Accept the failure
          </button>
        </>
      ) : phase === "save" && b.kind === "save" && rolling ? (
        renderRoll({
          title: `${b.what}: ${ABILITY_NAMES[b.ability]} save`,
          base: saveBase(b.ability),
          dc: b.dc,
          dcLabel: `${ABILITY_NAMES[b.ability]} save against ${ask.fromId.startsWith("m:hz-") ? "" : `${ask.fromName}'s `}${b.what}`,
          onDone: (r, passed) => saved(r, passed),
        })
      ) : counter?.step === "check" ? (
        counterBlock
      ) : (
        <>
          {/* Before the roll. */}
          {phase === "before" && (
            <div className="choice-grid">
              {BEFORE_DISADVANTAGE.filter((id) => opts.includes(id)).map((id) => {
                const name = sheet.actions.find((x) => x.id === id)?.name ?? id;
                return (
                  <button
                    key={id}
                    className="tag use"
                    onClick={() => {
                      act("useAction", { action: id }, `${name} used.`);
                      send({ kind: "before", disadvantage: `${ask.targetName}'s ${name}`, used: [{ id, name, said: "disadvantage on the attack" }] });
                    }}
                  >
                    {name}
                    <small>disadvantage on the attack</small>
                  </button>
                );
              })}
              {opts.includes("portent") && !portentPick && (
                <button className="tag use" onClick={() => setPortentPick(true)}>
                  Portent
                  <small>a foretold roll for its d20</small>
                </button>
              )}
              {portentPick &&
                (() => {
                  const pool = sheet.resources.find((r) => r.pool && r.pool.values.length > 0)!;
                  return pool.pool!.values.map((v, i) => (
                    <button
                      key={i}
                      className="tag adv"
                      onClick={() => {
                        act("usePool", { resource: pool.id, index: i }, `${pool.name}: ${v} used.`);
                        send({ kind: "before", portent: v, used: [{ id: "portent", name: "Portent", said: `the d20 is ${v}` }] });
                      }}
                    >
                      {v}
                    </button>
                  ));
                })()}
              {counterBlock}
            </div>
          )}

          {/* After the roll: choose, then Done. */}
          {phase === "after" && (
            <>
              {(lastOther?.kind === "counter" || !preview?.hit) && counterBlock ? (
                <div className="choice-grid">{counterBlock}</div>
              ) : (
                <div className="choice-grid">
                  {opts.includes("shield") &&
                    wayChoices(castLevels(sheet, "spell:shield")).map((o) => (
                      <button
                        key={`shield-${o.list}`}
                        className="tag use"
                        disabled={isUsed("spell:shield")}
                        onClick={() => {
                          castNow("spell:shield", o);
                          addUsed({ id: "spell:shield", name: "Shield", said: b.kind === "attack" && b.missile ? "stops the darts" : `AC ${(preview?.ac ?? 0) + 5}` }, { shield: true, spell: { id: "spell:shield", name: "Shield", level: o.level } });
                        }}
                      >
                        Shield
                        <small>{isUsed("spell:shield") ? "used" : `${b.kind === "attack" && b.missile ? "stops all the darts" : `+5 AC: ${(preview?.ac ?? 0) + 5}${preview?.natural === 20 ? " · a natural 20 still hits" : ""}`}${o.using === "scroll" ? ` · ${o.label.toLowerCase()}` : ""}`}</small>
                      </button>
                    ))}
                  {opts.includes("lucky") && lucky === null && (
                    <button
                      className="tag use"
                      disabled={isUsed("lucky")}
                      onClick={() => {
                        act("useAction", { action: "lucky" }, "Luck point used.");
                        setLucky(1 + Math.floor(Math.random() * 20));
                      }}
                    >
                      Lucky
                      <small>roll a d20: you choose which counts</small>
                    </button>
                  )}
                  {lucky !== null &&
                    !isUsed("lucky") &&
                    (() => {
                      const r = [...moves].reverse().find((m) => m.roll)?.roll;
                      const faces = [...(r?.d20s ?? (r ? [r.natural] : [])).map((v, i) => ({ v, label: `${v} (${ask.fromName}'s d20${(r?.d20s?.length ?? 1) > 1 ? ` ${i + 1}` : ""})` })), { v: lucky, label: `${lucky} (your Lucky d20)` }];
                      return (
                        <>
                          <p className="note">Lucky rolled {lucky}. Which d20 does {ask.fromName}'s attack use?</p>
                          {faces.map((f, i) => (
                            <button key={i} className="tag adv" onClick={() => addUsed({ id: "lucky", name: "Lucky", said: `the d20 is ${f.v}` }, { lucky: { d20: lucky, chosen: f.v } })}>
                              {f.label}
                            </button>
                          ))}
                        </>
                      );
                    })()}
                  {opts.includes("cutting-words") && (
                    <button
                      className="tag use"
                      disabled={isUsed("cutting-words")}
                      onClick={() => {
                        const die = sheet.resources.find((r) => r.id === "bardic-inspiration")?.die ?? "d6";
                        const sides = Number(die.replace(/^1?d/, "")) || 6;
                        const v = 1 + Math.floor(Math.random() * sides);
                        act("useAction", { action: "cutting-words" }, `Cutting Words: −${v}.`);
                        addUsed({ id: "cutting-words", name: "Cutting Words", said: `−${v} (${die})` }, { cutting: { die, value: v } });
                      }}
                    >
                      Cutting Words
                      <small>{isUsed("cutting-words") ? "used" : "minus your Bardic Inspiration die"}</small>
                    </button>
                  )}
                  {[...Object.keys(AFTER_AC), ...Object.keys(AFTER_MISS), ...AFTER_MINUS, "sentinel-at-deaths-door"].filter((id) => opts.includes(id)).map((id) => {
                    const ax = sheet.actions.find((x) => x.id === id)!;
                    const acHow = AFTER_AC[id];
                    const acValue = acHow === undefined ? 0 : acHow === "pb" ? sheet.proficiencyBonus : acHow === "cha" ? sheet.abilities.cha.modifier : typeof acHow === "number" ? acHow : 0;
                    const sub =
                      acHow !== undefined ? (acHow === "roll" ? `+${ax.roll?.text ?? "a die"} AC` : `+${acValue} AC: ${(preview?.ac ?? 0) + acValue}`) : id in AFTER_MISS ? (AFTER_MISS[id] ? `roll ${ax.roll?.text ?? "a die"}: ${AFTER_MISS[id]} or more, it misses` : "it misses") : id === "sentinel-at-deaths-door" ? "a critical hit becomes a normal hit" : `−${ax.roll?.text ?? "a die"} on the roll`;
                    return (
                      <button
                        key={id}
                        className="tag use"
                        disabled={isUsed(id)}
                        onClick={() => {
                          act("useAction", { action: id }, `${ax.name} used.`);
                          if (acHow !== undefined) {
                            const v = acHow === "roll" ? rollAmount(ax.roll ?? { dice: ["1d8"], flat: 0 }).total : acValue;
                            addUsed({ id, name: ax.name, said: `+${v} AC` }, { acBonus: [...(pending.acBonus ?? []), { name: ax.name, value: v }] });
                          } else if (id in AFTER_MISS) {
                            const need = AFTER_MISS[id]!;
                            const r = need ? rollAmount(ax.roll ?? { dice: ["1d6"], flat: 0 }).total : 0;
                            const ok = !need || r >= need;
                            addUsed({ id, name: ax.name, said: need ? `rolled ${r}: ${ok ? "it misses" : "no effect"}` : "it misses" }, ok ? { miss: `${ax.name}: it misses` } : {});
                          } else if (id === "sentinel-at-deaths-door") addUsed({ id, name: ax.name, said: "not a critical hit" }, { noCrit: true });
                          else {
                            const v = rollAmount(ax.roll ?? { dice: ["1d6"], flat: 0 }).total;
                            addUsed({ id, name: ax.name, said: `−${v}` }, { minus: [...(pending.minus ?? []), { name: ax.name, value: v }] });
                          }
                        }}
                      >
                        {ax.name}
                        <small>{isUsed(id) ? "used" : sub}{id === "defensive-duelist" && b.kind === "attack" && !b.melee ? " (melee attacks only)" : ""}</small>
                      </button>
                    );
                  })}
                  {opts.includes("uncanny-dodge") && (
                    <button
                      className="tag use"
                      disabled={isUsed("uncanny-dodge")}
                      onClick={() => {
                        act("useAction", { action: "uncanny-dodge" }, "Uncanny Dodge used.");
                        addUsed({ id: "uncanny-dodge", name: "Uncanny Dodge", said: see ? "halves the damage" : "halves the damage, without seeing the attacker" }, { halve: true });
                      }}
                    >
                      Uncanny Dodge
                      <small>{isUsed("uncanny-dodge") ? "used" : "halve the damage"}</small>
                    </button>
                  )}
                  {reactionSpells.flatMap((sp) =>
                    wayChoices(castLevels(sheet, sp.id)).map((o) => (
                      <button
                        key={`${sp.id}-${o.list}`}
                        className="tag use"
                        disabled={isUsed(sp.id)}
                        onClick={() => {
                          castNow(sp.id, o);
                          addUsed({ id: sp.id, name: sp.name }, { spell: { id: sp.id, name: sp.name, level: o.level } });
                        }}
                      >
                        {sp.name}
                        <small>{isUsed(sp.id) ? "used" : o.label}</small>
                      </button>
                    )),
                  )}
                  {reactionActions.map((a) => (
                    <button
                      key={a.id}
                      className="tag use"
                      disabled={isUsed(a.id)}
                      onClick={() => {
                        act("useAction", { action: a.id }, `${a.name} used.`);
                        addUsed({ id: a.id, name: a.name });
                      }}
                    >
                      {a.name}
                      <small>{isUsed(a.id) ? "used" : a.cost ? `${a.cost.remaining} ${a.cost.name} left` : a.source}</small>
                    </button>
                  ))}
                  {counterBlock}
                </div>
              )}
              {opts.includes("uncanny-dodge") && (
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
              {usedNow.length > 1 && <p className="warn">That's more than one reaction: a creature gets one reaction a round. Your DM decides.</p>}
              {usedNow.some((u) => ![
                "spell:shield", "uncanny-dodge", "lucky", "cutting-words", "sentinel-at-deaths-door", ...Object.keys(AFTER_AC), ...Object.keys(AFTER_MISS), ...AFTER_MINUS,
              ].includes(u.id)) && <p className="note">{who} sees what you used; your DM rules what it changes.</p>}
              <button className="big primary wide" onClick={() => send(somethingPending() ? pending : { kind: "pass" })}>
                {somethingPending() ? "Done" : "No reaction"}
              </button>
            </>
          )}

          {phase === "before" && (
            <button className="big primary wide" onClick={() => send({ kind: "pass" })}>
              Nothing before the roll
            </button>
          )}

          {/* A save: Counterspell first if it applies, then the roll. */}
          {phase === "save" && b.kind === "save" && (
            <>
              {counterBlock && <div className="choice-grid">{counterBlock}</div>}
              {shownAuras.length > 0 && !b.careful && (
                <>
                  <p className="sub-head small">Party auras</p>
                  {shownAuras.map((x) => (
                    <label className="row check" key={x.key}>
                      <input type="checkbox" checked={inAura.includes(x.key)} onChange={() => setInAura((l) => (l.includes(x.key) ? l.filter((k) => k !== x.key) : [...l, x.key]))} />
                      <div className="row-main">
                        <div className="row-title">
                          I'm within {x.feet} ft of {x.fromName}
                        </div>
                        <div className="row-sub">
                          {x.name}: {x.bonus ? `+${x.bonus} to the save` : x.die ? `+${x.die} to the save (${x.note})` : x.picked || x.advSaves === undefined ? x.note : x.advSaves === "all" ? "advantage on the save" : `advantage on the save if it's against being ${x.advSaves.join(", ")}`}
                        </div>
                      </div>
                    </label>
                  ))}
                </>
              )}
              {b.ability === "dex" && !b.careful && (
                <>
                  <p className="sub-head small">Your cover against it{coverOn(sheet) ? ` (on your sheet: +${coverOn(sheet)}, already in your save)` : ""}</p>
                  <div className="segmented" role="radiogroup" aria-label="Cover">
                    {([
                      [0, "None"],
                      [2, "Half +2"],
                      [5, "¾ +5"],
                      ["total", "Total"],
                    ] as const).map(([v, label]) => (
                      <button key={String(v)} role="radio" aria-checked={cover === v} onClick={() => setCover(v)}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {cover === "total" && <p className="warn">Total cover: you can't be targeted directly (an area can still reach you). Your DM decides; skip it if they agree.</p>}
                </>
              )}
              {b.heightened && !b.careful && <p className="note">{ask.fromName}'s Heightened Spell: you have disadvantage on this save.</p>}
              {b.hindered && !b.careful && <p className="note">{b.hindered}: you have disadvantage on this save.</p>}
              {b.careful ? (
                <>
                  <p className="note">{ask.fromName}'s Careful Spell: you succeed on this save automatically, no roll.</p>
                  <button className="big primary wide" onClick={() => send({ kind: "save", used: [{ id: "careful-spell", name: "Careful Spell", said: "succeeds automatically" }] }, { success: true })}>
                    Succeed
                  </button>
                </>
              ) : (
              <div className="big-actions">
                <button className="big primary" onClick={() => setRolling(true)}>
                  Roll the {ABILITY_NAMES[b.ability]} save
                </button>
                <button
                  className="big"
                  onClick={() => {
                    const r = autoSave(saveBase(b.ability), `${b.what}: ${ABILITY_NAMES[b.ability]} save`, b.dc);
                    saved({ ...r.record, title: r.record.title.replace(", rolled by the app", "") }, r.success);
                  }}
                >
                  Let the app roll it
                </button>
              </div>
              )}
            </>
          )}

          {/* The attacker's or caster's answer. */}
          {phase === "answer" && (
            <>
              {counterBlock && <div className="choice-grid">{counterBlock}</div>}
              <button className="big primary wide" onClick={() => send({ kind: "pass" })}>
                {embedded ? "Accept" : "Let it stand"}
              </button>
            </>
          )}
        </>
      )}
      {skipButton}
    </>
  );
  if (embedded) return <div className="ask-embedded">{body}</div>;
  return (
    <div className="ask-prompt" role="dialog" aria-label={side === "target" ? "Asked to answer" : "Your answer"}>
      <div className="ask-card">{body}</div>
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
                <div className={`row-sub ${a.answer.countered || a.answer.skipped || (a.body.kind === "save" ? a.answer.success : !a.answer.hit) ? "" : "danger-text"}`}>{describeAnswer(a, (ab) => ABILITY_NAMES[ab])}</div>
              ) : (
                <>
                  <div className="row-sub">{a.turn === "from" ? `Your turn: ${a.targetName} answered (see the prompt).` : a.targetId.startsWith("m:") ? `Waiting for your DM to settle ${a.targetName}.` : `Waiting for ${a.targetName}'s player: the app answers for them when the time is up.`}</div>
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

/**
 * Damage about to land on this phone's character (an attack that hit, a failed save): 20 seconds to use what
 * lessens it (Stone's Endurance, Song of Defense, resistance for this one), to hit back (Hellish Rebuke, Wrath of
 * the Storm, a save for the attacker), or anything else on taking damage (Misty Escape). Then it lands.
 */
export function DamagePrompt({
  title,
  forName,
  hp,
  parts,
  ranged,
  melee,
  fromName,
  deadline,
  skew,
  sheet,
  act,
  onHitBack,
  onDone,
}: {
  title: string;
  forName: string;
  hp?: string;
  parts: { amount: number; type?: string }[];
  ranged?: boolean;
  melee?: boolean;
  fromName: string;
  deadline: number;
  skew: number;
  sheet: DerivedSheet;
  act: (type: OperationType, payload: unknown, said?: string) => void;
  onHitBack: (id: "hellish-rebuke" | "wrath-of-the-storm" | "sun-shield", choice?: string) => void;
  onDone: (taken: { amount: number; type?: string }[], used: AskUsed[]) => void;
}) {
  const left = useSecondsLeft(deadline, skew);
  const [used, setUsed] = useState<AskUsed[]>([]);
  const [cut, setCut] = useState<{ halve?: string[] | "all"; off: number; none?: boolean }>({ off: 0 });
  const [picking, setPicking] = useState<string | null>(null);
  const sent = useRef(false);
  const taken = damageAfter(parts, cut);
  const full = parts.reduce((n, p) => n + p.amount, 0);
  const now = taken.reduce((n, p) => n + p.amount, 0);
  const finish = () => {
    if (sent.current) return;
    sent.current = true;
    onDone(damageAfter(parts, cutRef.current), usedRef.current);
  };
  const cutRef = useRef(cut);
  cutRef.current = cut;
  const usedRef = useRef(used);
  usedRef.current = used;
  useEffect(() => {
    if (left <= 0) finish();
  }, [left]);
  const opts = damageOptions(sheet, { parts, ...(ranged ? { ranged } : {}), ...(melee ? { melee } : {}) });
  const isUsed = (id: string) => used.some((u) => u.id === id);
  const typesHere = [...new Set(parts.map((p) => p.type).filter(Boolean))] as string[];
  return (
    <div className="ask-prompt" role="dialog" aria-label="Damage">
      <div className="ask-card">
        <p className="sub-head small">
          For {forName}
          {hp ? ` · ${hp}` : ""}
        </p>
        <h3 className="ask-head">{title}</h3>
        <p className={now < full ? "pass" : "note"}>
          You take {now}
          {now !== full ? ` (of ${full})` : ""}
          {typesHere.length ? ` ${typesHere.join(" and ")}` : ""} damage. Your own resistances still count when it lands.
        </p>
        <Countdown deadline={deadline} skew={skew} label="Time to react" />
        <div className="choice-grid">
          {opts.map((id) => {
            // Absorb Elements: resistance to the type before the damage lands (it counts there), from a slot or the object holding it.
            if (id === "absorb-elements") {
              const kinds = typesHere.filter((t) => ELEMENTS.includes(t));
              return wayChoices(castLevels(sheet, id)).flatMap((w) =>
                (picking === `${id}:${w.list}` || kinds.length === 1 ? kinds : [""]).map((t) => (
                  <button
                    key={`${id}-${w.list}-${t}`}
                    className="tag use"
                    disabled={isUsed(id)}
                    onClick={() => {
                      if (!t) return setPicking(`${id}:${w.list}`);
                      castReaction(act, sheet, id, w, t);
                      setUsed((u) => [...u, { id, name: "Absorb Elements", said: `resistance to ${t}` }]);
                      setPicking(null);
                    }}
                  >
                    Absorb Elements{t && kinds.length > 1 ? `: ${t}` : ""}
                    <small>{isUsed(id) ? "used" : `${t ? `resistance to ${t}` : "pick the type"} · ${w.label.toLowerCase()}`}</small>
                  </button>
                )),
              );
            }
            const ax = sheet.actions.find((a) => a.id === id);
            const name = ax?.name ?? (id === "hellish-rebuke" ? "Hellish Rebuke" : id);
            const r = DAMAGE_REDUCE[id];
            if (picking === id && id === "song-of-defense" && ax?.choose)
              return ax.choose.options
                .filter((o) => {
                  const lv = Number(/^(\d)/.exec(o)?.[1] ?? 0);
                  return sheet.spellSlots.some((sl) => sl.level === lv && sl.total - sl.used > 0);
                })
                .map((o) => (
                  <button
                    key={o}
                    className="tag use"
                    onClick={() => {
                      const v = Number(/\((\d+)\)/.exec(o)?.[1] ?? 0);
                      act("useAction", { action: id, choice: o }, `${name}: ${o}.`);
                      setUsed((u) => [...u, { id, name, said: `−${v}` }]);
                      setCut((c) => ({ ...c, off: c.off + v }));
                      setPicking(null);
                    }}
                  >
                    {o}
                  </button>
                ));
            if (picking === id && id === "wrath-of-the-storm")
              return ["lightning", "thunder"].map((t) => (
                <button
                  key={t}
                  className="tag use"
                  onClick={() => {
                    onHitBack("wrath-of-the-storm", t);
                    setUsed((u) => [...u, { id, name, said: `${t}, a Dexterity save for ${fromName}` }]);
                    setPicking(null);
                  }}
                >
                  {t}
                </button>
              ));
            const sub = r
              ? r.how === "roll"
                ? `−${ax?.roll?.text ?? "its dice"}`
                : r.how === "halve"
                  ? r.types
                    ? `half the ${r.types.filter((t) => typesHere.includes(t)).join(", ")} damage`
                    : "half the damage"
                  : r.how === "none"
                    ? "none of it"
                    : r.how === "die"
                      ? `−your Bardic Inspiration die (${sheet.resources.find((x) => x.id === "bardic-inspiration")?.die ?? "d6"})`
                      : "−5 × a slot's level"
              : id === "sun-shield"
                ? `${ax?.roll?.text ?? "5 + Wisdom"} radiant to ${fromName} (while glowing)`
              : HIT_BACK.includes(id)
                ? `${fromName} makes a Dexterity save`
                : ax?.source ?? "";
            return (
              <button
                key={id}
                className="tag use"
                disabled={isUsed(id)}
                onClick={() => {
                  if (id === "song-of-defense" || id === "wrath-of-the-storm") return setPicking(id);
                  if (id === "hellish-rebuke") {
                    onHitBack("hellish-rebuke");
                    return setUsed((u) => [...u, { id, name, said: `a Dexterity save for ${fromName}` }]);
                  }
                  if (id === "sun-shield") {
                    onHitBack("sun-shield");
                    return setUsed((u) => [...u, { id, name, said: `radiant damage to ${fromName}` }]);
                  }
                  act("useAction", { action: id }, `${name} used.`);
                  if (!r) return setUsed((u) => [...u, { id, name }]);
                  if (r.how === "die") {
                    const die = sheet.resources.find((x) => x.id === "bardic-inspiration")?.die ?? "d6";
                    const v = rollAmount({ dice: [die.startsWith("d") ? `1${die}` : die], flat: 0 });
                    setUsed((u) => [...u, { id, name, said: `−${v.total} (${die})` }]);
                    setCut((c) => ({ ...c, off: c.off + v.total }));
                  } else if (r.how === "roll") {
                    const v = rollAmount(ax?.roll ?? { dice: [], flat: 0 });
                    setUsed((u) => [...u, { id, name, said: `−${v.total} (${v.text})` }]);
                    setCut((c) => ({ ...c, off: c.off + v.total }));
                  } else if (r.how === "halve") {
                    setUsed((u) => [...u, { id, name, said: "half" }]);
                    setCut((c) => ({ ...c, halve: r.types ? [...(c.halve === "all" ? [] : (c.halve ?? [])), ...r.types] : "all" }));
                  } else if (r.how === "none") {
                    setUsed((u) => [...u, { id, name, said: "none of it" }]);
                    setCut((c) => ({ ...c, none: true }));
                  }
                }}
              >
                {name}
                <small>{isUsed(id) ? "used" : sub}</small>
              </button>
            );
          })}
        </div>
        {used.length > 1 && <p className="warn">That's more than one reaction: a creature gets one reaction a round. Your DM decides.</p>}
        <button className="big primary wide" onClick={finish}>
          {used.length ? `Take ${now} damage` : "No reaction"}
        </button>
      </div>
    </div>
  );
}

/**
 * Another party member is attacked (or about to take damage) near you: 12 seconds from when this appears to step in with a reaction
 * (Protection, Interception, Glorious Defense, Cutting Words…). Everyone with one is asked at once; the first
 * one used counts, and what it spends is spent only then.
 */
export function HelpPrompt({
  ask,
  skew,
  sheet,
  hp,
  onUse,
  onPass,
  onStart,
  physical = false,
  toss,
}: {
  ask: Ask;
  skew: number;
  sheet: DerivedSheet;
  hp?: string;
  /** This character rolls their own dice: the total is typed in. */
  physical?: boolean;
  /** The 3D dice (when they're on): throws these sides and gives the faces. */
  toss?: (sides: number[]) => Promise<number[]>;
  /** The prompt has appeared: its seconds start now (the ask as it stands after, or an error). */
  onStart: () => Promise<Ask | string>;
  /** The reaction used, and what to record (spend) once it counts. */
  onUse: (use: HelpUse, ops: { type: OperationType; payload: unknown; said: string }[]) => void;
  onPass: () => void;
}) {
  const b = ask.body as AskHelp;
  const left = useSecondsLeft(ask.deadline, skew);
  const sent = useRef(false);
  // The helper's 12 seconds run from the moment this prompt appears (the server starts them once).
  const started = (ask.seq ?? 0) >= 1;
  const asked = useRef(false);
  useEffect(() => {
    if (started || asked.current) return;
    asked.current = true;
    void onStart().then((r) => {
      // Shown too late to step in (the attack has moved on): passed without a word.
      if ((typeof r === "string" || (r.seq ?? 0) < 1) && !sent.current) {
        sent.current = true;
        onPass();
      }
    });
  }, [started]);
  useEffect(() => {
    if (started && left <= 0 && !sent.current) {
      sent.current = true;
      onPass();
    }
  }, [left, started]);
  const total = (b.parts ?? []).reduce((n, p) => n + p.amount, 0);
  // A reaction that rolls (Spirit Shield 2d6, Interception 1d10 + PB): rolled here, where it can be seen.
  const [rolling, setRolling] = useState<{ id: string; name: string; roll: { dice: string[]; flat: number } } | null>(null);
  const [typed, setTyped] = useState("");
  const [rolled, setRolled] = useState<{ total: number; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const reduceWith = (id: string, name: string, r: { total: number; text: string }) => {
    if (sent.current) return;
    sent.current = true;
    const u: HelpUse = { id, name, said: `−${r.total} damage (${r.text})`, reduce: r.total };
    onUse(u, [{ type: "useAction", payload: { action: id }, said: `${name} for ${b.forName}: ${r.text} = ${r.total} less damage.` }]);
  };
  const appRoll = async (roll: { dice: string[]; flat: number }): Promise<{ total: number; text: string }> => {
    const terms = roll.dice.map((d) => /^(\d*)d(\d+)$/.exec(d.trim())).filter((m): m is RegExpExecArray => !!m).map((m) => ({ d: m[0], n: Number(m[1] || 1), sides: Number(m[2]) }));
    const sides = terms.flatMap((t) => Array.from({ length: t.n }, () => t.sides));
    let faces: number[] | undefined;
    if (toss && sides.length) {
      try {
        const f = await toss(sides);
        if (f.length === sides.length) faces = f.map((v, i) => (sides[i] === 10 && v === 0 ? 10 : v));
      } catch {
        /* the app rolls instead */
      }
    }
    if (!faces) return rollAmount(roll);
    let k = 0;
    const bits = terms.map((t) => `${t.d} [${faces!.slice(k, (k += t.n)).join(", ")}]`);
    if (roll.flat) bits.push(String(roll.flat));
    return { total: Math.max(0, faces.reduce((x, y) => x + y, 0) + roll.flat), text: bits.join(" + ") };
  };
  const rollNow = async (r0: { id: string; name: string; roll: { dice: string[]; flat: number } }) => {
    setBusy(true);
    const r = await appRoll(r0.roll);
    setRolled(r);
    // A moment to see it, while there's time to spare; then it's sent.
    if (Date.now() + skew < ask.deadline - 3000) await new Promise((res) => setTimeout(res, 1200));
    reduceWith(r0.id, r0.name, r);
  };
  // Rebuke of the Talisman: asked on its own, after the hit.
  const rebuke = b.options.length === 1 && b.options[0] === "rebuke-of-the-talisman";
  const head = rebuke
    ? `${b.forName}, wearing your talisman, was hit${b.by ? ` by ${b.by}` : ""}${b.what && b.what !== "an attack" ? `'s ${b.what}` : ""}${total ? `: ${total} damage` : ""}.`
    : b.stage === "before"
      ? `${ask.fromName} is about to attack ${b.forName} with ${b.what}.`
      : b.stage === "after"
        ? `${ask.fromName}'s ${b.what} hits ${b.forName}: ${b.crit ? "a critical hit" : `${b.total} against AC ${b.ac}`}.`
        : `${b.by ?? ask.fromName}'s ${b.what}: ${total} damage is about to land on ${b.forName}.`;
  /** A foretold d20 in place of theirs. */
  const foretell = (x: { resource: string; value: number; index: number }) => {
    if (sent.current) return;
    sent.current = true;
    onUse({ id: "portent", name: "Portent", said: `the d20 is ${x.value}`, portent: x.value }, [{ type: "usePool", payload: { resource: x.resource, index: x.index }, said: `Portent: ${ask.fromName}'s d20 against ${b.forName} is ${x.value}.` }]);
  };
  const use = (id: string) => {
    if (sent.current) return;
    const h = HELPERS[id]!;
    const ax = sheet.actions.find((a) => a.id === id);
    const name = ax?.name ?? id;
    let u: HelpUse;
    const op = (type: OperationType, payload: unknown, said: string) => ({ type, payload, said });
    let ops = [op("useAction", { action: id }, `${name} used for ${b.forName}.`)];
    if (h.how === "portent") return;
    if (h.how === "disadvantage") u = { id, name, said: "disadvantage on the attack", disadvantage: true };
    else if (h.how === "ac-pb" || h.how === "ac-cha") {
      const v = h.how === "ac-pb" ? sheet.proficiencyBonus : Math.max(1, sheet.abilities.cha.modifier);
      u = { id, name, said: `+${v} AC`, acBonus: v };
    } else if (h.how === "nocrit") u = { id, name, said: "a normal hit, not a critical one", noCrit: true };
    else if (h.how === "minus-die") {
      const die = sheet.resources.find((r) => r.id === "bardic-inspiration")?.die ?? "d6";
      const v = rollAmount({ dice: [die.startsWith("d") ? `1${die}` : die], flat: 0 }).total;
      u = { id, name, said: `−${v} (${die})`, minus: v };
    } else if (h.how === "reduce-roll") {
      // Rolled in the prompt, where it can be seen: your own dice typed in, or the app's (thrown in 3D when on).
      setRolling({ id, name, roll: ax?.roll ?? { dice: [], flat: 0 } });
      return;
    } else if (h.how === "rebuke") {
      const pb = sheet.proficiencyBonus;
      u = { id, name, said: `${pb} psychic damage to the attacker, pushed up to 10 ft away` };
      ops = [op("useAction", { action: id, rolled: pb }, `${name}: ${pb} psychic damage to ${b.by ?? "the attacker"}, pushed up to 10 ft away.`)];
    } else if (h.how === "absorb") {
      // The ward's hit points take it, as far as they go (the action spends one; the rest here).
      const ward = sheet.resources.find((r) => r.id === "arcane-ward");
      const v = Math.min(ward?.remaining ?? 0, total);
      u = { id, name, said: `the ward takes ${v}`, reduce: v };
      ops = [op("useAction", { action: id }, `${name}: your ward takes ${v} for ${b.forName}.`), ...(v > 1 ? [op("spendResource", { resource: "arcane-ward", amount: v - 1 }, `Arcane Ward: ${v} hit points spent.`)] : [])];
    } else u = { id, name, said: h.how === "take" ? "takes the damage instead" : "takes it instead, with resistance", take: h.how === "take" ? "all" : "half" };
    sent.current = true;
    onUse(u, ops);
  };
  if (!started) return null;
  return (
    <div className="ask-prompt" role="dialog" aria-label="Step in">
      <div className="ask-card">
        <p className="sub-head small">
          For {ask.targetName}
          {hp ? ` · ${hp}` : ""}
        </p>
        <h3 className="ask-head">{head}</h3>
        <p className="note">{rebuke ? "Your reaction, if the attacker is within 30 ft of you and you can see it: it takes psychic damage and is pushed." : b.options.every((o) => o === "portent") ? "You can say what its d20 is before it's rolled. Everyone who can step in is asked; the first one counts." : "You can step in with a reaction. Everyone who can is asked; the first one counts."}</p>
        <Countdown deadline={ask.deadline} skew={skew} label="Time to step in" total={HELP_SECONDS} />
        {rolling && (() => {
          const dice = [...rolling.roll.dice, ...(rolling.roll.flat ? [String(rolling.roll.flat)] : [])].join(" + ");
          const n = Math.floor(Number(typed));
          const ok = typed.trim() !== "" && Number.isFinite(n) && n >= 0;
          return (
            <div className="help-roll">
              <p className="sub-head">
                {rolling.name}: {dice}
              </p>
              {rolled ? (
                <p className="help-rolled" aria-live="polite">
                  {rolled.text} = <strong>{rolled.total}</strong> less damage
                </p>
              ) : physical ? (
                <>
                  <label className="row">
                    <span className="row-main">Roll your dice and type the total{rolling.roll.flat ? ` (with the +${rolling.roll.flat})` : ""}</span>
                    <input type="number" inputMode="numeric" min={0} value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus aria-label={`${rolling.name}: your total`} />
                  </label>
                  <div className="big-actions">
                    <button className="big primary" disabled={!ok} onClick={() => reduceWith(rolling.id, rolling.name, { total: n, text: `${dice}, your dice` })}>
                      {ok ? `−${n} damage` : "Type the total"}
                    </button>
                    <button className="big" disabled={busy} onClick={() => void rollNow(rolling)}>
                      Let the app roll
                    </button>
                  </div>
                </>
              ) : (
                <button className="big primary wide" disabled={busy} onClick={() => void rollNow(rolling)}>
                  {busy ? "Rolling…" : `Roll ${dice}`}
                </button>
              )}
              {!rolled && !busy && (
                <button className="big wide" onClick={() => setRolling(null)}>
                  Back
                </button>
              )}
            </div>
          );
        })()}
        {!rolling && <div className="choice-grid">
          {b.options.map((id) => {
            const h = HELPERS[id];
            const ax = sheet.actions.find((a) => a.id === id);
            if (!h) return null;
            if (id === "portent")
              return foretold(sheet).map((x) => (
                <button key={`${id} ${x.resource} ${x.index}`} className="tag use" onClick={() => foretell(x)}>
                  Portent: {x.value}
                  <small>its d20 is {x.value}. No reaction, only if you see {ask.fromName}</small>
                </button>
              ));
            return (
              <button key={id} className="tag use" onClick={() => use(id)}>
                {ax?.name ?? id}
                <small>only if you're within {h.feet} ft of {b.forName}</small>
              </button>
            );
          })}
        </div>}
        {!rolling && <button
          className="big primary wide"
          onClick={() => {
            if (sent.current) return;
            sent.current = true;
            onPass();
          }}
        >
          Not this time
        </button>}
      </div>
    </div>
  );
}

/** Twilight Sanctuary: someone ended their turn in your sphere. What they get is yours to pick; the map puts it on them. */
export function BoonPrompt({ ask, physical, onPick }: { ask: Ask; physical: boolean; onPick: (boon: { temp?: number; end?: string; saved?: boolean; text?: string }) => void }) {
  const b = ask.body as AskBoon;
  const [n, d, flat] = (/^(\d+)d(\d+)(?: \+ (\d+))?$/.exec(b.dice)?.slice(1) ?? []).map((x) => Number(x ?? 0)) as [number, number, number];
  const [typed, setTyped] = useState("");
  const sent = useRef(false);
  const pick = (boon: { temp?: number; end?: string; saved?: boolean; text?: string }) => {
    if (sent.current) return;
    sent.current = true;
    onPick(boon);
  };
  if (b.save) return <SaveFor ask={ask} save={b.save} physical={physical} onPick={pick} />;
  const die = Math.floor(Number(typed));
  const ok = typed.trim() !== "" && die >= n && die <= n * d;
  const own = () => pick({ temp: Array.from({ length: n }, () => 1 + Math.floor(Math.random() * d)).reduce((x, y) => x + y, 0) + flat });
  return (
    <div className="ask-prompt" role="dialog" aria-label={b.what}>
      <div className="ask-card">
        <p className="sub-head small">For {ask.targetName}</p>
        <h3 className="ask-head">{b.by ? `You ended your turn in ${b.by}'s ${b.what}.` : `${b.forName} ended its turn in your ${b.what}.`}</h3>
        <p className="note">{b.by ? "Roll for what it gives you. (Theirs to give: agree on it first.)" : "Grant it one of these, or nothing."}</p>
        {physical && (
          <label className="row">
            <span className="row-main">Your {n}d{d}{flat ? ` (the +${flat} is added)` : ""}</span>
            <input type="number" inputMode="numeric" min={n} max={n * d} value={typed} onChange={(e) => setTyped(e.target.value)} aria-label={`Your ${n}d${d}`} />
          </label>
        )}
        <div className="big-actions">
          {physical && (
            <button className="big primary" disabled={!ok} onClick={() => pick({ temp: die + flat })}>
              {ok ? `${die + flat} temporary hit points` : "Type your roll"}
            </button>
          )}
          <button className={`big${physical ? "" : " primary"}`} onClick={own}>
            {physical ? "Let the app roll" : `${b.dice} temporary hit points`}
          </button>
        </div>
        {b.ends.map((e) => (
          <button key={e} className="big wide" onClick={() => pick({ end: e })}>
            End {e}
          </button>
        ))}
        {!b.ends.length && <p className="note">Nothing charms or frightens it now.</p>}
        <button className="link" onClick={() => pick({})}>
          Nothing
        </button>
      </div>
    </div>
  );
}

/** A creature of theirs has to save, and has no sheet of its own: they roll for it. */
function SaveFor({ ask, save, physical, onPick }: { ask: Ask; save: NonNullable<AskBoon["save"]>; physical: boolean; onPick: (boon: { saved: boolean; text: string }) => void }) {
  const b = ask.body as AskBoon;
  const [typed, setTyped] = useState("");
  /** The dice beside the d20 (Bless), thrown by hand too. */
  const [more, setMore] = useState<Record<number, string>>({});
  const dice = save.dice ?? [];
  const most = (v: string) => ((m) => (m ? Number(m[1]) * Number(m[2]) : 0))(/(\d+)d(\d+)$/.exec(v));
  const whole = (t: string | undefined, top: number) => ((n) => ((t ?? "").trim() !== "" && n >= 1 && n <= top ? n : undefined))(Math.floor(Number(t)));
  const die = whole(typed, 20);
  const thrown = dice.map((d, i) => whole(more[i], most(d.value)));
  const less = (v: string) => /^[−-]/.test(v);
  const beside = { total: dice.reduce((n, d, i) => n + (less(d.value) ? -1 : 1) * (thrown[i] ?? 0), 0), text: dice.map((d, i) => ` ${less(d.value) ? "−" : "+"} ${thrown[i] ?? 0} (${d.name})`).join("") };
  const mine = die !== undefined && thrown.every((n) => n !== undefined) ? besideTotal(save, die, String(die), beside) : undefined;
  return (
    <div className="ask-prompt" role="dialog" aria-label={b.what}>
      <div className="ask-card">
        <p className="sub-head small">For {b.forName}</p>
        <h3 className="ask-head">
          {b.forName}: DC {save.dc} {ABILITY_NAMES[save.ability]} save against {b.what}
        </h3>
        <p className="note">
          Its bonus: {save.bonus < 0 ? `−${-save.bonus}` : `+${save.bonus}`}{dice.map((d) => `, ${less(d.value) ? "−" : "+"}${d.value.replace(/^[+−-]/, "")} (${d.name})`).join("")}.{save.note ? ` (${save.note})` : ""}{save.mode ? ` It has ${save.mode}${save.why ? ` (${save.why})` : ""}${physical ? `: roll twice, type the ${save.mode === "advantage" ? "higher" : "lower"}` : ""}.` : ""}
        </p>
        {physical && (
          <label className="row">
            <span className="row-main">Your d20 (the bonus is added)</span>
            <input type="number" inputMode="numeric" min={1} max={20} value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Your d20" />
          </label>
        )}
        {physical &&
          dice.map((d, i) => (
            <label className="row" key={i}>
              <span className="row-main">
                Your {d.value.replace(/^[+−-]/, "")} ({d.name}{less(d.value) ? ": taken off" : ""})
              </span>
              <input type="number" inputMode="numeric" min={1} max={most(d.value)} value={more[i] ?? ""} onChange={(e) => setMore({ ...more, [i]: e.target.value })} aria-label={`Your ${d.name}`} />
            </label>
          ))}
        <div className="big-actions">
          {physical && (
            <button className="big primary" disabled={!mine} onClick={() => mine && onPick(mine)}>
              {mine ? `${mine.text.split(" = ").at(-1)}: ${mine.saved ? "saved" : "failed"}` : "Type your roll"}
            </button>
          )}
          <button className={`big${physical ? "" : " primary"}`} onClick={() => onPick(besideRoll(save))}>
            {physical ? "Let the app roll" : "Roll it"}
          </button>
        </div>
      </div>
    </div>
  );
}

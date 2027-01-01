import type { Against } from "@dnd/vtt-contract";
import { RichText } from "./Conditions";
import { HealTargets, type HealTarget } from "./HealTargets";
import { beside, farther, useNear, type Reach, useCaught } from "../near";
import { Distance } from "./Distance";
import { pickHint, togglePick } from "./Party";
import { Fragment, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AttackResumeContext } from "../attackResume";
import { rollThrown } from "../dice3d";
import { NoWebGLError, SkipError, skipThrow, throwDice } from "../diceBox";
import { myDieLook } from "../dice/mine";
import { currentDiceState, resourceNow } from "../diceColours";
import type { ThrowOptions } from "../dice3d";
import { useDice3d } from "../dice3dSetting";
import {
  composeD20,
  composeDamage,
  d20Count,
  d20Reroll,
  diceToRoll,
  damageTypesIn,
  isMaxed,
  formatFormula,
  physicalDamageTotal,
  rerollDie,
  rollComposed,
  secureRng,
  sourcesMode,
  type ComposerBase,
  type ComposerChoices,
  type Composed,
  type ComposedRoll,
} from "@dnd/dice";
import { signed, type WeaponAttack } from "@dnd/engine";
import { recordOf, withDarts, type RollRecord } from "../rolls";
import { Countdown } from "./AskPrompt";
import { attackDamage, attackHits } from "../partyAsks";
import { usedUpBy, withoutUsedUp, type UsedUp } from "../oneTime";
import { damageFor, twentyLabel, twentyMotif } from "../crit";
import { playFx } from "../fx/FxLayer";
import { defaultHands, forHands, handsOf, isVersatile, rememberHands, weaponDiceFor, type Hands } from "../hands";

interface Props {
  title: string;
  base: ComposerBase;
  /** Set for weapon and feature attacks: enables the damage step. */
  attack?: WeaponAttack & { saveNote?: string };
  physical: boolean;
  /** `label`: what to say about the change (3D dice say so). */
  onPhysicalChange: (physical: boolean, label?: string) => void;
  onRolled: (r: RollRecord) => void;
  /** The player's call on an attack roll: Hit, Critical damage or Miss (for effects only). */
  onResolved?: (outcome: "hit" | "crit" | "miss", options: string[]) => void;
  /** Skip the d20: save spells, Magic Missile, healing. */
  damageOnly?: boolean;
  /** The roll heals rather than damages: the result offers "Heal myself". */
  healing?: boolean;
  onHealSelf?: (amount: number) => void;
  /** Who the healing can go to (you, companions, summoned creatures): replaces "Heal myself" with a choice. */
  healTargets?: { targets: HealTarget[]; max: number; selfBack?: { label: string; value: number }; onHeal: (ids: string[], amount: number, perTarget?: Record<string, number>) => void };
  /** A DC the d20 roll must meet (concentration checks). */
  dc?: number;
  /** What the roll is against the DC ("Constitution saving throw"). */
  dcLabel?: string;
  /** Made as a reaction (Riposte and Brace start ticked). */
  reaction?: boolean;
  /** Options that spend something (a superiority die) or are used up (a smite), once the roll that used them is made. */
  onSpend?: (used: { label: string; spends?: { resource: string; amount: number }; endsEffect?: string }[]) => void;
  /** Called with whether the d20 roll met the DC. */
  onCheck?: (passed: boolean) => void;
  /** Extra reminders for this roll (Eldritch Blast beams). */
  notes?: string[];
  /** Shown above the roll (a skill the table gave beyond the rules: its tag and reason). */
  header?: ReactNode;
  /**
   * Ways to change the damage type (Chromatic Orb's choice, Transmuted Spell,
   * Awakened Spellbook). `onUse` runs when damage is rolled with a type from it
   * (Transmuted Spell spends its sorcery point).
   */
  typeChoices?: { label: string; options: string[]; note?: string; onUse?: () => void }[];
  /** Foretelling rolls that can replace the d20 (Portent). */
  portent?: { values: number[]; onUse: (index: number) => void };
  /**
   * Per optional modifier: a warning shown when it's turned on (Steady Aim
   * with no bonus action left, Sneak Attack already used this turn), and
   * whether it starts turned on (Steady Aim already used this turn).
   */
  optionInfo?: Record<string, OptionInfo>;
  /** Called once per attack actually made (at its first roll), to mark the turn. */
  onCommit?: (n: number) => void;
  /** Several separate attacks in a row (Eldritch Blast beams, Extra Attack). */
  /** `newTarget`: each one at another creature (Twinned Spell): the target is picked again. */
  repeat?: { count: number; what: string; newTarget?: boolean };
  /** One damage roll dealt by each of several darts (Magic Missile): the total is the roll times the darts. */
  darts?: { count: number; what: string };
  /** The damage options used, when damage is rolled (marks once-per-turn ones like Sneak Attack). */
  onDamageOptions?: (labels: string[]) => void;
  /** The optional modifiers that were on when the d20 was rolled (Steady Aim spends its bonus action). */
  onOptionsUsed?: (labels: string[]) => void;
  /**
   * Things added to an attack roll after seeing it (Focused Aim, Precision
   * Attack): `run` spends what they cost and gives the number added.
   */
  afterRoll?: AfterRollOption[];
  /** One of your own saving throws: after-roll options for saves (Favored by the Gods) are offered, and a failure against a DC waits for them. */
  saveRoll?: boolean;
  /** An ability check of yours: its after-roll options (Magical Guidance) are offered on the result. */
  checkRoll?: boolean;
  /** Closes the roll (after a miss with no more attacks). */
  onDone?: () => void;
  /** A sentient weapon's own dice (Blackrazor): the theme key, and its name for the dice that are its own. */
  weaponDice?: { key: string; name: string };
  /** Temporary hit points a weapon's 20 gives you (Sword of Life Stealing: 10), when its damage is rolled. */
  onTempHp?: (amount: number, label: string) => void;
  /** Shown right after the d20 is rolled, with the options that were ticked (ammunition: count one shot?). */
  afterD20?: (enabled: string[]) => ReactNode;
  /** The feature, spell or item rolling these dice ("feature:second-wind"), for its own dice theme. */
  diceSource?: string;
  /**
   * Who an attack can be against among the characters the app knows (your party): the roll is read
   * against their AC, and the damage can be sent to their sheet. `range`: what to confirm (reach, range).
   */
  vsTargets?: {
    /**
     * `cover`: the cover already on their own sheet (in `ac`), 2 or 5. `options`: roll options ticked on or off
     * when they're picked (Shocking Grasp's metal armor), with `note` saying why.
     */
    /** Picked from the start: the one it's sent after. */
    first?: string;
    targets: { id: string; name: string; ac: number; sub?: string; cover?: number; options?: Record<string, boolean>; note?: string; /** C4: a DM's monster: its AC is the DM's (shown as ?), and the DM says hit or miss. */ foe?: boolean; /** What attacks against it have by what's on it. */ against?: Against; /** What gives it, by name, where that's known. */ why?: (near: boolean) => Record<"advantage" | "disadvantage", string[]> }[];
    range?: string;
    /** E6: whose attack it is on the tabletop's map (their character), and how far it goes: each one's distance is shown. */
    from?: string;
    reach?: Reach;
    onDamage: (id: string, parts: { amount: number; type?: string }[], crit: boolean, flair?: "sneak" | "smite") => void;
    /** The target is locked: an exchange opens before the roll when they have something for it (Warding Flare, Portent, Counterspell). */
    lock?: (id: string) => Promise<string | undefined>;
    /** The d20 as it stands (rolled, or changed by the attacker): the exchange it goes on in, if any. */
    rolled?: (id: string, askId: string | undefined, roll: { total: number; natural: number; d20s: number[]; crit: boolean; critAt: number }, cover?: number) => Promise<string | undefined>;
    /** How the exchange stands and what to show for it; `record`: the roll as it is now (the attacker's answer). */
    view?: (askId: string, record?: RollRecord) => ExchangeView | undefined;
  };
  /** Magic Missile on party members: how many darts each takes; Shield on theirs stops them. */
  askMissile?: { targets: { id: string; name: string }[]; onFire: (darts: Record<string, number>, each: number, total: number) => void };
  /** A save-based spell's damage on party members: they're asked to save, and what lands follows their roll. */
  /**
   * You, your companions and your summoned creatures in the area (Glyph of Warding's runes, a Fireball): each one's
   * save is yours to roll; tap how it went and the damage (half on a success, when `half`) goes on their sheet.
   */
  localDamage?: { targets: { id: string; name: string; /** Who it is on the map. */ at?: string }[]; label: string; half: boolean; onApply: (id: string, parts: { amount: number; type?: string }[], saved: boolean) => void };
  askSave?: { targets: { id: string; name: string }[]; /** Picked already, on the spell's page. */ picked?: string[]; label: string; /** How many it can take (Toll the Dead: 1). */ max?: number; /** E6: whose it is on the map, and how far it goes (none for an area: only the distances). */ from?: string; reach?: Reach; /** The spell, for who stands in its area on the map. */ spell?: string; /** Careful Spell: so many succeed by themselves. Heightened Spell: one has disadvantage. */ careful?: number; heightened?: boolean; onAsk: (ids: string[], parts: { amount: number; type?: string }[], meta?: { careful: string[]; heightened?: string }) => void };
}

/**
 * What the app knows about one optional modifier: a warning, whether it starts
 * on, and for smites the spell slots to spend, with the dice each one gives.
 */
/** A party exchange as the attack roll shows it. */
export interface ExchangeView {
  node?: ReactNode;
  /** The roll can be made (nothing more to wait for before it). */
  canRoll: boolean;
  imposed: { disadvantage?: string; portent?: number };
  /** Nothing happens: skipped by the DM, or the spell countered. */
  stop?: string;
  /** The exchange is over: hit or miss, halved, and what happened. */
  final?: { hit: boolean; halve: boolean; note: string };
}
export interface OptionInfo {
  /** Said instead of the option's own line (Favored Foe: whether ticking it spends a use now). */
  sub?: string;
  warning?: string;
  preselect?: boolean;
  slots?: {
    choices: { key: string; label: string }[];
    /** A yes/no extra, e.g. "Undead or fiend (+1d8)". */
    extra?: string;
    dice: (key: string, extra: boolean) => string;
    /** Called when the damage is rolled with this option on: spends the slot. */
    onSpend: (key: string) => void;
  };
}

/** L2: the roll window's state kept for a resumed attack. */
interface ResumeState {
  stage: Stage;
  vs: string | null;
  vsAsk: { rec: string; id?: string } | null;
  damageChoices: ComposerChoices;
}

type Stage =
  | { step: "setup" }
  | { step: "d20-result"; record: RollRecord; used?: string[] }
  | { step: "missed"; record: RollRecord }
  | { step: "damage-setup"; crit: boolean; twenty?: boolean; attackRecord?: RollRecord; attackMode?: string; usedGroups?: string[]; carried?: string[] }
  | { step: "damage-result"; record: RollRecord; crit: boolean; twenty?: boolean; attackRecord?: RollRecord };

/** The lines of a composed roll before rolling: what goes in and from where. */
function FormulaLines({ c }: { c: Composed }) {
  return (
    <ul className="lines">
      {c.terms.map((t, i) => (
        <li key={i}>
          <span>{c.sources[i]}</span>
          <b>
            {t.kind === "flat"
              ? `${signed(t.sign * t.value)}${t.label && t.label !== c.terms[0]?.label ? ` ${t.label}` : ""}`
              : `${t.sign < 0 ? "-" : i === 0 ? "" : "+"}${t.count}d${t.sides}${t.keep ? (t.keep.which === "highest" ? " keep high" : " keep low") : ""}${
                  t.label && t.label !== c.sources[i] ? ` ${t.label}` : ""
                }`}
          </b>
        </li>
      ))}
    </ul>
  );
}

function Options({
  base,
  choices,
  setChoices,
  withManual,
  usedGroups = [],
  carried = [],
  info,
}: {
  base: ComposerBase;
  /** What the app says about an option now, instead of its own line. */
  info?: Record<string, OptionInfo> | undefined;
  choices: ComposerChoices;
  setChoices: (c: ComposerChoices) => void;
  withManual: boolean;
  /** Groups already used on this attack's roll (a maneuver): warn, one per attack. */
  usedGroups?: string[];
  /** Options ticked on the attack roll that carry on to this one. */
  carried?: string[];
}) {
  // Long explanations opened with More.
  const [openReasons, setOpenReasons] = useState<string[]>([]);
  // One option of a group per roll (one maneuver per attack): ticking one unticks the others.
  const toggle = (label: string) => {
    const group = base.suggestions.find((x) => x.label === label)?.group;
    const others = group ? base.suggestions.filter((x) => x.group === group && x.label !== label).map((x) => x.label) : [];
    setChoices({
      ...choices,
      enabled: choices.enabled.includes(label) ? choices.enabled.filter((l) => l !== label) : [...choices.enabled.filter((l) => !others.includes(l)), label],
    });
  };

  // Options a feature takes away (Sharpshooter: long range), struck through, never tickable.
  const cancelled = (base as { cancelled?: { label: string; effect: string; reason?: string; by: string }[] }).cancelled ?? [];
  return (
    <>
      {(base.suggestions.length > 0 || cancelled.length > 0) && (
        <>
          <p className="sub-head">Can apply, your call</p>
          <div className="group">
            {cancelled.map((s) => (
              <div className="row cancelled-option" key={`x-${s.label}`} aria-label={`${s.label}: no ${s.effect}, thanks to ${s.by}`}>
                <span className="cancelled-mark" aria-hidden="true">✦</span>
                <div className="row-main">
                  <div className="row-title">
                    <s>{s.label}</s> <span className="cancelled-by">{s.by}</span>
                  </div>
                  {s.reason && <div className="row-sub">{s.reason}: no {s.effect}</div>}
                </div>
                <b>
                  <s>{s.effect}</s>
                </b>
              </div>
            ))}
            {base.suggestions.map((sg) => (info?.[sg.label]?.sub ? { ...sg, reason: info[sg.label]!.sub! } : sg)).map((s) => (
              <label className={`row check opt-row${choices.enabled.includes(s.label) ? " on" : ""}`} key={s.label}>
                <input type="checkbox" checked={choices.enabled.includes(s.label)} onChange={() => toggle(s.label)} />
                <div className="row-main">
                  {/* The name with what it does beside it; a long explanation folds to two lines (tap More). */}
                  <div className="opt-head">
                    <span className="row-title">{s.label}</span>
                    <span className="opt-effect">{s.effect}</span>
                  </div>
                  {s.reason &&
                    (s.reason.length > 90 ? (
                      <div className={`row-sub opt-reason${openReasons.includes(s.label) ? " open" : ""}`}>
                        <span>{s.reason}</span>
                        <button
                          type="button"
                          className="link opt-more"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setOpenReasons((o) => (o.includes(s.label) ? o.filter((x) => x !== s.label) : [...o, s.label]));
                          }}
                        >
                          {openReasons.includes(s.label) ? "Less" : "More"}
                        </button>
                      </div>
                    ) : (
                      <div className="row-sub">{s.reason}</div>
                    ))}
                  {s.apply.sumD20 && choices.enabled.includes(s.label) && composeD20(base, choices).d20Mode === "normal" && <div className="row-sub warn">No advantage or disadvantage on this roll: Adama does nothing and isn't spent.</div>}
                  {s.spends && resourceNow(s.spends.resource) && (
                    <div className="row-sub">
                      {resourceNow(s.spends.resource)!.name}
                      {resourceNow(s.spends.resource)!.die ? ` (${resourceNow(s.spends.resource)!.die})` : ""}: {resourceNow(s.spends.resource)!.remaining} of {resourceNow(s.spends.resource)!.max} left
                    </div>
                  )}
                  {/* The maneuver used on the roll carrying on to its damage (Feinting Attack) is the same one, not a second. */}
                  {s.group && usedGroups.includes(s.group) && !carried.includes(s.label) && <div className="row-sub danger-text">Already used one on this attack's roll: one {s.group} per attack.</div>}
                </div>
              </label>
            ))}
          </div>
        </>
      )}
      <div className="adjust">
        {withManual && (
          <div className="segmented mode" role="radiogroup" aria-label="Advantage">
            {(["disadvantage", "normal", "advantage"] as const).map((m) => {
              const auto = sourcesMode(base, choices);
              const current = choices.force ?? auto;
              return (
                <button
                  key={m}
                  role="radio"
                  data-mode={m}
                  aria-checked={current === m}
                  onClick={() => {
                    const next: ComposerChoices = { ...choices, manual: "none" };
                    if (m === auto) delete next.force;
                    else next.force = m;
                    setChoices(next);
                  }}
                >
                  {m === "normal" ? "Normal" : m === "advantage" ? "Adv" : "Disadv"}
                </button>
              );
            })}
          </div>
        )}
        <div className="stepper" aria-label="Extra bonus">
          <button aria-label="Lower the extra bonus" onClick={() => setChoices({ ...choices, extra: choices.extra - 1 })}>
            −
          </button>
          <span>{choices.extra === 0 ? "±0" : signed(choices.extra)}</span>
          <button aria-label="Raise the extra bonus" onClick={() => setChoices({ ...choices, extra: choices.extra + 1 })}>
            +
          </button>
        </div>
      </div>
      <HandDice dice={choices.extraDice ?? []} onChange={(d) => setChoices({ ...choices, extraDice: d })} />
    </>
  );
}

const HAND_SIDES = [4, 6, 8, 10, 12] as const;

/** Dice added by hand, as a bonus or a penalty: "+1d4" from a ruling, "−1d6" from a curse the app doesn't know. */
function HandDice({ dice, onChange }: { dice: string[]; onChange: (dice: string[]) => void }) {
  // "+1d4", "+1d4", "-1d6" → "+2d4", "−1d6", each with its own remove.
  const groups = [...new Set(dice)].map((d) => ({ d, n: dice.filter((x) => x === d).length }));
  return (
    <div className="hand-dice" aria-label="Dice added by hand">
      {(["+", "-"] as const).map((sign) => (
        <div className="hand-dice-row" key={sign}>
          <span className="hand-dice-sign">{sign === "+" ? "Bonus" : "Penalty"}</span>
          {HAND_SIDES.map((s) => (
            <button key={s} className="chip" aria-label={`${sign === "+" ? "Add" : "Take away"} a d${s}`} onClick={() => onChange([...dice, `${sign}1d${s}`])}>
              {sign === "+" ? "+" : "−"}d{s}
            </button>
          ))}
        </div>
      ))}
      {groups.length > 0 && (
        <div className="hand-dice-row">
          {groups.map(({ d, n }) => (
            <button key={d} className="chip on" aria-label={`Remove ${d.replace("1d", `${n}d`)}`} onClick={() => onChange(dice.filter((x) => x !== d))}>
              {d.startsWith("-") ? "−" : "+"}
              {n}d{d.replace(/^[+-]1d/, "")} ✕
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Tap the face you rolled. Two taps when rolling with advantage or disadvantage.
 * With Halfling Lucky (`reroll`), a die at or below it is rolled again: the new
 * roll is tapped right after it, in the order the dice code reads them.
 */
function D20Entry({ count, reroll = 0, onDone }: { count: number; reroll?: number; onDone: (values: number[]) => void }) {
  const [values, setValues] = useState<number[]>([]);
  const [dice, setDice] = useState(0);
  const [again, setAgain] = useState(false);
  const pick = (v: number) => {
    const next = [...values, v];
    const left = again ? dice : dice + 1;
    if (!again && reroll > 0 && v <= reroll) {
      setValues(next);
      setDice(left);
      setAgain(true);
      return;
    }
    setAgain(false);
    if (left >= count) onDone(next);
    else {
      setValues(next);
      setDice(left);
    }
  };
  const last = values[values.length - 1];
  return (
    <>
      <p className="note">
        {again
          ? `Lucky: you rolled ${last}. Roll that d20 again and tap the new roll.`
          : count === 1
            ? "Tap what your d20 shows."
            : dice === 0
              ? "Tap the first d20."
              : `First d20: ${last}. Tap the second.`}
      </p>
      <div className="keys d20">
        {Array.from({ length: 20 }, (_, i) => (
          <button key={i} className="key" onClick={() => pick(i + 1)}>
            {i + 1}
          </button>
        ))}
      </div>
    </>
  );
}

/** Type the total showing on all the damage dice. */
function TotalEntry({ prompt, onDone, allowNegative }: { prompt: string; onDone: (n: number) => void; allowNegative?: boolean }) {
  const [v, setV] = useState("");
  const [minus, setMinus] = useState(false);
  const press = (d: string) => setV((x) => (x.length >= 3 ? x : (x + d).replace(/^0+/, "")));
  return (
    <>
      <p className="note">{prompt}</p>
      <div className={`pad-display${v ? "" : " empty"}`}>
        {minus ? "−" : ""}
        {v || "0"}
      </div>
      {allowNegative && (
        <button className="big wide" style={{ marginBottom: 8 }} onClick={() => setMinus(!minus)} aria-pressed={minus}>
          {minus ? "Below zero: tap for a positive total" : "The total is below zero"}
        </button>
      )}
      <div className="keys">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} className="key" onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <button className="key" onClick={() => setV((x) => x.slice(0, -1))} aria-label="Delete last digit">
          ⌫
        </button>
        <button className="key" onClick={() => press("0")}>
          0
        </button>
        <button className="key ok" disabled={!v} onClick={() => onDone(minus ? -Number(v) : Number(v))}>
          OK
        </button>
      </div>
    </>
  );
}

const ABILITY_WORD: Record<string, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

export function ResultView({ r }: { r: RollRecord }) {
  // V1: a change between two characters: no dice, just what it did.
  if (r.kind === "event")
    return (
      <>
        <p className="note small-note">No roll: a change between characters.</p>
        <ul className="lines">
          {r.lines.map((l, i) => (
            <li key={i}>
              <span>
                {l.source}
                {l.detail && <span className="why">{l.detail}</span>}
              </span>
              {l.total !== 0 && <b>{l.source === "Hit points" ? signed(l.total) : l.total}</b>}
            </li>
          ))}
        </ul>
      </>
    );
  return (
    <>
      <div className={`result${r.crit ? " crit" : ""}${r.fumble ? " fumble" : ""}`}>
        <b>{r.total}</b>
        {r.crit && <span>Critical</span>}
        {r.fumble && <span>Natural 1</span>}
        {r.byType && Object.keys(r.byType).some((t) => t !== "damage") && (
          <small>
            {Object.entries(r.byType)
              .map(([type, n]) => `${n} ${type}`)
              .join(", ")}
          </small>
        )}
        {r.darts && (
          <small>
            {r.darts.count} {r.darts.what} × {r.darts.each} each: one roll for all of them
          </small>
        )}
        {r.physical && <small>From your dice</small>}
        {r.thrown && <small>From the 3D dice</small>}
      </div>
      {(r.saves ?? []).map((sv) => (
        <p className="note save-rider" key={sv.label}>
          {sv.total < 0
            ? `DC ${sv.dc} ${ABILITY_WORD[sv.ability] ?? sv.ability} save for the ${sv.type ?? "extra"} damage: on a success it takes ${sv.half ? "half of it" : "none of it"}.`
            : `DC ${sv.dc} ${ABILITY_WORD[sv.ability] ?? sv.ability} save for the ${`${sv.total} ${sv.type ?? ""}`.trim()}: on a success it takes ${
                sv.half ? `${Math.floor(sv.total / 2)} instead (${r.total - sv.total + Math.floor(sv.total / 2)} in all)` : `none of it (${r.total - sv.total} in all)`
              }.`}
        </p>
      ))}
      <ul className="lines">
        {r.lines.map((l, i) => (
          <li key={i}>
            <span>
              {l.source}
              {l.detail && <span className="why">{l.detail}</span>}
            </span>
            <b>{signed(l.total)}</b>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * What else a natural 20 does with this weapon: its notes (Sword of Life Stealing's temporary HP), and a second d20
 * to roll (Sword of Sharpness: on a 20, a limb). With your own dice you say what it showed.
 */
export function CritRiders({ riders, physical, tempGiven = false }: { riders: { label: string; text: string; d20?: boolean; tempHp?: number; anyCrit?: boolean }[]; physical: boolean; tempGiven?: boolean }) {
  const [shown, setShown] = useState<Record<number, number>>({});
  // The second 20 (a limb comes off): its own look.
  const show = (i: number, face: number) => {
    setShown((m) => ({ ...m, [i]: face }));
    if (face === 20) playFx({ kind: "twenty", motif: "sever", label: `${riders[i]!.label} · 20 again!` });
  };
  return (
    <div className="crit-riders">
      {riders.map((r, i) =>
        r.tempHp ? (
          <p key={i} className="note">
            <b>{r.label}:</b> {tempGiven ? `you gain ${r.tempHp} temporary hit points (they don't add to ones you have: the higher stays).` : `you gain ${r.tempHp} temporary hit points.`}
          </p>
        ) : !r.d20 ? (
          <p key={i} className="note">
            <b>
              {r.label}, {r.anyCrit ? "on a critical hit" : "on a 20"}:
            </b>{" "}
            {r.text}
          </p>
        ) : (
          <div key={i} className="crit-d20">
            <p className="note">
              <b>{r.label}:</b> roll another d20. On a 20, {r.text.charAt(0).toLowerCase() + r.text.slice(1)}
            </p>
            {shown[i] === undefined ? (
              physical ? (
                <div className="big-actions">
                  <button className="big primary" onClick={() => show(i, 20)}>
                    My d20 shows 20
                  </button>
                  <button className="big" onClick={() => show(i, 0)}>
                    Not a 20
                  </button>
                </div>
              ) : (
                <button className="big primary wide" onClick={() => show(i, secureRng(20))}>
                  Roll the d20
                  <span className="sub">{r.label}</span>
                </button>
              )
            ) : shown[i] === 20 ? (
              <p className="over-banner" role="alert">
                <strong>{physical ? "A 20!" : "The d20 shows 20!"}</strong> {r.text}
              </p>
            ) : (
              <p className="note" role="status">
                {physical ? "Not a 20" : `The d20 shows ${shown[i]}`}: nothing more this time.
              </p>
            )}
          </div>
        ),
      )}
    </div>
  );
}

/** Something added to a d20 roll after seeing it: on attacks (Focused Aim, Precision Attack), saves, or both (Favored by the Gods). */
export interface AfterRollOption {
  label: string;
  sub?: string;
  warn?: boolean;
  group?: string;
  /** "any": attacks and saves (Favored by the Gods); "check": ability checks only (Magical Guidance). */
  on?: "attack" | "save" | "check" | "any";
  /**
   * What it adds to the total (a reroll: the new d20 less the old one); `r` is the roll it's applied to.
   * `natural`: the d20 that counts now (a 20 is a critical hit on an attack). `pick`: the player chooses which d20
   * counts (Lucky): each face, and the d20 that counted until now.
   */
  run: (r?: RollRecord) => AfterRollResult | undefined | Promise<AfterRollResult | undefined>;
}
export interface AfterRollResult {
  value: number;
  detail: string;
  natural?: number;
  pick?: { question: string; faces: { label: string; value: number }[]; kept: number; detail: (chosen: number) => string };
}

export function Composer({ title, base: baseIn, attack, physical, onPhysicalChange, onRolled, onResolved, damageOnly, healing, onHealSelf, healTargets, dc, dcLabel, reaction, onSpend, onCheck, notes, header, typeChoices, portent, onOptionsUsed, optionInfo, onCommit, repeat, darts, onDamageOptions, afterRoll, onDone, diceSource, afterD20, onTempHp, weaponDice, saveRoll, checkRoll, vsTargets, askSave, askMissile, localDamage }: Props) {
  // L2: an attack that hit, its damage not rolled, closed and opened again from its bubble: it starts where it was.
  const resumeSlot = useContext(AttackResumeContext);
  const resumeIn = attack && !damageOnly && resumeSlot?.resume?.attackId === attack.attackId ? (resumeSlot.resume.state as ResumeState) : undefined;
  /** The party member the attack is against (none: someone the app doesn't track), and whether reach and sight were confirmed. */
  const [vs, setVs] = useState<string | null>(resumeIn?.vs ?? vsTargets?.first ?? null);
  const [vsOk, setVsOk] = useState({ reach: false, see: false });
  const [vsSent, setVsSent] = useState<string | null>(null);
  const vsTargetRaw = vsTargets?.targets.find((t) => t.id === vs);
  /** Cover the attacker sees on the target (none, half +2, three-quarters +5, total): only the best counts with theirs. */
  const [cover, setCover] = useState<0 | 2 | 5 | "total">(0);
  const coverAdd = vsTargetRaw ? Math.max(0, (cover === "total" ? 0 : cover) - (vsTargetRaw.cover ?? 0)) : 0;
  const vsTarget = vsTargetRaw ? { ...vsTargetRaw, ac: vsTargetRaw.ac + coverAdd } : undefined;
  /** The target locked before the roll, and the exchange opened for it (when they had something for before the roll). */
  const [lock, setLock] = useState<{ target: string; askId?: string; pending: boolean } | null>(null);
  /** The exchange this attack roll goes on in (by the roll's id). */
  const [vsAsk, setVsAsk] = useState<{ rec: string; id?: string } | null>(resumeIn?.vsAsk ?? null);
  /** Who stands in its area, when it's on the map: picked already, as they come and go, till someone picks otherwise. */
  const caught = useCaught(askSave?.spell ? askSave.from : undefined, askSave?.spell ?? "");
  // It leaves the map as it goes off: who was in it then stays.
  const lastThere = useRef<string[]>();
  if (caught?.inside) lastThere.current = caught.inside;
  const there = lastThere.current;
  const [askOwn, setAskOwn] = useState<string[]>();
  const askPick = askOwn ?? (there && askSave ? askSave.targets.filter((t) => there.includes(t.id)).map((t) => t.id) : (askSave?.picked ?? []));
  const setAskPick = (f: (p: string[]) => string[]) => setAskOwn(f(askPick));
  /** You and your own creatures: with its area on the map, those in it. */
  const localIn = (localDamage?.targets ?? []).filter((t) => !there || !t.at || there.includes(t.at));
  // Careful Spell: of those in it, one's own side first, till picked otherwise.
  const [safeOwn, setSafeOwn] = useState<string[]>();
  const [hard, setHard] = useState<string>();
  const maySafe = askSave?.careful === undefined ? [] : [...localIn, ...askSave.targets.filter((t) => askPick.includes(t.id))];
  const safe = (safeOwn ?? maySafe.filter((t) => !t.id.startsWith("m:")).map((t) => t.id)).filter((id) => maySafe.some((t) => t.id === id)).slice(0, askSave?.careful ?? 0);
  const [askSent, setAskSent] = useState<string | null>(null);
  /** How far everyone is, by the tabletop's map (nothing with no map). */
  const near = useNear(vsTargets?.from ?? askSave?.from);
  const away = vs !== null ? near[vs] : undefined;
  const tooFar = away ? farther(away.feet, vsTargets?.reach) : undefined;
  // What's on the target changes the roll (restrained: advantage), by how near the attack is made.
  const vsModes = (vsTargetRaw?.against && !healing ? vsTargetRaw.against[(away ? away.feet <= 5 : attack?.mode === "melee") ? "near" : "far"] : undefined) ?? [];
  const vsNear = away ? away.feet <= 5 : attack?.mode === "melee";
  /** What gives it, by name where it may be known; a player is told only that it's by how far they are. */
  const vsWhyOf = (mode: "advantage" | "disadvantage") => {
    if (!vsTargetRaw) return "";
    const why = vsTargetRaw.why?.(vsNear)[mode] ?? [];
    const byFar = !vsTargetRaw.against?.[vsNear ? "far" : "near"]?.includes(mode);
    return `${vsTargetRaw.name}: ${why.length ? why.join(", ") : `what's on it${byFar ? `, from ${vsNear ? "within" : "more than"} 5 feet` : ""}`}`;
  };
  const vsWhy = vsModes.length ? `${vsWhyOf("advantage")}|${vsWhyOf("disadvantage")}` : "";
  const inTheWay = beside(near, (vsTargets?.targets ?? []).filter((t) => t.foe), vsTargets?.reach);
  // Local targets already given this roll's damage: their id, with the roll's id and how the save went.
  const [localSent, setLocalSent] = useState<Record<string, { rec: string; saved: boolean }>>({});
  const [dartsTo, setDartsTo] = useState<Record<string, number>>({});
  /** A failed save against a DC, waiting: something could still change it (Favored by the Gods), or the player accepts it. */
  const [checkHeld, setCheckHeld] = useState(false);
  // Closed while a failed save is held (nothing used to change it): the failure stands (a concentration check ends it).
  const heldRef = useRef({ held: false, onCheck });
  heldRef.current = { held: checkHeld && dc !== undefined, onCheck };
  useEffect(
    () => () => {
      if (heldRef.current.held) heldRef.current.onCheck?.(false);
    },
    [],
  );
  const saveAfter = saveRoll && !attack ? (afterRoll ?? []).filter((o) => o.on === "save" || o.on === "any") : checkRoll && !attack ? (afterRoll ?? []).filter((o) => o.on === "check") : [];
  /** Adds an after-roll option to the shown d20 result (once per roll each); a held failed check is decided again. */
  const applyAfter = async (o: AfterRollOption, r: RollRecord, used: string[], done: boolean) => {
    if (done) return;
    const res = await o.run(r);
    if (!res) return;
    if (res.pick) return setD20Pick({ o, r, used, pick: res.pick });
    finishAfter(o, r, used, res);
  };
  /** Lucky: which d20 counts, the player's pick among all of them. */
  const [d20Pick, setD20Pick] = useState<{ o: AfterRollOption; r: RollRecord; used: string[]; pick: NonNullable<AfterRollResult["pick"]> } | null>(null);
  const finishAfter = (o: AfterRollOption, r: RollRecord, used: string[], res: AfterRollResult) => {
    const total = r.total + res.value;
    const nat = res.natural;
    const changed: Partial<RollRecord> =
      nat !== undefined ? { natural: nat, ...(r.attack ? { crit: nat >= (r.critAt ?? 20), fumble: nat === 1 } : {}) } : {};
    const next = { ...r, ...changed, total, lines: [...r.lines, { source: o.label, detail: res.detail, total: res.value }] };
    setStage({ step: "d20-result", record: next, used: [...used, o.group ?? o.label] });
    window.dispatchEvent(new CustomEvent("dnd-roll-update", { detail: next }));
    if (checkHeld && dc !== undefined) {
      setCheckHeld(false);
      onCheck?.(total >= dc);
    }
  };
  const [typePick, setTypePick] = useState<{ via: number; type: string } | null>(null);
  // A smite used on an earlier hit (Extra Attack's first attack, or this one rolled again) is gone: it can't be ticked again.
  const [usedUp, setUsedUp] = useState<UsedUp[]>([]);
  // Disadvantage the target put on this attack before the roll (Warding Flare).
  const [imposedDis, setImposedDis] = useState<string | undefined>();
  const base = useMemo(() => {
    const b = withoutUsedUp(baseIn, usedUp);
    const own = vsModes.length ? { ...b, advantage: [...b.advantage, ...(vsModes.includes("advantage") ? [vsWhyOf("advantage")] : [])], disadvantage: [...b.disadvantage, ...(vsModes.includes("disadvantage") ? [vsWhyOf("disadvantage")] : [])] } : b;
    return imposedDis ? { ...own, disadvantage: [...own.disadvantage, imposedDis] } : own;
  }, [baseIn, usedUp, imposedDis, vsModes.join(), vsWhy]);
  // Ticked from the start: what the app was told to (Hex on its target), options that wait for the next hit (a smite), and Riposte or Brace on a reaction attack.
  const presetOn = (sg: { label: string; preset?: string }) => optionInfo?.[sg.label]?.preselect || sg.preset === "always" || (sg.preset === "reaction" && reaction);
  const preselected = base.suggestions.filter(presetOn).map((sg) => sg.label);
  const [choices, setChoices] = useState<ComposerChoices>({ enabled: preselected, manual: "none", extra: 0 });
  // Which of several attacks this is, and whether it has been made (marked on the turn) yet.
  const [nth, setNth] = useState(1);
  const [committed, setCommitted] = useState(false);
  const commit = () => {
    if (committed) return;
    setCommitted(true);
    onCommit?.(nth);
  };
  const warningsFor = (enabled: string[]) =>
    enabled.flatMap((l) => (optionInfo?.[l]?.warning ? [{ label: l, warning: optionInfo[l]!.warning! }] : []));
  const saveTag = (t: { id: string; name: string }) => (
    <button key={t.id} className="tag" aria-pressed={askPick.includes(t.id)} disabled={!askPick.includes(t.id) && askSave?.max !== undefined && askSave.max > 1 && askPick.length >= askSave.max} onClick={() => setAskPick((p) => togglePick(p, t.id, askSave?.max))}>
      {t.name}
      <Distance of={near[t.id]} reach={askSave?.reach} />
    </button>
  );
  // A monster nobody sees there isn't to be picked at all.
  const savesSeen = (askSave?.targets ?? []).filter((t) => !caught || !t.id.startsWith("m:") || caught.seen.includes(t.id));
  const savesIn = there ? savesSeen.filter((t) => there.includes(t.id)) : savesSeen;
  const savesOut = there ? savesSeen.filter((t) => !there.includes(t.id)) : [];
  /** Who a save is asked of: picked before the damage is rolled, or after it. */
  const savePicks = askSave && askSave.targets.length > 0 && (
    <>
      {there && <p className="note">{askPick.length || localIn.length ? "On the map: those who stand in it are picked." : "On the map, nobody you see stands in it."}</p>}
      {caught && !there && askSave.spell && <p className="note">Place it on the map, and those who stand in it are picked by themselves.</p>}
      <div className="choice-grid">{savesIn.map(saveTag)}</div>
      {there && savesOut.length > 0 && (
        <details open={savesOut.some((t) => askPick.includes(t.id))}>
          <summary className="link">Others, not in it ({savesOut.length})</summary>
          <div className="choice-grid">{savesOut.map(saveTag)}</div>
        </details>
      )}
      {askSave.careful !== undefined && maySafe.length > 0 && (
        <div className="careful">
          <p className="sub-head small">
            Careful Spell: up to {askSave.careful} succeed by themselves ({safe.length} picked)
          </p>
          <div className="choice-grid">
            {maySafe.map((t) => (
              <button key={t.id} className="tag" aria-pressed={safe.includes(t.id)} disabled={!safe.includes(t.id) && safe.length >= askSave.careful!} onClick={() => setSafeOwn(safe.includes(t.id) ? safe.filter((x) => x !== t.id) : [...safe, t.id])}>
                {t.name}
              </button>
            ))}
          </div>
          <p className="note">They save without a roll: where a save halves the damage, they still take half.</p>
        </div>
      )}
      {askSave.heightened && askPick.length > 0 && (
        <div className="careful">
          <p className="sub-head small">Heightened Spell: who has disadvantage?</p>
          <div className="choice-grid">
            {askSave.targets.filter((t) => askPick.includes(t.id)).map((t) => (
              <button key={t.id} className="tag" aria-pressed={hard === t.id} onClick={() => setHard(hard === t.id ? undefined : t.id)}>
                {t.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {askSave.targets.filter((t) => askPick.includes(t.id) && near[t.id] && farther(near[t.id]!.feet, askSave.reach)).map((t) => (
        <p className="warn" role="alert" key={t.id}>
          {t.name} is {near[t.id]!.feet} ft away on the map: {farther(near[t.id]!.feet, askSave.reach)}. You can still pick them.
        </p>
      ))}
    </>
  );
  const nextButton =
    repeat && nth < repeat.count ? (
      <button
        className="big primary wide"
        style={{ marginTop: 12 }}
        onClick={() => {
          setNth(nth + 1);
          setCommitted(false);
          if (repeat.newTarget) {
            setVs(null);
            setVsOk({ reach: false, see: false });
            setVsSent(null);
            setLock(null);
            setCover(0);
            setRerolledOne(false);
          }
          setEntering(false);
          setStage(damageOnly ? { step: "damage-setup", crit: false } : { step: "setup" });
        }}
      >
        Next {repeat.what.replace(/s$/, "")} ({nth + 1} of {repeat.count})
      </button>
    ) : null;
  // Straight to the damage (a spell's healing, a potion): the options that start ticked are ticked (Beacon of Hope when you're under it).
  const [damageChoices, setDamageChoices] = useState<ComposerChoices>(() => resumeIn?.damageChoices ?? ({
    enabled: damageOnly && attack ? attack.damage.bonus.suggestions.filter((x) => optionInfo?.[x.label]?.preselect || x.preset === "always").map((x) => x.label) : [],
    manual: "none",
    extra: 0,
  }));
  /** The last damage or healing rolled, for its maximum (Beacon of Hope on a target). */
  const lastDamage = useRef<Composed | undefined>(undefined);
  /** The damage just rolled die by die (not typed in as one total), for Piercer's reroll of one die. */
  const lastDamageRoll = useRef<ComposedRoll | undefined>(undefined);
  const [rerolledOne, setRerolledOne] = useState(false);
  /** The target's hit point maximum, typed in on a critical hit with Wave (half of it as necrotic damage). */
  const [targetMax, setTargetMax] = useState("");
  const [stage, setStage] = useState<Stage>(resumeIn?.stage ?? (damageOnly ? { step: "damage-setup", crit: false } : { step: "setup" }));
  // The attack roll on a party member: it goes on in the exchange (their reactions), when there is one to have.
  const stageRec = stage.step === "d20-result" ? stage.record : undefined;
  const rollInfo = (r: RollRecord) => ({ total: r.total, natural: r.natural ?? 0, d20s: r.d20s ?? (r.natural !== undefined ? [r.natural] : []), crit: r.crit, critAt: r.critAt ?? 20 });
  useEffect(() => {
    if (!stageRec || !attack || !vsTarget || !vsTargets?.rolled || vsAsk?.rec === stageRec.id) return;
    const rec = stageRec.id;
    // A changed roll (Lucky, Precision Attack) while the exchange is on: it's sent with the answer, not as a new one.
    if (vsAsk?.id) return setVsAsk({ rec, id: vsAsk.id });
    setVsAsk({ rec });
    void vsTargets.rolled(vsTarget.id, lock?.target === vsTarget.id ? lock.askId : undefined, rollInfo(stageRec), coverAdd || undefined).then((id) => setVsAsk((v) => (v?.rec === rec ? { rec, ...(id ? { id } : {}) } : v)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageRec?.id]);
  const lockView = lock?.askId && vsTargets?.view && vsTarget && lock.target === vsTarget.id ? vsTargets.view(lock.askId) : undefined;
  // A new roll (Roll again, the next attack): a new exchange; a lock whose exchange is over is made again.
  const relockFor = stage.step === "setup" && vsTarget && lock?.target === vsTarget.id && !!lockView?.final ? vsTarget.id : undefined;
  useEffect(() => {
    if (stage.step !== "setup") return;
    setVsAsk(null);
    if (!relockFor || !vsTargets?.lock) return;
    const id = relockFor;
    setLock({ target: id, pending: true });
    void vsTargets.lock(id).then((askId) => setLock((l) => (l?.target === id ? { target: id, ...(askId ? { askId } : {}), pending: false } : l)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.step, relockFor]);
  const lockDis = lockView?.imposed.disadvantage;
  useEffect(() => setImposedDis(lockDis), [lockDis]);
  const holdRoll = !!vsTarget && !!lock && lock.target === vsTarget.id && (lock.pending || (!!lockView && (!lockView.canRoll || !!lockView.stop)));
  const portentFixed = lockView?.imposed.portent;
  const vsView = vsAsk?.id && vsTargets?.view ? vsTargets.view(vsAsk.id, stageRec ?? (stage.step === "damage-result" || stage.step === "damage-setup" ? stage.attackRecord : undefined)) : undefined;

  // L2: how this attack stands, for its panel: one that hit (the Hit button pressed, or the target's answer) with its
  // damage not rolled is kept when the window closes; anything else isn't.
  const hitKnown = stage.step === "d20-result" && !!vsView?.final?.hit;
  // L4: rolled against a creature that answers (a party member, the DM's monster): kept while the answer is awaited
  // too, so the window can close (the DM answering on this same phone) and come back once it has hit.
  const missKnown = stage.step === "d20-result" && !!vsView?.final && !vsView.final.hit;
  const awaiting = stage.step === "d20-result" && !!vsAsk?.id && !vsView?.final;
  useEffect(() => {
    if (!resumeSlot || !attack || damageOnly) return;
    if (stage.step === "damage-setup" || hitKnown || awaiting) {
      const state: ResumeState = { stage, vs, vsAsk, damageChoices };
      resumeSlot.report({ attackId: attack.attackId, title, crit: stage.step === "damage-setup" ? stage.crit : stage.step === "d20-result" ? !!stage.record.crit : false, ...(stage.step === "damage-setup" || hitKnown ? { hit: true } : {}), ...(awaiting && vsTarget ? { against: vsTarget.name } : {}), state });
    } else resumeSlot.report(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, hitKnown, missKnown, awaiting, damageChoices, vs, vsAsk]);

  const [entering, setEntering] = useState(false);
  /** Your own d20s are in; the roll's other dice (Bless's d4, a die added by hand) wait for their total. */
  const [otherFor, setOtherFor] = useState<{ values: number[]; composed: Composed } | null>(null);

  const d20 = useMemo(() => composeD20(base, choices), [base, choices]);

  // One hand or two: a versatile weapon's choice (its bigger die with two hands); options that need one or the other follow it.
  const [chosenHands, setChosenHands] = useState<Hands>(() => (attack && isVersatile(attack) ? defaultHands(attack.attackId, attack.damage.bonus) : "one"));
  const hands: Hands = attack ? handsOf(attack, chosenHands) : "one";
  const damageBase = useMemo(() => (attack ? forHands(withoutUsedUp(attack.damage.bonus, usedUp), hands) : undefined), [attack, usedUp, hands]);
  const beaconRolled = damageChoices.enabled.includes(BEACON);
  // Smites: the slot picked decides the dice (Divine Smite with a 3rd-level slot: 4d8).
  const [slotPick, setSlotPick] = useState<Record<string, { key: string; extra: boolean }>>({});
  const smites = Object.entries(optionInfo ?? {}).filter(([label, info]) => info.slots && damageChoices.enabled.includes(label));
  const pickFor = (label: string) => slotPick[label] ?? { key: optionInfo?.[label]?.slots?.choices[0]?.key ?? "", extra: false };
  const damage = useMemo(() => {
    if (!attack || stage.step !== "damage-setup") return undefined;
    const bonus = {
      ...damageBase!,
      suggestions: damageBase!.suggestions.map((sg) => {
        const slots = optionInfo?.[sg.label]?.slots;
        if (!slots) return sg;
        const p = pickFor(sg.label);
        return p.key ? { ...sg, apply: { ...sg.apply, dice: [slots.dice(p.key, p.extra)] } } : sg;
      }),
    };
    const twoHanded = isVersatile(attack) && hands === "two";
    const c = composeDamage(weaponDiceFor(attack, chosenHands), typePick?.type ?? attack.damage.type, bonus, damageChoices, attack.attackId.startsWith("spell:") || attack.attackId.startsWith("item:") || attack.damage.type === "healing" ? attack.name : attack.attackId.startsWith("trait:") ? `${attack.name.replace(/^.*?: /, "")}${attack.damage.type ? ` (${attack.damage.type})` : ""}` : attack.attackId.startsWith("feature:") ? `${attack.name}${attack.damage.type ? ` (${attack.damage.type})` : ""}` : twoHanded ? "Weapon, two hands" : "Weapon");
    return damageFor(c, attack, stage.crit, stage.step === "damage-setup" && !!stage.twenty, Number(targetMax) || 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attack, damageBase, stage, damageChoices, slotPick, optionInfo, typePick, chosenHands, hands, targetMax]);

  // Beacon of Hope (or Overchannel): every die at its maximum, nothing to roll.
  const maxed = !!damage && damage.terms.some((t) => t.kind === "dice") && damage.terms.every((t) => t.kind !== "dice" || t.sign < 0 || isMaxed(t));
  // The damage types in the roll now (after Transmuted Spell or a picked type): options for other types aren't offered.
  const present = damage ? damageTypesIn(damage, typePick?.type ?? attack?.damage.type) : new Set<string>();
  const fits = (x: { forTypes?: string[] }) => !x.forTypes || x.forTypes.some((t) => present.has(t));
  const [attackMode, setAttackMode] = useState<string | undefined>();

  const startDamage = (crit: boolean, attackRecord?: RollRecord) => {
    // Options turned on for the attack (Sharpshooter) carry over to its damage.
    // Options turned on for the attack carry over to its damage, except one that spent its die on the attack (Precision Attack).
    const shared = [
      // (Feinting Attack spent its die on the feint and carries on to the damage: same tick, no second die.)
      ...choices.enabled.filter((l) => damageBase?.suggestions.some((s) => s.label === l)),
      ...(damageBase?.suggestions.filter(presetOn).map((x) => x.label) ?? []),
    ].filter((l, i, all) => all.indexOf(l) === i);
    setDamageChoices({ enabled: shared, manual: "none", extra: 0 });
    setEntering(false);
    // The d20 showed 20 (not just a critical hit): what a weapon does "when you roll a 20" (Vicious, Sharpness).
    const next: Stage = { step: "damage-setup", crit, ...(crit && attackRecord?.natural === 20 ? { twenty: true } : {}) };
    // A maneuver used on the attack roll (ticked before, or added after seeing it): one per attack.
    const usedGroups = [
      ...base.suggestions.filter((x) => x.group && choices.enabled.includes(x.label)).map((x) => x.group!),
      ...(stage.step === "d20-result" ? (stage.used ?? []) : []),
    ];
    if (usedGroups.length) next.usedGroups = usedGroups;
    if (shared.length) next.carried = choices.enabled.filter((l) => shared.includes(l));
    if (attackRecord) next.attackRecord = attackRecord;
    const mode = attackRecord ? attackMode : d20.d20Mode;
    if (mode) next.attackMode = mode;
    setStage(next);
  };

  // 3D dice (this device's setting): the thrown faces are the roll; the engine does the rest.
  const [dice3d, setDice3d] = useDice3d();
  const throwing3d = !physical && dice3d;
  const [throwing, setThrowing] = useState(false);
  const [throwNote, setThrowNote] = useState<string | undefined>();
  const alive = useRef(true);
  const inAir = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // Closed while the dice are in the air: nothing is rolled, so the dice don't keep flying.
      if (inAir.current) skipThrow();
    };
  }, []);
  /**
   * A die's theme keys beyond its source's name: the resource its option spends (every maneuver
   * spends a superiority die), and the feature or spell this whole roll is for.
   */
  const keysFor = (source: string | undefined): string[] => {
    const opt = [...base.suggestions, ...(damageBase?.suggestions ?? [])].find((x) => x.label === source);
    // Beacon of Hope: the healing dice in its emerald-gold.
    const beacon = damageChoices.enabled.includes(BEACON) ? ["name:Beacon of Hope"] : [];
    // A spell whose damage type was changed (Transmuted Spell: Fireball as thunder): its dice in the new type's look, not the spell's own.
    const retyped = !!typePick && typePick.type !== attack?.damage.type;
    // A sentient weapon's own dice: the d20 and the weapon's dice (not a Bless d4 or a smite on the same roll).
    const own = weaponDice && source && (/^2?d20/.test(source) || source.startsWith(weaponDice.name) || source === "Weapon" || source === "Weapon, two hands") ? [weaponDice.key] : [];
    return [...beacon, ...(opt?.spends ? [`resource:${opt.spends.resource}`] : []), ...own, ...(diceSource && !retyped ? [diceSource] : [])];
  };
  /**
   * Throws the dice for `c`, then `done` with the roll. Skipped, or the 3D dice can't be drawn or fail:
   * the app rolls instead and says so. The result is never held up by the dice.
   */
  const throwThen = async (c: Composed, done: (r: ComposedRoll, thrown: boolean) => void, options?: ThrowOptions) => {
    setThrowing(true);
    setThrowNote(undefined);
    inAir.current = true;
    let r: ComposedRoll | undefined;
    try {
      // Raging: your dice are thrown with Rage's force.
      const opts = currentDiceState().raging && !options?.strong ? { ...options, strong: true } : options;
      const thrown = await rollThrown(c, throwDice, undefined, (label, _sides, source) => myDieLook(label, source, keysFor(source)), opts);
      r = thrown;
      // L2: some dice landed where they couldn't be read: the app rolled just those.
      if (thrown.unread && alive.current) setThrowNote(`${thrown.unread === 1 ? "One die" : `${thrown.unread} dice`} couldn't be read where ${thrown.unread === 1 ? "it" : "they"} landed, so the app rolled ${thrown.unread === 1 ? "it" : "them"}.`);
    } catch (e) {
      if (alive.current)
        setThrowNote(
          e instanceof SkipError
            ? "Skipped: the app rolled."
            : e instanceof NoWebGLError
              ? "3D dice can't be drawn on this device, so the app rolled."
              : /could be read/.test(String((e as Error)?.message))
                ? "The 3D dice landed but couldn't be read this time, so the app rolled."
                : "The 3D dice didn't work this time, so the app rolled.",
        );
    }
    inAir.current = false;
    // Closed while the dice were in the air: nothing was rolled.
    if (!alive.current) return;
    setThrowing(false);
    done(r ?? rollComposed(c), !!r);
  };

  const rollD20 = (values?: number[], composed = d20, done?: ComposedRoll, thrown = false) => {
    // Your own dice with more dice than the d20 on the roll: their total is asked for next.
    if (values && !done && composed.terms.some((t, i) => i > 0 && t.kind === "dice")) {
      setOtherFor({ values, composed });
      return;
    }
    const rec = recordOf(dc ? `${title} (DC ${dc})` : title, "d20", done ?? rollComposed(composed, values));
    if (thrown) rec.thrown = true;
    if (attack) rec.attack = true;
    if (choices.enabled.length) rec.options = [...choices.enabled];
    setAttackMode(composed.d20Mode);
    commit();
    if (choices.enabled.length) onOptionsUsed?.(choices.enabled);
    // Adama counts only with advantage or disadvantage (its use is spent only then); the roll's other options still add.
    const adama = base.suggestions.find((x) => x.apply.sumD20 && choices.enabled.includes(x.label));
    const adamaOn = !!adama && composed.d20Mode !== "normal";
    onSpend?.(base.suggestions.filter((x) => choices.enabled.includes(x.label) && (x.spends || x.endsEffect) && (x.apply.sumD20 ? adamaOn : true)));
    const usedNow = usedUpBy(base.suggestions, choices.enabled);
    if (usedNow.length) setUsedUp((u) => [...u, ...usedNow]);
    onRolled(rec);
    if (dc !== undefined) {
      if (rec.total < dc && saveAfter.length) setCheckHeld(true);
      else onCheck?.(rec.total >= dc);
    }
    setEntering(false);
    setStage({ step: "d20-result", record: rec });
  };

  const rollDamage = (diceTotal?: number, done?: ComposedRoll, thrown = false) => {
    if (!damage || stage.step !== "damage-setup") return;
    const label = `${attack!.name} ${healing ? "healing" : "damage"}${stage.crit ? " (critical)" : ""}`;
    const result = done ?? rollComposed(damage);
    lastDamage.current = damage;
    lastDamageRoll.current = diceTotal === undefined ? result : undefined;
    setRerolledOne(false);
    let rec =
      diceTotal === undefined
        ? recordOf(label, "damage", result)
        : recordOf(label, "damage", { ...result, physical: true }, physicalDamageTotal(damage, diceTotal));
    if (thrown) rec.thrown = true;
    if (diceTotal !== undefined) {
      rec.lines = [
        { source: `Your dice (${diceToRoll(damage)})`, detail: "", total: diceTotal },
        ...damage.terms.flatMap((t, i) => (t.kind === "flat" ? [{ source: damage.sources[i]!, detail: t.label && t.label !== damage.terms[0]?.label ? t.label : "", total: t.sign * t.value }] : [])),
      ];
    }
    // Magic Missile: the one roll goes on every dart.
    if (darts && darts.count > 1) rec = withDarts(rec, darts.count, darts.what);
    commit();
    for (const [label, info] of smites) {
      const p = pickFor(label);
      if (p.key) info.slots!.onSpend(p.key);
    }
    if (typePick && typePick.type !== attack!.damage.type) typeChoices?.[typePick.via]?.onUse?.();
    onDamageOptions?.(damageChoices.enabled);
    // A maneuver's die is spent once (not again if it was ticked on the attack); a smite is used up.
    const spentOnAttack = choices.enabled;
    onSpend?.(damage.terms.length ? (damageBase?.suggestions ?? []).filter((x) => damageChoices.enabled.includes(x.label) && fits(x) && (x.endsEffect || (x.spends && !spentOnAttack.includes(x.label)))) : []);
    const usedNow = damage.terms.length ? usedUpBy(damageBase?.suggestions ?? [], damageChoices.enabled) : [];
    if (usedNow.length) setUsedUp((u) => [...u, ...usedNow]);
    // The options that applied to this damage (Destructive Wrath's own look plays with it).
    const applied = (damageBase?.suggestions ?? []).filter((x) => damageChoices.enabled.includes(x.label) && fits(x)).map((x) => x.label);
    if (applied.length) rec.options = [...new Set([...(rec.options ?? []), ...applied])];
    // A weapon's 20 (Sharpness, Vicious, Life Stealing): its own look plays with the damage.
    const motif = stage.crit && stage.twenty && attack ? twentyMotif(attack) : undefined;
    if (motif) rec.twenty = { motif, label: twentyLabel(attack!, rec) };
    // Wave's critical hit: its necrotic tide, with what it added.
    const half = stage.crit && Number(targetMax) > 0 ? attack?.damage.critRiders?.find((r) => r.halfMax) : undefined;
    if (half && !rec.twenty) rec.twenty = { motif: "tide", label: `${half.label} · +${Math.floor(Number(targetMax) / 2)} ${half.halfMax}` };
    // L2: rolled: nothing left to keep for this attack (said at once: its window may close right after).
    resumeSlot?.report(null);
    onRolled(rec);
    // A 20's temporary hit points (Life Stealing): yours now (Undo in the toast if the target was a construct or an undead).
    if (stage.crit && stage.twenty && onTempHp) for (const r of attack?.damage.critRiders ?? []) if (r.tempHp) onTempHp(r.tempHp, r.label);
    setEntering(false);
    const next: Stage = { step: "damage-result", record: rec, crit: stage.crit, ...(stage.twenty && stage.crit ? { twenty: true } : {}) };
    if (stage.attackRecord) next.attackRecord = stage.attackRecord;
    setStage(next);
  };

  const pickHands = (h: Hands) => {
    if (!attack) return;
    setChosenHands(h);
    rememberHands(attack.attackId, h);
    // Options that no longer fit are unticked; ones that now fit and start ticked (Great Weapon Fighting) are ticked.
    const now = forHands(withoutUsedUp(attack.damage.bonus, usedUp), handsOf(attack, h)).suggestions;
    setDamageChoices((dc) => ({
      ...dc,
      enabled: [...dc.enabled.filter((l) => now.some((x) => x.label === l) || !attack.damage.bonus.suggestions.some((x) => x.label === l)), ...now.filter((x) => presetOn(x) && x.hands && !dc.enabled.includes(x.label)).map((x) => x.label)],
    }));
  };
  const handsSwitch = attack && isVersatile(attack) && (
    <div className="segmented small" role="radiogroup" aria-label="One hand or two">
      {(["one", "two"] as const).map((h) => (
        <button key={h} role="radio" aria-checked={chosenHands === h} onClick={() => pickHands(h)}>
          {h === "one" ? `One hand · ${attack.damage.dice}` : `Two hands · ${attack.damage.versatileDice}`}
        </button>
      ))}
    </div>
  );
  const diceSwitch = (
    <div className="segmented small three" role="radiogroup" aria-label="Who rolls">
      <button role="radio" aria-checked={physical} onClick={() => onPhysicalChange(true)}>
        My dice
      </button>
      <button
        role="radio"
        aria-checked={!physical && !dice3d}
        onClick={() => {
          setDice3d(false);
          if (physical) onPhysicalChange(false);
        }}
      >
        App rolls
      </button>
      <button
        role="radio"
        aria-checked={throwing3d}
        onClick={() => {
          setDice3d(true);
          // From your own dice: the character's setting changes too (and says so). From the app's rolls: only this device's.
          if (physical) onPhysicalChange(false, "3D dice: the faces they land on are your roll.");
        }}
      >
        3D dice
      </button>
    </div>
  );

  const which = repeat && repeat.count > 1 ? <p className="sub-head">{`${repeat.what.replace(/s$/, "").replace(/^./, (c) => c.toUpperCase())} ${nth} of ${repeat.count}`}</p> : null;

  if (stage.step === "setup") {
    return (
      <>
        {header}
        {dc !== undefined && (
          <div className="dc-big dc-target" role="note">
            <span className="dc-num">DC {dc}</span>
            <span className="dc-save">{dcLabel ?? "to succeed"}</span>
          </div>
        )}
        {which}
        {attack && !healing && vsTargets && vsTargets.targets.length > 0 && (
          <div className="vs-targets">
            <p className="sub-head small">Against</p>
            <div className="vs-grid">
              <button
                className="vs-card untracked"
                aria-pressed={vs === null}
                disabled={!!lock?.askId && !lockView?.stop && !lockView?.canRoll}
                onClick={() => {
                  setVs(null);
                  setLock(null);
                }}
              >
                <span className="vs-name">Someone else</span>
                <span className="vs-sub">not in the app</span>
              </button>
              {vsTargets.targets.map((t) => (
                <button
                  key={t.id}
                  className="vs-card"
                  aria-pressed={vs === t.id}
                  disabled={!!lock?.askId && lock.target !== t.id && !lockView?.stop && !lockView?.canRoll}
                  onClick={() => {
                    setVs(t.id);
                    // What this target settles on the roll (their armor is metal, or isn't).
                    const set = t.options;
                    if (set) setChoices((c) => ({ ...c, enabled: [...c.enabled.filter((l) => !(l in set)), ...Object.keys(set).filter((l) => set[l] && base.suggestions.some((x) => x.label === l))] }));
                    if (!vsTargets.lock || lock?.target === t.id) return;
                    // Locked on them: they get their moment before the roll, when they have something for it.
                    setLock({ target: t.id, pending: true });
                    void vsTargets.lock(t.id).then((askId) => setLock((l) => (l?.target === t.id ? { target: t.id, ...(askId ? { askId } : {}), pending: false } : l)));
                  }}
                >
                  <span className="vs-name">
                    {t.name}
                    <Distance of={near[t.id]} reach={vsTargets.reach} />
                  </span>
                  {t.foe ? (
                    <span className="vs-sub">{t.sub ?? "the DM's"}</span>
                  ) : (
                    <span className="vs-ac" aria-label={`AC ${t.ac}`}>
                      <small>AC</small>
                      {t.ac}
                    </span>
                  )}
                </button>
              ))}
            </div>
            {vsTarget && (
              <>
                {away && vsTargets.reach ? (
                  <p className={tooFar ? "warn" : "note"} role={tooFar ? "alert" : undefined}>
                    {vsTarget.name} is {away.feet} ft away on the map: {tooFar ? `${tooFar}. You can still roll it.` : `within ${vsTargets.range ?? "reach"}.`}
                  </p>
                ) : (
                <label className="row check">
                  <input type="checkbox" checked={vsOk.reach} onChange={() => setVsOk({ ...vsOk, reach: !vsOk.reach })} />
                  <div className="row-main">
                    <div className="row-title">{vsTarget.name} is within {vsTargets.range ?? "reach"}</div>
                  </div>
                </label>
                )}
                {inTheWay && <p className="warn">{inTheWay.name} is beside you: a ranged attack has disadvantage, unless it can't see you or can't act.</p>}
                <label className="row check">
                  <input type="checkbox" checked={vsOk.see} onChange={() => setVsOk({ ...vsOk, see: !vsOk.see })} />
                  <div className="row-main">
                    <div className="row-title">You can see {vsTarget.name}</div>
                    <div className="row-sub">Unseen: the attack roll has disadvantage.</div>
                  </div>
                </label>
                {vsTargetRaw?.note && <p className="note">{vsTargetRaw.note}</p>}
                {((!vsOk.reach && !(away && vsTargets.reach)) || !vsOk.see) && <p className="warn">Not confirmed: the attack {vsOk.reach || (away && vsTargets.reach) ? "may have disadvantage" : "may not reach or may have disadvantage"}. Your DM decides.</p>}
                <p className="sub-head small">Cover{vsTargetRaw?.cover ? ` (their sheet: ${vsTargetRaw.cover === 5 ? "three-quarters" : "half"}, in AC ${vsTargetRaw.ac})` : ""}</p>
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
                {cover !== 0 && cover !== "total" && !vsTarget!.foe && <p className="note">Against AC {vsTarget!.ac}{coverAdd < cover ? " (only the best cover counts)" : ""}.</p>}
                {cover === "total" && <p className="warn">Total cover: {vsTarget!.name} can't be targeted directly. Your DM decides.</p>}
              </>
            )}
          </div>
        )}
        {holdRoll && (
          <div className="vs-hold">
            {lock?.pending ? <p className="note">Locking the target…</p> : lockView?.node}
            {lockView?.stop && onDone && (
              <button className="big primary wide" onClick={onDone}>
                Done
              </button>
            )}
          </div>
        )}
        {!holdRoll && portentFixed !== undefined && vsTarget && (
          <>
            <p className="note">{vsTarget.name}'s Portent: the d20 of this attack is {portentFixed}.</p>
            <button className="big primary wide" onClick={() => rollD20([portentFixed], composeD20(base, { ...choices, force: "normal" }))}>
              Roll with {portentFixed} on the d20
            </button>
          </>
        )}
        {!holdRoll && portentFixed === undefined && <>
        {diceSwitch}
        {handsSwitch}
        {base.autoFail && base.autoFail.length > 0 && (
          <p className="warn">
            Fails automatically ({base.autoFail.join(", ")}). Roll anyway only if your DM rules otherwise.
          </p>
        )}
        {[...(notes ?? []), ...(base.notes ?? [])].map((n) => (
          <p className={n.startsWith("⚠") ? "warn" : "note reminder"} key={n}>
            <RichText text={n} />
          </p>
        ))}
        <FormulaLines c={d20} />
        {choices.force && choices.force !== sourcesMode(base, choices) && (
          <p className="note">Set by hand: the sources give {sourcesMode(base, choices) === "normal" ? "a normal roll" : sourcesMode(base, choices)}.</p>
        )}
        {!choices.force && d20.d20Mode !== "normal" && (
          <p className="note">
            {d20.d20Mode === "advantage" ? "Advantage" : "Disadvantage"} from {(d20.d20Mode === "advantage" ? d20.advantageFrom : d20.disadvantageFrom).join(", ")}.
            {d20.d20Mode === "advantage" && base.tripleAdvantage && ` ${base.tripleAdvantage}: three d20s, the highest counts.`}
          </p>
        )}
        {d20.d20Mode === "normal" && d20.advantageFrom.length > 0 && d20.disadvantageFrom.length > 0 && (
          <p className="note">
            Advantage ({d20.advantageFrom.join(", ")}) and disadvantage ({d20.disadvantageFrom.join(", ")}) cancel out.
          </p>
        )}
        <Options base={base} choices={choices} setChoices={setChoices} withManual />
        {warningsFor(choices.enabled).map((x) => (
          <p className="warn" key={x.label}>
            {x.warning}
          </p>
        ))}
        {attack?.range && (
          <p className="note">Range {attack.range[0] === attack.range[1] ? `${attack.range[0]} ft` : `${attack.range[0]}/${attack.range[1]} ft`}.</p>
        )}
        {attack && !attack.proficient && <p className="note danger-text">Not proficient: no proficiency bonus on the attack.</p>}
        <p className="formula">{formatFormula(d20.terms).replace(/\[[^\]]*\]/g, "")}</p>
        {portent && portent.values.length > 0 && (
          <div className="portent">
            <span>Portent: use a foretold roll instead</span>
            {portent.values.map((v, i) => (
              <button
                key={i}
                className="tag adv"
                onClick={() => {
                  portent.onUse(i);
                  rollD20([v], composeD20(base, { ...choices, force: "normal" }));
                }}
              >
                {v}
              </button>
            ))}
          </div>
        )}
        {physical && otherFor ? (
          <TotalEntry
            prompt={`d20: ${otherFor.values.join(", ")}. Now roll ${diceToRoll({ ...otherFor.composed, terms: otherFor.composed.terms.filter((t, i) => i > 0 && t.kind === "dice") })} and type the total.`}
            allowNegative={otherFor.composed.terms.some((t, i) => i > 0 && t.kind === "dice" && t.sign < 0)}
            onDone={(n) => {
              const c = otherFor.composed;
              const idx = c.terms.map((_, i) => i).filter((i) => i === 0 || c.terms[i]!.kind !== "dice");
              const dice = diceToRoll({ ...c, terms: c.terms.filter((t, i) => i > 0 && t.kind === "dice") });
              const flat = { ...c, terms: [...idx.map((i) => c.terms[i]!), ...(n !== 0 ? [{ kind: "flat" as const, sign: (n < 0 ? -1 : 1) as 1 | -1, value: Math.abs(n) }] : [])], sources: [...idx.map((i) => c.sources[i]!), ...(n !== 0 ? [`Your dice (${dice})`] : [])] };
              const values = otherFor.values;
              setOtherFor(null);
              rollD20(values, flat);
            }}
          />
        ) : physical ? (
          <D20Entry key={`${d20Count(d20)}-${d20Reroll(d20)}`} count={d20Count(d20)} reroll={d20Reroll(d20)} onDone={rollD20} />
        ) : (
          <button className="big primary wide" disabled={throwing} onClick={() => (throwing3d ? throwThen(d20, (r, t) => rollD20(undefined, d20, r, t)) : rollD20())}>
            {throwing ? "Throwing…" : throwing3d ? "Throw the dice" : "Roll"}
          </button>
        )}
        {throwing && (
          <button className="link" onClick={skipThrow}>
            Skip: let the app roll
          </button>
        )}
        {attack && (
          <button className="link" onClick={() => startDamage(false)}>
            Skip to damage
          </button>
        )}
        </>}
      </>
    );
  }

  if (stage.step === "missed") {
    return (
      <>
        <ResultView r={stage.record} />
        <p className="warn">Missed{stage.record.total ? ` with ${stage.record.total}` : ""}.</p>
        <button className="link" onClick={() => setStage({ step: "d20-result", record: stage.record })}>
          Back: change the roll (Focused Aim, Precision Attack…)
        </button>
        {nextButton}
        {!nextButton && onDone && (
          <button className="big primary wide" style={{ marginTop: 12 }} onClick={onDone}>
            Done
          </button>
        )}
      </>
    );
  }

  if (stage.step === "d20-result") {
    const r = stage.record;
    if (d20Pick) {
      const p = d20Pick.pick;
      return (
        <>
          <ResultView r={r} />
          <p className="question">{p.question}</p>
          <div className="choose-list">
            {p.faces.map((f, i) => (
              <button
                key={i}
                className={`big wide${f.value === Math.max(...p.faces.map((x) => x.value)) ? " primary" : ""}`}
                onClick={() => {
                  const { o, r: r0, used } = d20Pick;
                  setD20Pick(null);
                  finishAfter(o, r0, used, { value: f.value - p.kept, detail: p.detail(f.value), natural: f.value });
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
        </>
      );
    }
    return (
      <>
        <ResultView r={r} />
        {throwNote && <p className="note">{throwNote}</p>}
        {/* Asked after the attack roll (one piece of ammunition shot?): once per attack. */}
        {afterD20 && <Fragment key={`after-${nth}`}>{afterD20(choices.enabled)}</Fragment>}
        {dc !== undefined && (
          <p className={r.total >= dc ? "pass" : "warn"}>
            {r.total >= dc ? `Success against DC ${dc}.` : `Failed against DC ${dc}.`}
          </p>
        )}
        {attack && vsTarget && vsView?.node}
        {attack && vsTarget && !vsView && vsTarget.foe && <p className="note">{r.natural === 20 || (r.crit && !r.natural) ? `A natural 20 against ${vsTarget.name}!` : r.crit ? `A critical hit on ${vsTarget.name} if it reaches its AC: your DM says.` : `Your DM says if it hits ${vsTarget.name}.`}</p>}
        {attack && vsTarget && !vsView && !vsTarget.foe && (
          <p className={attackHits(r, vsTarget.ac) ? "pass" : "warn"}>
            {attackHits(r, vsTarget.ac) ? r.crit ? `A critical hit on ${vsTarget.name}!` : `Hits ${vsTarget.name} (AC ${vsTarget.ac}).` : `Misses ${vsTarget.name} (AC ${vsTarget.ac}).`}
          </p>
        )}
        {saveAfter.length > 0 && (
          <div className="after-roll">
            <span className="sub-head small">Change this roll</span>
            <div className="choice-grid">
              {saveAfter.map((o) => {
                const used = stage.used ?? [];
                const done = used.includes(o.group ?? o.label);
                return (
                  <button key={o.label} className={`tag use${o.warn ? " danger-text" : ""}`} disabled={done} onClick={() => void applyAfter(o, r, used, done)}>
                    {o.label}
                    {o.sub ? <small>{o.sub}</small> : null}
                  </button>
                );
              })}
            </div>
            {checkHeld && dc !== undefined && (
              <button
                className="big wide"
                style={{ marginTop: 8 }}
                onClick={() => {
                  setCheckHeld(false);
                  onCheck?.(false);
                }}
              >
                Accept the failure
              </button>
            )}
          </div>
        )}
        {attack && (
          <>
            {/* After seeing the roll: add to it (Focused Aim, Precision Attack) or nudge it by hand. Not after Adama: nothing changes its dice. */}
            {!r.lines.some((l) => l.source.startsWith("2d20 added")) && <div className="after-roll">
              <span className="sub-head small">Change this roll</span>
              <div className="choice-grid">
                {(afterRoll ?? []).filter((o) => o.on !== "save" && o.on !== "check").map((o) => {
                  // Once per roll: one Focused Aim (1, 2 or 3 ki), one Precision Attack.
                  const used = stage.used ?? [];
                  // Already ticked before the roll (Precision Attack): not again.
                  const g = o.group ?? o.label;
                  const done = used.includes(g) || base.suggestions.some((x) => choices.enabled.includes(x.label) && (x.label === g || x.group === g));
                  return (
                    <button
                      key={o.label}
                      className={`tag use${o.warn ? " danger-text" : ""}`}
                      disabled={done}
                      onClick={() => void applyAfter(o, r, used, done)}
                    >
                      {o.label}
                      {o.sub ? <small>{o.sub}</small> : null}
                    </button>
                  );
                })}
                {[-1, 1].map((d) => (
                  <button
                    key={d}
                    className="tag"
                    onClick={() => setStage({ ...stage, record: { ...r, total: r.total + d, lines: [...r.lines, { source: "By hand", detail: "", total: d }] } })}
                  >
                    {d > 0 ? "+1" : "−1"}
                  </button>
                ))}
              </div>
            </div>}
            <div className="big-actions" style={{ marginTop: 12 }}>
              <button className={`big${r.crit ? "" : " primary"}`} onClick={() => { onResolved?.("hit", r.options ?? []); startDamage(false, r); }}>
                Hit: roll damage
              </button>
              <button className={`big${r.crit ? " primary" : ""}`} onClick={() => { onResolved?.("crit", r.options ?? []); startDamage(true, r); }}>
                Critical damage
              </button>
            </div>
            <button className="big wide miss" style={{ marginTop: 8 }} onClick={() => { onResolved?.("miss", r.options ?? []); setStage({ step: "missed", record: r }); }}>
              Miss
            </button>
          </>
        )}
        {nextButton}
        {dc === undefined && (
          <button className="link" onClick={() => setStage({ step: "setup" })}>
            Roll again
          </button>
        )}
      </>
    );
  }

  if (stage.step === "damage-setup" && damage && damageBase) {
    return (
      <>
        {which}
        {damageOnly && !healing && askSave && savePicks && (
          <div className="vs-targets">
            <p className="sub-head small">Against ({askSave.label}){askSave.max !== undefined ? ` · ${pickHint(askSave.max)}` : ""}</p>
            {savePicks}
          </div>
        )}
        {diceSwitch}
        {handsSwitch}
        {/* Hit or critical hit, changeable here too (after "Skip to damage", or a crit the d20 didn't show: a paralysed target). */}
        {!damageOnly && !healing && (
          <div className="segmented small" role="radiogroup" aria-label="Hit or critical hit">
            <button role="radio" aria-checked={!stage.crit} onClick={() => setStage({ ...stage, crit: false })}>
              Hit
            </button>
            <button role="radio" aria-checked={stage.crit} onClick={() => setStage({ ...stage, crit: true })}>
              Critical hit
            </button>
          </div>
        )}
        {stage.crit && (
          <p className="note">
            Critical hit: every damage die is rolled twice
            {attack!.damage.critExtraDice.length ? `, plus ${attack!.damage.critExtraDice.map((p) => `${p.value} more ${attack!.properties.length ? "weapon " : ""}${p.value === 1 ? "die" : "dice"} (${p.label})`).join(", ")}` : ""}
            {stage.twenty && attack!.damage.onCrit.length ? `; ${attack!.damage.onCrit.map((p) => `${p.label} +${p.value}${p.damageType ? ` ${p.damageType}` : ""}`).join(", ")}` : ""}.
            {stage.twenty && attack!.damage.critRiders?.some((r) => r.d20) ? ` Then ${attack!.damage.critRiders.filter((r) => r.d20).map((r) => r.label).join(", ")}: another d20, after the damage.` : ""}
          </p>
        )}
        {/* Any critical hit: half the target's hit point maximum (Wave), once you type that maximum in. */}
        {stage.crit &&
          attack?.damage.critRiders
            ?.filter((r) => r.halfMax)
            .map((r) => (
              <label key={r.label} className="field crit-halfmax">
                <span>
                  {r.label}: the target's hit point maximum (half of it as {r.halfMax} damage)
                </span>
                <input type="number" inputMode="numeric" min={0} value={targetMax} placeholder="e.g. 75" onChange={(e) => setTargetMax(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))} />
                {Number(targetMax) > 0 && <small>+{Math.floor(Number(targetMax) / 2)} {r.halfMax}</small>}
              </label>
            ))}
        {/* What a weapon does "when you roll a 20": only when the d20 showed 20 (a Champion's 19 is a critical hit, not a 20). */}
        {stage.crit && attack && twentyMotif(attack) && (
          <div className="segmented small" role="radiogroup" aria-label="What the d20 showed">
            <button role="radio" aria-checked={!stage.twenty} onClick={() => setStage({ ...stage, twenty: false })}>
              Not a 20
            </button>
            <button role="radio" aria-checked={!!stage.twenty} onClick={() => setStage({ ...stage, twenty: true })}>
              The d20 showed 20
            </button>
          </div>
        )}
        {usedUp.length > 0 && (
          <p className="note warn">
            Used up on an earlier hit: {[...new Set(usedUp.map((u) => u.label))].join(", ")}. It doesn't apply again (Undo the earlier roll's toast to get it back).
          </p>
        )}
        {dc === undefined && attack?.saveNote && <p className="note">{attack.saveNote}</p>}
        {[...(damageBase.notes ?? []), ...(damageBase.typedNotes ?? []).filter((n) => n.types.some((t) => present.has(t))).map((n) => n.text)].map((n) => (
          <p className="note reminder" key={n}>
            <RichText text={n} />
          </p>
        ))}
        {damageBase.minDie && damageBase.minDie.types.some((t) => present.has(t)) && (
          <p className="note reminder">
            {damageBase.minDie.label}: every {damageBase.minDie.types.join("/")} die counts as at least {damageBase.minDie.value}
            {physical ? ". Rolling your own dice: count any lower die as that before you add them up." : " (the app does it)."}
          </p>
        )}
        {stage.attackMode === "disadvantage" && damageChoices.enabled.some((l) => /sneak attack/i.test(l)) && (
          <p className="warn">You rolled this attack with disadvantage: Sneak Attack can't apply. Leave it on only if your DM says so.</p>
        )}
        <FormulaLines c={damage} />
        {(typeChoices ?? []).map((tc, i) => (
          <div className="type-choice" key={tc.label}>
            <p className="sub-head">Damage type: {tc.label}</p>
            <div className="choice-grid">
              {[...new Set([...(i === 0 && attack?.damage.type && !tc.options.includes(attack.damage.type) ? [attack.damage.type] : []), ...tc.options])].map((t) => {
                const on = typePick ? typePick.via === i && typePick.type === t : t === attack?.damage.type;
                return (
                  <button key={t} className="tag" aria-pressed={on} onClick={() => setTypePick(t === attack?.damage.type ? null : { via: i, type: t })} style={{ textTransform: "capitalize" }}>
                    {t}
                  </button>
                );
              })}
            </div>
            {tc.note && <p className="note">{tc.note}</p>}
          </div>
        ))}
        <Options base={{ ...damageBase, suggestions: damageBase.suggestions.filter(fits) }} choices={damageChoices} setChoices={setDamageChoices} info={optionInfo} withManual={false} {...(stage.usedGroups ? { usedGroups: stage.usedGroups } : {})} {...(stage.carried ? { carried: stage.carried } : {})} />
        {smites.map(([label, info]) => {
          const p = pickFor(label);
          const s = info.slots!;
          return (
            <div className="smite" key={label}>
              <p className="sub-head">{label.replace(/\s*\(.*\)$/, "")}: which slot?</p>
              {s.choices.length === 0 ? (
                <p className="warn">No spell slots left. Turn it off, or keep it if your DM allows.</p>
              ) : (
                <div className="choice-grid">
                  {s.choices.map((ch) => (
                    <button key={ch.key} className="tag" aria-pressed={p.key === ch.key} onClick={() => setSlotPick({ ...slotPick, [label]: { ...p, key: ch.key } })}>
                      {ch.label} · {s.dice(ch.key, p.extra)}
                    </button>
                  ))}
                </div>
              )}
              {s.extra && (
                <label className="row check">
                  <input type="checkbox" checked={p.extra} onChange={() => setSlotPick({ ...slotPick, [label]: { ...p, extra: !p.extra } })} />
                  <div className="row-main">
                    <div className="row-title">{s.extra}</div>
                  </div>
                </label>
              )}
              <p className="note">The slot is spent when you roll the damage.</p>
            </div>
          );
        })}
        {warningsFor(damageChoices.enabled).map((x) => (
          <p className="warn" key={x.label}>
            {x.warning}
          </p>
        ))}
        <p className="formula">
          {formatFormula(damage.terms)
            .replace(/\[[^\]]*\]/g, "")
            // Dice at their maximum (Destructive Wrath, Overchannel): said in words.
            .replace(/(\d*)d(\d+)min(\d+)/g, (m, n: string, sides: string, min: string) => (min === sides ? `${n}d${sides} at maximum` : m))}
        </p>
        {physical && maxed ? (
          // Every die at its maximum: nothing to roll.
          <button className="big primary wide beacon" onClick={() => rollDamage()}>
            {healing ? "Maximum healing" : "Maximum damage"}: {rollComposed(damage).result.total}
          </button>
        ) : physical ? (
          entering ? (
            <TotalEntry prompt={`Roll ${diceToRoll(damage)} and type the total of the dice.`} onDone={rollDamage} />
          ) : (
            <button className="big primary wide" onClick={() => setEntering(true)}>
              Enter my dice
            </button>
          )
        ) : (
          <button className="big primary wide" disabled={throwing} onClick={() => (throwing3d ? throwThen(damage, (r, t) => rollDamage(undefined, r, t), stage.crit ? { strong: true, crit: true } : undefined) : rollDamage())}>
            {throwing ? "Throwing…" : throwing3d ? (healing ? "Throw the healing dice" : "Throw the damage dice") : healing ? "Roll healing" : "Roll damage"}
          </button>
        )}
        {throwing && (
          <button className="link" onClick={skipThrow}>
            Skip: let the app roll
          </button>
        )}
      </>
    );
  }

  if (stage.step === "damage-result") {
    return (
      <>
        <ResultView r={stage.record} />
        {throwNote && <p className="note">{throwNote}</p>}
        {attack?.damage.bonus.rerollOne && !rerolledOne && (
          <RerollOne
            what={attack.damage.bonus.rerollOne}
            roll={lastDamageRoll.current}
            total={stage.record.darts?.each ?? stage.record.total}
            onDone={(next, detail) => {
              setRerolledOne(true);
              const ro = attack.damage.bonus.rerollOne!;
              const again = (ro.count ?? 1) > 1 ? "dice again" : "one die again";
              // Empowered Spell's sorcery point.
              if (ro.spends) onSpend?.([{ label: ro.label, spends: ro.spends }]);
              const dt = stage.record.darts;
              let rec: RollRecord = next
                ? { ...recordOf(`${stage.record.title}, ${ro.label}: ${again}`, "damage", next), ...(stage.record.thrown ? { thrown: true } : {}) }
                : { ...stage.record, id: crypto.randomUUID(), at: Date.now(), title: `${stage.record.title}, ${ro.label}: ${again}`, total: detail!.total, lines: [...(dt?.lines ?? stage.record.lines), { source: `${ro.label}: ${(ro.count ?? 1) > 1 ? `dice showing ${detail!.from} in all` : `a ${detail!.from}`} rolled again`, detail: `${detail!.from}→${detail!.to}`, total: detail!.to - detail!.from }] };
              // Magic Missile: the new roll goes on every dart again.
              if (dt) {
                const types = Object.keys(stage.record.byType ?? {});
                if (!next) {
                  delete rec.byType;
                  if (types.length === 1) rec.byType = { [types[0]!]: detail!.total };
                }
                rec = withDarts(rec, dt.count, dt.what);
              }
              if (stage.record.options) rec.options = stage.record.options;
              onRolled(rec);
              setStage({ ...stage, record: rec });
            }}
          />
        )}
        {(() => {
          // What any critical hit does (Cloak of Nightclaw), and what a 20 does (only when the d20 showed 20).
          const shown = stage.crit ? (attack?.damage.critRiders ?? []).filter((r) => !r.halfMax && (r.anyCrit || stage.twenty)) : [];
          return shown.length ? <CritRiders riders={shown} physical={physical} tempGiven={!!onTempHp} /> : null;
        })()}
        {healing && healTargets && (
          <HealTargets
            targets={healTargets.targets}
            max={healTargets.max}
            amount={stage.record.total}
            beacon={{ rolledMax: beaconRolled, maxAmount: lastDamage.current ? maxTotal(lastDamage.current) : stage.record.total }}
            selfBack={healTargets.selfBack}
            onHeal={(ids, per) => healTargets.onHeal(ids, stage.record.total, per)}
          />
        )}
        {healing && onHealSelf && !healTargets && (
          <button className="big heal wide" onClick={() => onHealSelf(stage.record.total)}>
            Heal myself {stage.record.total}
          </button>
        )}
        {!healing && vsTarget && vsTargets && (vsView ? !!vsView.final?.hit : true) && (() => {
          const byType = Object.entries(stage.record.byType ?? {}).filter(([, n]) => n > 0);
          const whole = byType.length ? byType.map(([type, amount]) => ({ amount, type: type === "damage" ? attack?.damage.type : type })) : [{ amount: stage.record.total, type: attack?.damage.type }];
          const halve = !!vsView?.final?.halve;
          const parts = halve ? attackDamage(whole, true) : whole;
          const total = parts.reduce((n, p) => n + p.amount, 0);
          return (
            <button
              className="big damage wide"
              disabled={vsSent === stage.record.id}
              onClick={() => {
                const used = [...(stage.record.options ?? []), ...stage.record.lines.flatMap((l) => (l.detail ? [l.source] : []))];
                vsTargets.onDamage(vsTarget.id, parts, stage.crit, used.some((l) => /sneak attack/i.test(l)) ? "sneak" : used.some((l) => /\bsmite\b/i.test(l)) ? "smite" : undefined);
                setVsSent(stage.record.id);
              }}
            >
              {vsSent === stage.record.id ? `Sent to ${vsTarget.name}` : `Deal ${total} damage to ${vsTarget.name}${halve ? ` (halved from ${stage.record.total})` : ""}`}
            </button>
          );
        })()}
        {!healing && askMissile && askMissile.targets.length > 0 && stage.record.darts && (() => {
          const dt = stage.record.darts;
          const given = Object.values(dartsTo).reduce((n, x) => n + x, 0);
          return (
            <div className="vs-targets">
              <p className="sub-head small">Darts at party members ({dt.count} in all, {dt.each} each)</p>
              {askMissile.targets.map((t) => (
                <div key={t.id} className="row darts-row">
                  <div className="row-main">
                    <div className="row-title">{t.name}</div>
                  </div>
                  <button className="chip" disabled={!dartsTo[t.id]} onClick={() => setDartsTo((d) => ({ ...d, [t.id]: Math.max(0, (d[t.id] ?? 0) - 1) }))}>
                    −
                  </button>
                  <span className="tag">{dartsTo[t.id] ?? 0}</span>
                  <button className="chip" disabled={given >= dt.count} onClick={() => setDartsTo((d) => ({ ...d, [t.id]: (d[t.id] ?? 0) + 1 }))}>
                    +
                  </button>
                </div>
              ))}
              {given > 0 && (
                <button
                  className="big damage wide"
                  disabled={askSent === stage.record.id}
                  onClick={() => {
                    askMissile.onFire(dartsTo, dt.each, stage.record.total);
                    setAskSent(stage.record.id);
                  }}
                >
                  {askSent === stage.record.id ? "Fired" : `Fire ${given} dart${given === 1 ? "" : "s"} (${given * dt.each} force damage)`}
                </button>
              )}
            </div>
          );
        })()}
        {!healing && localDamage && localIn.length > 0 && (() => {
          const byType = Object.entries(stage.record.byType ?? {}).filter(([, n]) => n > 0);
          const whole = (byType.length ? byType.map(([type, amount]) => ({ amount, type: type === "damage" ? attack?.damage.type : type })) : [{ amount: stage.record.total, type: attack?.damage.type }]).map((p) => ({ amount: p.amount, ...(p.type ? { type: p.type } : {}) }));
          const halfParts = whole.map((p) => ({ ...p, amount: Math.floor(p.amount / 2) }));
          const halfTotal = halfParts.reduce((n, p) => n + p.amount, 0);
          return (
            <div className="vs-targets local-damage">
              <p className="sub-head small">In the area: you and your creatures ({localDamage.label})</p>
              {localIn.map((t) => {
                const careful = safe.includes(t.id);
                const sent = localSent[t.id]?.rec === stage.record.id ? localSent[t.id] : undefined;
                const give = (saved: boolean) => {
                  localDamage.onApply(t.id, saved ? (localDamage.half ? halfParts : []) : whole, saved);
                  setLocalSent((m) => ({ ...m, [t.id]: { rec: stage.record.id, saved } }));
                };
                return (
                  <div key={t.id} className="row local-row">
                    <div className="row-main">
                      <div className="row-title">{t.name}</div>
                      {sent && <div className="row-sub">{sent.saved ? (localDamage.half ? `Saved: ${halfTotal} damage` : "Saved: no damage") : `Failed: ${stage.record.total} damage`}</div>}
                    </div>
                    {!sent && (
                      <>
                        {!careful && (
                          <button className="chip damage" onClick={() => give(false)}>
                            Failed · {stage.record.total}
                          </button>
                        )}
                        <button className="chip" onClick={() => give(true)}>
                          {careful ? "Careful Spell, saved" : "Saved"} · {localDamage.half ? halfTotal : 0}
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}
        {!healing && askSave && askSave.targets.length > 0 && (
          <div className="vs-targets">
            <p className="sub-head small">Ask for the save ({askSave.label}){askSave.max !== undefined ? ` · ${pickHint(askSave.max)}` : ""}</p>
            {savePicks}
            {askPick.length > 0 && (
              <button
                className="big damage wide"
                disabled={askSent === stage.record.id}
                onClick={() => {
                  const byType = Object.entries(stage.record.byType ?? {}).filter(([, n]) => n > 0);
                  const parts = byType.length ? byType.map(([type, amount]) => ({ amount, type: type === "damage" ? attack?.damage.type : type })) : [{ amount: stage.record.total, type: attack?.damage.type }];
                  askSave.onAsk(askPick, parts.map((p) => ({ amount: p.amount, ...(p.type ? { type: p.type } : {}) })), askSave.careful !== undefined || askSave.heightened ? { careful: safe, ...(hard && askPick.includes(hard) ? { heightened: hard } : {}) } : undefined);
                  setAskSent(stage.record.id);
                }}
              >
                {askSent === stage.record.id ? "Asked" : `Ask ${askSave.targets.filter((t) => askPick.includes(t.id)).map((t) => t.name).join(", ")} to save`}
              </button>
            )}
          </div>
        )}
        {nextButton}
        <button className="link" onClick={() => setStage(damageOnly ? { step: "damage-setup", crit: false } : { step: "setup" })}>
          {damageOnly ? "Roll again" : "Roll this one again"}
        </button>
      </>
    );
  }

  return null;
}

/**
 * Piercer: after the damage, pick one die and roll it again; the new face counts and the
 * total follows. Dice rolled by the app (or thrown): tap the die. Your own dice typed in as
 * one total: what the die showed and what it shows now.
 */
function RerollOne({ what, roll, total, onDone }: { what: { label: string; oncePerTurn?: boolean; count?: number }; roll: ComposedRoll | undefined; total: number; onDone: (next: ComposedRoll | undefined, typed?: { from: number; to: number; total: number }) => void }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState<number | undefined>();
  const [to, setTo] = useState("");
  // Empowered Spell: up to this many dice (Piercer: one).
  const count = what.count ?? 1;
  const [picked, setPicked] = useState<string[]>([]);
  const [fromSum, setFromSum] = useState("");
  // Dice already at their maximum (Destructive Wrath) aren't worth rolling again: not offered.
  const dice = roll
    ? roll.result.terms
        .flatMap((t, ti) => (t.term.kind === "dice" && t.term.sign > 0 && (t.term.min ?? 0) < t.term.sides ? t.dice.map((d, di) => ({ ti, di, sides: (t.term as { sides: number }).sides, face: d.value, source: roll.composed.sources[ti] ?? "", dropped: d.dropped })) : []))
        .filter((d) => !d.dropped)
    : [];
  const word = count > 1 ? `up to ${count} damage dice` : "one damage die";
  if (!open)
    return (
      <button className="big wide" onClick={() => setOpen(true)}>
        {what.label}: roll {word} again{what.oncePerTurn ? " (once per turn)" : ""}
      </button>
    );
  if (roll && count > 1) {
    const rerollPicked = () => {
      let next = roll;
      for (const key of picked) {
        const [ti, di] = key.split("-").map(Number) as [number, number];
        const sides = (roll.result.terms[ti]!.term as { sides: number }).sides;
        next = rerollDie(next, ti, di, secureRng(sides));
      }
      onDone(next);
    };
    return (
      <div className="group reroll-one">
        <p className="note">Pick up to {count} dice to roll again. The new rolls count, even if they're lower.</p>
        <div className="keys" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
          {dice.map((d) => {
            const key = `${d.ti}-${d.di}`;
            const on = picked.includes(key);
            return (
              <button
                key={key}
                className={`key${on ? " on" : ""}`}
                aria-pressed={on}
                title={d.source}
                disabled={!on && picked.length >= count}
                onClick={() => setPicked(on ? picked.filter((x) => x !== key) : [...picked, key])}
              >
                {d.face}
                <small> d{d.sides}</small>
              </button>
            );
          })}
        </div>
        <button className="big primary wide" disabled={!picked.length} onClick={rerollPicked}>
          Roll {picked.length || ""} again
        </button>
      </div>
    );
  }
  if (roll)
    return (
      <div className="group reroll-one">
        <p className="note">Which die? The new roll counts, even if it's lower.</p>
        <div className="keys" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
          {dice.map((d) => (
            <button key={`${d.ti}-${d.di}`} className="key" title={d.source} onClick={() => onDone(rerollDie(roll, d.ti, d.di, secureRng(d.sides)))}>
              {d.face}
              <small> d{d.sides}</small>
            </button>
          ))}
        </div>
      </div>
    );
  const n = Number(to);
  // Your own dice, several rolled again: what they showed together, and what they show now.
  if (count > 1) {
    const was = Number(fromSum);
    return (
      <div className="group reroll-one">
        <p className="note">Roll up to {count} of your damage dice again. Add up what they showed, and what they show now.</p>
        <input className="search" inputMode="numeric" placeholder="They showed (total)" value={fromSum} onChange={(e) => setFromSum(e.target.value.replace(/\D/g, ""))} aria-label="What the dice showed" />
        <input className="search" inputMode="numeric" placeholder="They show now (total)" value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, ""))} aria-label="What they show now" />
        <button className="big primary wide" disabled={!was || !n} onClick={() => onDone(undefined, { from: was, to: n, total: total - was + n })}>
          New total: {was && n ? total - was + n : "…"}
        </button>
      </div>
    );
  }
  return (
    <div className="group reroll-one">
      <p className="note">Roll one of your damage dice again. What did it show, and what does it show now?</p>
      <div className="keys" style={{ gridTemplateColumns: "repeat(6, 1fr)" }}>
        {Array.from({ length: 12 }, (_, i) => (
          <button key={i} className={`key${from === i + 1 ? " on" : ""}`} aria-pressed={from === i + 1} onClick={() => setFrom(i + 1)}>
            {i + 1}
          </button>
        ))}
      </div>
      <input className="search" inputMode="numeric" placeholder="It shows now" value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, ""))} aria-label="The new face" />
      <button className="big primary wide" disabled={from === undefined || !n} onClick={() => onDone(undefined, { from: from!, to: n, total: total - from! + n })}>
        New total: {from !== undefined && n ? total - from + n : "…"}
      </button>
    </div>
  );
}

const BEACON = "Beacon of Hope";

/** The most a roll can give: every die at its maximum. */
function maxTotal(c: Composed): number {
  return rollComposed({ ...c, terms: c.terms.map((t) => (t.kind === "dice" && t.sign > 0 ? { ...t, min: t.sides } : t)) }).result.total;
}

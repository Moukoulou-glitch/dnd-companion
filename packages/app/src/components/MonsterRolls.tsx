import { useState } from "react";
import { shapeKindOf, type DerivedSheet, type ShapeKind } from "@dnd/engine";
import { ABILITIES, ABILITY_NAMES, SKILL_ABILITY, SKILL_NAMES, type Ability, type Character, type CreatureDef, type EffectDef, type Skill } from "@dnd/schema";
import { AdminApi, type EffectMods, type Encounter, type EncounterEntry, type MonsterEffect } from "../cloud";
import { registry } from "../content";
import { changeSave, concentrationSave, conditionFrom, damageOnMonster, EFFECT_PRESETS, healthOf, kindName, lrLeftOf, monsterDamage, monsterRoll, monsterSheet, rollDice, trueName, type Mode } from "../monsterAsks";
import { conditionsOf, givenBy, effectIds, effectOnMonster, formOf } from "../monsterEffects";
import { AddEffectPanel } from "./Effects";
import { TransformPanel } from "./Shapes";
import type { DmPc } from "./DmCharacters";
import { SaveChange } from "./SaveChange";
import type { MonsterAsks } from "./MonsterActs";

const admin = new AdminApi();
const short = (a: Ability) => ABILITY_NAMES[a].slice(0, 3);
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n)}`;
/** Its stat block's skill keys ("perception", "sleight of hand") as the app's skills. */
const skillOf = (k: string): Skill | undefined => (Object.keys(SKILL_ABILITY) as Skill[]).find((s) => s.toLowerCase() === k.replace(/\s+/g, "").toLowerCase());

function ModePick({ mode, set }: { mode: Mode; set: (m: Mode) => void }) {
  return (
    <div className="segmented act-mode" role="radiogroup" aria-label="Roll">
      {(["disadvantage", "normal", "advantage"] as Mode[]).map((x) => (
        <button key={x} role="radio" aria-checked={mode === x} onClick={() => set(x)}>
          {x === "normal" ? "Normal" : x === "advantage" ? "Advantage" : "Disadvantage"}
        </button>
      ))}
    </div>
  );
}

/**
 * M1: the monster's own checks and saves, rolled here with how each came (its bonus, Magic Resistance against
 * magic, its conditions), against a DC when one is given.
 */
export function MonsterRolls({ m, def, patch }: { m: EncounterEntry; def: CreatureDef | undefined; /** L1: Legendary Resistance spent. */ patch?: (p: Record<string, unknown>) => Promise<void> }) {
  // L1: the last save against a DC: its roll can change (Portent, Bane); failed, Legendary Resistance is offered.
  const [last, setLast] = useState<{ label: string; dc: number; r: { total: number; natural: number; success: boolean; text: string; autoFail?: string }; resisted?: boolean } | null>(null);
  const ms = monsterSheet(m as never, def as never);
  const [mode, setMode] = useState<Mode>("normal");
  const [magic, setMagic] = useState(false);
  const [dc, setDc] = useState("");
  const [other, setOther] = useState("");
  const [out, setOut] = useState<string[]>([]);
  const dcN = dc.trim() ? Math.trunc(Number(dc)) : undefined;
  const roll = (kind: "check" | "save", ability: Ability, skill?: string) => {
    const r = monsterRoll(ms, { kind, ability, ...(skill ? { skill } : {}) }, { mode, magic, conditions: m.conditions ?? [], effects: m.effects ?? [], ...(dcN !== undefined && Number.isFinite(dcN) ? { dc: dcN } : {}) });
    const label = kind === "save" ? `${ABILITY_NAMES[ability]} save` : skill ? `${SKILL_NAMES[skillOf(skill) ?? ("perception" as Skill)] ?? skill} check` : `${ABILITY_NAMES[ability]} check`;
    setOut((was) => [`${label}: ${r.text}`, ...was].slice(0, 6));
    setLast(kind === "save" && r.success !== undefined && dcN !== undefined ? { label, dc: dcN, r: { total: r.total, natural: r.natural, success: r.success, text: r.text, ...(r.autoFail ? { autoFail: r.autoFail } : {}) } } : null);
  };
  const own = Object.keys(ms.skills ?? {});
  const checkBonus = (a: Ability) => (ms.abilities?.[a] !== undefined ? Math.floor((ms.abilities[a]! - 10) / 2) : a === "dex" ? ms.saves.dex.bonus : 0);
  return (
    <div className="monster-rolls">
      <p className="sub-head">Checks and saves</p>
      <ModePick mode={mode} set={setMode} />
      <div className="row-gap">
        <label>
          DC <input type="number" inputMode="numeric" aria-label="DC" placeholder="—" value={dc} onChange={(ev) => setDc(ev.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={magic} onChange={() => setMagic(!magic)} /> Against magic{ms.magicResistance ? " (Magic Resistance)" : ""}
        </label>
      </div>
      <p className="note small-note">Saves</p>
      <div className="ability-grid">
        {ABILITIES.map((a) => (
          <button key={a} className="big" onClick={() => roll("save", a)}>
            {short(a)} <small>{signed(ms.saves[a].bonus)}</small>
          </button>
        ))}
      </div>
      <p className="note small-note">Checks</p>
      <div className="ability-grid">
        {ABILITIES.map((a) => (
          <button key={a} className="big" onClick={() => roll("check", a)}>
            {short(a)} <small>{signed(checkBonus(a))}</small>
          </button>
        ))}
      </div>
      {own.length > 0 && (
        <div className="chips">
          {own.map((k) => (
            <button key={k} className="chip" onClick={() => roll("check", SKILL_ABILITY[skillOf(k) ?? "perception"], k)}>
              {SKILL_NAMES[skillOf(k) ?? ("perception" as Skill)] ?? k} {signed(ms.skills![k]!)}
            </button>
          ))}
        </div>
      )}
      <div className="row-gap">
        <select aria-label="Another skill" value={other} onChange={(ev) => setOther(ev.target.value)}>
          <option value="">Another skill…</option>
          {(Object.keys(SKILL_ABILITY) as Skill[])
            .filter((s) => !own.some((k) => skillOf(k) === s))
            .map((s) => (
              <option key={s} value={s}>
                {SKILL_NAMES[s]} ({short(SKILL_ABILITY[s])})
              </option>
            ))}
        </select>
        <button className="big" disabled={!other} onClick={() => roll("check", SKILL_ABILITY[other as Skill])}>
          Roll
        </button>
      </div>
      {out.length > 0 && (
        <ul className="roll-out">
          {out.map((o, i) => (
            <li key={i} className={i === 0 ? "gold-text" : "note"}>
              {o}
            </li>
          ))}
        </ul>
      )}
      {last && !last.resisted && (
        <>
          <SaveChange
            onChange={(c) => {
              const r = changeSave(last.r, last.dc, c);
              setLast({ ...last, r });
              setOut((was) => [`${last.label}: ${r.text}`, ...was].slice(0, 6));
            }}
          />
          {!last.r.success && lrLeftOf(m) > 0 && patch && (
            <div className="lr-ask" role="group" aria-label="Legendary Resistance">
              <p>
                <b>{trueName(m)} fails the {last.label}.</b> Use Legendary Resistance to succeed instead? ({lrLeftOf(m)} of {m.lrMax} left today)
              </p>
              <div className="enc-actions">
                <button
                  className="big gold-btn"
                  onClick={() => {
                    setLast({ ...last, resisted: true });
                    setOut((was) => [`${last.label}: Legendary Resistance, it succeeds instead (${lrLeftOf(m) - 1} of ${m.lrMax} left).`, ...was].slice(0, 6));
                    void patch({ lrUsed: (m.lrUsed ?? 0) + 1 });
                  }}
                >
                  Yes: succeed
                </button>
                <button className="big" onClick={() => setLast({ ...last, resisted: true })}>
                  No: it fails
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface GroupLine {
  key: string;
  name: string;
  text: string;
  success?: boolean;
  /** Damage as it lands on it (with why), the condition on a failure, its concentration. */
  lands: number;
  why: string;
  chip?: string;
  immune?: string;
  conc?: { holds: boolean; text: string };
  lrLeft: number;
  useLr: boolean;
  /** L1: the roll's numbers (to change it: Portent, Bane), and Legendary Resistance on its concentration save. */
  total: number;
  natural: number;
  autoFail?: string;
  concLr?: boolean;
  /** Its concentration save failed (before Legendary Resistance). */
  concFailed?: boolean;
}

/**
 * M1: several monsters roll the same save or check at once (a Fireball on the goblins): each one's roll, saved or
 * failed, the damage on each with its resistances (half on a save, or none), a condition on a failure; then applied
 * to them all in one go, in the log.
 */
export function GroupRoll({ e, ma, run, onClose }: { e: Encounter; ma?: MonsterAsks; run: (p: Promise<unknown>) => Promise<void>; onClose: () => void }) {
  const standing = e.order.filter((x) => x.kind === "monster" && (x.hp ?? 0) > 0);
  const [picked, setPicked] = useState<string[]>(standing.map((x) => x.key));
  const [kind, setKind] = useState<"save" | "check">("save");
  const [ability, setAbility] = useState<Ability>("dex");
  const [skill, setSkill] = useState("");
  const [dc, setDc] = useState("15");
  const [mode, setMode] = useState<Mode>("normal");
  const [magic, setMagic] = useState(true);
  const [what, setWhat] = useState("");
  const [dice, setDice] = useState("");
  const [dtype, setDtype] = useState("");
  const [half, setHalf] = useState(true);
  const [cond, setCond] = useState("");
  const [lines, setLines] = useState<GroupLine[] | null>(null);
  const [rolled, setRolled] = useState<{ amount: number; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const names = [...new Set(standing.map((x) => kindName(x)))];
  const dcN = Math.trunc(Number(dc));

  const rollAll = () => {
    const dmg = dice.trim() ? (/^\d+$/.test(dice.trim()) ? { amount: Number(dice.trim()), text: dice.trim() } : rollDice(dice, 0)) : null;
    setRolled(dmg);
    const out: GroupLine[] = [];
    for (const key of picked) {
      const m = e.order.find((x) => x.key === key);
      if (!m) continue;
      const def = m.creature ? registry.find(m.creature, "creature") : undefined;
      const ms = monsterSheet(m as never, def as never);
      const sk = kind === "check" && skill ? (Object.keys(ms.skills ?? {}).find((k) => k.replace(/\s+/g, "").toLowerCase() === skill.toLowerCase()) ?? undefined) : undefined;
      const r = monsterRoll(ms, { kind, ability: kind === "check" && skill ? SKILL_ABILITY[skill as Skill] : ability, ...(sk ? { skill: sk } : {}) }, { mode, magic, conditions: m.conditions ?? [], effects: m.effects ?? [], ...(Number.isFinite(dcN) ? { dc: dcN } : {}) });
      out.push({ key, name: trueName(m), text: r.text, ...(r.success !== undefined ? { success: r.success } : {}), lands: 0, why: "", lrLeft: lrLeftOf(m), useLr: false, total: r.total, natural: r.natural, ...(r.autoFail ? { autoFail: r.autoFail } : {}) });
    }
    setLines(out.map((l) => land(l, dmg)));
  };
  /** What lands on it as it stands (saved, failed, or Legendary Resistance). */
  const land = (l: GroupLine, dmg: { amount: number } | null): GroupLine => {
    const m = e.order.find((x) => x.key === l.key)!;
    const def = m.creature ? registry.find(m.creature, "creature") : undefined;
    const ms = monsterSheet(m as never, def as never);
    const ok = !!l.success || l.useLr;
    const raw = dmg ? (ok ? (half ? Math.floor(dmg.amount / 2) : 0) : dmg.amount) : 0;
    const d = raw > 0 ? damageOnMonster([{ amount: raw, ...(dtype.trim() ? { type: dtype.trim().toLowerCase() } : {}) }], ms, { magical: magic, fromSpell: magic }) : undefined;
    const lands = d?.total ?? 0;
    const c = !ok && cond ? conditionFrom({ effect: `condition:${cond}`, name: cond }, ms) : {};
    const { down } = monsterDamage(m, lands);
    const rawConc: { holds: boolean; text: string } | undefined = !!m.concentration && lands > 0 ? (down ? { holds: false, text: "drops to 0: concentration ends" } : concentrationSave(ms, lands, 1 + Math.floor(Math.random() * 20), m.conditions ?? [], m.effects ?? [])) : undefined;
    const concFailed = !!rawConc && !rawConc.holds && !down;
    // L1: Legendary Resistance keeps it (not at 0 hit points).
    const conc = rawConc && concFailed && l.concLr ? { holds: true, text: `${rawConc.text}; Legendary Resistance: it holds` } : rawConc;
    const { chip: _c, immune: _i, conc: _k, ...rest } = l;
    return { ...rest, lands, why: d?.parts[0]?.why ?? "", ...(c.chip ? { chip: c.chip } : {}), ...(c.immune ? { immune: c.immune } : {}), ...(conc ? { conc: { holds: conc.holds, text: conc.text } } : {}), concFailed };
  };
  const apply = async () => {
    if (!lines) return;
    setBusy(true);
    for (const l of lines) {
      const m = e.order.find((x) => x.key === l.key);
      if (!m) continue;
      const after = monsterDamage(m, l.lands);
      const conditions = l.chip && !(m.conditions ?? []).includes(l.chip) ? [...(m.conditions ?? []), l.chip] : undefined;
      const lost = m.concentration && l.conc && !l.conc.holds ? m.concentration : undefined;
      const spent = (l.useLr ? 1 : 0) + (l.concLr && l.concFailed ? 1 : 0);
      const patch = { ...(l.lands > 0 ? { hp: after.hp, temp: after.temp, ...(after.over !== undefined ? { over: after.over } : {}) } : {}), ...(conditions ? { conditions } : {}), ...(spent ? { lrUsed: Math.min(m.lrMax ?? 0, (m.lrUsed ?? 0) + spent) } : {}), ...(lost ? { concentration: null } : {}) };
      if (Object.keys(patch).length) await admin.combatDo(e.id, "monster", { key: m.key, ...patch });
      const label = kind === "save" ? `${ABILITY_NAMES[ability]} save` : `${skill ? SKILL_NAMES[skill as Skill] : ABILITY_NAMES[ability]} check`;
      const health = healthOf(l.lands > 0 ? after.hp : (m.hp ?? 0), m.maxHp ?? m.hp ?? 1);
      if (ma) {
        void ma.log(m.key, {
          kind,
          text: `${what.trim() || "A group roll"}: ${m.name} ${l.success || l.useLr ? "succeeds on" : "fails"} the ${label}${l.useLr ? " (Legendary Resistance)" : ""}.${l.chip ? ` ${l.chip[0]!.toUpperCase()}${l.chip.slice(1)}.` : ""} ${m.name} is ${health}.`,
          dmText: `${l.text}${l.lands ? ` · ${l.lands} damage${l.why ? ` (${l.why})` : ""}, HP ${m.hp} → ${after.hp}` : ""}${lost ? ` · concentration on ${lost} lost` : ""}`,
          data: { to: m.key, toName: m.name, ...(l.lands ? { amount: l.lands } : {}) },
        });
        if (lost) {
          const freed = await ma.release(m.key, lost, m.name);
          ma.say(`${trueName(m)} loses concentration on ${lost}. ${freed}`);
        }
      }
    }
    setBusy(false);
    await run(Promise.resolve({}));
    onClose();
  };

  return (
    <div className="group-roll group">
      <p className="sub-head">Group roll</p>
      <div className="chips">
        <button className="chip" onClick={() => setPicked(standing.map((x) => x.key))}>
          All
        </button>
        {names.map((n) => (
          <button key={n} className="chip" onClick={() => setPicked(standing.filter((x) => kindName(x) === n).map((x) => x.key))}>
            All {n}
          </button>
        ))}
      </div>
      <div className="chips">
        {standing.map((x) => {
          const on = picked.includes(x.key);
          return (
            <button key={x.key} className={`chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => setPicked(on ? picked.filter((k) => k !== x.key) : [...picked, x.key])}>
              {trueName(x)}
            </button>
          );
        })}
      </div>
      <input className="search" placeholder="What (Fireball)" aria-label="What" value={what} onChange={(ev) => setWhat(ev.target.value)} />
      <div className="row-gap">
        <select aria-label="Save or check" value={kind} onChange={(ev) => setKind(ev.target.value as "save" | "check")}>
          <option value="save">Save</option>
          <option value="check">Check</option>
        </select>
        {kind === "check" && (
          <select aria-label="Skill" value={skill} onChange={(ev) => setSkill(ev.target.value)}>
            <option value="">An ability</option>
            {(Object.keys(SKILL_ABILITY) as Skill[]).map((s) => (
              <option key={s} value={s}>
                {SKILL_NAMES[s]}
              </option>
            ))}
          </select>
        )}
        {(kind === "save" || !skill) && (
          <select aria-label="Ability" value={ability} onChange={(ev) => setAbility(ev.target.value as Ability)}>
            {ABILITIES.map((a) => (
              <option key={a} value={a}>
                {ABILITY_NAMES[a]}
              </option>
            ))}
          </select>
        )}
        <label>
          DC <input type="number" inputMode="numeric" aria-label="DC" value={dc} onChange={(ev) => setDc(ev.target.value)} />
        </label>
      </div>
      <ModePick mode={mode} set={setMode} />
      <label className="check">
        <input type="checkbox" checked={magic} onChange={() => setMagic(!magic)} /> Magical (a spell: Magic Resistance counts; magical damage)
      </label>
      {kind === "save" && (
        <>
          <div className="row-gap">
            <label>
              Damage <input aria-label="Damage dice" placeholder="8d6 or 28" value={dice} onChange={(ev) => setDice(ev.target.value)} />
            </label>
            <input aria-label="Damage type" placeholder="type" value={dtype} onChange={(ev) => setDtype(ev.target.value)} />
            <select aria-label="On a success" value={half ? "half" : "none"} onChange={(ev) => setHalf(ev.target.value === "half")}>
              <option value="half">Half on a success</option>
              <option value="none">None on a success</option>
            </select>
          </div>
          <select aria-label="Condition on a failure" value={cond} onChange={(ev) => setCond(ev.target.value)}>
            <option value="">No condition</option>
            {["blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious"].map((c) => (
              <option key={c} value={c}>
                {c[0]!.toUpperCase() + c.slice(1)} on a failure
              </option>
            ))}
          </select>
        </>
      )}
      <div className="enc-actions">
        <button className="big" onClick={onClose}>
          Cancel
        </button>
        <button className="big primary" disabled={!picked.length || (kind === "save" && !Number.isFinite(dcN))} onClick={rollAll}>
          Roll for {picked.length}
        </button>
      </div>
      {lines && (
        <>
          {rolled && <p className="note">Damage: {rolled.text} = {rolled.amount}{half ? ` (half: ${Math.floor(rolled.amount / 2)})` : ""}</p>}
          <ul className="asks-under-way">
            {lines.map((l, i) => (
              <li key={l.key} className={`ask-line${l.success === false && !l.useLr ? " incoming" : ""}`}>
                <div>
                  <b>{l.name}</b>: {l.success === undefined ? "" : l.success || l.useLr ? "success" : "failure"}
                  {l.useLr ? " (Legendary Resistance)" : ""}
                </div>
                <small className="note">{l.text}</small>
                {l.lands > 0 && (
                  <small className="note">
                    Takes {l.lands}
                    {l.why ? ` (${l.why})` : ""}
                  </small>
                )}
                {l.chip && <small className="note">{l.chip[0]!.toUpperCase() + l.chip.slice(1)}.</small>}
                {l.immune && <small className="note">Immune to {l.immune}.</small>}
                {l.conc && <small className={l.conc.holds ? "note" : "warn"}>Concentration: {l.conc.text}</small>}
                {l.concFailed && l.lrLeft - (l.useLr ? 1 : 0) > 0 && (
                  <label className="check lr-conc">
                    <input type="checkbox" checked={!!l.concLr} onChange={() => setLines(lines.map((x, j) => (j === i ? { ...x, concLr: !x.concLr, conc: !x.concLr ? { holds: true, text: `${x.conc?.text ?? ""}; Legendary Resistance: it holds` } : { holds: false, text: (x.conc?.text ?? "").replace(/; Legendary Resistance: it holds$/, "") } } : x)))} /> Legendary Resistance: keep concentration
                  </label>
                )}
                {l.success === false && l.lrLeft > 0 && (
                  <div className={l.useLr ? "" : "lr-ask"}>
                    {!l.useLr && (
                      <p>
                        <b>{l.name} fails.</b> Use Legendary Resistance to succeed instead? ({l.lrLeft} left today)
                      </p>
                    )}
                    <button className={l.useLr ? "link" : "big gold-btn"} onClick={() => setLines(lines.map((x, j) => (j === i ? land({ ...x, useLr: !x.useLr }, rolled) : x)))}>
                      {l.useLr ? "Don't use Legendary Resistance" : "Yes: Legendary Resistance"}
                    </button>
                  </div>
                )}
                {kind === "save" && l.success !== undefined && Number.isFinite(dcN) && (
                  <SaveChange
                    onChange={(c) => {
                      const r = changeSave({ total: l.total, natural: l.natural, success: !!l.success, text: l.text, ...(l.autoFail ? { autoFail: l.autoFail } : {}) }, dcN, c);
                      setLines(lines.map((x, j) => (j === i ? land({ ...x, total: r.total, natural: r.natural, success: r.success, text: r.text, useLr: false }, rolled) : x)));
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
          <div className="enc-actions">
            <button className="big" onClick={rollAll}>
              Roll again
            </button>
            <button className="big primary" disabled={busy} onClick={() => void apply()}>
              {kind === "save" ? "Apply to them" : "Done"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** What an effect changes, in a few words. */
export function modsText(m: EffectMods | undefined): string {
  if (!m) return "";
  const bits: string[] = [];
  if (m.ac) bits.push(`AC ${m.ac > 0 ? "+" : "−"}${Math.abs(m.ac)}`);
  if (m.attack) bits.push(`attacks ${m.attack}`);
  if (m.save) bits.push(`saves ${m.save}`);
  if (m.check) bits.push(`checks ${m.check}`);
  if (m.damage) bits.push(`weapon damage ${m.damage}`);
  for (const [k, what] of [["saveModes", "saves"], ["checkModes", "checks"]] as const) for (const [ab, mode] of Object.entries(m[k] ?? {})) bits.push(`${short(ab as Ability)} ${what}: ${mode}`);
  for (const [k, what] of [["resist", "resistant to"], ["immune", "immune to"], ["vulnerable", "vulnerable to"]] as const) if (m[k]?.length) bits.push(`${what} ${m[k]!.join(", ")}`);
  if (m.dexSave) bits.push(`Dex saves ${m.dexSave}`);
  if (m.attackMode) bits.push(`its attacks: ${m.attackMode}`);
  if (m.saveMode) bits.push(`its saves: ${m.saveMode}`);
  if (m.checkMode) bits.push(`its checks: ${m.checkMode}`);
  if (m.dexSaveMode) bits.push(`Dex saves: ${m.dexSaveMode}`);
  if (m.attackers) bits.push(`attacks against it: ${m.attackers}`);
  if (m.speed) bits.push(`speed ${m.speed > 0 ? "+" : "−"}${Math.abs(m.speed)} ft`);
  return bits.join(" · ");
}

/** What isn't a spell or an effect of the list: one tap each. */
const QUICK = ["dodge", "reckless"];
/** R1: an effect a character's concentration held, and they don't concentrate on it now (by the app's word). */
export const heldNoMore = (fx: MonsterEffect, look?: (id: string) => DmPc | undefined): boolean => {
  const p = fx.by && fx.concentration ? look?.(fx.by) : undefined;
  const now = p?.concentration?.toLowerCase();
  // By the spell's name: "Τεστ Δέος's Polymorph", or the effect's own.
  return !!p && !(now && (fx.name.toLowerCase().startsWith(now) || !!fx.from?.toLowerCase().endsWith(now)));
};

/**
 * M2: effects on the monster: put on from the list (Bless, Bane, Slow, Hold Person…) or the DM's own (its name, how
 * long, what it changes); they count down at the start of its turn and change its rolls and AC where the app knows how.
 */
export function MonsterEffects({ m, def, patch, level = 20, look }: { m: EncounterEntry; def?: CreatureDef | undefined; patch: (p: Record<string, unknown>) => Promise<void>; /** The level a form's CR is read against (your table's rule: the caster's). */ level?: number; /** A character as it is now: whether it still concentrates. */ look?: (id: string) => DmPc | undefined }) {
  // R1: choosing a form: for an effect just picked or one it has (`fx`), or on its own.
  /** The effect whose text is open in full. */
  const [whole, setWhole] = useState<string | null>(null);
  const [forming, setForming] = useState<{ kind: ShapeKind; fx?: MonsterEffect; isNew?: boolean } | null>(null);
  const [adding, setAdding] = useState(false);
  const [own, setOwn] = useState({ name: "", rounds: "10", ac: "", attack: "", save: "", check: "", attackers: "" });
  const list = m.effects ?? [];
  const put = (fx: MonsterEffect, form?: CreatureDef, falls = false) => {
    const more = [...givenBy(fx), ...(falls ? ["prone"] : [])].filter((c) => !(m.conditions ?? []).includes(c));
    const conditions = more.length ? [...(m.conditions ?? []), ...more] : undefined;
    void patch({ effects: [...list.filter((x) => x.id !== fx.id), fx], ...(conditions ? { conditions } : {}), ...(form ? { form: formOf(form, fx.id) } : {}) });
    setAdding(false);
    setForming(null);
  };
  const defOf = (fx: MonsterEffect) => effectIds(fx.id).map((id) => registry.find(id, "effect")).find(Boolean);
  const pick = (d: EffectDef, choice?: string) => {
    // A condition is its chip.
    if (d.category === "condition") {
      const c = d.name.toLowerCase();
      if (!(m.conditions ?? []).includes(c)) void patch({ conditions: [...(m.conditions ?? []), c] });
      return setAdding(false);
    }
    const fx = effectOnMonster(d, { ...(choice ? { choice } : {}), ac: m.ac ?? 10, ...(def ? { creature: def } : {}) });
    if (d.transform) return setForming({ kind: shapeKindOf(d.transform), fx, isNew: true });
    put(fx, undefined, conditionsOf(d, choice).falls);
  };
  const end = (fx: MonsterEffect) => {
    const rest = list.filter((x) => x.id !== fx.id);
    const drop = givenBy(fx).filter((c) => !rest.some((x) => givenBy(x).includes(c)));
    void patch({ effects: rest, ...(drop.length ? { conditions: (m.conditions ?? []).filter((c) => !drop.includes(c)) } : {}) });
  };
  const term = (v: string) => (v.trim() && /^[+−-]?\s*(\d+d\d+|\d+)(\s*[+−-]\s*(\d+d\d+|\d+))*$/.test(v.trim()) ? (/^[+−-]/.test(v.trim()) ? v.trim() : `+${v.trim()}`) : undefined);
  if (forming)
    return (
      <div className="monster-effects">
        <p className="sub-head">{forming.fx ? `${forming.fx.name}: which creature?` : "Turn it into"}</p>
        <TransformPanel
          kind={forming.kind}
          of={trueName(m)}
          sheet={{ level } as unknown as DerivedSheet}
          reg={registry}
          character={(m.form ? { shape: {} } : {}) as Character}
          onPick={(_k, d) => (forming.fx ? put(forming.fx, d) : (void patch({ form: formOf(d) }), setForming(null)))}
        />
        <div className="enc-actions">
          <button className="big" onClick={() => setForming(null)}>
            Cancel
          </button>
          {forming.isNew && (
            <button className="big" onClick={() => put(forming.fx!)}>
              Choose it later
            </button>
          )}
        </div>
      </div>
    );
  return (
    <div className="monster-effects">
      <p className="sub-head">Effects</p>
      {m.form && (
        <div className="row form-row">
          <div className="row-main">
            <div className="row-title">In the form of: {m.form.name}</div>
            <div className="row-sub">
              Its own: {m.form.was.hp}/{m.form.was.maxHp} HP, AC {m.form.was.ac}. At 0 hit points it's back in it, and the damage left over lands there.
            </div>
          </div>
          <button className="big" onClick={() => void patch({ form: null })}>
            Turn back
          </button>
        </div>
      )}
      {!list.length && !m.form && <p className="note">None.</p>}
      {list.map((fx) => (
        <div key={fx.id} className="row">
          <div className="row-main">
            <div className="row-title">
              {fx.name}
              {fx.rounds !== undefined ? <small> · {fx.rounds} {fx.rounds === 1 ? "round" : "rounds"} left</small> : null}
            </div>
            <div className={`row-sub fx-text${whole === fx.id ? " whole" : ""}`} onClick={() => setWhole(whole === fx.id ? null : fx.id)}>
              {[fx.from ? (fx.from.includes("'s ") ? fx.from : `from ${fx.from}`) : "", givenBy(fx).join(", "), modsText(fx.mods), fx.mods?.note ?? ""].filter(Boolean).join(" · ")}
            </div>
            {heldNoMore(fx, look) && <div className="row-sub warn">{look!(fx.by!)!.name} doesn't concentrate on it any more: end it?</div>}
          </div>
          {defOf(fx)?.transform && (
            <button className={`big${m.form?.effect === fx.id ? "" : " primary"}`} onClick={() => setForming({ kind: shapeKindOf(defOf(fx)!.transform!), fx })}>
              {m.form?.effect === fx.id ? "Change form" : "Choose form"}
            </button>
          )}
          <button className="big" onClick={() => end(fx)}>
            End
          </button>
        </div>
      ))}
      {!adding ? (
        <div className="enc-actions">
          <button className="big" onClick={() => setAdding(true)}>
            + Effect or spell
          </button>
          <button className="big" onClick={() => setForming({ kind: "truepolymorph" })}>
            {m.form ? "Another form" : "Change its form"}
          </button>
        </div>
      ) : (
        <div>
          <AddEffectPanel registry={registry} act={() => []} close={() => setAdding(false)} monster transforms already={list.flatMap((x) => effectIds(x.id))} onPick={pick} />
          <div className="chips" style={{ marginTop: 8 }}>
            {EFFECT_PRESETS.filter((p) => QUICK.includes(p.id)).map((p) => (
              <button key={p.id} className="chip" title={[modsText(p.mods), p.mods.note].filter(Boolean).join(" · ")} onClick={() => put({ id: p.id, name: p.name, mods: p.mods, ...(p.rounds ? { rounds: p.rounds } : {}) })}>
                {p.name}
              </button>
            ))}
          </div>
          <details>
            <summary>Your own effect</summary>
          <input className="search" placeholder="Name" aria-label="Effect name" value={own.name} onChange={(ev) => setOwn({ ...own, name: ev.target.value })} />
          <div className="row-gap">
            <label>
              Rounds <input type="number" inputMode="numeric" aria-label="Rounds" placeholder="—" value={own.rounds} onChange={(ev) => setOwn({ ...own, rounds: ev.target.value })} />
            </label>
            <label>
              AC <input type="number" inputMode="numeric" aria-label="AC change" placeholder="±" value={own.ac} onChange={(ev) => setOwn({ ...own, ac: ev.target.value })} />
            </label>
          </div>
          <div className="row-gap">
            <label>
              Attacks <input aria-label="Attacks" placeholder="+1d4" value={own.attack} onChange={(ev) => setOwn({ ...own, attack: ev.target.value })} />
            </label>
            <label>
              Saves <input aria-label="Saves" placeholder="-2" value={own.save} onChange={(ev) => setOwn({ ...own, save: ev.target.value })} />
            </label>
            <label>
              Checks <input aria-label="Checks" placeholder="" value={own.check} onChange={(ev) => setOwn({ ...own, check: ev.target.value })} />
            </label>
          </div>
          <select aria-label="Attacks against it" value={own.attackers} onChange={(ev) => setOwn({ ...own, attackers: ev.target.value })}>
            <option value="">Attacks against it: as usual</option>
            <option value="advantage">Attacks against it: advantage</option>
            <option value="disadvantage">Attacks against it: disadvantage</option>
          </select>
          <div className="enc-actions">
            <button
              className="big primary"
              disabled={!own.name.trim()}
              onClick={() => {
                const r = Math.trunc(Number(own.rounds));
                const ac = Math.trunc(Number(own.ac));
                const mods: EffectMods = {
                  ...(own.ac.trim() && Number.isFinite(ac) && ac ? { ac } : {}),
                  ...(term(own.attack) ? { attack: term(own.attack)! } : {}),
                  ...(term(own.save) ? { save: term(own.save)! } : {}),
                  ...(term(own.check) ? { check: term(own.check)! } : {}),
                  ...(own.attackers ? { attackers: own.attackers as "advantage" | "disadvantage" } : {}),
                };
                put({ id: crypto.randomUUID(), name: own.name.trim(), ...(own.rounds.trim() && r > 0 ? { rounds: r } : {}), ...(Object.keys(mods).length ? { mods } : {}) });
                setOwn({ name: "", rounds: "10", ac: "", attack: "", save: "", check: "", attackers: "" });
              }}
            >
              Put it on
            </button>
          </div>
          </details>
          <button className="big wide" style={{ marginTop: 8 }} onClick={() => setAdding(false)}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

import { useMemo, useState } from "react";
import { derive, type ContentRegistry, type DerivedSheet, type SpellResult, type WeaponAttack } from "@dnd/engine";
import type { Character, EffectDef, OperationType } from "@dnd/schema";
import { AddEffectPanel } from "./Effects";
import { rollFormula, type Roll } from "../partyRoll";

export interface PartyEntry {
  id: string;
  name: string;
  character: Character;
}
type Op = { type: OperationType; payload: unknown };

/** A d20 with advantage or disadvantage: both dice, and the one that counts. */
async function d20(mode: "normal" | "adv" | "dis", roll: Roll, label: string): Promise<{ value: number; text: string }> {
  const a = await roll("1d20", label);
  if (mode === "normal") return { value: a, text: String(a) };
  const b = await roll("1d20", label);
  const value = mode === "adv" ? Math.max(a, b) : Math.min(a, b);
  return { value, text: `${a} and ${b}, ${mode === "adv" ? "higher" : "lower"} ${value}` };
}

/** The spell's own effect on a creature, when it has one others can be under (not the caster's side of Hex). */
const effectOf = (reg: ContentRegistry, sp: SpellResult): EffectDef | undefined => {
  const d = reg.find(sp.id.replace(/^spell:/, "effect:"), "effect");
  return d && !d.selfOnly && !d.transform ? d : undefined;
};

/**
 * Targeting another character of the same campaign: a spell (its slot spent here, its effect, healing or damage
 * there), a weapon attack against their AC, healing, temporary hit points, an effect, or an item handed over.
 * Range, sight and components are the caster's to confirm: warned about, never stopped.
 */
export function PartyPanel({
  me,
  sheet,
  party,
  reg,
  act,
  send,
  roll,
  done,
}: {
  me: Character;
  sheet: DerivedSheet;
  party: PartyEntry[];
  reg: ContentRegistry;
  act: (type: OperationType, payload: unknown, label: string) => unknown;
  send: (targetId: string, ops: Op[]) => Promise<string | undefined>;
  roll: Roll;
  done: () => void;
}) {
  const [targetId, setTargetId] = useState<string | null>(party.length === 1 ? party[0]!.id : null);
  const [what, setWhat] = useState<"spell" | "attack" | "heal" | "temp" | "effect" | "item">("spell");
  const [spellKey, setSpellKey] = useState("");
  const [castAt, setCastAt] = useState(0);
  const [attackId, setAttackId] = useState("");
  const [mode, setMode] = useState<"normal" | "adv" | "dis">("normal");
  const [amount, setAmount] = useState("");
  const [effect, setEffect] = useState<{ d: EffectDef; choice?: string } | null>(null);
  const [itemId, setItemId] = useState("");
  const [qty, setQty] = useState(1);
  const [inRange, setInRange] = useState(false);
  const [canSee, setCanSee] = useState(false);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);

  const target = party.find((p) => p.id === targetId);
  const tSheet = useMemo(() => (target ? derive(target.character, reg) : undefined), [target, reg]);

  // Spells that do something to another creature: an effect, healing, damage or a save.
  const spells = sheet.spells.filter((s) => s.ready !== "not prepared" && !/^self/i.test(s.range) && (effectOf(reg, s) || s.heal || s.damage || s.save));
  const sp = spells.find((s) => `${s.id}|${s.list.id}` === spellKey);
  const castOptions = sp
    ? [
        ...(sp.level === 0 || sp.cast.atWill ? [{ label: sp.level === 0 ? "Cantrip" : "At will", level: sp.level, using: "none" as const }] : []),
        ...sp.cast.slotLevels.map((l) => ({ label: `Level ${l} slot`, level: l, using: "slot" as const })),
        ...(sp.cast.pact && sp.cast.pact.remaining > 0 ? [{ label: `Pact slot (level ${sp.cast.pact.level})`, level: sp.cast.pact.level, using: "pact" as const }] : []),
        ...(sp.cast.free && sp.cast.free.remaining > 0 ? [{ label: sp.cast.free.name, level: sp.cast.free.level ?? sp.level, using: "free" as const }] : []),
      ]
    : [];
  const cast = castOptions[castAt] ?? castOptions[0];
  const attack = sheet.attacks.find((a) => a.attackId + (a.itemInstanceId ?? "") === attackId);
  const item = me.inventory.find((i) => i.id === itemId);
  const itemName = (i: Character["inventory"][number]) => i.name ?? reg.find(i.item, "item")?.name ?? i.item;

  // What has to hold for it to work, for the caster to confirm.
  const range = what === "spell" ? sp?.range : what === "attack" ? (attack?.range ? `${attack.range[0]}/${attack.range[1]} ft` : "reach (5 ft)") : what === "item" ? "within reach (5 ft)" : undefined;
  const touch = /^touch/i.test(range ?? "") || what === "item";
  const needsSight = what === "spell" ? !touch : what === "attack";

  const say = (s: string) => setLog((l) => [...l, s]);
  const finish = async (ops: Op[], label: string) => {
    if (!target) return;
    const err = await send(target.id, ops);
    say(err ? `Not sent: ${err}` : label);
  };

  const go = async () => {
    if (!target || !tSheet) return;
    setBusy(true);
    setLog([]);
    try {
      const from = me.name;
      if (what === "heal" || what === "temp") {
        const n = Number(amount);
        if (!n) return;
        await finish([{ type: what === "heal" ? "heal" : "setTempHp", payload: { amount: n } }], `${n} ${what === "heal" ? "hit points healed" : "temporary hit points"} for ${target.name}.`);
        setAmount("");
      } else if (what === "effect" && effect) {
        await finish([{ type: "addEffect", payload: { instanceId: crypto.randomUUID(), effect: effect.d.id, from, ...(effect.choice ? { choice: effect.choice } : {}) } }], `${effect.d.name} on ${target.name}.`);
        setEffect(null);
      } else if (what === "item" && item) {
        const n = Math.min(qty, item.quantity);
        // It leaves your inventory and goes into theirs.
        if (n >= item.quantity) act("removeItem", { instanceId: item.id }, `${itemName(item)} given to ${target.name}.`);
        else act("setItem", { instanceId: item.id, quantity: item.quantity - n }, `${n} × ${itemName(item)} given to ${target.name}.`);
        await finish([{ type: "addItem", payload: { instanceId: crypto.randomUUID(), item: item.item, quantity: n, name: itemName(item) } }], `${n > 1 ? `${n} × ` : ""}${itemName(item)} given to ${target.name}.`);
        setItemId("");
      } else if (what === "attack" && attack) {
        await attackRoll(attack.name, attack.attack.total, attack.attack.critAt ?? 20, async (crit) => {
          const extra = attack.damage.bonus.dice.map((d) => d.dice).join("+");
          const r = await rollFormula(`${attack.damage.dice}${extra ? `+${extra}` : ""}+${attack.damage.bonus.total}`, roll, attack.name, crit);
          return { ops: [{ type: "damage", payload: { amount: r.total, damageType: attack.damage.type } }], text: `${r.total} ${attack.damage.type} damage (${r.text})` };
        });
      } else if (what === "spell" && sp && cast) {
        // The spell is cast here: the slot, concentration and the rest, as from the Spells tab.
        act("castSpell", { spell: sp.id, list: sp.list.id, level: cast.level, using: cast.using, selfEffect: false }, `${sp.name} cast on ${target.name}.`);
        const eff = effectOf(reg, sp);
        const effOp = (): Op[] => (eff ? [{ type: "addEffect", payload: { instanceId: crypto.randomUUID(), effect: eff.id, from: `${from}'s ${sp.name}`, ...(eff.upcast && cast.level > 0 ? { castLevel: cast.level } : {}) } }] : []);
        const dmg = async (half: boolean, crit = false) => {
          if (!sp.damage) return { ops: [] as Op[], text: "" };
          const dice = sp.damage.byLevel[cast.level] ?? sp.damage.byLevel[sp.level] ?? Object.values(sp.damage.byLevel)[0];
          if (!dice) return { ops: [] as Op[], text: "" };
          const r = await rollFormula(dice + (sp.damageBonus?.total ? `+${sp.damageBonus.total}` : ""), roll, sp.name, crit);
          const n = half ? Math.floor(r.total / 2) : r.total;
          return { ops: [{ type: "damage", payload: { amount: n, ...(sp.damage.type ? { damageType: sp.damage.type } : {}), magical: true, fromSpell: true } }] as Op[], text: `${n} ${sp.damage.type ?? ""} damage${half ? " (half)" : ""} (${r.text})` };
        };
        if (sp.heal) {
          const dice = sp.heal.byLevel[cast.level] ?? Object.values(sp.heal.byLevel)[0] ?? "0";
          const bonus = (sp.heal.bonus?.[cast.level] ?? []).reduce((t, b) => t + b.value, 0);
          const r = await rollFormula(`${dice}+${bonus}`, roll, sp.name);
          await finish([{ type: "heal", payload: { amount: r.total } }, ...effOp()], `${sp.name}: ${target.name} regains ${r.total} hit points (${r.text}).`);
        } else if (sp.attack) {
          await attackRoll(sp.name, sp.attack.total, sp.attack.critAt ?? 20, async (crit) => {
            const d = await dmg(false, crit);
            return { ops: [...d.ops, ...effOp()], text: [d.text, eff ? eff.name : ""].filter(Boolean).join("; ") };
          });
        } else if (sp.save) {
          // Their save, rolled with their sheet's bonus.
          const s = tSheet.saves[sp.save.ability];
          const d20r = await roll("1d20", `${target.name}'s save`);
          const total = d20r + s.total;
          const passed = total >= sp.save.dc;
          say(`${target.name}'s ${sp.save.ability.toUpperCase()} save: ${d20r} + ${s.total} = ${total} against DC ${sp.save.dc}: ${passed ? "saved" : "failed"}.`);
          const d = passed && sp.save.onSuccess !== "half" ? { ops: [] as Op[], text: "" } : await dmg(passed && sp.save.onSuccess === "half");
          const ops = [...d.ops, ...(passed ? [] : effOp())];
          if (ops.length) await finish(ops, `${sp.name} on ${target.name}: ${[d.text, !passed && eff ? eff.name : ""].filter(Boolean).join("; ")}.`);
          else say(`${sp.name}: nothing happens to ${target.name}.`);
        } else {
          const d = await dmg(false);
          await finish([...d.ops, ...effOp()], `${sp.name} on ${target.name}${d.text ? `: ${d.text}` : ""}.`);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  /** An attack roll against the target's AC as their sheet has it now; a hit (a 20 always, a 1 never) sends the damage. */
  const attackRoll = async (name: string, bonus: number, critAt: number, onHit: (crit: boolean) => Promise<{ ops: Op[]; text: string }>) => {
    if (!target || !tSheet) return;
    const r = await d20(mode, roll, name);
    const total = r.value + bonus;
    const ac = tSheet.ac.total;
    const crit = r.value >= critAt;
    const hit = crit || (r.value !== 1 && total >= ac);
    say(`${name}: ${r.text} + ${bonus} = ${total} against AC ${ac}: ${crit ? "a critical hit!" : hit ? "a hit." : "a miss."}`);
    if (!hit) return;
    const h = await onHit(crit);
    if (h.ops.length) await finish(h.ops, `${name} hits ${target.name}: ${h.text}.`);
  };

  const confirmed = (!range || inRange) && (!needsSight || canSee);
  const ready =
    !!target &&
    (what === "spell" ? !!sp && !!cast : what === "attack" ? !!attack : what === "effect" ? !!effect : what === "item" ? !!item : Number(amount) > 0);

  if (!party.length) return <p className="note">No one else in your campaign yet: your DM puts characters in one with a Campaign tag.</p>;
  return (
    <>
      <p className="sub-head">Who</p>
      <div className="group">
        {party.map((p) => {
          const s = p.id === targetId ? tSheet : undefined;
          return (
            <label key={p.id} className="row check">
              <input type="radio" name="party-target" checked={p.id === targetId} onChange={() => setTargetId(p.id)} />
              <div className="row-main">
                <div className="row-title">{p.name}</div>
                {s && (
                  <div className="row-sub">
                    HP {p.character.hp.current}/{s.hpMax.total}
                    {p.character.hp.temp ? ` +${p.character.hp.temp}` : ""} · AC {s.ac.total}
                    {s.effects.length ? ` · ${s.effects.map((e) => e.name).join(", ")}` : ""}
                  </div>
                )}
              </div>
            </label>
          );
        })}
      </div>

      <p className="sub-head" style={{ marginTop: 14 }}>
        What
      </p>
      <div className="segmented wrap" role="radiogroup" aria-label="What">
        {(["spell", "attack", "heal", "temp", "effect", "item"] as const).map((w) => (
          <button key={w} role="radio" aria-checked={what === w} onClick={() => setWhat(w)}>
            {{ spell: "Spell", attack: "Attack", heal: "Healing", temp: "Temp HP", effect: "Effect", item: "Give item" }[w]}
          </button>
        ))}
      </div>

      {what === "spell" && (
        <>
          <select className="search" aria-label="Spell" value={spellKey} onChange={(e) => { setSpellKey(e.target.value); setCastAt(0); }} style={{ marginTop: 8 }}>
            <option value="">Pick a spell…</option>
            {spells.map((s) => (
              <option key={`${s.id}|${s.list.id}`} value={`${s.id}|${s.list.id}`}>
                {s.name} ({s.level === 0 ? "cantrip" : `level ${s.level}`})
              </option>
            ))}
          </select>
          {sp && (
            <>
              {castOptions.length > 1 && (
                <select className="search" aria-label="Cast with" value={castAt} onChange={(e) => setCastAt(Number(e.target.value))} style={{ marginTop: 8 }}>
                  {castOptions.map((o, i) => (
                    <option key={i} value={i}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
              {!castOptions.length && <p className="note danger-text">No slot left for it.</p>}
              <p className="note">
                {sp.castingTime} · {sp.range} · {sp.components.join(", ")}
                {sp.material ? ` (${sp.material})` : ""} · {sp.duration}
                {sp.concentration ? " · concentration" : ""}
                {sp.attack ? ` · attack +${sp.attack.total}` : ""}
                {sp.save ? ` · ${sp.save.ability.toUpperCase()} save DC ${sp.save.dc}` : ""}
              </p>
            </>
          )}
        </>
      )}
      {what === "attack" && (
        <select className="search" aria-label="Attack" value={attackId} onChange={(e) => setAttackId(e.target.value)} style={{ marginTop: 8 }}>
          <option value="">Pick an attack…</option>
          {sheet.attacks.map((a: WeaponAttack) => (
            <option key={a.attackId + (a.itemInstanceId ?? "") + a.name} value={a.attackId + (a.itemInstanceId ?? "")}>
              {a.name} (+{a.attack.total}, {a.damage.dice}
              {a.damage.bonus.total ? `+${a.damage.bonus.total}` : ""} {a.damage.type})
            </option>
          ))}
        </select>
      )}
      {(what === "attack" || (what === "spell" && sp?.attack)) && (
        <div className="segmented" role="radiogroup" aria-label="Advantage" style={{ marginTop: 8 }}>
          {(["normal", "adv", "dis"] as const).map((m) => (
            <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)}>
              {m === "normal" ? "Normal" : m === "adv" ? "Advantage" : "Disadvantage"}
            </button>
          ))}
        </div>
      )}
      {(what === "heal" || what === "temp") && (
        <input className="search" inputMode="numeric" placeholder={what === "heal" ? "Hit points healed" : "Temporary hit points"} aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))} style={{ marginTop: 8 }} />
      )}
      {what === "effect" &&
        (effect ? (
          <p className="note">
            {effect.d.name}
            {effect.choice ? ` (${effect.choice})` : ""}.{" "}
            <button className="link" onClick={() => setEffect(null)}>
              Change
            </button>
          </p>
        ) : (
          <AddEffectPanel registry={reg} act={() => []} close={() => undefined} onPick={(d, choice) => setEffect({ d, ...(choice ? { choice } : {}) })} />
        ))}
      {what === "item" && (
        <>
          <select className="search" aria-label="Item" value={itemId} onChange={(e) => { setItemId(e.target.value); setQty(1); }} style={{ marginTop: 8 }}>
            <option value="">Pick an item…</option>
            {me.inventory.map((i) => (
              <option key={i.id} value={i.id}>
                {itemName(i)}
                {i.quantity > 1 ? ` (${i.quantity})` : ""}
                {i.equipped ? " (equipped)" : ""}
              </option>
            ))}
          </select>
          {item && item.quantity > 1 && (
            <input className="search" inputMode="numeric" aria-label="How many" value={qty} onChange={(e) => setQty(Math.max(1, Math.min(item.quantity, Number(e.target.value.replace(/[^0-9]/g, "")) || 1)))} style={{ marginTop: 8 }} />
          )}
        </>
      )}

      {target && (range || needsSight) && (
        <div className="group" style={{ marginTop: 12 }}>
          {range && (
            <label className="row check">
              <input type="checkbox" checked={inRange} onChange={() => setInRange(!inRange)} />
              <div className="row-main">
                <div className="row-title">{touch ? `${target.name} is within reach` : `${target.name} is in range`}</div>
                <div className="row-sub">{range}</div>
              </div>
            </label>
          )}
          {needsSight && (
            <label className="row check">
              <input type="checkbox" checked={canSee} onChange={() => setCanSee(!canSee)} />
              <div className="row-main">
                <div className="row-title">You can see {target.name}</div>
                <div className="row-sub">{what === "attack" ? "Unseen: the attack has disadvantage." : "Most spells need a target you can see."}</div>
              </div>
            </label>
          )}
        </div>
      )}
      {target && ready && !confirmed && <p className="over-banner" role="alert">Not confirmed: it may not work if they're out of range or out of sight. Your DM decides.</p>}

      {log.length > 0 && (
        <div className="group" style={{ marginTop: 12 }}>
          {log.map((l, i) => (
            <div key={i} className="row row-sub">
              {l}
            </div>
          ))}
        </div>
      )}
      <div className="big-actions">
        <button className="big" onClick={done}>
          Done
        </button>
        <button className="big primary" disabled={!ready || busy} onClick={() => void go()}>
          {busy ? "…" : confirmed ? "Go" : "Go anyway"}
        </button>
      </div>
    </>
  );
}

import { useState } from "react";
import { ABILITIES, ABILITY_NAMES, DamageType, type Ability, type CreatureAction, type CreatureDef } from "@dnd/schema";
import { deleteDmCreature, newDmCreatureId, saveDmCreature } from "../dmCreatures";

type Kind = "traits" | "actions" | "bonusActions" | "reactions" | "legendary" | "lair";
interface Line {
  name: string;
  text: string;
  /** An attack roll the app can make. */
  attack?: { kind: "melee" | "ranged"; toHit: string; reach: string; damage: string; bonus: string; type: string };
}

const listText = (xs?: string[]) => (xs ?? []).join(", ");
const toList = (t: string) =>
  t
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const crText = (cr: number) => (cr === 0.125 ? "1/8" : cr === 0.25 ? "1/4" : cr === 0.5 ? "1/2" : String(cr));
const crOf = (t: string) => {
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(t.trim());
  return m ? Number(m[1]) / Number(m[2]) : Number(t);
};
const kv = (r?: Record<string, number>, plus = true) =>
  Object.entries(r ?? {})
    .map(([k, v]) => `${k} ${plus && v >= 0 ? "+" : ""}${v}`)
    .join(", ");
/** "perception +4, stealth 6" → { perception: 4, stealth: 6 }. */
const toKv = (t: string): Record<string, number> | undefined => {
  const out: Record<string, number> = {};
  for (const part of t.split(",")) {
    const m = /^\s*([a-z][a-z\s]*?)\s*([+−-]?\d+)\s*(ft\.?)?\s*$/i.exec(part);
    if (m) out[m[1]!.trim().toLowerCase()] = Number(m[2]!.replace("−", "-"));
  }
  return Object.keys(out).length ? out : undefined;
};

function linesOf(xs: { name: string; text: string; attack?: CreatureAction["attack"] }[] | undefined): Line[] {
  return (xs ?? []).map((x) => ({
    name: x.name,
    text: x.text,
    ...(x.attack ? { attack: { kind: x.attack.kind, toHit: String(x.attack.toHit), reach: x.attack.reach ?? "", damage: x.attack.damage, bonus: String(x.attack.damageBonus ?? 0), type: x.attack.damageType } } : {}),
  }));
}

/**
 * M3: a stat block to edit, from the SRD's (a copy: the SRD's stays as it is), one of the DM's own (changed in
 * place), or new. Saved in the DM's account; checked against the stat block's schema before it's kept.
 */
export function StatBlockEditor({ start, back, saved }: { start?: CreatureDef; back: () => void; saved: (c: CreatureDef) => void }) {
  const mineAlready = !!start?.id.startsWith("creature:dm-");
  const [f, setF] = useState(() => ({
    name: start ? (mineAlready ? start.name : `${start.name} (edited)`) : "",
    size: start?.size ?? "Medium",
    type: start?.type ?? "humanoid",
    alignment: start?.alignment ?? "",
    ac: String(start?.ac ?? 12),
    acNote: start?.acNote ?? "",
    hp: String(start?.hp ?? 10),
    hitDice: start?.hitDice ?? "",
    walk: String(start?.speed.walk ?? 30),
    fly: start?.speed.fly !== undefined ? String(start.speed.fly) : "",
    swim: start?.speed.swim !== undefined ? String(start.speed.swim) : "",
    climb: start?.speed.climb !== undefined ? String(start.speed.climb) : "",
    burrow: start?.speed.burrow !== undefined ? String(start.speed.burrow) : "",
    cr: crText(start?.cr ?? 0.25),
    languages: start?.languages ?? "",
    skills: kv(start?.skills),
    senses: kv(start?.senses, false),
    resist: listText(start?.resist),
    immune: listText(start?.immune),
    vulnerable: listText(start?.vulnerable),
    conditionImmune: listText(start?.conditionImmune),
    tags: listText(start?.tags),
    laCount: String(start?.legendary?.count ?? 3),
    laText: start?.legendary?.text ?? "",
    lairText: start?.lair?.text ?? "",
  }));
  const [abilities, setAbilities] = useState<Record<Ability, string>>(() => Object.fromEntries(ABILITIES.map((a) => [a, String(start?.abilities[a] ?? 10)])) as Record<Ability, string>);
  const [saves, setSaves] = useState<Record<Ability, string>>(() => Object.fromEntries(ABILITIES.map((a) => [a, start?.saves?.[a] !== undefined ? String(start.saves[a]) : ""])) as Record<Ability, string>);
  const [parts, setParts] = useState<Record<Kind, Line[]>>(() => ({ traits: linesOf(start?.traits), actions: linesOf(start?.actions), bonusActions: linesOf(start?.bonusActions), reactions: linesOf(start?.reactions), legendary: linesOf(start?.legendary?.actions), lair: linesOf(start?.lair?.actions) }));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const field = (k: keyof typeof f, label: string, type = "text") => (
    <label className="form-field">
      <span>{label}</span>
      <input type={type} inputMode={type === "number" ? "numeric" : undefined} value={f[k]} onChange={(ev) => setF({ ...f, [k]: ev.target.value })} />
    </label>
  );
  const setLine = (k: Kind, i: number, l: Line) => setParts({ ...parts, [k]: parts[k].map((x, j) => (j === i ? l : x)) });

  const build = (): CreatureDef | string => {
    const n = (t: string) => Math.trunc(Number(t));
    if (!f.name.trim()) return "It needs a name.";
    const opt = (t: string) => (t.trim() !== "" && Number.isFinite(n(t)) ? n(t) : undefined);
    const savesOut = Object.fromEntries(ABILITIES.flatMap((a) => (opt(saves[a]) !== undefined ? [[a, opt(saves[a])!]] : [])));
    const act = (l: Line): CreatureAction | undefined => {
      if (!l.name.trim()) return undefined;
      const a = l.attack;
      return {
        name: l.name.trim(),
        text: l.text.trim(),
        ...(a && /^\d+d\d+/.test(a.damage.trim()) && DamageType.safeParse(a.type).success
          ? { attack: { kind: a.kind, toHit: n(a.toHit) || 0, ...(a.reach.trim() ? { reach: a.reach.trim() } : {}), damage: a.damage.replace(/\s/g, ""), damageBonus: n(a.bonus) || 0, damageType: a.type as DamageType } }
          : {}),
      };
    };
    const speed = { walk: n(f.walk) || 0, ...(opt(f.fly) !== undefined ? { fly: opt(f.fly)! } : {}), ...(opt(f.swim) !== undefined ? { swim: opt(f.swim)! } : {}), ...(opt(f.climb) !== undefined ? { climb: opt(f.climb)! } : {}), ...(opt(f.burrow) !== undefined ? { burrow: opt(f.burrow)! } : {}) };
    const lists = (["resist", "immune", "vulnerable", "conditionImmune"] as const).reduce((o, k) => (toList(f[k]).length ? { ...o, [k]: toList(f[k]) } : o), {});
    const bonus = parts.bonusActions.flatMap((l) => (act(l) ? [act(l)!] : []));
    const reactions = parts.reactions.flatMap((l) => (act(l) ? [act(l)!] : []));
    const legendary = parts.legendary.flatMap((l) => (act(l) ? [act(l)!] : []));
    const lair = parts.lair.flatMap((l) => (act(l) ? [act(l)!] : []));
    const tags = [...new Set(toList(f.tags).map((t) => t.slice(0, 40)))].slice(0, 20);
    return {
      id: mineAlready ? start!.id : newDmCreatureId(),
      kind: "creature",
      name: f.name.trim(),
      source: { pack: "dm-creatures" },
      size: f.size.trim() || "Medium",
      type: f.type.trim() || "humanoid",
      ...(f.alignment.trim() ? { alignment: f.alignment.trim() } : {}),
      ac: n(f.ac) || 10,
      ...(f.acNote.trim() ? { acNote: f.acNote.trim() } : {}),
      hp: Math.max(1, n(f.hp) || 1),
      ...(f.hitDice.trim() ? { hitDice: f.hitDice.trim() } : {}),
      speed,
      abilities: Object.fromEntries(ABILITIES.map((a) => [a, Math.min(30, Math.max(1, n(abilities[a]) || 10))])) as Record<Ability, number>,
      ...(Object.keys(savesOut).length ? { saves: savesOut } : {}),
      ...(toKv(f.skills) ? { skills: toKv(f.skills)! } : {}),
      ...(toKv(f.senses) ? { senses: toKv(f.senses)! } : {}),
      ...(f.languages.trim() ? { languages: f.languages.trim() } : {}),
      cr: Number.isFinite(crOf(f.cr)) ? crOf(f.cr) : 0,
      ...lists,
      traits: parts.traits.filter((l) => l.name.trim()).map((l) => ({ name: l.name.trim(), text: l.text.trim() })),
      actions: parts.actions.flatMap((l) => (act(l) ? [act(l)!] : [])),
      ...(bonus.length ? { bonusActions: bonus } : {}),
      ...(reactions.length ? { reactions } : {}),
      ...(legendary.length ? { legendary: { count: Math.min(10, Math.max(1, n(f.laCount) || 3)), ...(f.laText.trim() ? { text: f.laText.trim() } : {}), actions: legendary } } : {}),
      ...(lair.length ? { lair: { ...(f.lairText.trim() ? { text: f.lairText.trim() } : {}), actions: lair } } : {}),
      ...(tags.length ? { tags } : {}),
    } as CreatureDef;
  };
  const save = async () => {
    const c = build();
    if (typeof c === "string") return setErr(c);
    setBusy(true);
    const e = await saveDmCreature(c);
    setBusy(false);
    if (e) return setErr(e);
    saved(c);
  };

  const section = (k: Kind, label: string, attacks: boolean) => (
    <div className="sb-section">
      <p className="sub-head small">{label}</p>
      {parts[k].map((l, i) => (
        <div key={i} className="sb-line group">
          <div className="row-gap">
            <input className="sb-name" aria-label={`${label}: name`} placeholder="Name" value={l.name} onChange={(ev) => setLine(k, i, { ...l, name: ev.target.value })} />
            <button className="link danger-text" onClick={() => setParts({ ...parts, [k]: parts[k].filter((_, j) => j !== i) })}>
              Remove
            </button>
          </div>
          <textarea aria-label={`${label}: text`} rows={3} value={l.text} onChange={(ev) => setLine(k, i, { ...l, text: ev.target.value })} />
          {attacks &&
            (l.attack ? (
              <div className="row-gap sb-attack">
                <select aria-label="Melee or ranged" value={l.attack.kind} onChange={(ev) => setLine(k, i, { ...l, attack: { ...l.attack!, kind: ev.target.value as "melee" | "ranged" } })}>
                  <option value="melee">Melee</option>
                  <option value="ranged">Ranged</option>
                </select>
                <label>
                  To hit <input type="number" inputMode="numeric" aria-label="To hit" value={l.attack.toHit} onChange={(ev) => setLine(k, i, { ...l, attack: { ...l.attack!, toHit: ev.target.value } })} />
                </label>
                <input aria-label="Reach or range" placeholder="5 ft." value={l.attack.reach} onChange={(ev) => setLine(k, i, { ...l, attack: { ...l.attack!, reach: ev.target.value } })} />
                <label>
                  Damage <input aria-label="Damage dice" placeholder="1d8" value={l.attack.damage} onChange={(ev) => setLine(k, i, { ...l, attack: { ...l.attack!, damage: ev.target.value } })} />
                </label>
                <label>
                  + <input type="number" inputMode="numeric" aria-label="Damage bonus" value={l.attack.bonus} onChange={(ev) => setLine(k, i, { ...l, attack: { ...l.attack!, bonus: ev.target.value } })} />
                </label>
                <select aria-label="Damage type" value={l.attack.type} onChange={(ev) => setLine(k, i, { ...l, attack: { ...l.attack!, type: ev.target.value } })}>
                  {DamageType.options.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <button className="link" onClick={() => setLine(k, i, { name: l.name, text: l.text })}>
                  Not an attack roll
                </button>
              </div>
            ) : (
              <button className="link" onClick={() => setLine(k, i, { ...l, attack: { kind: "melee", toHit: "4", reach: "5 ft.", damage: "1d6", bonus: "2", type: "slashing" } })}>
                + An attack roll the app makes
              </button>
            ))}
        </div>
      ))}
      <button className="link" onClick={() => setParts({ ...parts, [k]: [...parts[k], { name: "", text: "" }] })}>
        + {label.replace(/s$/, "")}
      </button>
    </div>
  );

  return (
    <div className="stat-editor">
      <button className="link back-link" onClick={back}>
        ◂ Back
      </button>
      <p className="sub-head">{mineAlready ? "Your stat block" : start ? `A copy of ${start.name}` : "A new stat block"}</p>
      <p className="note small-note">Kept in your account, for you only. {start && !mineAlready ? "The original stays as it is." : ""}</p>
      {field("name", "Name")}
      {field("tags", "Tags (Homebrew, Ero…)")}
      <div className="form-grid">
        {field("size", "Size")}
        {field("type", "Type")}
        {field("alignment", "Alignment")}
        {field("cr", "CR (1/4, 2…)")}
      </div>
      <div className="form-grid">
        {field("ac", "AC", "number")}
        {field("acNote", "AC from (armor)")}
        {field("hp", "Hit points", "number")}
        {field("hitDice", "Hit dice (2d8+2)")}
      </div>
      <p className="sub-head small">Speed (ft.)</p>
      <div className="form-grid">
        {field("walk", "Walk", "number")}
        {field("fly", "Fly", "number")}
        {field("swim", "Swim", "number")}
        {field("climb", "Climb", "number")}
        {field("burrow", "Burrow", "number")}
      </div>
      <p className="sub-head small">Abilities, and saving throw bonuses where it has its own</p>
      <div className="sb-abilities">
        {ABILITIES.map((a) => (
          <div key={a} className="sb-ability">
            <span>{ABILITY_NAMES[a].slice(0, 3)}</span>
            <input type="number" inputMode="numeric" aria-label={ABILITY_NAMES[a]} value={abilities[a]} onChange={(ev) => setAbilities({ ...abilities, [a]: ev.target.value })} />
            <input type="number" inputMode="numeric" aria-label={`${ABILITY_NAMES[a]} save`} placeholder="save" value={saves[a]} onChange={(ev) => setSaves({ ...saves, [a]: ev.target.value })} />
          </div>
        ))}
      </div>
      {field("skills", "Skills (perception +4, stealth +6)")}
      {field("senses", "Senses (darkvision 60, passive perception 12)")}
      {field("languages", "Languages")}
      {field("resist", "Resistant to (fire, cold…)")}
      {field("immune", "Immune to")}
      {field("vulnerable", "Vulnerable to")}
      {field("conditionImmune", "Condition immunities")}
      {section("traits", "Traits", false)}
      {section("actions", "Actions", true)}
      {section("bonusActions", "Bonus actions", true)}
      {section("reactions", "Reactions", false)}
      <div className="form-grid">{field("laCount", "Legendary actions a round", "number")}</div>
      {field("laText", "How they work (left empty: the usual words)")}
      {section("legendary", "Legendary actions", true)}
      {field("lairText", "How its lair works (left empty: the usual words)")}
      {section("lair", "Lair actions", true)}
      {err && <p className="warn">{err}</p>}
      <div className="enc-actions">
        <button className="big" onClick={back}>
          Cancel
        </button>
        <button className="big primary" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
      {mineAlready && (
        <button
          className="link danger-text"
          onClick={() =>
            void deleteDmCreature(start!.id).then((e) => {
              if (e) setErr(e);
              else back();
            })
          }
        >
          Delete this stat block (monsters already in a combat keep it until the app reloads)
        </button>
      )}
    </div>
  );
}

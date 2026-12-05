import { useState } from "react";

/** Spells whose casting puts something in writing (a message, a trigger, a stored spell): asked for when cast. */
export const INSCRIBE: Record<string, { kind: "script" | "glyph" | "symbol" | "contingency" | "mouth" | "alarm" | "illusion"; minutes?: number }> = {
  "spell:illusory-script": { kind: "script", minutes: 14400 },
  "spell:glyph-of-warding": { kind: "glyph" },
  "spell:symbol": { kind: "symbol" },
  "spell:contingency": { kind: "contingency", minutes: 14400 },
  "spell:magic-mouth": { kind: "mouth" },
  "spell:alarm": { kind: "alarm", minutes: 480 },
  "spell:programmed-illusion": { kind: "illusion" },
};

/** Symbol's glyphs: the save, and what a failure does (in short). */
export const SYMBOLS: { name: string; ability: string; text: string; damage?: string }[] = [
  { name: "Death", ability: "Constitution", text: "10d10 necrotic damage, half on a success.", damage: "10d10" },
  { name: "Discord", ability: "Constitution", text: "bickers and argues for 1 minute: no meaningful communication, disadvantage on attacks and ability checks." },
  { name: "Fear", ability: "Wisdom", text: "frightened for 1 minute: drops what it holds and moves at least 30 ft away from the glyph on each of its turns." },
  { name: "Hopelessness", ability: "Charisma", text: "despair for 1 minute: it can't attack or target anyone with harmful abilities, spells or effects." },
  { name: "Insanity", ability: "Intelligence", text: "insane for 1 minute: no actions, can't understand speech or read, speaks gibberish; the DM moves it." },
  { name: "Pain", ability: "Constitution", text: "incapacitated with pain for 1 minute." },
  { name: "Sleep", ability: "Wisdom", text: "unconscious for 10 minutes; damage or an action to shake it wakes it." },
  { name: "Stunning", ability: "Wisdom", text: "stunned for 1 minute." },
];

const RUNE_TYPES = ["acid", "cold", "fire", "lightning", "thunder"];

export interface Inscribed {
  name: string;
  text: string;
  minutes?: number;
  inscribed?: { spell?: { spell: string; list: string; level: number }; runes?: { type: string; level: number; dc: number }; symbol?: { name: string; dc: number } };
  /** Contingency: the contingent spell's slot is spent too. */
  spendSlot?: number;
}

/**
 * What the spell holds, written when it's cast: Illusory Script's message (and what others see), Glyph of Warding's
 * runes or stored spell and its trigger, Symbol's glyph, Contingency's spell and condition, Magic Mouth's words,
 * Alarm's ward, Programmed Illusion's scene. It goes on you as a tag, with all of it on its card.
 */
export function InscribePanel({
  spellId,
  spellName,
  level,
  dc,
  spells,
  onDone,
  onCancel,
}: {
  spellId: string;
  spellName: string;
  level: number;
  dc: number;
  /** Spells you could store (prepared, with what they are): Glyph of Warding (up to its slot), Contingency (5th or lower). */
  spells: { id: string; list: string; name: string; level: number; castingTime: string; minLevel: number; maxLevel: number }[];
  onDone: (r: Inscribed) => void;
  onCancel: () => void;
}) {
  const kind = INSCRIBE[spellId]!.kind;
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [c, setC] = useState("");
  const [d, setD] = useState("");
  const [mode, setMode] = useState<string>(kind === "script" ? "unintelligible" : kind === "glyph" ? "runes" : kind === "alarm" ? "audible" : "");
  const [runeType, setRuneType] = useState("fire");
  const [pick, setPick] = useState<string>("");
  const [pickLevel, setPickLevel] = useState<number>(0);
  const [symbol, setSymbol] = useState("Death");
  const field = (label: string, value: string, set: (v: string) => void, hint?: string, long = false) => (
    <label className="inscribe-field">
      <span className="sub-head">{label}</span>
      {long ? <textarea rows={4} value={value} onChange={(e) => set(e.target.value)} placeholder={hint} /> : <input value={value} onChange={(e) => set(e.target.value)} placeholder={hint} />}
    </label>
  );
  const seg = (options: { id: string; label: string }[], value: string, set: (v: string) => void) => (
    <div className="seg" role="radiogroup">
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} className={value === o.id ? "on" : ""} onClick={() => set(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
  const maxStore = kind === "glyph" ? level : 5;
  const storable = spells.filter((s) => s.level >= 1 && s.level <= maxStore && (kind !== "contingency" || /^1 action/i.test(s.castingTime)));
  const chosen = storable.find((s) => `${s.id}|${s.list}` === pick);
  const levels = chosen ? Array.from({ length: Math.max(0, Math.min(maxStore, chosen.maxLevel) - chosen.level + 1) }, (_, i) => chosen.level + i) : [];
  const runesDice = `${5 + Math.max(0, level - 3)}d8`;
  const line = (label: string, v: string) => (v.trim() ? `${label}: ${v.trim()}` : "");
  const lines = (...ls: string[]) => ls.filter(Boolean).join("\n");

  let ready = true;
  let result: Inscribed = { name: spellName, text: "" };
  switch (kind) {
    case "script":
      ready = !!a.trim();
      result = {
        name: `Illusory Script: ${a.trim().slice(0, 28)}${a.trim().length > 28 ? "…" : ""}`,
        text: lines(line("The message", a), line("Who can read it", b || "you only"), mode === "unintelligible" ? "To everyone else: an unknown, magical script nobody can read." : line(`To everyone else, a different message${d.trim() ? ` (in ${d.trim()})` : ""}`, c), "A creature with truesight reads the real message. Dispelled: both disappear."),
        minutes: 14400,
      };
      break;
    case "glyph":
      ready = !!b.trim() && (mode === "runes" || (!!chosen && !!pickLevel));
      result =
        mode === "runes"
          ? { name: `Glyph of Warding: explosive runes (${runeType})`, text: lines(line("Where", a), line("It goes off when", b), line("It doesn't go off for", c), `Explosive runes: ${runesDice} ${runeType} damage to each creature within 20 ft, Dexterity save DC ${dc} for half.`, `Finding it: Intelligence (Investigation) DC ${dc}.`), inscribed: { runes: { type: runeType, level, dc } } }
          : { name: `Glyph of Warding: ${chosen?.name ?? "a spell"}`, text: lines(line("Where", a), line("It goes off when", b), line("It doesn't go off for", c), `Spell glyph: ${chosen?.name ?? ""} at level ${pickLevel}, cast at the triggering creature (or centred on it). Only the glyph's slot was spent for it.`, `Finding it: Intelligence (Investigation) DC ${dc}.`), inscribed: chosen ? { spell: { spell: chosen.id, list: chosen.list, level: pickLevel } } : {} };
      break;
    case "symbol": {
      ready = !!b.trim();
      const sy = SYMBOLS.find((x) => x.name === symbol)!;
      result = { name: `Symbol: ${sy.name}`, text: lines(line("Where", a), line("It goes off when", b), line("It doesn't go off for", c), `${sy.name}: each creature in the 60-ft sphere when it goes off (or entering it, or ending its turn there) makes a ${sy.ability} save, DC ${dc}; on a failure, ${sy.text}`, `After it goes off: dim light for 10 minutes, then it ends. Finding it: Intelligence (Investigation) DC ${dc}.`), inscribed: { symbol: { name: sy.name, dc } } };
      break;
    }
    case "contingency":
      ready = !!b.trim() && !!chosen && !!pickLevel;
      result = { name: `Contingency: ${chosen?.name ?? "a spell"}`, text: lines(`The spell: ${chosen?.name ?? ""} at level ${pickLevel}, on you.`, line("It takes effect when", b), "It ends when it takes effect, after 10 days, or when you cast Contingency again."), minutes: 14400, ...(chosen ? { inscribed: { spell: { spell: chosen.id, list: chosen.list, level: pickLevel } } } : {}), ...(pickLevel ? { spendSlot: pickLevel } : {}) };
      break;
    case "mouth":
      ready = !!a.trim() && !!b.trim();
      result = { name: `Magic Mouth: ${a.trim().split(/\s+/).slice(0, 4).join(" ")}…`, text: lines(line("On", c), line("The message", a), line("It speaks when", b), "Up to 25 words, spoken over up to 10 minutes; then it can't speak again." , "Triggered by what's seen or heard within 30 ft.") };
      break;
    case "alarm":
      ready = !!a.trim();
      result = { name: `Alarm: ${a.trim().slice(0, 28)}`, text: lines(line("Warding", a), line("Doesn't set it off", b), mode === "audible" ? "Audible: a handbell sound for 10 seconds, heard within 60 ft." : "Mental: a ping in your mind within 1 mile (it wakes you if you're asleep)."), minutes: 480 };
      break;
    case "illusion":
      ready = !!a.trim() && !!b.trim();
      result = { name: `Programmed Illusion: ${a.trim().slice(0, 28)}`, text: lines(line("Where", c), line("The illusion", a), line("It plays when", b), `Up to 5 minutes, then it goes dormant and plays again 10 minutes later on the same trigger. Investigation DC ${dc} to see through it.`) };
      break;
  }

  return (
    <div className="inscribe">
      {kind === "script" && (
        <>
          {field("Your message", a, setA, "What you write", true)}
          {field("Who can read it", b, setB, "You, and the creatures you name")}
          <p className="sub-head">To everyone else</p>
          {seg(
            [
              { id: "unintelligible", label: "Unreadable script" },
              { id: "other", label: "A different message" },
            ],
            mode,
            setMode,
          )}
          {mode === "other" && (
            <>
              {field("The message they see", c, setC, "In another hand and language", true)}
              {field("In which language (one you know)", d, setD, "e.g. Elvish")}
            </>
          )}
        </>
      )}
      {(kind === "glyph" || kind === "symbol") && (
        <>
          {field("Where", a, setA, kind === "glyph" ? "A surface (up to 10 ft across) or a closable object" : "A surface (up to 10 ft across) or a closable object")}
          {field("It goes off when", b, setB, "Touched, stepped on, opened, approached within 10 ft, read…", true)}
          {field("It doesn't go off for", c, setC, "Those who say a password, your allies, a kind of creature…")}
        </>
      )}
      {kind === "glyph" && (
        <>
          <p className="sub-head">What it holds</p>
          {seg(
            [
              { id: "runes", label: "Explosive runes" },
              { id: "spell", label: "A spell" },
            ],
            mode,
            setMode,
          )}
          {mode === "runes" ? (
            <>
              <p className="note">
                {runesDice} damage to each creature within 20 ft, Dexterity save DC {dc} for half.
              </p>
              {seg(RUNE_TYPES.map((t) => ({ id: t, label: t })), runeType, setRuneType)}
            </>
          ) : null}
        </>
      )}
      {kind === "symbol" && (
        <>
          <p className="sub-head">Which symbol</p>
          <div className="choice-grid">
            {SYMBOLS.map((sy) => (
              <button key={sy.name} className={`tag use${symbol === sy.name ? " on" : ""}`} aria-pressed={symbol === sy.name} onClick={() => setSymbol(sy.name)}>
                {sy.name}
                <small>{sy.ability} save</small>
              </button>
            ))}
          </div>
          <p className="note">On a failed save: {SYMBOLS.find((x) => x.name === symbol)!.text}</p>
        </>
      )}
      {((kind === "glyph" && mode === "spell") || kind === "contingency") && (
        <>
          <p className="sub-head">{kind === "glyph" ? `The spell (level ${maxStore} or lower, one that targets a creature or an area)` : "The spell (5th level or lower, cast in 1 action, that can target you)"}</p>
          {storable.length ? (
            <select
              value={pick}
              onChange={(e) => {
                setPick(e.target.value);
                const s = storable.find((x) => `${x.id}|${x.list}` === e.target.value);
                setPickLevel(s?.level ?? 0);
              }}
            >
              <option value="">Pick a prepared spell</option>
              {storable.map((s) => (
                <option key={`${s.id}|${s.list}`} value={`${s.id}|${s.list}`}>
                  {s.name} (level {s.level})
                </option>
              ))}
            </select>
          ) : (
            <p className="warn">No prepared spell fits.</p>
          )}
          {chosen && levels.length > 1 && (
            <>
              <p className="sub-head">At level</p>
              {seg(levels.map((l) => ({ id: String(l), label: String(l) })), String(pickLevel), (v) => setPickLevel(Number(v)))}
            </>
          )}
          {kind === "glyph" && <p className="note">Only the glyph's slot is spent: the stored spell has no effect until the glyph goes off.</p>}
          {kind === "contingency" && pickLevel > 0 && <p className="note">The contingent spell's slot (level {pickLevel}) is spent too, now.</p>}
        </>
      )}
      {kind === "contingency" && field("It takes effect when", b, setB, "e.g. when I fall more than 20 ft; when I drop to 0 hit points", true)}
      {kind === "mouth" && (
        <>
          {field("On what", c, setC, "An object, not a creature")}
          {field("The message (up to 25 words)", a, setA, "What it says", true)}
          {field("It speaks when", b, setB, "What it sees or hears within 30 ft", true)}
          {a.trim().split(/\s+/).filter(Boolean).length > 25 && <p className="warn">That's more than 25 words.</p>}
        </>
      )}
      {kind === "alarm" && (
        <>
          {field("Warding", a, setA, "A door, a window, an area up to a 20-ft cube")}
          {field("Doesn't set it off", b, setB, "The creatures you name")}
          {seg(
            [
              { id: "audible", label: "Audible" },
              { id: "mental", label: "Mental" },
            ],
            mode,
            setMode,
          )}
        </>
      )}
      {kind === "illusion" && (
        <>
          {field("Where", c, setC, "Up to a 30-ft cube within 120 ft")}
          {field("The illusion", a, setA, "What it shows and the sounds it makes", true)}
          {field("It plays when", b, setB, "What it sees or hears within 120 ft", true)}
        </>
      )}
      <button className="big primary wide" disabled={!ready} onClick={() => onDone(result)}>
        {ready ? `Cast ${spellName}` : "Fill in what it needs"}
      </button>
      <button className="big wide" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

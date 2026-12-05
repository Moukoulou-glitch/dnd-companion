import { useState, type ReactNode } from "react";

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
    <label className="field">
      <span>{label}</span>
      {long ? <textarea className="search" rows={3} value={value} onChange={(e) => set(e.target.value)} placeholder={hint} /> : <input className="search" value={value} onChange={(e) => set(e.target.value)} placeholder={hint} />}
    </label>
  );
  const seg = (options: { id: string; label: string }[], value: string, set: (v: string) => void) => (
    <div className="segmented small" role="radiogroup">
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} onClick={() => set(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
  // A numbered step of the form.
  let n = 0;
  const step = (title: string, body: ReactNode, sub?: string) => {
    n += 1;
    return (
      <section className="inscribe-step">
        <header>
          <span className="inscribe-num">{n}</span>
          <div>
            <div className="inscribe-title">{title}</div>
            {sub && <div className="inscribe-sub">{sub}</div>}
          </div>
        </header>
        {body}
      </section>
    );
  };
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

  const why = !ready ? (kind === "glyph" || kind === "symbol" || kind === "contingency" ? (!b.trim() ? "Say what sets it off" : "Pick the spell") : !a.trim() ? "Write it first" : "Say when it goes off") : "";
  const runeDice = `${5 + Math.max(0, level - 3)}d8`;
  const sy = SYMBOLS.find((x) => x.name === symbol)!;
  const holds = kind === "glyph" ? (mode === "runes" ? `${runeDice} ${runeType}` : chosen ? `${chosen.name}, level ${pickLevel}` : "a spell") : kind === "symbol" ? sy.name : "";
  const hue = kind === "glyph" && mode === "runes" ? runeType : kind === "symbol" ? "necrotic" : "arcane";
  return (
    <div className={`inscribe kind-${kind}`} data-hue={hue}>
      {(kind === "glyph" || kind === "symbol") && (
        <div className="inscribe-hero">
          <svg className="inscribe-sigil" viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="44" />
            <circle cx="50" cy="50" r="34" className="thin" />
            <g className="spin">
              {Array.from({ length: 8 }, (_, i) => (
                <path key={i} d="M50 9 l3 6 h-6 z" transform={`rotate(${i * 45} 50 50)`} />
              ))}
            </g>
            <path className="mark" d={kind === "symbol" ? "M50 24 L72 64 H28 Z M50 38 V54 M50 60 v2" : "M50 26 L66 50 L50 74 L34 50 Z M34 50 H66 M50 26 V74"} />
          </svg>
          <div>
            <div className="inscribe-hero-title">{holds ? `Holds: ${holds}` : spellName}</div>
            <div className="inscribe-hero-sub">
              Level {level} slot · save DC {dc} · finding it: Investigation DC {dc}
            </div>
          </div>
        </div>
      )}
      {kind === "script" && (
        <>
          {step("Your message", <>{field("What you write", a, setA, "Only those you name read it as written", true)}{field("Who can read it", b, setB, "You, and the creatures you name")}</>)}
          {step(
            "What everyone else sees",
            <>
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
                  {field("In which language", d, setD, "One you know, e.g. Elvish")}
                </>
              )}
            </>,
            "Truesight reads the real message",
          )}
        </>
      )}
      {(kind === "glyph" || kind === "symbol") && (
        <>
          {step("Where", field("The surface or object", a, setA, "A floor, a wall, a book, a chest (up to 10 ft across)"), "Moved more than 10 ft, an object breaks it")}
          {step(
            "What sets it off",
            <>
              {field("It goes off when", b, setB, "Touched, stepped on, opened, approached within 10 ft, read…", true)}
              {field("It doesn't go off for", c, setC, "Those who say a password, your allies, a kind of creature…")}
            </>,
          )}
        </>
      )}
      {kind === "glyph" &&
        step(
          "What it holds",
          <>
            <div className="inscribe-options">
              <button className="inscribe-option" aria-pressed={mode === "runes"} onClick={() => setMode("runes")}>
                <span className="inscribe-option-title">Explosive runes</span>
                <span className="inscribe-option-sub">{runeDice} to each creature within 20 ft, Dexterity save for half</span>
              </button>
              <button className="inscribe-option" aria-pressed={mode === "spell"} onClick={() => setMode("spell")}>
                <span className="inscribe-option-title">A spell</span>
                <span className="inscribe-option-sub">One you have prepared, up to level {level}, aimed at whoever sets it off</span>
              </button>
            </div>
            {mode === "runes" && (
              <div className="rune-types" role="radiogroup" aria-label="Damage type">
                {RUNE_TYPES.map((t) => (
                  <button key={t} role="radio" aria-checked={runeType === t} className={`rune-type t-${t}`} onClick={() => setRuneType(t)}>
                    {t}
                  </button>
                ))}
              </div>
            )}
          </>,
        )}
      {kind === "symbol" &&
        step(
          "Which symbol",
          <>
            <div className="choice-grid">
              {SYMBOLS.map((x) => (
                <button key={x.name} className="tag use" aria-pressed={symbol === x.name} onClick={() => setSymbol(x.name)}>
                  {x.name}
                  <small>{x.ability} save</small>
                </button>
              ))}
            </div>
            <p className="note">On a failed save: {sy.text}</p>
          </>,
        )}
      {((kind === "glyph" && mode === "spell") || kind === "contingency") &&
        step(
          kind === "glyph" ? "The stored spell" : "The contingent spell",
          <>
            {storable.length ? (
              <div className="inscribe-spells">
                {storable.map((x) => (
                  <button
                    key={`${x.id}|${x.list}`}
                    className="inscribe-spell"
                    aria-pressed={pick === `${x.id}|${x.list}`}
                    onClick={() => {
                      setPick(`${x.id}|${x.list}`);
                      setPickLevel(x.level);
                    }}
                  >
                    <span>{x.name}</span>
                    <small>level {x.level}</small>
                  </button>
                ))}
              </div>
            ) : (
              <p className="warn">No prepared spell fits.</p>
            )}
            {chosen && levels.length > 1 && (
              <>
                <p className="inscribe-sub">At level</p>
                {seg(levels.map((l) => ({ id: String(l), label: String(l) })), String(pickLevel), (v) => setPickLevel(Number(v)))}
              </>
            )}
            <p className="note">{kind === "glyph" ? "It must target one creature or an area. Only the glyph's slot is spent: the spell does nothing until the glyph goes off." : pickLevel > 0 ? `Its own slot (level ${pickLevel}) is spent too, now.` : "5th level or lower, cast in 1 action, one that can target you."}</p>
          </>,
          kind === "glyph" ? `Level ${level} or lower` : "5th level or lower, 1 action",
        )}
      {kind === "contingency" && step("It takes effect when", field("The condition", b, setB, "e.g. when I fall more than 20 ft; when I drop to 0 hit points", true))}
      {kind === "mouth" && (
        <>
          {step("On what", field("An object (not a creature)", c, setC, "A door, a statue, a ring…"))}
          {step("The message", <>{field("Up to 25 words", a, setA, "What it says", true)}{a.trim().split(/\s+/).filter(Boolean).length > 25 && <p className="warn">That's more than 25 words.</p>}</>)}
          {step("It speaks when", field("What it sees or hears within 30 ft", b, setB, "Someone opens the door…", true))}
        </>
      )}
      {kind === "alarm" && (
        <>
          {step("What it guards", <>{field("A door, a window, an area up to a 20-ft cube", a, setA)}{field("Who doesn't set it off", b, setB, "The creatures you name")}</>)}
          {step(
            "How it warns you",
            seg(
              [
                { id: "audible", label: "Audible (60 ft)" },
                { id: "mental", label: "Mental (1 mile)" },
              ],
              mode,
              setMode,
            ),
          )}
        </>
      )}
      {kind === "illusion" && (
        <>
          {step("Where", field("Up to a 30-ft cube within 120 ft", c, setC))}
          {step("The illusion", field("What it shows and sounds like", a, setA, "Up to 5 minutes", true))}
          {step("It plays when", field("What it sees or hears within 120 ft", b, setB, "Someone crosses the threshold…", true))}
        </>
      )}
      <button className="big primary wide" disabled={!ready} onClick={() => onDone(result)}>
        {ready ? `Cast ${spellName}` : why}
      </button>
      <button className="big wide" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

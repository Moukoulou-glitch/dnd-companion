import { VEIL } from "./shared/look";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Away } from "./useBesides";
import { besideRef, dmName, ownerOf, type BridgeCharacter, type Fight } from "@dnd/vtt-contract";
import { Conditions, HurtForm } from "./HurtForm";
import type { Changes } from "./useChanges";
import { FighterPart } from "./FightDm";
import { SentNote } from "./SentNote";
import { TurnChips } from "./TurnChips";
import { TokenHeight } from "./TokenHeight";
import { named } from "./RulerPanel";
import { imageUrl } from "./api";
import { PictureDialog } from "./PictureDialog";
import { PictureFrom } from "./PictureFrom";
import { GlowFields } from "./LightsPanel";
import { KINDS, kindOf } from "./shared/lights";
import { followsSize, LABEL_MAX, type NewToken, type TokenChange } from "./shared/table";
import { initials, type Shown } from "./TokenLayer";
import type { Books } from "./useNumbers";

const SIZE_NAMES: [number, string][] = [
  [0.5, "Tiny"],
  [1, "Small, Medium"],
  [2, "Large"],
  [3, "Huge"],
  [4, "Gargantuan"],
  [5, "5 squares"],
  [6, "6 squares"],
];

function Face({ campaign, token }: { campaign: string; token: Pick<Shown, "image" | "color" | "shape" | "name"> }) {
  return (
    <span className={`face ${token.shape}`} style={{ borderColor: token.color, color: token.color }}>
      {token.image ? <img src={imageUrl(campaign, token.image)} alt="" /> : initials(token.name) || "?"}
    </span>
  );
}

/** Everyone in the scene, who could join it, and a creature of the DM's own. */
export function TokensPanel({ campaign, tokens, characters, snapping, setSnapping, books, besides, placeBeside, add, select, close }: { books: Books; /** S1: those beside characters who aren't on the map. */ besides: Away[]; placeBeside: (all: Away[]) => Promise<void>; campaign: string; tokens: Shown[]; characters: BridgeCharacter[]; snapping: boolean; setSnapping: (on: boolean) => void; add: (t: Omit<NewToken, "x" | "y">) => Promise<void>; select: (id: string) => void; close: () => void }) {
  const [name, setName] = useState("");
  const [size, setSize] = useState(1);
  const [busy, setBusy] = useState(false);
  const away = characters.filter((c) => !tokens.some((t) => t.character === c.id));
  const run = async (all: Omit<NewToken, "x" | "y">[]) => {
    setBusy(true);
    try {
      for (const t of all) await add(t);
    } catch {
      /* said on the map */
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel" aria-label="Tokens">
      <div className="panel-head">
        <h2>Tokens</h2>
        <button className="plain" onClick={close}>
          Close
        </button>
      </div>
      {away.length > 0 && (
        <>
          <div className="panel-head">
            <h3>Characters not here yet</h3>
            {away.length > 1 && (
              <button className="plain" disabled={busy} onClick={() => void run(away.map((c) => ({ character: c.id })))}>
                Add all
              </button>
            )}
          </div>
          <ul className="who-list">
            {away.map((c) => (
              <li key={c.id}>
                <span className="grow">{c.name}</span>
                <button className="plain" disabled={busy} aria-label={`Add ${c.name}`} onClick={() => void run([{ character: c.id }])}>
                  Add
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {besides.length > 0 && (
        <>
          <h3>Beside them</h3>
          <ul className="who-list">
            {besides.map((b) => (
              <li key={b.id}>
                <span className="grow">
                  {b.name} <span className="muted small">{b.whose}</span>
                </span>
                <button
                  className="plain"
                  disabled={busy}
                  aria-label={`Place ${b.name}`}
                  onClick={() => {
                    setBusy(true);
                    void placeBeside([b]).finally(() => setBusy(false));
                  }}
                >
                  Place
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void run([{ label: name.trim(), size, color: "#c23b48" }]).then(() => setName(""));
        }}
      >
        <h3>Add a creature</h3>
        <input className="field" aria-label="Its name" placeholder="Name" maxLength={LABEL_MAX} value={name} onChange={(e) => setName(e.target.value)} />
        <div className="row top">
          <select className="field" aria-label="Its size" value={size} onChange={(e) => setSize(Number(e.target.value))}>
            {SIZE_NAMES.map(([n, text]) => (
              <option key={n} value={n}>
                {text}
              </option>
            ))}
          </select>
          <button className="btn" disabled={busy || !name.trim()}>
            Add
          </button>
        </div>
      </form>
      {tokens.length > 0 && (
        <>
          <h3>In this scene</h3>
          <ul className="who-list">
            {tokens.map((t) => (
              <li key={t.id}>
                <button className="who-pick" onClick={() => select(t.id)}>
                  <Face campaign={campaign} token={t} />
                  <span className="grow">{t.name}</span>
                  {t.hidden && <span className="muted small">Hidden</span>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <BookContent books={books} lacking={tokens.some((t) => t.numbers?.missing.length)} />
      <label className="row check">
        <input type="checkbox" checked={snapping} onChange={(e) => setSnapping(e.target.checked)} />
        <span>Tokens line up with the grid (hold Alt to place one freely)</span>
      </label>
    </section>
  );
}

/** The DM's own book files, on this computer only, as in the companion: some numbers need them. */
function BookContent({ books, lacking }: { books: Books; lacking: boolean | undefined }) {
  const pick = useRef<HTMLInputElement>(null);
  return (
    <>
      <h3>Book content</h3>
      <p>
        {books.files.length
          ? `${books.files.length === 1 ? books.files[0] : `${books.files.length} files`}, kept on this computer only.`
          : "Hit points and armor class are worked out here, on this computer. Load the same book file you use in the Companion, so that nothing from it is left out."}
      </p>
      {lacking && <p className="problem">Some characters use content that isn't loaded here. Their numbers may be off: select a token to see what's missing.</p>}
      {books.note && (
        <p role="status" className={books.bad ? "problem" : "fits"}>
          {books.note}
        </p>
      )}
      <div className="row">
        <button className={books.files.length ? "plain" : "btn"} onClick={() => pick.current?.click()}>
          {books.files.length ? "Load another" : "Load book file"}
        </button>
        {books.files.length > 0 && (
          <button className="plain" onClick={() => void books.clear()}>
            Remove
          </button>
        )}
        <input
          ref={pick}
          type="file"
          hidden
          multiple
          onChange={(e) => {
            void books.load([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </div>
    </>
  );
}

/** Those that count on the map. */
const SENSES = ["darkvision", "blindsight", "truesight", "devil's sight"];

function NumbersOf({ token, changes }: { token: Shown; changes: Changes }) {
  const n = token.numbers;
  if (!token.character) return null;
  if (token.floats !== undefined) return <p className="muted small">Its caster moves it, {token.floats} ft at a time. It has no hit points, and goes with its spell.</p>;
  if (token.unread) return <p className="problem">Its numbers can't be read here. Reload this page; if that doesn't help, open the character in the Companion.</p>;
  if (!n) return <p>Reading its numbers from the Companion…</p>;
  const who = token.character;
  return (
    <div className="numbers">
      <p className="big">
        <strong>
          {n.hp}
          {n.temp > 0 && <span className="temp"> + {n.temp}</span>} / {n.max}
        </strong>{" "}
        HP <strong>{n.ac}</strong> AC
      </p>
      <p>{n.classes}</p>
      <HurtForm typed act={(h) => changes.act(who, [{ name: token.name, character: who, change: h }])} />
      {n.turn && <TurnChips marks={{ action: n.turn.action > 0, bonus: n.turn.bonus, reaction: n.turn.reaction }} use={(kind, used) => void changes.act(who, [{ name: token.name, character: who, change: { do: "use", kind, used } }])} />}
      <SentNote changes={changes} on={who} />
      <Conditions on={n.conditions} set={(name, on) => void changes.act(who, [{ name: token.name, character: who, change: { do: "condition", name, on } }])} />
      {SENSES.some((s) => n.senses[s]) && <p>{SENSES.filter((s) => n.senses[s]).map((s) => `${s.replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase())} ${n.senses[s]} ft`).join(", ")}</p>}
      {n.senses[VEIL] && <p>See Invisibility</p>}
      {n.concentration && <p>Concentrating on {n.concentration}</p>}
      {n.missing.length > 0 && <p className="problem">These numbers may be off. Not loaded here: {n.missing.join(", ")}.</p>}
    </div>
  );
}

/** Ways not to be seen, and what truesight makes of them. */
function Unseen({ token, campaign, change }: { token: Shown; campaign: string; change: (c: TokenChange) => void }) {
  const [name, setName] = useState(token.truly?.name ?? "");
  const [file, setFile] = useState<File>();
  const pick = useRef<HTMLInputElement>(null);
  useEffect(() => setName(token.truly?.name ?? ""), [token.id, token.truly?.name]);
  const truly = token.truly ?? undefined;
  const byItself = !!token.character || !!token.fighter;
  return (
    <details open={!!(token.invisible || token.ethereal || truly)}>
      <summary>Unseen, or not what it seems</summary>
      {byItself ? (
        <p className="muted small">Invisible: with the condition, or a spell that gives it. Others see a faint shape, since they know where it is; if it hides, tick Hidden.</p>
      ) : (
        <label className="row check">
          <input type="checkbox" checked={!!token.invisible} onChange={(e) => change({ invisible: e.target.checked })} />
          <span>Invisible: others see a faint shape. If it hides too, tick Hidden</span>
        </label>
      )}
      <label className="row check">
        <input type="checkbox" checked={!!token.ethereal} onChange={(e) => change({ ethereal: e.target.checked })} />
        <span>On the Ethereal Plane: only truesight sees it</span>
      </label>
      <label className="stack">
        <span>Truesight sees</span>
        <select className="field" value={truly?.as ?? ""} onChange={(e) => change({ truly: e.target.value ? { as: e.target.value as "form" | "illusion", name: truly?.name ?? null, image: truly?.image ?? null } : null })}>
          <option value="">What everyone sees</option>
          <option value="form">Its true form</option>
          <option value="illusion">That it's an illusion</option>
        </select>
      </label>
      {truly?.as === "form" && (
        <>
          <label className="stack">
            <span>Its true name</span>
            <input className="field" value={name} maxLength={LABEL_MAX} placeholder={token.fighter?.trueName ?? "Name"} onChange={(e) => setName(e.target.value)} onBlur={() => (name.trim() || null) !== truly.name && change({ truly: { ...truly, name: name.trim() || null } })} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          </label>
          <div className="row picture-row">
            <Face campaign={campaign} token={{ ...token, image: truly.image, name: name || token.fighter?.trueName || token.name }} />
            <button className="plain" onClick={() => pick.current?.click()}>
              {truly.image ? "Change its picture" : "Add its picture"}
            </button>
            <input
              ref={pick}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                setFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
          <PictureFrom campaign={campaign} take={setFile} />
        </>
      )}
      {file && truly && <PictureDialog campaign={campaign} file={file} shape={token.shape} color={token.color} close={() => setFile(undefined)} done={(image) => (setFile(undefined), change({ truly: { ...truly, image } }))} />}
    </details>
  );
}

/** One token: its looks, whom it stands for. Each change shows at once and is kept by itself. */
export function TokenPanel({ campaign, token, here, pick: other, characters, change, copy, remove, close, eyes, setEyes, fight, changes, sharing, faces }: { /** The pictures the DM keeps for it in the companion. */ faces?: ReactNode; /** By what it may be where others are, when its sheet or stat block says. */ sharing?: string | undefined; /** Who else is in the same place. */ here: Shown[]; pick: (id: string) => void; changes: Changes; fight: Fight | null; eyes?: boolean; setEyes?: (on: boolean) => void; campaign: string; token: Shown; characters: BridgeCharacter[]; change: (c: TokenChange) => void; copy: () => void; remove: () => void; close: () => void }) {
  const [label, setLabel] = useState(token.label ?? "");
  const [file, setFile] = useState<File>();
  const pick = useRef<HTMLInputElement>(null);
  useEffect(() => setLabel(token.label ?? ""), [token.id, token.label]);
  const keepLabel = () => {
    const v = label.trim() || null;
    if (v !== token.label) change({ label: v });
  };
  const monsters = fight?.order.filter((f) => f.kind === "monster") ?? [];
  const beside = token.character !== null && !!besideRef(token.character);
  const gone = token.character !== null && !characters.some((c) => c.id === ownerOf(token.character!));
  return (
    <section className="panel" aria-label={`Token: ${token.name}`}>
      <div className="panel-head">
        <h2>{token.name}</h2>
        <button className="plain" onClick={close}>
          Close
        </button>
      </div>
      <div className="row picture-row">
        <Face campaign={campaign} token={token} />
        <button className="plain" onClick={() => pick.current?.click()}>
          {token.image ? "Change picture" : "Add a picture"}
        </button>
        {token.image && (
          <button className="plain" onClick={() => change({ image: null, face: { by: "own", slot: null, base: null } })}>
            Take off
          </button>
        )}
        <input
          ref={pick}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            setFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      <PictureFrom key={token.id} campaign={campaign} take={setFile} anywhere />
      {faces}
      {here.length > 0 && (
        <div className="chips" role="group" aria-label="In the same place">
          <span className="muted small">Also here:</span>
          {here.map((t) => (
            <button key={t.id} type="button" className="chip" onClick={() => other(t.id)}>
              {named(t)}
            </button>
          ))}
        </div>
      )}
      <NumbersOf token={token} changes={changes} />
      {token.fighter && <FighterPart key={token.fighter.key} f={token.fighter} changes={changes} />}
      <label className="stack">
        <span>Stands for</span>
        <select className="field" value={token.character ?? ""} onChange={(e) => change({ character: e.target.value || null })}>
          <option value="">A creature of yours</option>
          {beside && !gone && (
            <option value={token.character!}>
              {token.numbers?.of?.name ?? token.name}, beside {characters.find((c) => c.id === ownerOf(token.character!))!.name}
            </option>
          )}
          {gone && <option value={token.character!}>A character no longer in this campaign</option>}
          {characters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {!token.character && monsters.length > 0 && (
        <label className="stack">
          <span>In the combat</span>
          <select className="field" value={token.fighter?.key ?? ""} onChange={(e) => change({ monster: e.target.value || null })}>
            <option value="">Not in it</option>
            {monsters.map((f) => (
              <option key={f.key} value={f.key}>
                {dmName(f, f.name)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="stack">
        <span>Label</span>
        <input className="field" value={label} maxLength={LABEL_MAX} placeholder={token.character ? "The character's name" : "Name"} onChange={(e) => setLabel(e.target.value)} onBlur={keepLabel} onKeyDown={(e) => e.key === "Enter" && keepLabel()} />
        {token.fighter && <span className="muted small">{token.label === token.fighter.name.slice(0, LABEL_MAX).trim() ? "What players see. It follows its name in the combat." : "What players see: a name of yours. Empty it to follow its name in the combat."}</span>}
      </label>
      <label className="stack">
        <span>Size</span>
        <select className="field" value={followsSize(token) ? "own" : token.size} onChange={(e) => change(e.target.value === "own" ? { fixed: false } : { size: Number(e.target.value), fixed: true })}>
          {token.character && <option value="own">{beside ? "As it is in the Companion" : "As the character"}: {(SIZE_NAMES.find(([n]) => n === (token.numbers?.size ?? token.size))?.[1] ?? "") + (token.numbers?.sizeWhy.length ? ` (${token.numbers.sizeWhy.join(", ")})` : "")}</option>}
          {SIZE_NAMES.map(([n, text]) => (
            <option key={n} value={n}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <TokenHeight token={token} set={(height) => change({ height })} />
      <div className="row">
        <label className="stack grow">
          <span>Shape</span>
          <select className="field" value={token.shape} onChange={(e) => change({ shape: e.target.value as "circle" | "square" })}>
            <option value="circle">Circle</option>
            <option value="square">Square</option>
          </select>
        </label>
        <label className="stack">
          <span>Ring</span>
          <input type="color" value={token.color} onChange={(e) => change({ color: e.target.value.toLowerCase() })} />
        </label>
      </div>
      <label className="stack">
        <span>Carries a light</span>
        <select
          className="field"
          value={token.glow ? (kindOf(token.glow) ?? "own") : ""}
          onChange={(e) => change({ glow: KINDS.find((k) => k.name === e.target.value)?.glow ?? null })}
        >
          <option value="">No</option>
          {token.glow && !kindOf(token.glow) && <option value="own">Its own</option>}
          {KINDS.map((k) => (
            <option key={k.name}>{k.name}</option>
          ))}
        </select>
      </label>
      {token.glow && (
        <div className="numbers">
          <GlowFields glow={token.glow} change={(glow) => change({ glow })} />
          {token.glow.angle !== undefined && token.glow.angle < 360 && <p className="muted small">It turns the way its bearer moves.</p>}
        </div>
      )}
      <label className="row">
        <span className="grow">Turn</span>
        <input type="range" min={0} max={345} step={15} value={token.rotation} onChange={(e) => change({ rotation: Number(e.target.value) })} />
      </label>
      <label className="row check">
        <input type="checkbox" checked={token.hidden} onChange={(e) => change({ hidden: e.target.checked })} />
        <span>{token.character ? "Hidden from the others (its own player still sees it)" : "Hidden from players"}</span>
      </label>
      {sharing ? (
        <p className="muted small">It may end its turn where others are: {sharing}.</p>
      ) : (
        <label className="row check">
          <input type="checkbox" checked={!!token.shares} onChange={(e) => change({ shares: e.target.checked })} />
          <span>May end its turn where others are (Incorporeal Movement, a swarm)</span>
        </label>
      )}
      <Unseen token={token} campaign={campaign} change={change} />
      {setEyes && (
        <label className="row check">
          <input type="checkbox" checked={!!eyes} onChange={(e) => setEyes(e.target.checked)} />
          <span>Try out what it sees (only on your screen). Ctrl+L</span>
        </label>
      )}
      <div className="ask-do">
        <button className="plain" onClick={remove}>
          Delete
        </button>
        <button className="btn" onClick={copy}>
          Duplicate
        </button>
      </div>
      {file && (
        <PictureDialog
          campaign={campaign}
          file={file}
          shape={token.shape}
          color={token.color}
          close={() => setFile(undefined)}
          done={(image) => {
            setFile(undefined);
            change({ image, face: { by: "own", slot: null, base: null } });
          }}
        />
      )}
    </section>
  );
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { NOTE_MAX, type CalendarDef, type Character, type Note, type OperationType } from "@dnd/schema";
import { MITHIOLOGIO, MITHIOLOGIO_URL, calendarName, formatReal, formatWorld, formatWorldDay, fromDate, hoursPerDay, monthsOf, parseWorld, toDate, type CalendarKind } from "../calendar";
import type { SessionCampaign } from "../cloud";
import { useLongPress } from "../longPress";
import { plainText } from "../markdown";
import { isRecap, replaces, sendRecap, withRecaps, type RecapDraft } from "../recaps";
import { CountLine, today } from "./Sessions";
import { NumberStep } from "./Adjust";
import { Markdown, MarkdownHelp } from "./Markdown";

type Act = (type: OperationType, payload: unknown, label: string) => unknown;

export const NOTE_COLORS: { id: string; label: string }[] = [
  { id: "none", label: "No colour" },
  { id: "red", label: "Red" },
  { id: "gold", label: "Gold" },
  { id: "green", label: "Green" },
  { id: "teal", label: "Teal" },
  { id: "blue", label: "Blue" },
  { id: "purple", label: "Purple" },
];

const PARTS: { key: "traits" | "ideals" | "bonds" | "flaws"; label: string; hint: string }[] = [
  { key: "traits", label: "Personality traits", hint: "Habits, manners, how you talk" },
  { key: "ideals", label: "Ideals", hint: "What you believe in" },
  { key: "bonds", label: "Bonds", hint: "Who and what you're tied to" },
  { key: "flaws", label: "Flaws", hint: "Weaknesses, vices, fears" },
];

/** A text box that saves when you leave it (and shows that it did). */
function SavedText({ value, onSave, rows, label, placeholder, big }: { value: string; onSave: (v: string) => void; rows: number; label: string; placeholder?: string; big?: boolean }) {
  const [text, setText] = useState(value);
  const [last, setLast] = useState(value);
  if (last !== value) {
    setLast(value);
    setText(value);
  }
  return (
    <textarea
      className={`story-text${big ? " big" : ""}`}
      rows={rows}
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onSave(text)}
    />
  );
}

/** Lines of `text` that hold `q`, for search results. */
function snippets(text: string, q: string): string[] {
  if (!q) return [];
  return text
    .split(/\n+/)
    .filter((l) => l.toLowerCase().includes(q))
    .slice(0, 3)
    .map((l) => (l.length > 160 ? `${l.slice(0, 157)}…` : l));
}

/** How the notes are put in order. */
export type NoteOrder = "written" | "world" | "session";

/** A note's in-world moment: its minutes, or read back from its date text (older notes). */
export function noteMinutes(n: Note, cal: Character["story"]["calendar"]): number | undefined {
  return n.gameMinutes ?? (n.gameDate ? parseWorld(n.gameDate, cal.kind, cal.custom) : undefined);
}

/**
 * Notes in groups under a heading: newest written first (pinned on top), by
 * in-world day (latest day first, earliest note of the day first), or by
 * session (latest first). Notes without that date go last.
 */
export function groupNotes(notes: Note[], order: NoteOrder, cal: Character["story"]["calendar"]): { label: string; notes: Note[] }[] {
  if (order === "written") {
    const sorted = [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
    return sorted.length ? [{ label: "", notes: sorted }] : [];
  }
  const groups = new Map<string, { label: string; key: number; notes: Note[] }>();
  const none: Note[] = [];
  for (const n of notes) {
    let key: number | undefined;
    let label = "";
    if (order === "world") {
      const m = noteMinutes(n, cal);
      if (m !== undefined) {
        const perDay = hoursPerDay(cal.kind, cal.custom) * 60;
        key = Math.floor(m / perDay);
        label = formatWorldDay(m, cal.kind, cal.custom);
      }
    } else if (n.session !== undefined) {
      key = n.session;
      label = `Session ${n.session}`;
    }
    if (key === undefined) {
      none.push(n);
      continue;
    }
    const g = groups.get(String(key)) ?? { label, key, notes: [] };
    g.notes.push(n);
    groups.set(String(key), g);
  }
  const within = (a: Note, b: Note) =>
    order === "world" ? (noteMinutes(a, cal) ?? 0) - (noteMinutes(b, cal) ?? 0) || (a.createdAt ?? "").localeCompare(b.createdAt ?? "") : (a.createdAt ?? "").localeCompare(b.createdAt ?? "");
  const out = [...groups.values()].sort((a, b) => b.key - a.key).map((g) => ({ label: g.label, notes: g.notes.sort(within) }));
  if (none.length) out.push({ label: order === "world" ? "No in-world date" : "No session", notes: none.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")) });
  return out;
}

/** Highlights `q` in `text`. */
function Mark({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      <Mark text={text.slice(i + q.length)} q={q} />
    </>
  );
}

/**
 * The Backstory page: who you are (traits, ideals, bonds, flaws), your story,
 * notes by session with colours and real dates, and the in-world date.
 */
export function BackstoryTab({ c, act, recaps = [], unread, dm, camp, openNote, editRecap, editAsked, onSaid }: {
  c: Character;
  act: Act;
  /** L7: the DM's session recaps for this character's campaign, shown among the notes. */
  recaps?: Note[];
  unread?: Set<string>;
  /** The DM is looking. */
  dm?: boolean;
  /** The DM: the character's campaign, to send a recap to all of it. */
  camp?: SessionCampaign;
  /** A note opened to read. */
  openNote: (id: string) => void;
  /** The DM: a recap opened to change. */
  editRecap: (id: string) => void;
  /** "Edit" pressed while reading a note: that note opens here to change. */
  editAsked?: { id: string; at: number };
  onSaid?: (text: string) => void;
}) {
  const story = c.story;
  const cal = story.calendar;
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const [colour, setColour] = useState<string>("all");
  const [sessionOnly, setSessionOnly] = useState(false);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [order, setOrder] = useState<NoteOrder>("written");
  const [editStory, setEditStory] = useState(false);
  const every = useMemo(() => withRecaps(c.notes, recaps), [c.notes, recaps]);
  const list = useRef<HTMLDivElement>(null);
  const edit = (id: string) => setEditing(id);
  const askedAt = editAsked?.at;
  useEffect(() => {
    if (!editAsked || Date.now() - editAsked.at > 3000) return;
    setQ("");
    setColour("all");
    setSessionOnly(false);
    setEditing(editAsked.id);
    const t = setTimeout(() => list.current?.querySelector(".editing")?.scrollIntoView({ block: "center" }), 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askedAt]);

  const notes = useMemo(
    // Dates count for the search too: "Δανάη", "Session 4" or "Oct 2026" finds the notes of that day.
    () =>
      every.filter(
        (n) =>
          (colour === "all" || n.category === colour) &&
          (!sessionOnly || n.session === story.session) &&
          (!needle || [n.title, n.body, n.gameDate ?? "", n.session !== undefined ? `session ${n.session}` : "", formatReal(n.createdAt), n.byDm ? "by DM" : "", isRecap(n) ? "recap" : ""].join("\n").toLowerCase().includes(needle)),
      ),
    [every, colour, sessionOnly, needle, story.session],
  );
  const groups = useMemo(() => groupNotes(notes, order, cal), [notes, order, cal]);

  const found = needle
    ? [...PARTS.map((p) => ({ label: p.label, lines: snippets(story[p.key], needle) })), { label: "Backstory", lines: snippets(story.backstory, needle) }].filter((x) => x.lines.length)
    : [];

  return (
    <main className="backstory">
      <input className="search" type="search" placeholder="Search your story and notes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search your story and notes" />
      {/* The page is long: straight to a part of it (the notes, with the fights' summaries, are at the bottom). */}
      {!needle && (
        <nav className="jump-chips" aria-label="Go to">
          {[
            ["bs-world", "In the world"],
            ["bs-who", "Who you are"],
            ["bs-story", "Backstory"],
            ["bs-notes", `Notes${every.length ? ` (${every.length})` : ""}`],
          ].map(([id, label]) => (
            <button key={id} className="chip" onClick={() => document.getElementById(id!)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
              {label}
            </button>
          ))}
        </nav>
      )}
      {needle && (
        <section>
          <h2>Found</h2>
          {found.length === 0 && notes.length === 0 && <p className="note">Nothing matches “{q.trim()}”.</p>}
          {found.map((f) => (
            <div className="found" key={f.label}>
              <div className="row-sub">{f.label}</div>
              {f.lines.map((l, i) => (
                <p key={i}>
                  <Mark text={l} q={needle} />
                </p>
              ))}
            </div>
          ))}
          {notes.length > 0 && <p className="note">{notes.length === 1 ? "1 note" : `${notes.length} notes`} below.</p>}
        </section>
      )}

      <WorldTime c={c} act={act} />

      {!needle && (
        <>
          <section id="bs-who">
            <h2>Who you are</h2>
            {PARTS.map((p) => (
              <label className="story-field" key={p.key}>
                <span className="row-title">{p.label}</span>
                <span className="row-sub">{p.hint}</span>
                <SavedText value={story[p.key]} rows={3} label={p.label} onSave={(v) => act("setStory", { [p.key]: v }, `${p.label} saved.`)} />
              </label>
            ))}
          </section>

          <section id="bs-story">
            <h2>Backstory</h2>
            {story.backstory.trim() && !editStory ? (
              <>
                <Markdown className="story-view" text={story.backstory} />
                <button className="big wide" onClick={() => setEditStory(true)}>
                  Edit your backstory
                </button>
                <p className="note">{plainText(story.backstory).split(/\s+/).filter(Boolean).length} words.</p>
              </>
            ) : (
              // Writing keeps the box open (a save doesn't switch to the formatted view) until Done.
              <div onFocus={() => setEditStory(true)}>
                <SavedText value={story.backstory} rows={10} big label="Backstory" placeholder="Where you come from, what happened, why you adventure…" onSave={(v) => act("setStory", { backstory: v }, "Backstory saved.")} />
                <MarkdownHelp />
                <p className="note">Saved when you tap outside the box.</p>
                {editStory && (
                  <button className="big wide" onClick={() => setEditStory(false)}>
                    Done
                  </button>
                )}
              </div>
            )}
          </section>
        </>
      )}

      <section id="bs-notes">
        <h2>Notes</h2>
        <div className="group">
          <NumberStep label="Session" sub="New notes go to this session" value={story.session} min={0} max={9999} onChange={(n) => act("setStory", { session: n }, `Session ${n}.`)} />
        </div>
        <div className="note-filters" role="group" aria-label="Show notes">
          <button className="chip" aria-pressed={colour === "all" && !sessionOnly} onClick={() => (setColour("all"), setSessionOnly(false))}>
            All
          </button>
          <button className="chip" aria-pressed={sessionOnly} onClick={() => setSessionOnly(!sessionOnly)}>
            Session {story.session}
          </button>
          {recaps.length > 0 && (
            <button className="chip recap-chip" aria-pressed={colour === "recap"} onClick={() => setColour(colour === "recap" ? "all" : "recap")}>
              Recaps
            </button>
          )}
          {NOTE_COLORS.filter((x) => x.id !== "none").map((x) => (
            <button key={x.id} className={`chip swatch ${x.id}`} aria-label={x.label} aria-pressed={colour === x.id} onClick={() => setColour(colour === x.id ? "all" : x.id)} />
          ))}
        </div>
        <div className="segmented small three" role="radiogroup" aria-label="Order of the notes">
          {(
            [
              ["written", "Newest"],
              ["world", "In-world date"],
              ["session", "Session"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} role="radio" aria-checked={order === k} onClick={() => setOrder(k)}>
              {l}
            </button>
          ))}
        </div>
        {editing === "new" ? (
          <NoteEditor c={c} act={act} dm={!!dm} {...(camp ? { camp } : {})} {...(onSaid ? { onSaid } : {})} done={() => setEditing(null)} />
        ) : (
          <button className="big primary wide" onClick={() => setEditing("new")}>
            New note
          </button>
        )}
        <div className="notes-list" ref={list}>
          {groups.map((g) => (
            <div className="note-group" key={g.label || "all"}>
              {g.label && <h3 className="note-group-head">{g.label}</h3>}
              {g.notes.map((n) =>
                editing === n.id ? (
                  <NoteEditor key={n.id} c={c} act={act} dm={!!dm} note={n} done={() => setEditing(null)} />
                ) : (
                  <NoteCard key={n.id} n={n} needle={needle} isNew={!!unread?.has(n.id)} read={() => openNote(n.id)} {...(isRecap(n) ? (dm ? { edit: () => editRecap(n.id) } : {}) : { edit: () => edit(n.id) })} />
                ),
              )}
            </div>
          ))}
          {notes.length === 0 && !needle && <p className="note">No notes{colour !== "all" || sessionOnly ? " like that" : " yet"}.</p>}
        </div>
      </section>
    </main>
  );
}

/** The quill that writes a line under a recap's title, and the DM's wax seal pressed at its end (once, as it comes into view). */
function QuillAndSeal() {
  const box = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!box.current || typeof IntersectionObserver === "undefined") return setOn(true);
    const o = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && (setOn(true), o.disconnect()), { threshold: 0.6 });
    o.observe(box.current);
    return () => o.disconnect();
  }, []);
  return (
    <div className={`quill-line${on ? " on" : ""}`} ref={box} aria-hidden="true">
      <svg className="quill-ink" viewBox="0 0 300 16" preserveAspectRatio="none">
        <path pathLength={1} d="M2 10C30 3 44 14 72 9S118 4 140 9s34 5 60 1s44-6 62-1s22 3 34-1" />
      </svg>
      <span className="quill-track">
        <svg className="quill" viewBox="0 0 32 32">
          <path className="quill-feather" d="M5 27C9 14 17 5 29 3c1 9-6 18-17 20z" />
          <path className="quill-shaft" d="M3 30C8 21 15 13 24 8" />
        </svg>
      </span>
      <span className="wax-seal">DM</span>
    </div>
  );
}

/** Its dates and who it's from. */
function NoteMeta({ n }: { n: Note }) {
  return (
    <div className="note-meta">
      {n.byDm && <span className="by-dm">by DM</span>}
      {n.gameDate && <span>In the world: {n.gameDate}</span>}
      {n.session !== undefined && <span>Session {n.session}</span>}
      {n.createdAt && <span>{formatReal(n.createdAt)}</span>}
      {n.updatedAt && n.updatedAt !== n.createdAt && <span>edited {formatReal(n.updatedAt)}</span>}
    </div>
  );
}

/**
 * One note: the start of its text formatted (links open), its dates. A tap opens it to read; holding it (or a
 * right-click) opens it to change, and so does its Edit button.
 */
function NoteCard({ n, needle, isNew, read, edit }: { n: Note; needle: string; isNew: boolean; read: () => void; edit?: () => void }) {
  // A long note fades out at the bottom (open it for the rest); a short one doesn't.
  const box = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  const recap = isRecap(n);
  const press = useLongPress(read, edit ?? read);
  useLayoutEffect(() => {
    const el = box.current?.querySelector(".note-body");
    setCut(!!el && el.scrollHeight > el.clientHeight + 2);
  }, [n.body, needle]);
  return (
    <article className={`note-card ${n.category}${isNew ? " unread" : ""}`} ref={box} {...press}>
      <div className="note-head">
        {n.pinned && <span aria-label="Pinned">📌 </span>}
        <b>
          <button className="note-open" aria-label={`Read ${n.title || "note"}`}>
            <Mark text={n.title || "Untitled"} q={needle} />
          </button>
        </b>
        {isNew && <span className="note-new">New</span>}
        {edit && (
          <button
            className="link note-edit"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              edit();
            }}
            aria-label={`Edit ${n.title || "note"}`}
          >
            Edit
          </button>
        )}
      </div>
      {recap && <QuillAndSeal />}
      {n.body && <Markdown className={`note-body${needle ? "" : " clamp"}${cut ? " cut" : ""}`} text={n.body} highlight={needle} />}
      <NoteMeta n={n} />
    </article>
  );
}

/**
 * A note open to read, in its own panel: the whole text, larger; Edit at hand at the bottom. The DM can send one
 * of a campaign's character to the whole campaign as that session's recap.
 */
export function NoteView({ n, edit, camp, onSent }: { n: Note; edit?: () => void; camp?: SessionCampaign; onSent: (said: string) => void }) {
  const recap = isRecap(n);
  return (
    <div className={`note-view ${n.category}`}>
      {recap && <QuillAndSeal />}
      <NoteMeta n={n} />
      {n.body.trim() ? <Markdown className="note-reading" text={n.body} /> : <p className="note">Nothing written in it.</p>}
      {(edit || (camp && !recap)) && (
        <div className="note-view-bar">
          {camp && !recap && n.body.trim() && (
            <SendToAll camp={camp} draft={{ title: n.title.trim(), body: n.body, session: n.session ?? 1, ...(n.gameDate ? { inGame: n.gameDate } : {}), ...(n.createdAt ? { playedOn: n.createdAt.slice(0, 10) } : {}) }} onSent={onSent} />
          )}
          {edit && (
            <button className="big primary" onClick={edit}>
              Edit
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** "Send to all 4": the words as the session's recap, in the notes of the whole campaign. Asks first if one is there already. */
function SendToAll({ camp, draft, onSent }: { camp: SessionCampaign; draft: RecapDraft; onSent: (said: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [err, setErr] = useState<string>();
  const old = replaces(camp, draft);
  const n = camp.characters.length;
  const go = async () => {
    if (old && !sure) return setSure(true);
    setBusy(true);
    const e = await sendRecap(camp, draft);
    setBusy(false);
    if (e) return setErr(e);
    onSent(`The recap of session ${draft.session} is in the notes of ${n} character${n === 1 ? "" : "s"} (${camp.campaign}).`);
  };
  return (
    <button className="big recap-send" disabled={busy || !draft.body.trim() || draft.body.length > NOTE_MAX} onClick={() => void go()}>
      {busy ? "Sending…" : sure ? `Replace session ${draft.session}'s recap` : `Send to all ${n} as recap`}
      <span className="sub">{err ?? (sure ? `“${old?.title || `Session ${draft.session}`}” is there now` : `${camp.campaign}, session ${draft.session}`)}</span>
    </button>
  );
}

/** Writing or changing a note. New notes get the real date and time, the session and the in-world date. */
function NoteEditor({ c, act, note, dm, camp, onSaid, done }: { c: Character; act: Act; note?: Note; dm: boolean; camp?: SessionCampaign; onSaid?: (text: string) => void; done: () => void }) {
  // The DM's words stay as the DM wrote them (the DM can change them).
  const fixed = !!note && (!!note.fromDm || (!!note.byDm && !dm));
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [category, setCategory] = useState(note?.category ?? "none");
  const [pinned, setPinned] = useState(note?.pinned ?? false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const cal = c.story.calendar;
  // The in-world moment it's about: now for a new note; a note's own can be moved or taken away.
  const startMinutes = note ? noteMinutes(note, cal) : cal.minutes;
  const [when, setWhen] = useState<number | undefined>(startMinutes);
  const [dateText, setDateText] = useState<string | undefined>(note ? note.gameDate : formatWorld(cal.minutes, cal.kind, cal.custom));
  const [picking, setPicking] = useState(false);
  const save = () => {
    if (!title.trim() && !body.trim()) return done();
    if (note) {
      const moved = when !== startMinutes || dateText !== note.gameDate;
      const date = moved ? (when !== undefined ? { gameDate: formatWorld(when, cal.kind, cal.custom), gameMinutes: when } : dateText ? {} : { gameDate: null, gameMinutes: null }) : {};
      act("updateNote", { id: note.id, ...(fixed ? {} : { title: title.trim(), body }), category, pinned, ...date }, "Note saved.");
    } else
      act(
        "addNote",
        { title: title.trim(), body, category, pinned, session: c.story.session, ...(when !== undefined ? { gameDate: formatWorld(when, cal.kind, cal.custom), gameMinutes: when } : {}) },
        "Note added.",
      );
    done();
  };
  return (
    <div className={`note-card editing ${category}`}>
      {note && fixed ? (
        <>
          <div className="row-title">{note.title}</div>
          <p className="note">{note.fromDm ? "From your DM's Sending" : "Written by your DM"}: its words can't be changed. Colour, pin and date are yours.</p>
        </>
      ) : (
        <>
          <input className="search" placeholder="Title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} aria-label="Note title" autoFocus={!note} />
          <textarea className="story-text" rows={6} placeholder="What happened, who you met, what to remember…" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Note" />
          {body.length > 1000 && <CountLine n={body.length} max={NOTE_MAX} />}
          <MarkdownHelp />
        </>
      )}
      <div className="row note-date">
        <div className="row-main">
          <div className="row-title">In-world date</div>
          <div className="row-sub">{when !== undefined ? formatWorld(when, cal.kind, cal.custom) : dateText ? `${dateText} (not on this calendar)` : "None"}</div>
        </div>
        <button className="link" onClick={() => setPicking(!picking)}>
          {picking ? "Close" : "Change"}
        </button>
        {(when !== undefined || dateText) && (
          <button
            className="link"
            onClick={() => {
              setWhen(undefined);
              setDateText(undefined);
              setPicking(false);
            }}
          >
            Clear
          </button>
        )}
      </div>
      {picking && (
        <DatePicker
          cal={cal}
          initial={when ?? cal.minutes}
          action="Use this date"
          onSet={(m) => {
            setWhen(m);
            setDateText(formatWorld(m, cal.kind, cal.custom));
            setPicking(false);
          }}
        />
      )}
      <div className="note-filters" role="radiogroup" aria-label="Colour">
        {NOTE_COLORS.map((x) => (
          <button key={x.id} className={`chip swatch ${x.id}`} role="radio" aria-label={x.label} aria-checked={category === x.id} onClick={() => setCategory(x.id)} />
        ))}
        <label className="pin">
          <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} /> Pin
        </label>
      </div>
      {note && (
        <p className="note">
          Written {formatReal(note.createdAt)}
          {note.session !== undefined ? `, session ${note.session}` : ""}.
        </p>
      )}
      <div className="big-actions">
        {note &&
          (confirmDelete ? (
            <button
              className="big damage"
              onClick={() => {
                act("removeNote", { id: note.id }, "Note deleted.");
                done();
              }}
            >
              Delete it
            </button>
          ) : (
            <button className="big" onClick={() => setConfirmDelete(true)}>
              Delete
            </button>
          ))}
        <button className="big" onClick={done}>
          Cancel
        </button>
        <button className="big primary" onClick={save} disabled={!fixed && body.length > NOTE_MAX}>
          {camp ? `Save for ${c.name} only` : "Save"}
        </button>
      </div>
      {camp && (
        <SendToAll
          camp={camp}
          draft={{ title: title.trim(), body, session: c.story.session, ...(when !== undefined ? { inGame: formatWorld(when, cal.kind, cal.custom) } : {}), playedOn: today() }}
          onSent={(said) => {
            onSaid?.(said);
            done();
          }}
        />
      )}
    </div>
  );
}

/** The date and time in the world, moved on by hand, by rests, or set directly. */
function WorldTime({ c, act }: { c: Character; act: Act }) {
  const cal = c.story.calendar;
  const [setting, setSetting] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const d = toDate(cal.minutes, cal.kind, cal.custom);
  const perDay = hoursPerDay(cal.kind, cal.custom) * 60;
  const add = (m: number, label: string) => act("setCalendar", { add: m }, `${label}: ${formatWorld(Math.max(0, cal.minutes + m), cal.kind, cal.custom)}.`);
  return (
    <section className="world-time" id="bs-world">
      <h2>In the world</h2>
      <div className="world-date">
        <div className="world-day">
          {d.weekday}, {d.day} {d.monthName}
        </div>
        <div className="world-year">
          Year {d.year}
          {d.era ? ` ${d.era}` : ""} · {String(d.hour).padStart(2, "0")}:{String(d.minute).padStart(2, "0")}
        </div>
        {d.season && <div className="row-sub">{d.season}</div>}
        <div className="row-sub">{calendarName(cal.kind, cal.custom)}</div>
      </div>
      {cal.campaign ? (
        <p className="note">Your DM keeps this campaign's date and calendar. Rests don't move it; “time passes” still runs your effects' timers.</p>
      ) : (
      <>
      <div className="time-buttons">
        <button className="chip" onClick={() => add(-perDay, "A day back")}>
          −1 day
        </button>
        <button className="chip" onClick={() => add(-60, "An hour back")}>
          −1 h
        </button>
        <button className="chip" onClick={() => add(10, "10 minutes")}>
          +10 min
        </button>
        <button className="chip" onClick={() => add(60, "An hour")}>
          +1 h
        </button>
        <button className="chip" onClick={() => add(480, "8 hours")}>
          +8 h
        </button>
        <button className="chip" onClick={() => add(perDay, "A day")}>
          +1 day
        </button>
      </div>
      <label className="row">
        <div className="row-main">
          <div className="row-title">Rests move the clock</div>
          <div className="row-sub">A short rest adds 1 hour, a long rest 8, and “time passes” what you set</div>
        </div>
        <input type="checkbox" checked={cal.followRests} onChange={(e) => act("setCalendar", { followRests: e.target.checked }, e.target.checked ? "Rests move the clock." : "The clock moves only by hand.")} />
      </label>
      <div className="big-actions">
        <button className="big" onClick={() => setSetting(!setting)}>
          Set the date
        </button>
        <button className="big" onClick={() => setChoosing(!choosing)}>
          Calendar
        </button>
      </div>
      {setting && (
        <DatePicker
          cal={cal}
          initial={cal.minutes}
          action="Set"
          onSet={(m) => {
            act("setCalendar", { minutes: m }, `Now ${formatWorld(m, cal.kind, cal.custom)}.`);
            setSetting(false);
          }}
        />
      )}
      {choosing && <ChooseCalendar c={c} act={act} done={() => setChoosing(false)} />}
      </>
      )}
    </section>
  );
}

/** A date and time on the character's calendar. */
export function DatePicker({ cal, initial, action, onSet }: { cal: Character["story"]["calendar"]; initial: number; action: string; onSet: (minutes: number) => void }) {
  const now = toDate(initial, cal.kind, cal.custom);
  const [v, setV] = useState({ year: now.year, month: now.month, day: now.day, hour: now.hour, minute: now.minute });
  const months = monthsOf(cal.kind, cal.custom);
  const hours = hoursPerDay(cal.kind, cal.custom);
  return (
    <div className="group set-date">
      <NumberStep label="Year" value={v.year} min={1} max={99999} onChange={(n) => setV({ ...v, year: n })} />
      <div className="row">
        <div className="row-main row-title">Month</div>
        <select className="search" value={v.month} onChange={(e) => setV({ ...v, month: Number(e.target.value) })} aria-label="Month" style={{ maxWidth: 200 }}>
          {months.map((m, i) => (
            <option key={i} value={i}>
              {m.name}
            </option>
          ))}
        </select>
      </div>
      <NumberStep label="Day" value={v.day} min={1} max={months[v.month]?.days ?? 31} onChange={(n) => setV({ ...v, day: n })} />
      <NumberStep label="Hour" value={v.hour} min={0} max={hours - 1} onChange={(n) => setV({ ...v, hour: n })} />
      <NumberStep label="Minute" value={v.minute} min={0} max={59} onChange={(n) => setV({ ...v, minute: n })} />
      <div className="big-actions">
        <button className="big primary" onClick={() => onSet(fromDate(v, cal.kind, cal.custom))}>
          {action}
        </button>
      </div>
    </div>
  );
}

function ChooseCalendar({ c, act, done }: { c: Character; act: Act; done: () => void }) {
  const cal = c.story.calendar;
  const [kind, setKind] = useState<CalendarKind>(cal.kind);
  const [custom, setCustom] = useState<CalendarDef>(
    cal.custom ?? { name: "", months: Array.from({ length: 12 }, (_, i) => ({ name: `Month ${i + 1}`, days: 30 })), weekdays: ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5", "Day 6", "Day 7"], hoursPerDay: 24 },
  );
  const [monthsText, setMonthsText] = useState(custom.months.map((m) => `${m.name}, ${m.days}`).join("\n"));
  const [weekText, setWeekText] = useState(custom.weekdays.join(", "));
  useEffect(() => {
    const months = monthsText
      .split("\n")
      .map((l) => /^(.+?)[,;:]\s*(\d+)\s*$/.exec(l.trim()))
      .filter((m): m is RegExpExecArray => !!m)
      .map((m) => ({ name: m[1]!.trim().slice(0, 40), days: Math.max(1, Math.min(400, Number(m[2]))) }));
    const weekdays = weekText
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 20);
    setCustom((cur) => ({ ...cur, ...(months.length ? { months } : {}), ...(weekdays.length ? { weekdays } : {}) }));
  }, [monthsText, weekText]);
  const apply = () => {
    // Keep the same moment when the calendar changes shape; Mithiologio starts where the table's Fantasy Calendar is.
    const start = kind === "mithiologio" && cal.kind !== "mithiologio" ? fromDate(MITHIOLOGIO.start, "mithiologio") : undefined;
    const today = new Date();
    const normalStart = kind === "normal" && cal.kind !== "normal" ? fromDate({ year: today.getFullYear(), month: today.getMonth(), day: today.getDate(), hour: 12, minute: 0 }, "normal") : undefined;
    act(
      "setCalendar",
      { kind, ...(kind === "custom" ? { custom: { ...custom, name: custom.name.trim() || "Custom calendar" } } : {}), ...(start !== undefined ? { minutes: start } : normalStart !== undefined ? { minutes: normalStart } : {}) },
      `Calendar: ${calendarName(kind, custom)}.`,
    );
    done();
  };
  return (
    <div className="choose-calendar">
      <div className="segmented small three" role="radiogroup" aria-label="Calendar">
        <button role="radio" aria-checked={kind === "normal"} onClick={() => setKind("normal")}>
          Normal
        </button>
        <button role="radio" aria-checked={kind === "mithiologio"} onClick={() => setKind("mithiologio")}>
          Μηθειολόγιο
        </button>
        <button role="radio" aria-checked={kind === "custom"} onClick={() => setKind("custom")}>
          Custom
        </button>
      </div>
      {kind === "normal" && <p className="note">Twelve months and a seven-day week, like ours. Starts from today's date.</p>}
      {kind === "mithiologio" && (
        <p className="note">
          The table's calendar: 16 months of 30 days, a seven-day week (Πέρια to Σόλωνα), five seasons, years “Μετά Σχίσματος”. Starts at 25 Δανάη 521, 20:30, where{" "}
          <a href={MITHIOLOGIO_URL} target="_blank" rel="noreferrer">
            the Fantasy Calendar
          </a>{" "}
          stands; set the date if it has moved on.
        </p>
      )}
      {kind === "custom" && (
        <>
          <input className="search" placeholder="Calendar name" value={custom.name} maxLength={60} onChange={(e) => setCustom({ ...custom, name: e.target.value })} aria-label="Calendar name" />
          <label className="story-field">
            <span className="row-title">Months</span>
            <span className="row-sub">One per line: name, days</span>
            <textarea className="story-text" rows={6} value={monthsText} onChange={(e) => setMonthsText(e.target.value)} aria-label="Months" />
          </label>
          <label className="story-field">
            <span className="row-title">Days of the week</span>
            <span className="row-sub">Separated by commas</span>
            <input className="search" value={weekText} onChange={(e) => setWeekText(e.target.value)} aria-label="Days of the week" />
          </label>
          <div className="group">
            <NumberStep label="Hours in a day" value={custom.hoursPerDay} min={1} max={100} onChange={(n) => setCustom({ ...custom, hoursPerDay: n })} />
          </div>
          <input className="search" placeholder="Era after the year (optional)" value={custom.era ?? ""} maxLength={60} onChange={(e) => {
              const { era: _old, ...rest } = custom;
              setCustom(e.target.value ? { ...rest, era: e.target.value } : rest);
            }} aria-label="Era" />
          <p className="note">
            {custom.months.length} months, {custom.months.reduce((t, m) => t + m.days, 0)} days a year, {custom.weekdays.length}-day week.
          </p>
        </>
      )}
      <div className="big-actions">
        <button className="big primary" onClick={apply}>
          Use it
        </button>
      </div>
    </div>
  );
}

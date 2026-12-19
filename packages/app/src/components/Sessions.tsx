import { useEffect, useState } from "react";
import { AdminApi, MessagesApi, type CampaignClock, type CampaignSession, type SessionFields } from "../cloud";
import { formatWorldDay } from "../calendar";
import { Markdown, MarkdownHelp } from "./Markdown";

const admin = new AdminApi();
const players = new MessagesApi();

/** "Session 3 · The pond" */
export function sessionName(s: Pick<CampaignSession, "number" | "title">): string {
  return `Session ${s.number}${s.title ? ` · ${s.title}` : ""}`;
}

/** The dates under a session's name: the real day played and the in-game date. */
function datesOf(s: CampaignSession): string {
  return [s.playedOn && `Played ${s.playedOn}`, s.inGame && `In game: ${s.inGame}`].filter(Boolean).join(" · ");
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A markdown box with Write / Preview. */
function NotesBox({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint: string }) {
  const [preview, setPreview] = useState(false);
  return (
    <div className="session-notes">
      <div className="session-notes-head">
        <strong>{label}</strong>
        <div className="segmented" role="radiogroup" aria-label={`${label}: write or preview`}>
          <button role="radio" aria-checked={!preview} onClick={() => setPreview(false)}>Write</button>
          <button role="radio" aria-checked={preview} onClick={() => setPreview(true)}>Preview</button>
        </div>
      </div>
      <div className="row-sub">{hint}</div>
      {preview ? (
        value.trim() ? <Markdown text={value} className="session-preview" /> : <p className="note">Nothing written yet.</p>
      ) : (
        <textarea className="search" aria-label={label} rows={8} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Markdown: # headings, **bold**, *italic*, - lists" />
      )}
    </div>
  );
}

/** One session open for editing: its number, title, dates and both notes. */
function SessionEditor({ s, onSaved, onDeleted, onClose }: { s: CampaignSession; onSaved: (s: CampaignSession) => void; onDeleted: () => void; onClose: () => void }) {
  const [f, setF] = useState({ number: String(s.number), title: s.title, playedOn: s.playedOn, inGame: s.inGame, publicNotes: s.publicNotes, gmNotes: s.gmNotes ?? "" });
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const n = Number(f.number);
  const numberOk = f.number.trim() !== "" && Number.isInteger(n) && n >= 0;
  const changed = String(s.number) !== f.number || s.title !== f.title || s.playedOn !== f.playedOn || s.inGame !== f.inGame || s.publicNotes !== f.publicNotes || (s.gmNotes ?? "") !== f.gmNotes;
  const save = async () => {
    setBusy(true);
    const fields: SessionFields = { number: n, title: f.title, playedOn: f.playedOn, inGame: f.inGame, publicNotes: f.publicNotes, gmNotes: f.gmNotes };
    const r = await admin.saveSession(s.id, fields);
    setBusy(false);
    if ("error" in r) return setMsg({ text: r.error, bad: true });
    setMsg({ text: "Saved." });
    onSaved(r);
  };
  return (
    <div className="session-editor">
      <div className="session-fields">
        <label>
          <span className="row-sub">Number</span>
          <input className="search" type="number" min={0} inputMode="numeric" aria-label="Session number" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} />
        </label>
        <label>
          <span className="row-sub">Title</span>
          <input className="search" aria-label="Session title" value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} />
        </label>
        <label>
          <span className="row-sub">Played on</span>
          <input className="search" type="date" aria-label="Played on" value={f.playedOn} onChange={(e) => setF({ ...f, playedOn: e.target.value })} />
        </label>
        <label>
          <span className="row-sub">In-game date</span>
          <input className="search" aria-label="In-game date" value={f.inGame} maxLength={200} onChange={(e) => setF({ ...f, inGame: e.target.value })} />
        </label>
      </div>
      {!numberOk && <p className="note danger-text">The number is a whole number, 0 or more.</p>}
      <NotesBox label="Public notes" hint="Your players read these in their app (Sessions)." value={f.publicNotes} onChange={(v) => setF({ ...f, publicNotes: v })} />
      <NotesBox label="GM notes" hint="Only you see these. They are never sent to a player." value={f.gmNotes} onChange={(v) => setF({ ...f, gmNotes: v })} />
      <MarkdownHelp />
      {msg && <p className={`note${msg.bad ? " danger-text" : ""}`}>{msg.text}</p>}
      <div className="admin-row">
        <button className="chip" disabled={busy || !numberOk || !changed} onClick={() => void save()}>Save</button>
        <button className="chip" onClick={onClose}>{changed ? "Close without saving" : "Close"}</button>
        {!sure ? (
          <button className="chip danger-text" onClick={() => setSure(true)}>Delete…</button>
        ) : (
          <button
            className="chip danger-text"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await admin.deleteSession(s.id);
              setBusy(false);
              if ("error" in r) return setMsg({ text: r.error, bad: true });
              onDeleted();
            }}
          >
            Delete {sessionName(s)} for good
          </button>
        )}
      </div>
    </div>
  );
}

/** The DM's sessions of one campaign (in its card under Admin → Campaigns). */
export function CampaignSessions({ campaign, clock }: { campaign: string; clock?: CampaignClock }) {
  const [list, setList] = useState<CampaignSession[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const r = await admin.sessions(campaign);
    if ("error" in r) return setMsg({ text: r.error, bad: true });
    setList(r.sessions);
  };
  useEffect(() => {
    void load();
  }, [campaign]);
  const add = async () => {
    setBusy(true);
    const r = await admin.newSession(campaign, { playedOn: today(), ...(clock ? { inGame: formatWorldDay(clock.minutes, clock.kind, clock.custom) } : {}) });
    setBusy(false);
    if ("error" in r) return setMsg({ text: r.error, bad: true });
    setMsg({ text: `New session added: change its number, dates or title below.` });
    setList((l) => [r, ...(l ?? [])].sort((a, b) => b.number - a.number || b.createdAt - a.createdAt));
    setOpenId(r.id);
  };
  return (
    <details className="campaign-sessions">
      <summary>Sessions{list ? ` (${list.length})` : ""}</summary>
      {msg && <p className={`note${msg.bad ? " danger-text" : ""}`}>{msg.text}</p>}
      <button className="chip" disabled={busy || !list} onClick={() => void add()}>
        + New session{list ? ` (${(list.reduce((m, s) => Math.max(m, s.number), 0) || 0) + 1})` : ""}
      </button>
      {list && !list.length && <p className="note">No sessions yet. A new one takes the next number, today's date and the campaign clock's date; you can change all three.</p>}
      {list?.map((s) =>
        openId === s.id ? (
          <SessionEditor
            key={s.id}
            s={s}
            onSaved={(n) => setList((l) => (l ?? []).map((x) => (x.id === n.id ? n : x)).sort((a, b) => b.number - a.number || b.createdAt - a.createdAt))}
            onDeleted={() => {
              setOpenId(null);
              setMsg({ text: `${sessionName(s)} deleted.` });
              setList((l) => (l ?? []).filter((x) => x.id !== s.id));
            }}
            onClose={() => setOpenId(null)}
          />
        ) : (
          <button key={s.id} className="row session-row" onClick={() => setOpenId(s.id)}>
            <div className="row-main">
              <div className="row-title">{sessionName(s)}</div>
              <div className="row-sub">{datesOf(s) || "No dates"}{s.gmNotes ? " · GM notes" : ""}</div>
            </div>
          </button>
        ),
      )}
    </details>
  );
}

/** The players' Sessions page: their campaigns' sessions, newest first, with the public notes only. */
export function PlayerSessions({ characterId }: { characterId?: string }) {
  const [data, setData] = useState<{ campaign: string; characters: string[]; sessions: CampaignSession[] }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    void players.mySessions().then((r) => ("error" in r ? setErr(r.error) : setData(r.campaigns)));
  }, []);
  if (err) return <p className="note danger-text">{err}</p>;
  if (!data) return <p className="note">Loading the sessions…</p>;
  // This character's campaign first.
  const camps = [...data].sort((a, b) => Number(!!characterId && b.characters.includes(characterId)) - Number(!!characterId && a.characters.includes(characterId)));
  if (!camps.length) return <p className="note">None of your characters is in a campaign yet: your DM adds them.</p>;
  return (
    <div className="player-sessions">
      {camps.map((c) => (
        <section key={c.campaign}>
          {camps.length > 1 && <h3 className="level-head">{c.campaign}</h3>}
          {!c.sessions.length && <p className="note">{c.campaign}: no sessions written up yet.</p>}
          {c.sessions.map((s, i) => (
            <details key={s.id} className="session-card" open={i === 0}>
              <summary>
                <span className="row-title">{sessionName(s)}</span>
                {datesOf(s) && <span className="row-sub"> {datesOf(s)}</span>}
              </summary>
              {s.publicNotes.trim() ? <Markdown text={s.publicNotes} /> : <p className="note">No notes for this session.</p>}
            </details>
          ))}
        </section>
      ))}
    </div>
  );
}

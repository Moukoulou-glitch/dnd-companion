import { useEffect, useState } from "react";
import { AdminApi, MessagesApi, type AdminCampaign, type CampaignClock, type CampaignSession, type SessionFields } from "../cloud";
import { formatWorldDay } from "../calendar";
import { RECAP_MAX, recapsChanged, unsaved } from "../recaps";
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

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const num = (n: number) => n.toLocaleString("el-GR");

/** How long a text is, against the most it can be. */
export function CountLine({ n, max }: { n: number; max: number }) {
  return (
    <div className={`row-sub count-line${n > max ? " danger-text" : ""}`} role={n > max ? "alert" : undefined}>
      {num(n)} / {num(max)} characters{n > max ? `: ${num(n - max)} too many` : ""}
    </div>
  );
}

/** A markdown box with Write / Preview. */
function NotesBox({ label, value, onChange, hint, max, rows = 8, focus }: { label: string; value: string; onChange: (v: string) => void; hint: string; max: number; rows?: number; focus?: boolean }) {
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
        <textarea className="search" aria-label={label} rows={rows} value={value} autoFocus={!!focus} onChange={(e) => onChange(e.target.value)} placeholder="Write it, or paste it from Obsidian (Markdown and callouts work)" />
      )}
      <CountLine n={value.length} max={max} />
    </div>
  );
}

const GM_MAX = 100_000;
const people = (n: number) => `${n} character${n === 1 ? "" : "s"}`;

/**
 * One session written or changed: the recap first, then its number, title and dates. "Send" puts the recap in the
 * notes of every character of the campaign at once; "Save draft" keeps it to the DM. What's typed is kept on this
 * device until it's saved, whatever closes the panel.
 */
export function SessionEditor({ campaign, members, s, start, onDone, onDeleted, onClose }: { campaign: string; members: { id: string; name: string }[]; s?: CampaignSession; start?: SessionFields; onDone: (s: CampaignSession, said: string) => void; onDeleted?: () => void; onClose: () => void }) {
  const from = { number: String(s?.number ?? start?.number ?? 1), title: s?.title ?? "", playedOn: s?.playedOn ?? start?.playedOn ?? "", inGame: s?.inGame ?? start?.inGame ?? "", publicNotes: s?.publicNotes ?? "", gmNotes: s?.gmNotes ?? "" };
  const key = s ? s.id : `new:${campaign}`;
  const [back] = useState(() => unsaved.get<typeof from>(key));
  const [f, setForm] = useState<typeof from>(back ?? from);
  const [restored, setRestored] = useState(!!back);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const setF = (v: typeof from) => {
    setForm(v);
    unsaved.set(key, v);
  };
  const n = Number(f.number);
  const numberOk = f.number.trim() !== "" && Number.isInteger(n) && n >= 0;
  const changed = (Object.keys(from) as (keyof typeof from)[]).some((k) => from[k] !== f[k]);
  const fits = f.publicNotes.length <= RECAP_MAX && f.gmNotes.length <= GM_MAX;
  const sent = !!s && !s.draft;
  const save = async (draft: boolean) => {
    setBusy(true);
    setMsg(null);
    const fields: SessionFields = { ...f, number: n, draft };
    const r = s ? await admin.saveSession(s.id, fields) : await admin.newSession(campaign, fields);
    setBusy(false);
    if ("error" in r) return setMsg(r.error);
    unsaved.set(key, undefined);
    recapsChanged();
    const has = !!r.publicNotes.trim();
    onDone(r, draft ? (sent ? `${sessionName(r)} taken back: only you see it.` : `${sessionName(r)} saved as a draft.`) : has ? `${sessionName(r)}: ${sent ? "updated in the notes of" : "sent to"} ${people(members.length)}.` : `${sessionName(r)} saved.`);
  };
  return (
    <div className="session-editor">
      {restored && (
        <p className="note">
          What you hadn't saved is back.{" "}
          <button
            className="link"
            onClick={() => {
              setForm(from);
              unsaved.set(key, undefined);
              setRestored(false);
            }}
          >
            Discard it
          </button>
        </p>
      )}
      <NotesBox label="Recap" hint={members.length ? `Goes in the notes of: ${members.map((m) => m.name).join(", ")}.` : "No character has this campaign's tag yet."} value={f.publicNotes} max={RECAP_MAX} rows={12} focus={!s} onChange={(v) => setF({ ...f, publicNotes: v })} />
      <div className="session-fields">
        <label>
          <span className="row-sub">Session</span>
          <input className="search" type="number" min={0} inputMode="numeric" aria-label="Session number" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} />
        </label>
        <label>
          <span className="row-sub">Title</span>
          <input className="search" aria-label="Session title" placeholder={numberOk ? `Session ${n}` : ""} value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} />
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
      <details className="gm-notes" open={!!from.gmNotes || undefined}>
        <summary>GM notes (only you)</summary>
        <NotesBox label="GM notes" hint="Never sent to a player." value={f.gmNotes} max={GM_MAX} onChange={(v) => setF({ ...f, gmNotes: v })} />
      </details>
      <MarkdownHelp />
      <div className="session-send">
        {msg && <p className="note danger-text" role="alert">{msg}</p>}
        <button className="big primary wide" disabled={busy || !numberOk || !fits || (sent && !changed)} onClick={() => void save(false)}>
          {busy ? "Sending…" : !f.publicNotes.trim() ? "Save" : sent ? `Update it for ${people(members.length)}` : `Send to ${people(members.length)}`}
        </button>
        <div className="admin-row">
          {!sent && <button className="chip" disabled={busy || !numberOk || !fits || (!!s && !changed)} onClick={() => void save(true)}>Save draft</button>}
          {sent && <button className="chip" disabled={busy || !numberOk || !fits} onClick={() => void save(true)}>Take it back</button>}
          <button className="chip" onClick={onClose}>Close</button>
          {s && onDeleted && (!sure ? (
            <button className="chip danger-text" onClick={() => setSure(true)}>Delete…</button>
          ) : (
            <button
              className="chip danger-text"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const r = await admin.deleteSession(s.id);
                setBusy(false);
                if ("error" in r) return setMsg(r.error);
                unsaved.set(key, undefined);
                recapsChanged();
                onDeleted();
              }}
            >
              Delete {sessionName(s)} for good
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const newestFirst = (a: CampaignSession, b: CampaignSession) => b.number - a.number || b.createdAt - a.createdAt;

/** The DM's sessions of one campaign: a new recap, and the ones before with whether they were sent. */
export function SessionList({ campaign, members, clock }: { campaign: string; members: { id: string; name: string }[]; clock?: CampaignClock }) {
  const [list, setList] = useState<CampaignSession[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => {
    let here = true;
    void admin.sessions(campaign).then((r) => {
      if (!here) return;
      if ("error" in r) setMsg({ text: r.error, bad: true });
      else setList(r.sessions);
    });
    return () => {
      here = false;
    };
  }, [campaign]);
  const next = (list ?? []).reduce((m, s) => Math.max(m, s.number), 0) + 1;
  const done = (r: CampaignSession, said: string) => {
    setMsg({ text: said });
    setList((l) => [r, ...(l ?? []).filter((x) => x.id !== r.id)].sort(newestFirst));
    setOpenId(null);
  };
  if (!list) return msg ? <p className="note danger-text">{msg.text}</p> : <p className="note">Loading the sessions…</p>;
  return (
    <div className="session-list">
      {msg && <p className={`note${msg.bad ? " danger-text" : ""}`} role="status">{msg.text}</p>}
      {openId === "new" ? (
        <SessionEditor campaign={campaign} members={members} start={{ number: next, playedOn: today(), ...(clock ? { inGame: formatWorldDay(clock.minutes, clock.kind, clock.custom) } : {}) }} onDone={done} onClose={() => setOpenId(null)} />
      ) : (
        <button className="big primary wide" onClick={() => setOpenId("new")}>
          New recap: session {next}
          {unsaved.get(`new:${campaign}`) ? <span className="sub">One you hadn't finished is waiting</span> : null}
        </button>
      )}
      {!list.length && openId !== "new" && <p className="note">No sessions yet. A new one takes the next number, today's date and the campaign clock's date; you can change all three.</p>}
      {list.map((s) =>
        openId === s.id ? (
          <SessionEditor
            key={s.id}
            campaign={campaign}
            members={members}
            s={s}
            onDone={done}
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
              <div className="row-sub">{[datesOf(s), s.gmNotes ? "GM notes" : ""].filter(Boolean).join(" · ") || "No dates"}</div>
            </div>
            <span className={`session-state${s.draft ? " draft" : ""}`}>{s.draft ? "Draft" : s.publicNotes.trim() ? "✓ Sent" : "No recap"}</span>
          </button>
        ),
      )}
    </div>
  );
}

/** The same, folded away in the campaign's card under Admin → Campaigns. */
export function CampaignSessions({ campaign, members, clock }: { campaign: string; members: { id: string; name: string }[]; clock?: CampaignClock }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="campaign-sessions" onToggle={(e) => e.target === e.currentTarget && setOpen(e.currentTarget.open)}>
      <summary>Sessions and recaps</summary>
      {open && <SessionList campaign={campaign} members={members} {...(clock ? { clock } : {})} />}
    </details>
  );
}

const LAST = "dm-sessions-campaign";
/** The DM's Sessions page: every campaign (the one of the character shown first, else the last one used). */
export function DmSessions({ characterId }: { characterId?: string }) {
  const [camps, setCamps] = useState<AdminCampaign[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pick, setPick] = useState<string>();
  useEffect(() => {
    void admin.campaigns().then((r) => ("error" in r ? setErr(r.error) : setCamps(r.campaigns)));
  }, []);
  if (err) return <p className="note danger-text">{err}</p>;
  if (!camps) return <p className="note">Loading the campaigns…</p>;
  if (!camps.length) return <p className="note">No campaigns yet: give characters a Campaign tag (Admin, Characters).</p>;
  let last: string | null = null;
  try {
    last = localStorage.getItem(LAST);
  } catch {
    /* fine */
  }
  const cp = camps.find((c) => c.name === pick) ?? camps.find((c) => c.characters.some((x) => x.id === characterId)) ?? camps.find((c) => c.name === last) ?? camps[0]!;
  return (
    <div className="dm-sessions">
      {camps.length > 1 && (
        <div className="note-filters" role="radiogroup" aria-label="Campaign">
          {camps.map((c) => (
            <button
              key={c.name}
              className="chip"
              role="radio"
              aria-checked={c.name === cp.name}
              onClick={() => {
                setPick(c.name);
                try {
                  localStorage.setItem(LAST, c.name);
                } catch {
                  /* fine */
                }
              }}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}
      <SessionList key={cp.name} campaign={cp.name} members={cp.characters} {...(cp.clock ? { clock: cp.clock } : {})} />
    </div>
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

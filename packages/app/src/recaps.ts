import { awake } from "./frame";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Note } from "@dnd/schema";
import { NOTE_MAX } from "@dnd/schema";
import { AdminApi, MessagesApi, type CampaignSession, type SessionCampaign, type SessionFields } from "./cloud";

/**
 * L7: the DM's session recaps. Each is kept once, on the account's server, and shows among the notes of every
 * character in its campaign: nothing is copied into the characters, so a correction reaches everyone and a
 * character's save doesn't grow. This device keeps the last ones it got, to read them offline.
 */
export const RECAP_MAX = NOTE_MAX;
const CHANGED = "dnd-recaps";
const api = new MessagesApi();
const admin = new AdminApi();

const read = <T,>(key: string): T | undefined => {
  try {
    const t = localStorage.getItem(key);
    return t ? (JSON.parse(t) as T) : undefined;
  } catch {
    return undefined;
  }
};
const write = (key: string, v: unknown) => {
  try {
    if (v === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* No room or private mode: they're fetched again next time. */
  }
};

/** Something about the sessions changed here (sent, saved, deleted): the notes take it at once. */
export const recapsChanged = () => window.dispatchEvent(new Event(CHANGED));

export interface Recaps {
  campaigns: SessionCampaign[];
  /** Recaps not opened on this device yet (by note id). */
  unread: Set<string>;
  markRead: (noteId: string) => void;
}

const RECAP_ID = "recap:";
export const isRecap = (n: Pick<Note, "id">) => n.id.startsWith(RECAP_ID);
export const sessionIdOf = (n: Pick<Note, "id">) => n.id.slice(RECAP_ID.length);

/** The recaps a character's campaign has, as notes (a draft, or a session with no recap written, isn't one). */
export function recapNotes(campaigns: SessionCampaign[], characterId: string): Note[] {
  const camp = campaigns.find((c) => c.characters.includes(characterId));
  return (camp?.sessions ?? [])
    .filter((s) => !s.draft && s.publicNotes.trim())
    .map((s) => {
      const at = new Date(s.sentAt ?? s.createdAt).toISOString();
      return { id: `${RECAP_ID}${s.id}`, category: "recap", title: s.title || `Session ${s.number}`, body: s.publicNotes, pinned: false, createdAt: at, updatedAt: at, session: s.number, ...(s.inGame ? { gameDate: s.inGame } : {}), byDm: true };
    });
}

const same = (a: string, b: string) => a.replace(/\r\n?/g, "\n").trim() === b.replace(/\r\n?/g, "\n").trim();
/**
 * The character's notes with the campaign's recaps. A copy of a recap put in the notes by hand (the same text; or
 * the DM's own note of that session with the same title) isn't shown twice; it stays saved.
 */
export function withRecaps(notes: Note[], recaps: Note[]): Note[] {
  if (!recaps.length) return notes;
  const copy = (n: Note) => recaps.some((r) => same(n.body, r.body) || (!!n.byDm && !!n.title.trim() && n.session === r.session && same(n.title, r.title)));
  return [...notes.filter((n) => !copy(n)), ...recaps];
}

/** The recaps of my characters' campaigns, asked for every 30 seconds (mostly answered "the same still"). */
export function useRecaps(on: boolean, account: string | undefined, dm: boolean, arrived: (fresh: CampaignSession[]) => void): Recaps {
  const [campaigns, setCampaigns] = useState<SessionCampaign[]>([]);
  const [readIds, setReadIds] = useState<string[]>([]);
  const v = useRef<string>();
  const busy = useRef(false);
  const again = useRef(false);
  const said = useRef(arrived);
  said.current = arrived;
  const kept = `recaps:${account ?? ""}`;
  const seenKey = `recaps-read:${account ?? ""}`;
  const toldKey = `recaps-told:${account ?? ""}`;
  useEffect(() => {
    const k = account ? read<{ v: string; campaigns: SessionCampaign[] }>(kept) : undefined;
    v.current = k?.v;
    setCampaigns(k?.campaigns ?? []);
    setReadIds(account ? (read<string[]>(seenKey) ?? []) : []);
  }, [account, kept, seenKey]);
  const refresh = useCallback(async () => {
    if (!on || !account) return;
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    try {
      const r = await api.sessionsSince(v.current);
      if ("error" in r || r.same || !r.campaigns) return;
      v.current = r.v;
      setCampaigns(r.campaigns);
      write(kept, { v: r.v, campaigns: r.campaigns });
      if (dm) return;
      // Told once on this device that a recap came.
      const sent = r.campaigns.flatMap((c) => c.sessions.filter((s) => s.publicNotes.trim()));
      const told = new Set(read<string[]>(toldKey) ?? []);
      const fresh = sent.filter((s) => !told.has(s.id));
      if (fresh.length) {
        write(toldKey, [...told, ...fresh.map((s) => s.id)]);
        said.current(fresh);
      }
    } finally {
      busy.current = false;
      if (again.current) {
        again.current = false;
        void refresh();
      }
    }
  }, [on, account, dm, kept, toldKey]);
  useEffect(() => {
    if (!on) return;
    void refresh();
    const every = setInterval(() => awake() && void refresh(), 30_000);
    const visible = () => document.visibilityState === "visible" && void refresh();
    const changed = () => void refresh();
    document.addEventListener("visibilitychange", visible);
    window.addEventListener(CHANGED, changed);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener(CHANGED, changed);
    };
  }, [on, refresh]);
  const markRead = (id: string) =>
    setReadIds((was) => {
      if (was.includes(id)) return was;
      const next = [...was, id];
      write(seenKey, next);
      return next;
    });
  const unread = new Set(dm ? [] : campaigns.flatMap((c) => c.sessions.map((s) => `${RECAP_ID}${s.id}`)).filter((id) => !readIds.includes(id)));
  return { campaigns, unread, markRead };
}

/** What the DM sends as a recap from a note (or straight from the note editor). */
export interface RecapDraft {
  title: string;
  body: string;
  session: number;
  inGame?: string;
  playedOn?: string;
}
/** The campaign's session with that number that already has a recap with other words: sending replaces it. */
export const replaces = (camp: SessionCampaign, d: RecapDraft) => camp.sessions.find((s) => s.number === d.session && s.publicNotes.trim() && !same(s.publicNotes, d.body));

/** Sends a recap to a whole campaign: into its session of that number, or a new one. Returns an error's text. */
export async function sendRecap(camp: SessionCampaign, d: RecapDraft): Promise<string | undefined> {
  // The sessions as they are now, not as this device last heard.
  const now = await admin.sessions(camp.campaign);
  if ("error" in now) return now.error;
  const had = now.sessions.find((s) => s.number === d.session);
  const fields: SessionFields = { title: d.title, publicNotes: d.body, draft: false, ...(d.inGame ? { inGame: d.inGame } : {}), ...(d.playedOn && !had?.playedOn ? { playedOn: d.playedOn } : {}) };
  const r = had ? await admin.saveSession(had.id, fields) : await admin.newSession(camp.campaign, { ...fields, number: d.session });
  if ("error" in r) return r.error;
  recapsChanged();
  return undefined;
}

/** A recap being written, kept on this device until it's saved: closing the panel or the app loses nothing. */
export const unsaved = {
  get: <T,>(key: string) => read<T>(`recap-unsaved:${key}`),
  set: (key: string, v: unknown) => write(`recap-unsaved:${key}`, v),
};

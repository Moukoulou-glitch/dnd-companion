import { useEffect, useRef, useState } from "react";
import { api, imageUrl, type ApiError } from "./api";
import { DocView, toHeading, type Follow } from "./DocView";
import { Thumb } from "./HandoutsPanel";
import { NotePage, daysLeft } from "./NotePage";
import { findIn } from "./shared/doc";
import type { Note, SeenHandout } from "./shared/handouts";
import { asError } from "./useLoaded";
import { useRoom } from "./useRoom";
import { useSearch } from "./useSearch";
import { useWords } from "./useWords";

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

const VIEWS = { all: "All", given: "From your DM", mine: "Yours", trash: "Trash" } as const;
type View = keyof typeof VIEWS;
/** One in the list. `when`: given, or last written. */
type Entry = { id: string; name: string; when: number } & ({ note: Note; handout?: undefined } | { handout: SeenHandout; note?: undefined });

/** A player's journal: what they've been given so far, and their own notes. Between sessions too. */
export default function PlayerJournal({ campaign, one, at }: { campaign: string; /** The one open, from the address. */ one: string | undefined; at: string | undefined }) {
  const [told, setTold] = useState<{ handouts: SeenHandout[]; notes: Note[] }>();
  const [name, setName] = useState("");
  const [q, setQ] = useState("");
  const [view, setView] = useState<View>("all");
  const [byName, setByName] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError>();
  const room = useRoom(campaign, (m) => {
    if (m.type === "handouts") setTold({ handouts: m.all.flatMap((h) => ("to" in h ? [] : [h])), notes: m.notes ?? [] });
  });
  useEffect(() => {
    const stop = new AbortController();
    api.campaign(campaign, stop.signal).then((r) => setName(r.campaign.name), () => undefined);
    return () => stop.abort();
  }, [campaign]);
  const handouts = told?.handouts ?? [];
  const notes = told?.notes ?? [];
  const live = notes.filter((n) => n.trashed === null);
  const given = handouts.map((h): Entry => ({ id: h.id, name: h.name, when: h.given, handout: h }));
  const mine = live.map((n): Entry => ({ id: n.id, name: n.name, when: n.edited, note: n }));
  const all = [...given, ...mine];
  const binned = notes.filter((n) => n.trashed !== null);
  const hits = useSearch(campaign, q, all);
  const now: View = view === "trash" && !binned.length ? "all" : view;
  const shown = now === "trash" ? binned.map((n): Entry => ({ id: n.id, name: n.name, when: n.trashed!, note: n })) : now === "given" ? given : now === "mine" ? mine : all;
  const sorted = [...shown].sort((a, b) => (byName ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) : b.when - a.when));
  const chosen = handouts.find((h) => h.id === one);
  const note = notes.find((n) => n.id === one);
  const follow: Follow = (id, at) => void (location.hash = addressOf(campaign, id, at));
  const desk = useRef<HTMLElement>(null);
  const ready = !!told;
  useEffect(() => {
    if (one && ready && matchMedia("(max-width: 800px)").matches) desk.current?.scrollIntoView();
  }, [one, ready]);
  const write = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const n = await api.addNote(campaign, "Note");
      setQ("");
      if (now !== "mine") setView("all");
      follow(n.id);
    } catch (e) {
      setError(asError(e));
    } finally {
      setBusy(false);
    }
  };
  const row = (e: Entry, under?: string) => (
    <li key={e.id}>
      <a className={e.id === one ? "paper on" : "paper"} href={addressOf(campaign, e.id)} aria-current={e.id === one ? "page" : undefined}>
        {e.handout ? (
          <Thumb campaign={campaign} handout={e.handout} />
        ) : (
          <span className="thumb" title="Your note">
            <span aria-hidden="true">✎</span>
          </span>
        )}
        <span className="grow">
          {e.name}
          <span className="muted small block">{under || (e.handout ? day(e.when) : now === "trash" && !hits ? `${daysLeft(e.when)} days left` : `Yours, ${day(e.when)}`)}</span>
        </span>
      </a>
    </li>
  );
  return (
    <div className="journal">
      <aside className="library" aria-label="Your journal">
        <div className="library-head">
          <a href={`#/c/${campaign}`} title="Back to the campaign" aria-label="Back to the campaign">
            ←
          </a>
          <h1>{name ? `${name}: journal` : "Journal"}</h1>
        </div>
        {room.error && (
          <p className="problem" role="alert">
            {room.error.message}
          </p>
        )}
        {error && (
          <p className="problem" role="alert">
            {error.message}
          </p>
        )}
        {!room.live && !room.error && told && <p className="muted small">Connecting again…</p>}
        {!told && !room.error && <p className="muted">Opening your journal…</p>}
        {told && (
          <div className="row">
            <button className="btn" disabled={busy} onClick={() => void write()}>
              New note
            </button>
          </div>
        )}
        {told && !all.length && <p className="muted">Nothing yet. What your DM gives you stays here, and so do your own notes.</p>}
        {told && (all.length > 0 || binned.length > 0) && (
          <>
            <input className="field" type="search" placeholder="Search names and words" aria-label="Search your journal" value={q} onChange={(e) => setQ(e.target.value)} />
            {!hits && (
              <>
                <div className="views" role="group" aria-label="Which ones">
                  {(Object.keys(VIEWS) as View[]).map(
                    (v) =>
                      (v !== "trash" || binned.length > 0) && (
                        <button key={v} aria-pressed={now === v} onClick={() => setView(v)}>
                          {VIEWS[v]}
                        </button>
                      ),
                  )}
                </div>
                <label className="row check">
                  <input type="checkbox" checked={byName} onChange={(e) => setByName(e.target.checked)} />
                  <span>By name, not the newest first</span>
                </label>
              </>
            )}
            {hits?.length === 0 && <p className="muted">Nothing has all of these words.</p>}
            <ul className="papers">{hits ? hits.map(({ handout: e, bit }) => row(e, bit)) : sorted.map((e) => row(e))}</ul>
          </>
        )}
      </aside>
      <main className="desk" ref={desk}>
        {note ? (
          <div className="desk-page" key={note.id}>
            <NotePage campaign={campaign} note={note} notes={notes} handouts={handouts} follow={follow} gone={() => void (location.hash = addressOf(campaign))} />
          </div>
        ) : chosen ? (
          <Reading key={chosen.id} campaign={campaign} handout={chosen} from={all.filter((e) => e.id !== chosen.id && (e.handout ?? e.note).links.includes(chosen.id))} at={at} q={hits ? q : ""} follow={follow} />
        ) : (
          told && all.length > 0 && <p className="muted desk-empty">{one ? "You don't have that page any more." : "Pick something to read, or write a note."}</p>
        )}
      </main>
    </div>
  );
}
/** A page's address in the journal. */
export const addressOf = (campaign: string, id?: string, at?: string) => `#/c/${campaign}/journal${id ? `/${id}${at ? `~${encodeURIComponent(at)}` : ""}` : ""}`;

function Reading({ campaign, handout: h, from, at, q, follow }: { campaign: string; handout: SeenHandout; /** Those that link to it. */ from: { id: string; name: string }[]; at: string | undefined; q: string; follow: Follow }) {
  const { words, lost, again } = useWords(campaign, h);
  const box = useRef<HTMLElement>(null);
  const shown = !!words;
  useEffect(() => {
    if (at && shown) toHeading(box.current, at);
  }, [at, shown]);
  // Opened from a search: to where it was found.
  useEffect(() => {
    if (!q || at || !shown) return;
    const first = q.trim().split(/\s+/)[0]!;
    [...(box.current?.querySelectorAll(".doc :is(p, h1, h2, h3, h4, h5)") ?? [])].find((e) => findIn(e.textContent ?? "", first) !== undefined)?.scrollIntoView({ block: "center" });
  }, [shown]);
  return (
    <article className="desk-page reading" ref={box}>
      <h1>{h.name}</h1>
      <p className="muted small">Given on {day(h.given)}</p>
      {h.picture && (
        <a href={imageUrl(campaign, h.picture.id)} target="_blank" rel="noreferrer" title="Open it whole">
          <img src={imageUrl(campaign, h.picture.id)} width={h.picture.width} height={h.picture.height} alt={h.name} />
        </a>
      )}
      {lost && (
        <button className="plain" onClick={again}>
          Its words didn't load. Try again
        </button>
      )}
      {h.words && !words && !lost && <p className="muted">…</p>}
      {words && <DocView doc={words} follow={follow} />}
      {from.length > 0 && (
        <section className="mentions">
          <h2>Mentioned in</h2>
          {from.map((x) => (
            <button key={x.id} className="to-page" onClick={() => follow(x.id)}>
              {x.name}
            </button>
          ))}
        </section>
      )}
    </article>
  );
}

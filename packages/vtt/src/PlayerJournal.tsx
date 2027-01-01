import { useEffect, useRef, useState } from "react";
import { api, imageUrl } from "./api";
import { DocView, toHeading, type Follow } from "./DocView";
import { Thumb } from "./HandoutsPanel";
import { findIn } from "./shared/doc";
import type { SeenHandout } from "./shared/handouts";
import { useRoom } from "./useRoom";
import { useSearch } from "./useSearch";
import { useWords } from "./useWords";

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** What a player's been given so far, to look things up in: between sessions too. */
export default function PlayerJournal({ campaign, one, at }: { campaign: string; /** The one open, from the address. */ one: string | undefined; at: string | undefined }) {
  const [all, setAll] = useState<SeenHandout[]>();
  const [name, setName] = useState("");
  const [q, setQ] = useState("");
  const [byName, setByName] = useState(false);
  const room = useRoom(campaign, (m) => {
    if (m.type === "handouts") setAll(m.all.flatMap((h) => ("to" in h ? [] : [h])));
  });
  useEffect(() => {
    const stop = new AbortController();
    api.campaign(campaign, stop.signal).then((r) => setName(r.campaign.name), () => undefined);
    return () => stop.abort();
  }, [campaign]);
  const hits = useSearch(campaign, q, all ?? []);
  const sorted = [...(all ?? [])].sort((a, b) => (byName ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) : b.given - a.given));
  const chosen = all?.find((h) => h.id === one);
  const follow: Follow = (id, at) => void (location.hash = addressOf(campaign, id, at));
  const desk = useRef<HTMLElement>(null);
  const ready = !!all;
  useEffect(() => {
    if (one && ready && matchMedia("(max-width: 800px)").matches) desk.current?.scrollIntoView();
  }, [one, ready]);
  const row = (h: SeenHandout, under: string) => (
    <li key={h.id}>
      <a className={h.id === one ? "paper on" : "paper"} href={addressOf(campaign, h.id)} aria-current={h.id === one ? "page" : undefined}>
        <Thumb campaign={campaign} handout={h} />
        <span className="grow">
          {h.name}
          <span className="muted small block">{under}</span>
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
        {!room.live && !room.error && all && <p className="muted small">Connecting again…</p>}
        {!all && !room.error && <p className="muted">Opening your journal…</p>}
        {all?.length === 0 && <p className="muted">Nothing yet. What your DM gives you to read or look at stays here.</p>}
        {!!all?.length && (
          <>
            <input className="field" type="search" placeholder="Search names and words" aria-label="Search your journal" value={q} onChange={(e) => setQ(e.target.value)} />
            {!hits && (
              <div className="views" role="group" aria-label="In what order">
                <button aria-pressed={!byName} onClick={() => setByName(false)}>
                  Newest first
                </button>
                <button aria-pressed={byName} onClick={() => setByName(true)}>
                  By name
                </button>
              </div>
            )}
            {hits?.length === 0 && <p className="muted">Nothing has all of these words.</p>}
            <ul className="papers">{hits ? hits.map(({ handout: h, bit }) => row(h, bit || day(h.given))) : sorted.map((h) => row(h, day(h.given)))}</ul>
          </>
        )}
      </aside>
      <main className="desk" ref={desk}>
        {chosen ? <Reading key={chosen.id} campaign={campaign} handout={chosen} all={all!} at={at} q={hits ? q : ""} follow={follow} /> : all && all.length > 0 && <p className="muted desk-empty">{one ? "You don't have that page any more." : "Pick something to read."}</p>}
      </main>
    </div>
  );
}
/** A page's address in the journal. */
export const addressOf = (campaign: string, id?: string, at?: string) => `#/c/${campaign}/journal${id ? `/${id}${at ? `~${encodeURIComponent(at)}` : ""}` : ""}`;

function Reading({ campaign, handout: h, all, at, q, follow }: { campaign: string; handout: SeenHandout; all: SeenHandout[]; at: string | undefined; q: string; follow: Follow }) {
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
  const from = all.filter((x) => x.id !== h.id && x.links.includes(h.id));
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

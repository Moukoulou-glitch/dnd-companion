import { Suspense, lazy, useMemo, useState } from "react";
import { api, type ApiError } from "./api";
import { DocView, type Follow } from "./DocView";
import type { Linking } from "./LinkPick";
import { PageName, PageTrouble } from "./PageBits";
import { EMPTY, headingsOf } from "./shared/doc";
import { HANDOUT_NAME, TRASH_DAYS, type Note, type SeenHandout } from "./shared/handouts";
import { asError } from "./useLoaded";
import { usePage, type PageIo } from "./usePage";

const WordsEditor = lazy(() => import("./WordsEditor"));
export const daysLeft = (trashed: number) => Math.max(0, Math.ceil(TRASH_DAYS - (Date.now() - trashed) / 86_400_000));

/** A player's own page as they write it. `handouts`: what they've been given, to link to. `gone`: what to open once it's thrown away. */
export function NotePage({ campaign, note: n, notes, handouts, follow, gone }: { campaign: string; note: Note; notes: Note[]; handouts: SeenHandout[]; follow: Follow; gone: () => void }) {
  const io = useMemo(
    (): PageIo => ({
      load: async (signal) => ({ ...(await api.notePage(campaign, n.id, signal)), secret: EMPTY }),
      save: ({ edition, doc }) => api.saveNote(campaign, n.id, { edition, doc: doc ?? EMPTY }),
    }),
    [campaign, n.id],
  );
  const desk = usePage(io, n.edition);
  const [error, setError] = useState<ApiError>();
  const [sure, setSure] = useState(false);
  const run = async (go: () => Promise<unknown>) => {
    setError(undefined);
    try {
      await go();
    } catch (e) {
      setError(asError(e));
    }
  };
  const live = notes.filter((x) => x.trashed === null);
  const linking: Linking = {
    // Itself last: only a heading of it is worth a link.
    pages: [...live.map((x) => ({ id: x.id, name: x.name, where: "Yours" })), ...handouts.map((x) => ({ id: x.id, name: x.name, where: "From your DM" }))].sort((a, b) => Number(a.id === n.id) - Number(b.id === n.id)),
    follow,
    headings: async (id) => headingsOf((await (live.some((x) => x.id === id) ? api.notePage : api.seenPage)(campaign, id)).doc),
    make: async (name) => {
      let made: Note | undefined;
      await run(async () => (made = await api.addNote(campaign, name.slice(0, HANDOUT_NAME))));
      return made;
    },
  };
  const from = live.filter((x) => x.id !== n.id && x.links.includes(n.id));
  const binned = n.trashed !== null;
  return (
    <div className="sheet">
      {error && (
        <p className="problem" role="alert">
          {error.message}
        </p>
      )}
      {binned && (
        <section className="other">
          <p>It's in the trash. {daysLeft(n.trashed!)} days left.</p>
          <div className="row">
            <button className="btn" onClick={() => void run(() => api.changeNote(campaign, n.id, { trashed: false }))}>
              Bring it back
            </button>
            <button className="plain" onBlur={() => setSure(false)} onClick={() => (sure ? void run(async () => (await api.deleteNote(campaign, n.id), gone())) : setSure(true))}>
              {sure ? "Delete it for good? This can't be undone?" : "Delete for good"}
            </button>
          </div>
        </section>
      )}
      <PageName label="Name" name={n.name} desk={desk} off={binned} fresh={!n.words && n.name === "Note"} keep={(name) => run(() => api.changeNote(campaign, n.id, { name }))} />
      <PageTrouble desk={desk} />
      {desk.page &&
        (binned ? (
          <DocView doc={desk.page.doc} follow={follow} />
        ) : (
          <Suspense fallback={<p className="muted">Opening…</p>}>
            <WordsEditor key={desk.round} first={desk.page.doc} linking={linking} label="Your note" hint="What you don't want to forget… ([[ links to a page)" change={(d) => desk.write("doc", d)} />
          </Suspense>
        ))}
      {!binned && (
        <div className="row between">
          <span className="muted small">You and your DM read this. The other players don't.</span>
          <button className="plain" onClick={() => void run(async () => (await api.changeNote(campaign, n.id, { trashed: true }), gone()))}>
            Move to the trash
          </button>
        </div>
      )}
      {from.length > 0 && (
        <section className="mentions">
          <h3>Links to it</h3>
          {from.map((x) => (
            <button key={x.id} className="to-page" onClick={() => follow(x.id)}>
              {x.name}
            </button>
          ))}
        </section>
      )}
    </div>
  );
}

import type { BridgeCharacter } from "@dnd/vtt-contract";
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { api, type ApiError } from "./api";
import { HandoutPage, names } from "./HandoutPage";
import { makePicture } from "./makePicture";
import { EMPTY, type Doc } from "./shared/doc";
import { FOLDER_NAME, HANDOUT_NAME, TAGS_MAX, TRASH_DAYS, foldersIn, pathOf, type Contents, type Folder, type Handout, type NewHandout, type Note, type Showing } from "./shared/handouts";
import { TEMPLATES } from "./templates";
import { nameOf } from "./upload";
import { addressOf } from "./PlayerJournal";
import { asError } from "./useLoaded";
import { useRoom } from "./useRoom";
import { useSearch } from "./useSearch";
import { useWords } from "./useWords";
import { DocView, type Follow } from "./DocView";

const VIEWS = { all: "All", starred: "Favourites", recent: "Recent", unfiled: "Unfiled", templates: "Templates", notes: "Players' notes", trash: "Trash" } as const;
type View = keyof typeof VIEWS;
const DRAGGED = "application/x-tabletop";
const KEPT = "tabletop journal open";
/** Which folders are open, for this browser. */
const openFolders = (campaign: string): string[] => {
  try {
    return JSON.parse(localStorage.getItem(`${KEPT} ${campaign}`) ?? "[]") as string[];
  } catch {
    return [];
  }
};
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });

/** The campaign's library: everything written and pictured for it, in folders, with what only the DM knows beside what players may read. */
export default function Journal({ campaign, one, at }: { campaign: string; /** The one open, from the address. */ one: string | undefined; at: string | undefined }) {
  const [told, setTold] = useState<{ all: Handout[]; folders: Folder[]; showing: Showing | null; notes: Note[] }>();
  const [party, setParty] = useState<{ name: string; characters: BridgeCharacter[] }>();
  const [view, setView] = useState<View>("all");
  const [tag, setTag] = useState("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [unfolded, setUnfolded] = useState(() => openFolders(campaign));
  /** The folder whose name's being written, or that's being deleted. */
  const [asking, setAsking] = useState<{ folder: string; what: "name" | "delete" }>();
  const [menu, setMenu] = useState(false);
  const [over, setOver] = useState<string>();
  const pick = useRef<HTMLInputElement>(null);
  const news = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => (e instanceof KeyboardEvent ? e.key === "Escape" : !news.current?.contains(e.target as globalThis.Node)) && setMenu(false);
    for (const t of ["pointerdown", "keydown"]) window.addEventListener(t, away);
    return () => {
      for (const t of ["pointerdown", "keydown"]) window.removeEventListener(t, away);
    };
  }, [menu]);
  // On a narrow screen the page is under the library.
  const desk = useRef<HTMLElement>(null);
  const ready = !!told;
  useEffect(() => {
    if (one && ready && matchMedia("(max-width: 800px)").matches) desk.current?.scrollIntoView();
  }, [one, ready]);
  const room = useRoom(campaign, (m) => {
    if (m.type === "handouts") setTold({ all: m.all.flatMap((h) => ("to" in h ? [h] : [])), folders: m.folders ?? [], showing: m.showing, notes: m.notes ?? [] });
  });
  useEffect(() => {
    const stop = new AbortController();
    api.campaign(campaign, stop.signal).then((r) => setParty({ name: r.campaign.name, characters: r.characters }), (e) => !stop.signal.aborted && setError(asError(e)));
    return () => stop.abort();
  }, [campaign]);
  useEffect(() => {
    try {
      localStorage.setItem(`${KEPT} ${campaign}`, JSON.stringify(unfolded));
    } catch {
      /* not kept in this browser: no harm */
    }
  }, [campaign, unfolded]);
  const run = async (go: () => Promise<unknown>, quiet = false) => {
    if (!quiet) setBusy(true);
    setError(undefined);
    try {
      await go();
    } catch (e) {
      setError(asError(e));
    } finally {
      if (!quiet) setBusy(false);
    }
  };
  const open = (id: string | undefined) => void (location.hash = addressOf(campaign, id));
  const all = told?.all ?? [];
  const folders = told?.folders ?? [];
  const live = useMemo(() => all.filter((h) => h.trashed === null), [told]);
  const mine = live.filter((h) => !h.template);
  const notes = told?.notes ?? [];
  const hits = useSearch<Handout | Note>(campaign, q, [...live, ...notes]);
  const note = notes.find((n) => n.id === one);
  const chosen = all.find((h) => h.id === one);
  const tags = useMemo(() => [...new Set(live.flatMap((h) => h.tags))].sort((a, b) => a.localeCompare(b)), [live]);
  /** Where a new one goes: beside the one that's open. */
  const here = chosen && chosen.trashed === null ? chosen.folder : null;
  const make = (h: Omit<NewHandout, "to" | "picture">) => run(async () => (setMenu(false), setQ(""), open((await api.addHandout(campaign, { picture: null, to: null, folder: here, ...h })).id)));
  const from = async (t: Handout): Promise<{ doc: Doc; secret: Doc }> => {
    const { doc, secret } = await api.page(campaign, t.id);
    return { doc, secret };
  };
  const addPictures = (files: File[], folder: string | null) =>
    files.length > 0 &&
    void run(async () => {
      let last = "";
      for (const f of files) last = (await api.addHandout(campaign, { name: nameOf(f.name).slice(0, HANDOUT_NAME).trim() || "Picture", picture: await makePicture(campaign, f), to: null, folder })).id;
      open(last);
    });
  const fold = (id: string, on: boolean) => setUnfolded((was) => (on ? [...was.filter((x) => x !== id), id] : was.filter((x) => x !== id)));
  // The folders round the one that's open are open too.
  const around = chosen?.folder;
  useEffect(() => {
    if (!around) return;
    const up: string[] = [];
    for (let f = folders.find((x) => x.id === around); f && !up.includes(f.id); f = folders.find((x) => x.id === f!.parent)) up.push(f.id);
    setUnfolded((was) => [...new Set([...was, ...up])]);
  }, [one, around]);

  // ---- Dragging ----
  const drag = (what: string) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.stopPropagation();
      e.dataTransfer.setData(DRAGGED, what);
      e.dataTransfer.effectAllowed = "move";
    },
  });
  /** `folder`: where it lands (null: in none). */
  const drop = (folder: string | null) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAGGED) && !e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(folder ?? "top");
    },
    onDragLeave: (e: DragEvent) => !e.currentTarget.contains(e.relatedTarget as globalThis.Node | null) && setOver(undefined),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setOver(undefined);
      if (e.dataTransfer.files.length) return void addPictures([...e.dataTransfer.files], folder);
      const [kind, id] = e.dataTransfer.getData(DRAGGED).split(" ");
      // A folder isn't put into itself, nor into one of its own.
      if (!id || (kind === "folder" && folder && foldersIn(id, folders).includes(folder))) return;
      if (folder) fold(folder, true);
      void run(() => (kind === "folder" ? api.changeFolder(campaign, id, { parent: folder }) : api.changeHandout(campaign, id, { folder })), true);
    },
  });

  // ---- The lists ----
  const row = (h: Handout, under?: ReactNode) => (
    <li key={h.id}>
      <a className={h.id === one ? "paper on" : "paper"} href={`#/c/${campaign}/journal/${h.id}`} aria-current={h.id === one ? "page" : undefined} {...(h.trashed === null ? drag(`handout ${h.id}`) : {})}>
        <span className="grow">
          {h.name}
          {under}
        </span>
        {h.starred && (
          <span className="mark gold" title="Favourite">
            ★
          </span>
        )}
        {h.secret && (
          <span className="mark" title="Has secret notes">
            🔒
          </span>
        )}
        {told?.showing?.id === h.id ? (
          <span className="mark good" title="On their screens now">
            ●
          </span>
        ) : (
          h.to && (
            <span className="mark" title={h.to === "all" ? "Everyone has it" : `Has it: ${names(h.to, party?.characters ?? [])}`}>
              👁
            </span>
          )
        )}
      </a>
    </li>
  );
  const noteRow = (n: Note, under: string) => (
    <li key={n.id}>
      <a className={n.id === one ? "paper on" : "paper"} href={addressOf(campaign, n.id)} aria-current={n.id === one ? "page" : undefined}>
        <span className="mark" title="A player's note">
          ✎
        </span>
        <span className="grow">
          {n.name}
          <span className="muted small block">{under}</span>
        </span>
      </a>
    </li>
  );
  const fits = (h: Handout) => !tag || h.tags.includes(tag);
  const tree = (parent: string | null): ReactNode => (
    <ul className="papers">
      {folders
        .filter((f) => f.parent === parent)
        .sort(byName)
        .map((f) => {
          const on = unfolded.includes(f.id);
          const inIt = foldersIn(f.id, folders);
          const n = mine.filter((h) => h.folder && inIt.includes(h.folder) && fits(h)).length;
          if (tag && !n) return null;
          return (
            <li key={f.id} className={over === f.id ? "folder over" : "folder"} {...drop(f.id)}>
              {asking?.folder === f.id && asking.what === "name" ? (
                <FolderName first={f.name} done={(name) => (setAsking(undefined), name && name !== f.name && void run(() => api.changeFolder(campaign, f.id, { name })))} />
              ) : (
                <div className="folder-head" {...drag(`folder ${f.id}`)}>
                  <button className="folder-name" aria-expanded={on || !!tag} onClick={() => fold(f.id, !on)}>
                    <span aria-hidden="true">{on || tag ? "▾" : "▸"}</span> {f.name} <span className="muted small">{n}</span>
                  </button>
                  <button className="plain tiny" title="New folder in it" aria-label={`New folder in ${f.name}`} onClick={() => void addFolder(f.id)}>
                    +
                  </button>
                  <button className="plain tiny" title="Rename" aria-label={`Rename ${f.name}`} onClick={() => setAsking({ folder: f.id, what: "name" })}>
                    ✎
                  </button>
                  <button className="plain tiny" title="Delete" aria-label={`Delete ${f.name}`} onClick={() => setAsking({ folder: f.id, what: "delete" })}>
                    ✕
                  </button>
                </div>
              )}
              {asking?.folder === f.id && asking.what === "delete" && (
                <DeleteFolder
                  name={f.name}
                  n={live.filter((h) => h.folder && inIt.includes(h.folder)).length + inIt.length - 1}
                  done={(c) => (setAsking(undefined), c && void run(() => api.deleteFolder(campaign, f.id, c)))}
                />
              )}
              {(on || tag) && tree(f.id)}
            </li>
          );
        })}
      {mine
        .filter((h) => h.folder === parent && fits(h))
        .sort(byName)
        .map((h) => row(h))}
    </ul>
  );
  const addFolder = (parent: string | null) =>
    run(async () => {
      const f = await api.addFolder(campaign, { name: "New folder", parent });
      if (parent) fold(parent, true);
      setAsking({ folder: f.id, what: "name" });
    });
  const flat: Record<Exclude<View, "all" | "notes">, Handout[]> = {
    starred: mine.filter((h) => h.starred).sort(byName),
    recent: [...mine].sort((a, b) => b.edited - a.edited).slice(0, 30),
    unfiled: mine.filter((h) => !h.folder).sort(byName),
    templates: live.filter((h) => h.template).sort(byName),
    trash: all.filter((h) => h.trashed !== null).sort((a, b) => b.trashed! - a.trashed!),
  };
  const daysLeft = (h: Handout) => Math.max(0, Math.ceil(TRASH_DAYS - (Date.now() - h.trashed!) / 86_400_000));
  const where = (h: Handout) => pathOf(h.folder, folders).join(" / ");
  const WHERE = { name: "", tag: "tag", words: "", secret: "secret notes" } as const;

  return (
    <div className="journal">
      <aside className="library" aria-label="Library">
        <div className="library-head">
          <a href={`#/c/${campaign}`} title="Back to the campaign" aria-label="Back to the campaign">
            ←
          </a>
          <h1>{party ? `${party.name}: journal` : "Journal"}</h1>
        </div>
        {room.error && (
          <p className="problem" role="alert">
            {room.error.message}
          </p>
        )}
        {!room.live && !room.error && told && <p className="muted small">Connecting again…</p>}
        {error && (
          <p className="problem" role="alert">
            {error.message}{" "}
            <button className="plain tiny" onClick={() => setError(undefined)} aria-label="Hide this">
              ✕
            </button>
          </p>
        )}
        <div className="row">
          <div className="new-menu" ref={news}>
            <button className="btn" aria-expanded={menu} disabled={busy || !told} onClick={() => setMenu(!menu)}>
              New ▾
            </button>
            {menu && (
              <ul className="menu" role="menu">
                <li>
                  <button role="menuitem" onClick={() => void make({ name: "Untitled", doc: EMPTY })}>
                    Blank page
                  </button>
                </li>
                {TEMPLATES.map((t) => (
                  <li key={t.name}>
                    <button role="menuitem" onClick={() => void make({ name: t.title, doc: t.doc, secret: t.secret })}>
                      {t.name}
                    </button>
                  </li>
                ))}
                {flat.templates.map((t) => (
                  <li key={t.id}>
                    <button role="menuitem" onClick={() => void run(async () => make({ name: t.name, tags: t.tags, ...(await from(t)) }))}>
                      {t.name} <span className="muted small">yours</span>
                    </button>
                  </li>
                ))}
                <li>
                  <button role="menuitem" onClick={() => (setMenu(false), pick.current?.click())}>
                    Pictures…
                  </button>
                </li>
              </ul>
            )}
          </div>
          <button className="plain" disabled={busy || !told} onClick={() => (setView("all"), setQ(""), setTag(""), void addFolder(null))}>
            New folder
          </button>
          <input ref={pick} type="file" hidden multiple accept="image/png,image/jpeg,image/webp" onChange={(e) => (addPictures([...(e.target.files ?? [])], here), (e.target.value = ""))} />
        </div>
        <input className="field" type="search" placeholder="Search names, words, secrets" aria-label="Search the journal" value={q} onChange={(e) => setQ(e.target.value)} />
        {!hits && (
          <div className="views" role="group" aria-label="Which ones">
            {(Object.keys(VIEWS) as View[]).map((v) => (
              <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>
                {VIEWS[v]}
                {v !== "all" && v !== "recent" && (v === "notes" ? notes : flat[v]).length > 0 && <span className="small"> {(v === "notes" ? notes : flat[v]).length}</span>}
              </button>
            ))}
          </div>
        )}
        {!hits && view === "all" && tags.length > 0 && (
          <div className="views tags" role="group" aria-label="Tags">
            {tags.map((t) => (
              <button key={t} aria-pressed={tag === t} onClick={() => setTag(tag === t ? "" : t)}>
                #{t}
              </button>
            ))}
          </div>
        )}
        {!told && !room.error && <p className="muted">Opening the journal…</p>}
        {told &&
          (hits ? (
            hits.length ? (
              <ul className="papers">
                {hits.map(({ handout: h, where: w, bit }) =>
                  !("to" in h) ? noteRow(h, [h.by, bit].filter(Boolean).join(": ")) : row(
                    h,
                    <span className="muted small block">
                      {bit ? [WHERE[w], bit].filter(Boolean).join(": ") : [WHERE[w], where(h)].filter(Boolean).join(" · ")}
                    </span>,
                  ),
                )}
              </ul>
            ) : (
              <p className="muted">Nothing has all of these words.</p>
            )
          ) : view === "all" ? (
            <div className={over === "top" ? "shelf over" : "shelf"} {...drop(null)}>
              {live.length === 0 && folders.length === 0 && <p className="muted">Nothing yet. Write a page, or drop pictures here.</p>}
              {tree(null)}
            </div>
          ) : view === "notes" ? (
            notes.length ? (
              [...new Set(notes.map((n) => n.by ?? ""))].sort().map((by) => (
                <section key={by}>
                  <h2 className="whose">{by}</h2>
                  <ul className="papers">{notes.filter((n) => (n.by ?? "") === by).map((n) => noteRow(n, new Date(n.edited).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })))}</ul>
                </section>
              ))
            ) : (
              <p className="muted">None yet. Your players write them in their own journal; they know that you read them.</p>
            )
          ) : flat[view].length ? (
            <>
              {view === "trash" && <p className="muted small">Gone for good {TRASH_DAYS} days after they came here. Nobody has them meanwhile.</p>}
              <ul className="papers">{flat[view].map((h) => row(h, <span className="muted small block">{view === "trash" ? `${daysLeft(h)} days left` : where(h)}</span>))}</ul>
            </>
          ) : (
            <p className="muted">None.</p>
          ))}
      </aside>
      <main className="desk" ref={desk}>
        {note ? (
          <NoteReading key={note.id} campaign={campaign} note={note} follow={(id, at) => void (location.hash = addressOf(campaign, id, at))} />
        ) : chosen ? (
          <div className="desk-page" key={chosen.id}>
            {chosen.trashed !== null ? (
              <section className="other">
                <p>It's in the trash, and nobody has it. {daysLeft(chosen)} days left.</p>
                <div className="row">
                  <button className="btn" disabled={busy} onClick={() => void run(() => api.changeHandout(campaign, chosen.id, { trashed: false }))}>
                    Bring it back
                  </button>
                  <Sure disabled={busy} label="Delete for good" ask="Delete it for good? This can't be undone" go={() => void run(async () => (await api.deleteHandout(campaign, chosen.id), open(undefined)))} />
                </div>
              </section>
            ) : (
              <Filing h={chosen} folders={folders} tags={tags} busy={busy} change={(c) => void run(() => api.changeHandout(campaign, chosen.id, c), true)}>
                <button className="plain" disabled={busy} onClick={() => void run(async () => make({ name: `${chosen.name}`.slice(0, HANDOUT_NAME - 7) + " (copy)", tags: chosen.tags, folder: chosen.folder, ...(await from(chosen)) }))}>
                  Copy it
                </button>
                <button className="plain" disabled={busy} onClick={() => void run(async () => (await api.changeHandout(campaign, chosen.id, { trashed: true }), open(undefined)))}>
                  Move to the trash
                </button>
              </Filing>
            )}
            <HandoutPage campaign={campaign} handout={chosen} all={all} folders={folders} at={at} follow={(id, at) => void (location.hash = addressOf(campaign, id, at))} showing={told?.showing?.id === chosen.id} characters={party?.characters ?? []} busy={busy} run={run} />
          </div>
        ) : (
          told && <p className="muted desk-empty">{one ? "That page isn't here any more." : "Pick a page on the left, or make a new one."}</p>
        )}
      </main>
    </div>
  );
}

/** A player's page, as the DM reads it. */
function NoteReading({ campaign, note: n, follow }: { campaign: string; note: Note; follow: Follow }) {
  const { words, lost, again } = useWords(campaign, n, undefined, api.notePage);
  return (
    <article className="desk-page reading">
      <h1>{n.name}</h1>
      <p className="muted small">
        A note of {n.by}, last written on {new Date(n.edited).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}. Only they can change it.
      </p>
      {lost && (
        <button className="plain" onClick={again}>
          Its words didn't load. Try again
        </button>
      )}
      {words && <DocView doc={words} follow={follow} />}
      {(!n.words || words?.content.length === 0) && <p className="muted">Nothing written yet.</p>}
    </article>
  );
}

/** Where it is, its tags, and the like. */
function Filing({ h, folders, tags, busy, change, children }: { h: Handout; folders: Folder[]; tags: string[]; busy: boolean; change: (c: { folder?: string | null; tags?: string[]; starred?: boolean; template?: boolean }) => void; children: ReactNode }) {
  const [adding, setAdding] = useState("");
  const add = () => {
    const t = adding.trim().replace(/^#/, "").trim().slice(0, 30);
    setAdding("");
    if (t && !h.tags.includes(t) && h.tags.length < TAGS_MAX) change({ tags: [...h.tags, t] });
  };
  const paths = folders.map((f) => ({ id: f.id, path: pathOf(f.id, folders).join(" / ") })).sort((a, b) => a.path.localeCompare(b.path));
  return (
    <div className="filing">
      <div className="row">
        <button className={h.starred ? "plain star on" : "plain star"} aria-pressed={h.starred} title="Favourite" aria-label="Favourite" onClick={() => change({ starred: !h.starred })}>
          {h.starred ? "★" : "☆"}
        </button>
        <label className="row">
          <span className="muted small">In</span>
          <select className="field" value={h.folder ?? ""} onChange={(e) => change({ folder: e.target.value || null })}>
            <option value="">no folder</option>
            {paths.map((p) => (
              <option key={p.id} value={p.id}>
                {p.path}
              </option>
            ))}
          </select>
        </label>
        <label className="row check" title="It's offered in New, to make others from">
          <input type="checkbox" checked={h.template} disabled={busy} onChange={(e) => change({ template: e.target.checked })} />
          <span>A template</span>
        </label>
        {children}
      </div>
      <div className="row tag-row">
        {h.tags.map((t) => (
          <span key={t} className="tag">
            #{t}
            <button aria-label={`Take off ${t}`} title="Take it off" onClick={() => change({ tags: h.tags.filter((x) => x !== t) })}>
              ✕
            </button>
          </span>
        ))}
        {h.tags.length < TAGS_MAX && <input className="field tag-new" list="journal-tags" placeholder="+ tag" aria-label="Add a tag" value={adding} maxLength={31} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} onBlur={add} />}
        <datalist id="journal-tags">
          {tags.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </div>
    </div>
  );
}
function FolderName({ first, done }: { first: string; done: (name: string) => void }) {
  const [name, setName] = useState(first);
  const over = useRef(false);
  const end = (n: string) => {
    if (over.current) return;
    over.current = true;
    done(n.trim());
  };
  return <input className="field" autoFocus aria-label="The folder's name" maxLength={FOLDER_NAME} value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} onBlur={() => end(name)} onKeyDown={(e) => (e.key === "Enter" ? end(name) : e.key === "Escape" && end(""))} />;
}
function DeleteFolder({ name, n, done }: { name: string; n: number; done: (c: Contents | undefined) => void }) {
  return (
    <div className="other" role="alertdialog" aria-label={`Delete ${name}`}>
      <p>{n ? `Delete ${name}? What's in it:` : `Delete ${name}? It's empty.`}</p>
      <div className="row">
        <button className="btn" onClick={() => done("up")}>
          {n ? "Keep it, one folder up" : "Delete"}
        </button>
        {n > 0 && (
          <button className="plain" onClick={() => done("trash")}>
            To the trash, all of it
          </button>
        )}
        <button className="plain" onClick={() => done(undefined)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
function Sure({ label, ask, go, disabled }: { label: string; ask: string; go: () => void; disabled: boolean }) {
  const [sure, setSure] = useState(false);
  return (
    <button className="plain" disabled={disabled} onBlur={() => setSure(false)} onClick={() => (sure ? go() : setSure(true))}>
      {sure ? `${ask}?` : label}
    </button>
  );
}

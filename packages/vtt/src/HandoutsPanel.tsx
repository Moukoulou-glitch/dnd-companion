import type { BridgeCharacter } from "@dnd/vtt-contract";
import { useRef, useState } from "react";
import { api, imageUrl, type ApiError } from "./api";
import { HandoutPage, names } from "./HandoutPage";
import { makePicture } from "./makePicture";
import { PictureFrom } from "./PictureFrom";
import { HANDOUT_NAME, type Folder, type Handout, type Showing } from "./shared/handouts";
import { nameOf } from "./upload";
import { useSearch } from "./useSearch";
import { asError } from "./useLoaded";

/** The DM's pictures and letters for the players: made here, and put before them. */
export function HandoutsPanel({ campaign, handouts, folders, showing, characters, close }: { campaign: string; handouts: Handout[]; folders: Folder[]; showing: Showing | null; characters: BridgeCharacter[]; close: () => void }) {
  const [open, show] = useState<{ id: string; at?: string | undefined }>();
  const setOpen = (id: string | undefined, at?: string) => show(id ? { id, at } : undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  /** `quiet`: nothing is held up for it. (A button that goes grey as it's pressed loses the click.) */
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
  const add = (files: File[]) =>
    files.length > 0 &&
    void run(async () => {
      for (const f of files) {
        const picture = await makePicture(campaign, f);
        const made = await api.addHandout(campaign, { name: nameOf(f.name).slice(0, HANDOUT_NAME).trim() || "Picture", picture, to: null });
        if (files.length === 1) setOpen(made.id);
      }
    });
  const here = handouts.filter((h) => h.trashed === null && !h.template);
  const chosen = here.find((h) => h.id === open?.id);
  const [q, setQ] = useState("");
  const hits = useSearch(campaign, q, here);
  const says = (h: Handout) => (showing?.id === h.id ? "On their screens now" : h.to === "all" ? "Everyone has it" : h.to ? `Has it: ${names(h.to, characters)}` : "Only you");
  return (
    <section
      className={over ? "panel over" : "panel"}
      aria-label="Handouts"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        add([...e.dataTransfer.files]);
      }}
    >
      <div className="panel-head">
        <h2>Handouts</h2>
        <button className="plain" onClick={close}>
          Close
        </button>
      </div>
      {error && (
        <p className="problem" role="alert">
          {error.message}
        </p>
      )}
      {chosen ? (
        <>
          <div className="row between">
            <button className="plain back-to" onClick={() => setOpen(undefined)}>
              ← All handouts
            </button>
            <a href={`#/c/${campaign}/journal/${chosen.id}`} target="_blank" rel="noreferrer">
              In the journal ↗
            </a>
          </div>
          <HandoutPage key={chosen.id} campaign={campaign} handout={chosen} all={handouts} folders={folders} at={open?.at} follow={setOpen} showing={showing?.id === chosen.id} characters={characters} busy={busy} run={run} />
          <button className="plain" disabled={busy} onClick={() => void run(async () => (await api.changeHandout(campaign, chosen.id, { trashed: true }), setOpen(undefined)))}>
            Move to the trash
          </button>
        </>
      ) : (
        <>
          <p>
            Pictures and letters for your players. Nobody sees one until you show it. All of them, with folders, are in the{" "}
            <a href={`#/c/${campaign}/journal`} target="_blank" rel="noreferrer">
              journal ↗
            </a>
          </p>
          <div className="row">
            <button className="btn" disabled={busy} onClick={() => pick.current?.click()}>
              {busy ? "Adding…" : "Add pictures"}
            </button>
            <button className="plain" disabled={busy} onClick={() => void run(async () => setOpen((await api.addHandout(campaign, { name: "Letter", picture: null, to: null })).id))}>
              Write a letter
            </button>
          </div>
          <input
            ref={pick}
            type="file"
            hidden
            multiple
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              add([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <PictureFrom campaign={campaign} take={(f) => add([f])} />
          {here.length === 0 && <p className="muted small">None yet. You can also drop pictures here.</p>}
          {here.length > 0 && <input className="field" type="search" placeholder="Search names and words" aria-label="Search the handouts" value={q} onChange={(e) => setQ(e.target.value)} />}
          {hits?.length === 0 && <p className="muted small">Nothing has all of these words.</p>}
          <ul className="who-list handout-list">
            {(hits?.map((x) => x.handout) ?? here).map((h) => (
              <li key={h.id}>
                <button className="who-pick" onClick={() => setOpen(h.id)}>
                  <Thumb campaign={campaign} handout={h} />
                  <span className="grow">
                    {h.name}
                    <span className={showing?.id === h.id ? "small fits" : "muted small"}>{says(h)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function Thumb({ campaign, handout: h }: { campaign: string; handout: Pick<Handout, "picture"> }) {
  return <span className="thumb">{h.picture ? <img src={imageUrl(campaign, h.picture.id)} alt="" loading="lazy" /> : <span aria-hidden="true">✉</span>}</span>;
}

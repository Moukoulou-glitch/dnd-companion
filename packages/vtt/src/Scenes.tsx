import { useEffect, useRef, useState } from "react";
import { NAME_MAX, levelsOf, type Scene } from "./shared/table";
import { api, tileUrl, type ApiError } from "./api";
import { asError, useLoaded } from "./useLoaded";
import { Trouble } from "./Trouble";
import { backUp, hand, restore } from "./backup";
import { safeName } from "./shared/backup";
import { importMap } from "./importMap";
import { UVTT_FILE } from "./shared/uvtt";
import { nameOf, uploadMap } from "./upload";

const mb = (bytes: number) => (bytes < 1e6 ? "less than 1 MB" : `${Math.round(bytes / 1e6).toLocaleString("en")} MB`);

/** A campaign's scenes, for the DM: open, rename, delete, and a new one from a map. */
export function Scenes({ campaign }: { campaign: string }) {
  const [state, again] = useLoaded((s) => api.scenes(campaign, s), campaign);
  const [busy, setBusy] = useState<{ doing: string; done: number }>();
  const [note, setNote] = useState<string>();
  const pickBackup = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<ApiError>();
  const [over, setOver] = useState(false);
  const [ask, setAsk] = useState<{ what: "rename" | "delete"; scene: Scene }>();
  const stop = useRef<AbortController>();
  const pick = useRef<HTMLInputElement>(null);
  useEffect(() => () => stop.current?.abort(), []);
  // Closing the window in the middle of an upload asks first.
  useEffect(() => {
    if (!busy) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [!busy]);

  /** Something that takes its time, shown as it goes; it can be stopped. */
  const long = async (doing: string, go: (progress: (done: number) => void, signal: AbortSignal) => Promise<void>) => {
    if (busy) return;
    const run = (stop.current = new AbortController());
    setError(undefined);
    setNote(undefined);
    setBusy({ doing, done: 0 });
    try {
      await go((done) => setBusy({ doing, done }), run.signal);
    } catch (e) {
      if (!run.signal.aborted) setError(asError(e));
    } finally {
      setBusy(undefined);
    }
  };
  const add = (file: File | undefined) => {
    if (!file) return;
    if (/\.zip$/i.test(file.name)) return void bringBack(file);
    void long(`Adding ${nameOf(file.name)}`, async (progress, signal) => {
      if (UVTT_FILE.test(file.name)) setNote(await importMap(campaign, file, progress, signal));
      else await uploadMap(campaign, file, progress, signal);
      again();
    });
  };
  /** `all`: with the campaign's handouts. */
  const keep = (scenes: Scene[], all = false) => {
    const name = all ? "All scenes" : scenes[0]!.name;
    void long(`Backing up ${name}`, async (progress, signal) => {
      const blob = await backUp(campaign, scenes, progress, signal, all);
      hand(blob, `${safeName(name)} ${new Date().toLocaleDateString("sv")}.zip`);
      setNote(`${name}: backed up, ${mb(blob.size)}. It's with your downloads; keep it somewhere safe.`);
    });
  };
  const bringBack = (file: File) =>
    long(`Bringing back ${file.name}`, async (progress, signal) => {
      const r = await restore(campaign, file, progress, signal).finally(again);
      setNote(`Brought back: ${r.scenes.join(", ")}${r.handouts ? `, and ${r.handouts === 1 ? "a handout" : `${r.handouts} handouts`}` : ""}${r.notes ? `, and ${r.notes === 1 ? "a player's note" : `${r.notes} players' notes`}` : ""}.${r.strangers ? ` ${r.strangers === 1 ? "One token's character isn't" : `${r.strangers} tokens' characters aren't`} in this campaign, so only the name was kept.` : ""}`);
    });

  if (state.is === "loading") return <p className="muted">Opening the scenes…</p>;
  if (state.is === "failed") return <Trouble error={state.error} again={again} />;
  const { scenes, bytes, shown } = state.value;
  return (
    <section
      className={over ? "scenes over" : "scenes"}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        add(e.dataTransfer.files[0]);
      }}
    >
      <div className="scenes-head">
        <h2>Scenes</h2>
        <button className="btn" disabled={!!busy} onClick={() => pick.current?.click()}>
          Add a map
        </button>
        <input
          ref={pick}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp,.dd2vtt,.uvtt,.df2vtt"
          onChange={(e) => {
            add(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button className="plain" disabled={!!busy} onClick={() => pickBackup.current?.click()}>
          Bring back a backup
        </button>
        <input
          ref={pickBackup}
          type="file"
          hidden
          accept=".zip,application/zip"
          onChange={(e) => {
            add(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {scenes.length > 0 && (
          <button className="plain" disabled={!!busy} title="Every scene, the journal and the players' notes" onClick={() => keep(scenes, true)}>
            Back up all
          </button>
        )}
      </div>
      {busy && (
        <div className="upload" role="status">
          <span>
            {busy.done === 0 ? `${busy.doing}…` : `${busy.doing}: ${Math.round(busy.done * 100)}%`}
          </span>
          <progress max={1} value={busy.done || undefined} />
          <button className="plain" onClick={() => stop.current?.abort()}>
            Cancel
          </button>
        </div>
      )}
      {error && (
        <p className="problem" role="alert">
          {error.message}
        </p>
      )}
      {note && (
        <p className="fits" role="status">
          {note}
        </p>
      )}
      {scenes.length === 0 && !busy && <p className="empty">No maps yet. Add a PNG, JPG or WebP picture, or a UniversalVTT export (from Dungeon Alchemist, say) with its walls and lights; or drop one here. Players see only the scene you show them.</p>}
      <ul className="scene-list">
        {scenes.map((s) => (
          <li key={s.id} className={s.id === shown ? "scene shown" : "scene"}>
            <a href={`#/c/${campaign}/s/${s.id}`}>
              <img src={tileUrl(campaign, s.map.id, levelsOf(s.map.width, s.map.height) - 1, 0, 0)} alt="" loading="lazy" />
              <span className="name">{s.name}</span>
              {s.id === shown && <span className="seen-now">Players see this</span>}
            </a>
            <div className="scene-do">
              <button className="plain" aria-label={`Rename ${s.name}`} onClick={() => setAsk({ what: "rename", scene: s })}>
                Rename
              </button>
              <button className="plain" disabled={!!busy} aria-label={`Back up ${s.name}`} onClick={() => keep([s])}>
                Back up
              </button>
              <button className="plain" aria-label={`Delete ${s.name}`} onClick={() => setAsk({ what: "delete", scene: s })}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      {scenes.length > 0 && <p className="muted small">This campaign's maps take {mb(bytes)}.</p>}
      {ask && (
        <Ask
          {...ask}
          campaign={campaign}
          keep={() => {
            setAsk(undefined);
            keep([ask.scene]);
          }}
          close={(changed) => {
            setAsk(undefined);
            if (changed) again();
          }}
        />
      )}
    </section>
  );
}

function Ask({ what, scene, campaign, keep, close }: { keep: () => void; what: "rename" | "delete"; scene: Scene; campaign: string; close: (changed: boolean) => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(scene.name);
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  useEffect(() => box.current?.showModal(), []);
  const go = async () => {
    setBusy(true);
    try {
      if (what === "rename") await api.changeScene(campaign, scene.id, { name: name.trim() });
      else await api.deleteScene(campaign, scene.id);
      close(true);
    } catch (e) {
      setError(asError(e));
      setBusy(false);
    }
  };
  return (
    <dialog ref={box} onClose={() => close(false)} aria-labelledby="ask-title">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <h2 id="ask-title">{what === "rename" ? "Rename the scene" : `Delete ${scene.name}?`}</h2>
        {what === "rename" ? <input className="field" aria-label="Name" value={name} maxLength={NAME_MAX} autoFocus onChange={(e) => setName(e.target.value)} /> : <p>The scene goes for good, with its map, tokens, walls and lights. If you may want it again, back it up first.</p>}
        {error && (
          <p className="problem" role="alert">
            {error.message}
          </p>
        )}
        <div className="ask-do">
          <button type="button" className="plain" onClick={() => close(false)}>
            {what === "rename" ? "Cancel" : "Keep it"}
          </button>
          {what === "delete" && (
            <button type="button" className="btn plainer" onClick={keep}>
              Back up first
            </button>
          )}
          <button className={what === "rename" ? "btn" : "btn danger"} disabled={busy || (what === "rename" && !name.trim())}>
            {what === "rename" ? "Save" : "Delete scene"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

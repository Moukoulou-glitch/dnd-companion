import { useEffect, useRef, useState } from "react";
import { NAME_MAX, levelsOf, type Scene } from "./shared/table";
import { api, tileUrl, type ApiError } from "./api";
import { asError, useLoaded } from "./useLoaded";
import { Trouble } from "./Trouble";
import { nameOf, uploadMap } from "./upload";

const mb = (bytes: number) => (bytes < 1e6 ? "less than 1 MB" : `${Math.round(bytes / 1e6).toLocaleString("en")} MB`);

/** A campaign's scenes, for the DM: open, rename, delete, and a new one from a map. */
export function Scenes({ campaign }: { campaign: string }) {
  const [state, again] = useLoaded((s) => api.scenes(campaign, s), campaign);
  const [busy, setBusy] = useState<{ name: string; done: number }>();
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

  const add = async (file: File | undefined) => {
    if (!file || busy) return;
    const run = (stop.current = new AbortController());
    setError(undefined);
    setBusy({ name: nameOf(file.name), done: 0 });
    try {
      await uploadMap(campaign, file, (done) => setBusy({ name: nameOf(file.name), done }), run.signal);
      again();
    } catch (e) {
      if (!run.signal.aborted) setError(asError(e));
    } finally {
      setBusy(undefined);
    }
  };

  if (state.is === "loading") return <p className="muted">Opening the scenes…</p>;
  if (state.is === "failed") return <Trouble error={state.error} again={again} />;
  const { scenes, bytes } = state.value;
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
        void add(e.dataTransfer.files[0]);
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
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            void add(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {busy && (
        <div className="upload" role="status">
          <span>
            {busy.done === 0 ? `Preparing ${busy.name}…` : `Adding ${busy.name}: ${Math.round(busy.done * 100)}%`}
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
      {scenes.length === 0 && !busy && <p className="empty">No maps yet. Add a PNG, JPG or WebP picture, or drop one here. Players see only the scene you show them.</p>}
      <ul className="scene-list">
        {scenes.map((s) => (
          <li key={s.id} className="scene">
            <a href={`#/c/${campaign}/s/${s.id}`}>
              <img src={tileUrl(campaign, s.map.id, levelsOf(s.map.width, s.map.height) - 1, 0, 0)} alt="" loading="lazy" />
              <span className="name">{s.name}</span>
            </a>
            <div className="scene-do">
              <button className="plain" aria-label={`Rename ${s.name}`} onClick={() => setAsk({ what: "rename", scene: s })}>
                Rename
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
          close={(changed) => {
            setAsk(undefined);
            if (changed) again();
          }}
        />
      )}
    </section>
  );
}

function Ask({ what, scene, campaign, close }: { what: "rename" | "delete"; scene: Scene; campaign: string; close: (changed: boolean) => void }) {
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
        {what === "rename" ? <input className="field" aria-label="Name" value={name} maxLength={NAME_MAX} autoFocus onChange={(e) => setName(e.target.value)} /> : <p>The scene and its map go for good. Keep your own copy of the picture if you may want it again.</p>}
        {error && (
          <p className="problem" role="alert">
            {error.message}
          </p>
        )}
        <div className="ask-do">
          <button type="button" className="plain" onClick={() => close(false)}>
            {what === "rename" ? "Cancel" : "Keep it"}
          </button>
          <button className={what === "rename" ? "btn" : "btn danger"} disabled={busy || (what === "rename" && !name.trim())}>
            {what === "rename" ? "Save" : "Delete scene"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

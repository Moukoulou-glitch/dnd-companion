import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
import { makeMinis } from "./minis";
import type { Sight } from "./shared/live";
import type { SceneMap } from "./shared/table";
import type { z } from "zod";
import { asError } from "./useLoaded";

/** Whether players see only what their characters do. */
export function VisionPanel({ campaign, scene, map, sight, walls, close }: { campaign: string; scene: string; map: z.infer<typeof SceneMap>; sight: Sight; walls: number; close: () => void }) {
  const [busy, setBusy] = useState<number>();
  const [error, setError] = useState<ApiError>();
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState<string>();
  const stop = useRef(new AbortController());
  useEffect(() => {
    stop.current = new AbortController();
    return () => stop.current.abort();
  }, []);
  const set = async (s: Sight) => {
    setError(undefined);
    setNote(undefined);
    try {
      try {
        await api.setSight(campaign, scene, s);
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== "incomplete") throw e;
        // The first time on this map.
        setBusy(0);
        await makeMinis(campaign, map, setBusy, stop.current.signal);
        await api.setSight(campaign, scene, s);
      }
    } catch (e) {
      if (!stop.current.signal.aborted) setError(asError(e));
    } finally {
      setBusy(undefined);
    }
  };
  return (
    <section className="panel" aria-label="Vision">
      <div className="panel-head">
        <h2>Vision</h2>
        <button className="plain" onClick={close}>
          Close
        </button>
      </div>
      <p>{sight.on ? "Each player sees only what their own character sees past the walls. What they can't see is black." : "Players see all of this map, walls or not."}</p>
      {!walls && <p className="problem">This scene has no walls yet, so nothing blocks the view. Draw them in Walls.</p>}
      {busy !== undefined ? (
        <div role="status">
          <p>Getting the map ready, once for each map: {Math.round(busy * 100)}%</p>
          <progress max={1} value={busy} />
        </div>
      ) : (
        <button className={sight.on ? "btn plainer" : "btn"} onClick={() => void set({ ...sight, on: !sight.on })}>
          {sight.on ? "Show players the whole map" : "Players see through their characters' eyes"}
        </button>
      )}
      {error && (
        <p className="problem" role="alert">
          {error.message}
        </p>
      )}
      {sight.on && (
        <>
          <label className="row check">
            <input type="checkbox" checked={sight.shared} onChange={(e) => void set({ ...sight, shared: e.target.checked })} />
            <span>The party shares its sight: what one sees, all do</span>
          </label>
          <label className="row check">
            <input type="checkbox" checked={sight.memory} onChange={(e) => void set({ ...sight, memory: e.target.checked })} />
            <span>Where they've been stays in sight, dim, without the creatures in it</span>
          </label>
          <p className="muted small">A character without a token here sees nothing. Everything is lit as by day for now: lights and darkness come next.</p>
          {sight.memory && (sure ? (
            <button
              className="btn danger"
              onClick={() => {
                setSure(false);
                api.forget(campaign, scene).then(
                  () => setNote("They remember nothing of this map but what they see now."),
                  (e) => setError(asError(e)),
                );
              }}
            >
              Yes, make them forget
            </button>
          ) : (
            <button className="btn plainer" onClick={() => setSure(true)}>
              Forget what they've explored
            </button>
          ))}
          {note && (
            <p className="fits" role="status">
              {note}
            </p>
          )}
        </>
      )}
    </section>
  );
}

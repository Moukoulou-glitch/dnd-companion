import { useEffect, useRef, useState } from "react";
import type { Grid, Scene } from "./shared/table";
import { api, ApiError } from "./api";
import { asError, useLoaded } from "./useLoaded";
import { Trouble } from "./Trouble";
import { MapView } from "./MapView";
import { GridPanel } from "./GridPanel";

/** A scene, over the whole window. */
export default function SceneScreen({ campaign, id }: { campaign: string; id: string }) {
  const [state, again] = useLoaded(async (s) => {
    const scene = (await api.scenes(campaign, s)).scenes.find((x) => x.id === id);
    if (!scene) throw new ApiError("This scene isn't here any more.", "not-found");
    return scene;
  }, `${campaign}/${id}`);
  if (state.is === "ready") return <Table key={id} campaign={campaign} scene={state.value} />;
  return (
    <div className="page">
      <a className="back" href={`#/c/${campaign}`}>
        ← Back to the campaign
      </a>
      {state.is === "loading" ? <p className="muted">Opening the scene…</p> : <Trouble error={state.error} again={again} />}
    </div>
  );
}

function Table({ campaign, scene }: { campaign: string; scene: Scene }) {
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const view = useRef<MapView>();
  const [zoom, setZoom] = useState(100);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [full, setFull] = useState(false);
  const [grid, setGrid] = useState<Grid>(scene.grid);
  const [setting, setSetting] = useState(false);
  useEffect(() => {
    document.title = `${scene.name} · Tabletop`;
    const v = (view.current = new MapView(host.current!, campaign, scene.map, setZoom, setMissing));
    v.setGrid(scene.grid);
    v.start().then(
      () => host.current?.focus({ preventScroll: true }),
      () => setError(new ApiError("This browser can't draw the map. Turn on hardware acceleration (WebGL), or try another browser.", "no-webgl")),
    );
    const f = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", f);
    return () => {
      document.title = "Tabletop";
      document.removeEventListener("fullscreenchange", f);
      v.destroy();
    };
  }, [campaign, scene]);
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : frame.current!.requestFullscreen()).catch((e) => setError(asError(e)));
  return (
    <div className="table" ref={frame}>
      <div ref={host} className="map" tabIndex={0} role="application" aria-label={`Map: ${scene.name}. Arrow keys move it, plus and minus zoom, 0 shows all of it.`} />
      <div className="bar left">
        <a href={`#/c/${campaign}`} aria-label="Back to the campaign" title="Back to the campaign">
          ←
        </a>
        <span className="scene-name">{scene.name}</span>
      </div>
      <div className="bar right">
        <button aria-label="Zoom out" title="Zoom out (−)" onClick={() => view.current?.zoomBy(0.8)}>
          −
        </button>
        <span className="zoom">{zoom}%</span>
        <button aria-label="Zoom in" title="Zoom in (+)" onClick={() => view.current?.zoomBy(1.25)}>
          +
        </button>
        <button title="Show the whole map (0)" onClick={() => view.current?.fit()}>
          Whole map
        </button>
        <button aria-expanded={setting} onClick={() => setSetting((x) => !x)}>
          Grid
        </button>
        <button onClick={() => void fullscreen()}>{full ? "Exit full screen" : "Full screen"}</button>
      </div>
      {setting && view.current && (
        <GridPanel
          view={view.current}
          map={scene.map}
          saved={grid}
          save={async (g) => setGrid((await api.changeScene(campaign, scene.id, { grid: g })).grid)}
          close={() => {
            setSetting(false);
            host.current?.focus({ preventScroll: true });
          }}
        />
      )}
      {(missing || error) && (
        <div className="bar note" role="alert">
          <span>{error?.message ?? "Some of the map didn't load."}</span>
          {missing && (
            <button
              onClick={() => {
                setMissing(false);
                view.current?.retry();
              }}
            >
              Try again
            </button>
          )}
        </div>
      )}
    </div>
  );
}

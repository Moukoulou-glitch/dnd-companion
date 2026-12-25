import { useEffect, useRef, useState } from "react";
import type { BridgeCharacter } from "@dnd/vtt-contract";
import { freePlace, snap, type Grid, type NewToken, type Scene } from "./shared/table";
import { api, ApiError } from "./api";
import { asError, useLoaded } from "./useLoaded";
import { Trouble } from "./Trouble";
import { MapView } from "./MapView";
import { GridPanel } from "./GridPanel";
import { TokenPanel, TokensPanel } from "./TokenPanels";
import { useNumbers } from "./useNumbers";
import { nextName, useTokens } from "./useTokens";

const SNAP = "tabletop-snap";
/** This viewer's own choice, in this browser; on unless they turned it off. */
const snapKept = () => {
  try {
    return localStorage.getItem(SNAP) !== "off";
  } catch {
    return true;
  }
};

/** A scene, over the whole window. */
export default function SceneScreen({ campaign, id }: { campaign: string; id: string }) {
  const [state, again] = useLoaded(async (s) => {
    const [{ scenes }, { characters }] = await Promise.all([api.scenes(campaign, s), api.campaign(campaign, s)]);
    const scene = scenes.find((x) => x.id === id);
    if (!scene) throw new ApiError("This scene isn't here any more.", "not-found");
    return { scene, characters };
  }, `${campaign}/${id}`);
  if (state.is === "ready") return <Table key={id} campaign={campaign} {...state.value} />;
  return (
    <div className="page">
      <a className="back" href={`#/c/${campaign}`}>
        ← Back to the campaign
      </a>
      {state.is === "loading" ? <p className="muted">Opening the scene…</p> : <Trouble error={state.error} again={again} />}
    </div>
  );
}

function Table({ campaign, scene, characters }: { campaign: string; scene: Scene; characters: BridgeCharacter[] }) {
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const view = useRef<MapView>();
  const [zoom, setZoom] = useState(100);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [full, setFull] = useState(false);
  const [grid, setGrid] = useState<Grid>(scene.grid);
  const [panel, setPanel] = useState<"grid" | "tokens">();
  const [selected, setSelected] = useState<string>();
  const [asking, setAsking] = useState<string>();
  const [snapping, setSnapping] = useState(snapKept);
  const { numbers, books, late } = useNumbers(campaign);
  const { tokens, change, add, remove } = useTokens(campaign, scene.id, characters, numbers, setError);
  const chosen = tokens.find((t) => t.id === selected);
  const back = () => host.current?.focus({ preventScroll: true });
  /** In the middle of what's on the screen, or beside those standing there. */
  const place = async (t: Omit<NewToken, "x" | "y">, near = view.current!.middle(), others = tokens) => {
    const size = t.size ?? 1;
    return add({ ...t, ...freePlace(grid, size, near.x, near.y, others) });
  };
  // Several added in a row: each beside the ones before it.
  const latest = useRef(tokens);
  latest.current = tokens;
  // The view tells what happens on the map; what to do about it is always the latest.
  const on = useRef({ select: setSelected, move: (id: string, x: number, y: number) => change(id, { x, y }), remove: setAsking });
  on.current = { select: setSelected, move: (id, x, y) => change(id, { x, y }), remove: setAsking };
  useEffect(() => {
    document.title = `${scene.name} · Tabletop`;
    const v = (view.current = new MapView(host.current!, campaign, scene.map, setZoom, setMissing, {
      select: (id) => on.current.select(id),
      move: (id, x, y) => on.current.move(id, x, y),
      remove: (id) => on.current.remove(id),
    }));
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
  useEffect(() => view.current?.setTokens(tokens, selected), [tokens, selected]);
  useEffect(() => {
    if (view.current) view.current.snapping = snapping;
    try {
      localStorage.setItem(SNAP, snapping ? "on" : "off");
    } catch {
      /* the choice just won't be remembered */
    }
  }, [snapping]);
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
        <button
          aria-expanded={panel === "tokens" && !chosen}
          onClick={() => {
            setSelected(undefined);
            setPanel(panel === "tokens" && !chosen ? undefined : "tokens");
          }}
        >
          Tokens
        </button>
        <button
          aria-expanded={panel === "grid" && !chosen}
          onClick={() => {
            setSelected(undefined);
            setPanel(panel === "grid" && !chosen ? undefined : "grid");
          }}
        >
          Grid
        </button>
        <button onClick={() => void fullscreen()}>{full ? "Exit full screen" : "Full screen"}</button>
      </div>
      {chosen && (
        <TokenPanel
          key={chosen.id}
          campaign={campaign}
          token={chosen}
          characters={characters}
          // Another size belongs elsewhere on the grid: a Large one stands on a corner.
          change={(c) => change(chosen.id, c.size !== undefined && snapping ? { ...c, ...snap(grid, c.size, chosen.x, chosen.y) } : c)}
          copy={() => {
            const { id: _, name, x, y, ...look } = chosen;
            void place({ ...look, character: null, label: nextName(name, tokens.map((t) => t.name)) }, { x, y }).then((t) => setSelected(t.id), () => undefined);
          }}
          remove={() => setAsking(chosen.id)}
          close={() => {
            setSelected(undefined);
            back();
          }}
        />
      )}
      {!chosen && panel === "tokens" && (
        <TokensPanel
          campaign={campaign}
          tokens={tokens}
          characters={characters}
          snapping={snapping}
          setSnapping={setSnapping}
          books={books}
          add={async (t) => {
            const made = await place(t, undefined, latest.current);
            latest.current = [...latest.current, { ...made, name: "" }];
          }}
          select={setSelected}
          close={() => {
            setPanel(undefined);
            back();
          }}
        />
      )}
      {!chosen && panel === "grid" && view.current && (
        <GridPanel
          view={view.current}
          map={scene.map}
          saved={grid}
          save={async (g) => setGrid((await api.changeScene(campaign, scene.id, { grid: g })).grid)}
          close={() => {
            setPanel(undefined);
            back();
          }}
        />
      )}
      {asking && tokens.some((t) => t.id === asking) && (
        <DeleteToken
          name={tokens.find((t) => t.id === asking)!.name}
          go={async () => {
            await remove(asking);
            setSelected(undefined);
          }}
          close={() => {
            setAsking(undefined);
            back();
          }}
        />
      )}
      {late && !missing && !error && tokens.some((t) => t.character) && (
        <div className="bar note" role="status">
          <span>The Companion doesn't answer: hit points are as they were at {late}.</span>
        </div>
      )}
      {(missing || error) && (
        <div className="bar note" role="alert">
          <span>{error?.message ?? "Some of the map didn't load."}</span>
          {!missing && error?.code !== "no-webgl" && <button onClick={() => (error?.code === "signed-out" ? location.reload() : setError(undefined))}>{error?.code === "signed-out" ? "Sign in again" : "OK"}</button>}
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

function DeleteToken({ name, go, close }: { name: string; go: () => Promise<void>; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<ApiError>();
  useEffect(() => box.current?.showModal(), []);
  return (
    <dialog ref={box} onClose={close} aria-labelledby="delete-token">
      <h2 id="delete-token">Delete {name}'s token?</h2>
      <p>It goes from this scene. A character stays as it is in the Companion.</p>
      {error && (
        <p className="problem" role="alert">
          {error.message}
        </p>
      )}
      <div className="ask-do">
        <button className="plain" onClick={close}>
          Keep it
        </button>
        <button className="btn danger" onClick={() => void go().then(close, (e) => setError(asError(e)))}>
          Delete token
        </button>
      </div>
    </dialog>
  );
}

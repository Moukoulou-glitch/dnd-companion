import { useEffect, useRef, useState } from "react";
import type { MapView } from "./MapView";
import type { Shape } from "./shared/fog";
import type { Grid } from "./shared/table";
import type { FogTools } from "./useFog";

/** Covering and opening the map for the players. */
export function FogPanel({ view, fog, grid, snapping, setSnapping, close }: { view: MapView; fog: FogTools; grid: Grid; snapping: boolean; setSnapping: (on: boolean) => void; close: () => void }) {
  const [open, setOpen] = useState(true);
  const [tool, setTool] = useState<"box" | "path">("box");
  const [sure, setSure] = useState(false);
  const { on } = fog;
  // The latest one, without starting a half-drawn shape over each time something on the table changes.
  const add = useRef(fog.add);
  add.current = fog.add;
  const squares = grid.type === "square";
  useEffect(() => {
    if (!on) return;
    const line = (v: number, start: number) => Math.round(squares && snapping ? start + Math.round((v - start) / grid.size) * grid.size : v);
    const send = (points: Shape["points"]) => {
      view.clearDrawn();
      setSure(false);
      add.current({ open, points });
    };
    if (tool === "box")
      view.drawBox((b) => {
        const [x, y, right, bottom] = [line(b.x, grid.x), line(b.y, grid.y), line(b.x + b.width, grid.x), line(b.y + b.height, grid.y)];
        if (right > x && bottom > y) send([[x, y], [right, y], [right, bottom], [x, bottom]]);
        else view.clearDrawn();
      });
    else view.drawPath((p) => send(p.map(({ x, y }) => [Math.round(x), Math.round(y)])));
    return () => {
      view.drawBox();
      view.drawPath();
    };
  }, [view, on, open, tool, grid, squares, snapping]);
  const pick = <T,>(name: string, now: T, set: (v: T) => void, all: [T, string][]) => (
    <fieldset>
      <legend>{name}</legend>
      <div className="types">
        {all.map(([v, text]) => (
          <label key={text}>
            <input type="radio" name={name} checked={now === v} onChange={() => set(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <section className="panel" aria-label="Cover">
      <div className="panel-head">
        <h2>Cover</h2>
        <button className="plain" onClick={close}>
          Close
        </button>
      </div>
      {on === undefined && <p className="muted">One moment…</p>}
      {on === false && (
        <>
          <p>When you show this scene, players see all of its map.</p>
          <button className="btn" onClick={() => fog.turn(true)}>
            Cover the map
          </button>
          <p className="muted small">{fog.shapes.length ? "The areas you opened before are still open." : "Then you open it for them, area by area."}</p>
        </>
      )}
      {on && (
        <>
          <p className="muted small">Players see nothing under the shade. Tokens there are hidden too, except each player's own.</p>
          {pick("What to do", open, setOpen, [[true, "Reveal"], [false, "Hide"]])}
          {pick("Draw", tool, setTool, [["box", "Box"], ["path", "Free shape"]])}
          <p className="small">{tool === "box" ? "Drag a box on the map." : "Click corner after corner. Click the first one again, or press Enter, to finish. Esc starts over."}</p>
          {tool === "box" && squares && (
            <label className="row check">
              <input type="checkbox" checked={snapping} onChange={(e) => setSnapping(e.target.checked)} />
              <span>Boxes line up with the grid</span>
            </label>
          )}
          <p className="small" role="status">
            {fog.busy ? "Sending it to the table…" : `${fog.shapes.length} ${fog.shapes.length === 1 ? "area" : "areas"} drawn.`}
          </p>
          <div className="stack">
            <button className="btn plainer" disabled={!fog.shapes.length} onClick={fog.undo}>
              Undo the last area
            </button>
            {sure ? (
              <button
                className="btn danger"
                onClick={() => {
                  setSure(false);
                  fog.clear();
                }}
              >
                Yes, cover everything
              </button>
            ) : (
              <button className="btn plainer" disabled={!fog.shapes.length} onClick={() => setSure(true)}>
                Cover everything again
              </button>
            )}
            <button className="btn plainer" onClick={() => fog.turn(false)}>
              Show the whole map
            </button>
          </div>
        </>
      )}
    </section>
  );
}

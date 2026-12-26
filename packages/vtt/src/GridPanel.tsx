import { useEffect, useRef, useState } from "react";
import type { ApiError } from "./api";
import type { Box, MapView } from "./MapView";
import { Grid, NO_GRID, gridFromBox, wholeSize } from "./shared/table";
import { asError } from "./useLoaded";

const TYPES: [Grid["type"], string][] = [
  ["none", "None"],
  ["square", "Squares"],
  ["hexRows", "Hexes in rows"],
  ["hexColumns", "Hexes in columns"],
];
const tidy = (n: number) => String(Math.round(n * 100) / 100);

/** A number typed: taken when it makes sense, left as typed until then. */
function Num({ label, value, min, max, step = 1, set }: { label: string; value: number; min: number; max: number; step?: number; set: (n: number) => void }) {
  const [text, setText] = useState<string>();
  return (
    <label className="num">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={text ?? tidy(value)}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value !== "" && n >= min && n <= max) set(n);
        }}
        onBlur={() => setText(undefined)}
      />
    </label>
  );
}

/** Sets a scene's grid, shown on the map as it changes; kept when saved. */
export function GridPanel({ view, map, saved, save, close }: { view: MapView; map: { width: number; height: number }; saved: Grid; save: (g: Grid) => Promise<void>; close: () => void }) {
  // The first time: squares that fit the map a whole number of times, about as big as most maps have them.
  const [grid, setGrid] = useState<Grid>(() => (saved.type === "none" && saved.size === NO_GRID.size ? { ...saved, type: "square", size: map.width / Math.round(map.width / 100) || 100 } : saved));
  const [across, setAcross] = useState(5);
  const [down, setDown] = useState(5);
  const [box, setBox] = useState<Box>();
  const [drawing, setDrawing] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  const kept = useRef(saved);
  const change = (g: Partial<Grid>) => setGrid((was) => ({ ...was, ...g }));
  useEffect(() => view.setGrid(grid), [view, grid]);
  // Closed without saving: the map shows the grid as it was.
  useEffect(
    () => () => {
      view.drawBox(undefined);
      view.setGrid(kept.current);
    },
    [view],
  );
  useEffect(() => {
    if (box) change(gridFromBox(map, box, across, down));
  }, [box, across, down, map]);
  const draw = () => {
    setDrawing(true);
    view.drawBox((b) => {
      view.drawBox(undefined);
      setDrawing(false);
      setBox(b);
    });
  };
  const square = grid.type === "square";
  const nudge = (x: number, y: number) => change({ x: grid.x + x, y: grid.y + y });
  const whole = square && Math.abs((wholeSize(map, grid.size) ?? 0) - grid.size) < 0.005;
  return (
    <form
      className="panel"
      aria-label="Grid"
      // Sizes in between the arrows' steps are fine (106.07); each field checks its own.
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError(undefined);
        // Kept as shown: rounded no more than the eye would ever see.
        const g = Grid.safeParse({ ...grid, size: Math.round(grid.size * 1e4) / 1e4, x: Math.round(grid.x * 100) / 100, y: Math.round(grid.y * 100) / 100 });
        if (!g.success) return setBusy(false);
        save(g.data).then(
          () => {
            kept.current = g.data;
            close();
          },
          (e2) => {
            setError(asError(e2));
            setBusy(false);
          },
        );
      }}
    >
      <h2>Grid</h2>
      <div className="types" role="radiogroup" aria-label="Kind of grid">
        {TYPES.map(([type, name]) => (
          <label key={type}>
            <input type="radio" name="type" checked={grid.type === type} onChange={() => change({ type })} />
            <span>{name}</span>
          </label>
        ))}
      </div>
      {square && (
        <fieldset>
          <legend>Match the map's own squares</legend>
          <p>{drawing ? "Drag a box on the map, corner to corner, over that many squares." : "Say how many squares, then draw a box around them. More squares, closer match."}</p>
          <div className="row">
            <Num label="Across" value={across} min={1} max={100} set={(n) => setAcross(Math.round(n))} />
            <Num label="Down" value={down} min={1} max={100} set={(n) => setDown(Math.round(n))} />
            <button type="button" className={drawing ? "btn on" : "btn"} onClick={() => (drawing ? (setDrawing(false), view.drawBox(undefined)) : draw())}>
              {drawing ? "Stop" : box ? "Draw again" : "Draw a box"}
            </button>
          </div>
        </fieldset>
      )}
      {grid.type !== "none" && (
        <>
          <div className="row">
            <Num label={square ? "Square, in pixels" : "Hex, in pixels"} value={grid.size} min={8} max={4000} step={0.5} set={(size) => change({ size })} />
            {square && <Num label="Squares across the map" value={map.width / grid.size} min={1} max={Math.floor(map.width / 8)} set={(n) => change({ size: map.width / n })} />}
          </div>
          {whole && <p className="fits">A whole number of squares fits this map.</p>}
          <div className="row">
            <span className="grow">Move it a pixel</span>
            <button type="button" className="plain arrow" aria-label="Move the grid left" onClick={() => nudge(-1, 0)}>←</button>
            <button type="button" className="plain arrow" aria-label="Move the grid up" onClick={() => nudge(0, -1)}>↑</button>
            <button type="button" className="plain arrow" aria-label="Move the grid down" onClick={() => nudge(0, 1)}>↓</button>
            <button type="button" className="plain arrow" aria-label="Move the grid right" onClick={() => nudge(1, 0)}>→</button>
          </div>
          <label className="row">
            <span className="grow">Colour</span>
            <input type="color" value={grid.color} onChange={(e) => change({ color: e.target.value.toLowerCase() })} />
          </label>
          <label className="row">
            <span className="grow">Strength</span>
            <input type="range" min={0.05} max={1} step={0.05} value={grid.opacity} onChange={(e) => change({ opacity: Number(e.target.value) })} />
          </label>
          <label className="row">
            <span className="grow">Line</span>
            <input type="range" min={1} max={4} step={1} value={grid.line} onChange={(e) => change({ line: Number(e.target.value) })} />
          </label>
        </>
      )}
      {error && (
        <p className="problem" role="alert">
          {error.message}
        </p>
      )}
      <div className="ask-do">
        <button type="button" className="plain" onClick={close}>
          Cancel
        </button>
        <button className="btn" disabled={busy}>
          Save grid
        </button>
      </div>
    </form>
  );
}

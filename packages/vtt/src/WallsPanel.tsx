import { useEffect, useState } from "react";
import type { Drawing, WallTool } from "./WallTool";
import type { Grid } from "./shared/table";
import type { Things } from "./useThings";
import type { Wall } from "./shared/walls";
import { LOW_FEET } from "./shared/tall";

/** Past everything; low enough to be seen over; or so many feet. `value`: null when those picked differ. */
function Top({ value, set }: { value: number | undefined | null; set: (top: number | undefined) => void }) {
  const [typed, setTyped] = useState(value ? String(value) : "");
  useEffect(() => setTyped(value ? String(value) : ""), [value]);
  const keep = () => {
    const n = Math.round(Number(typed));
    if (n >= 1 && n <= 200) n !== value && set(n);
    else setTyped(value ? String(value) : "");
  };
  return (
    <fieldset className="wall-top">
      <legend>Height</legend>
      <div className="row">
        <button type="button" className="chip" aria-pressed={value === undefined} title="Nobody sees over it, however high they are" onClick={() => set(undefined)}>
          Full
        </button>
        <button type="button" className="chip" aria-pressed={value === LOW_FEET} title={`A fence, a hedge, a low wall: ${LOW_FEET} feet`} onClick={() => set(LOW_FEET)}>
          Low
        </button>
        <label className="row">
          <input className="field short" inputMode="numeric" value={typed} placeholder="–" aria-label="Height in feet" onChange={(e) => setTyped(e.target.value)} onBlur={keep} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          <span>ft</span>
        </label>
      </div>
      {value !== undefined && <p className="muted small">Those higher than it see over it, but not right behind it. A creature behind it shows, unless it's low enough itself (prone, or Tiny).</p>}
    </fieldset>
  );
}

type Does = "pick" | "erase" | Wall["kind"];

/** Walls, doors and windows: drawing them, and changing one. */
export function WallsPanel({ tool, tools, grid, picked, pick, close }: { tool: WallTool; tools: Things<Wall>; grid: Grid; picked: ReadonlySet<string>; pick: (ids: string[]) => void; close: () => void }) {
  const [does, setDoes] = useState<Does>("wall");
  const [how, setHow] = useState<"corners" | "room" | "hand">("corners");
  const [snapping, setSnapping] = useState(false);
  const [sure, setSure] = useState(false);
  /** The next walls': past everything till the DM says otherwise. */
  const [top, setTop] = useState<number>();
  useEffect(() => {
    tool.top = top;
    return () => void (tool.top = undefined);
  }, [tool, top]);
  const { all: walls, change, undo } = tools;
  const one = picked.size === 1 ? walls.find((w) => picked.has(w.id)) : undefined;
  useEffect(() => {
    const d: Drawing = does === "pick" || does === "erase" ? { does } : { does: "draw", kind: does, how };
    tool.drawing = d;
  }, [tool, does, how]);
  useEffect(() => {
    tool.snapping = snapping;
  }, [tool, snapping]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      // By where the key is, so that a Greek keyboard does the same.
      const to = ({ KeyW: "wall", KeyD: "door", KeyN: "window", KeyS: "pick", KeyE: "erase" } as Record<string, Does>)[e.code];
      if (to && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target instanceof HTMLInputElement && e.target.type === "text")) {
        setDoes(to);
        pick([]);
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.code !== "KeyZ" || e.shiftKey || !undo) return;
      e.preventDefault();
      undo();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [undo, pick]);
  const radio = <T extends string>(name: string, now: T, set: (v: T) => void, all: [T, string][]) => (
    <fieldset>
      <legend>{name}</legend>
      <div className={all.length === 3 ? "types three" : "types"}>
        {all.map(([v, text]) => (
          <label key={v}>
            <input type="radio" name={name} checked={now === v} onChange={() => set(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
  const solid = walls.filter((w) => picked.has(w.id) && w.kind === "wall");
  const topped = (w: Wall, to: number | undefined): Wall => {
    const { top: _, ...rest } = w;
    return to === undefined ? rest : { ...rest, top: to };
  };
  const put = (w: Wall) => change({ remove: [], put: [w] });
  const flag = (w: Wall, what: "open" | "locked" | "secret", text: string) => (
    <label className="row check">
      <input type="checkbox" checked={!!w[what]} onChange={(e) => put({ ...w, [what]: e.target.checked })} />
      <span>{text}</span>
    </label>
  );
  const hint =
    does === "pick"
      ? "Click a wall, door or window, or drag a box over several (Shift adds more). Drag a corner to move it. Delete takes them away."
      : does === "erase"
        ? "Drag along a wall: the piece in red goes, and the rest stays. A click takes one straight side. Doors go with Select."
      : does !== "wall"
        ? `Drag from one side of the ${does} to the other, or click both. On a wall it takes that piece's place.`
        : how === "corners"
          ? "Click corner after corner, or drag. A right click ends the wall, Backspace takes back a corner, Esc starts over."
          : how === "room"
            ? "Drag a box: four walls at once."
            : "Drag along the wall, as you'd trace it.";
  return (
    <section className="panel" aria-label="Walls">
      <div className="panel-head">
        <h2>Walls</h2>
        <button className="plain" onClick={close}>
          Close
        </button>
      </div>
      {radio<Does>("Tool", does, (v) => (setDoes(v), pick([])), [["wall", "Wall (W)"], ["door", "Door (D)"], ["window", "Window (N)"], ["pick", "Select (S)"], ["erase", "Erase (E)"]])}
      {does === "wall" && radio("Draw", how, setHow, [["corners", "Corners"], ["room", "Room"], ["hand", "Freehand"]])}
      {does === "wall" && <Top value={top} set={setTop} />}
      <p className="small">{hint}</p>
      {does !== "pick" && does !== "erase" && grid.type === "square" && (
        <label className="row check">
          <input type="checkbox" checked={snapping} onChange={(e) => setSnapping(e.target.checked)} />
          <span>Corners line up with the grid</span>
        </label>
      )}
      {does !== "pick" && does !== "erase" && <p className="muted small">Drag with the right button to move the map. Shift keeps a wall straight; Alt joins it to nothing.</p>}
      {does === "pick" && solid.length > 0 && <Top value={solid.every((w) => w.top === solid[0]!.top) ? solid[0]!.top : null} set={(to) => change({ remove: [], put: solid.map((w) => topped(w, to)) })} />}
      {does === "pick" && one && (
        <div className="numbers">
          <label className="stack">
            <span>This is a</span>
            <select className="field" value={one.kind} onChange={(e) => put({ id: one.id, kind: e.target.value as Wall["kind"], points: one.points })}>
              <option value="wall">Wall</option>
              {(one.points.length === 2 || one.kind === "door") && <option value="door">Door</option>}
              <option value="window">Window</option>
            </select>
          </label>
          {one.kind === "door" && (
            <>
              {flag(one, "open", "Open")}
              {flag(one, "locked", "Locked: players can't open it")}
              {flag(one, "secret", "Secret: players see a wall")}
            </>
          )}
          <button
            className="btn danger"
            onClick={() => {
              change({ remove: [one.id], put: [] });
              pick([]);
            }}
          >
            Delete
          </button>
        </div>
      )}
      {picked.size > 1 && (
        <button
          className="btn danger"
          onClick={() => {
            change({ remove: [...picked], put: [] });
            pick([]);
          }}
        >
          Delete these {picked.size}
        </button>
      )}
      <p className="muted small" role="status">
        {walls.length === 0 ? "No walls yet. They count for players once Vision is on." : `${(["wall", "door", "window"] as const).map((k) => [walls.filter((w) => w.kind === k).length, k] as const).map(([n, k]) => `${n} ${k}${n === 1 ? "" : "s"}`).join(", ")}. Only you see them.`}
      </p>
      <div className="stack">
        <button className="btn plainer" disabled={!undo} onClick={undo}>
          Undo
        </button>
        {sure ? (
          <button
            className="btn danger"
            onClick={() => {
              setSure(false);
              pick([]);
              change({ remove: walls.map((w) => w.id), put: [] });
            }}
          >
            Yes, delete all of them
          </button>
        ) : (
          <button className="btn plainer" disabled={!walls.length} onClick={() => setSure(true)}>
            Delete all walls
          </button>
        )}
      </div>
    </section>
  );
}

import { useEffect, useState } from "react";
import type { GroundDoes, GroundTool } from "./GroundTool";
import { HeightField } from "./HeightField";
import { feetText, type Zone } from "./shared/ground";
import type { Things } from "./useThings";

const WAYS: [GroundDoes, string][] = [["hand", "Freehand"], ["corners", "Corners"], ["box", "Box"], ["circle", "Circle"], ["pick", "Change one"]];
const HOW: Record<GroundDoes, string> = {
  hand: "Drag round the hill, ledge or pit.",
  corners: "Click corner after corner. Click the first one again, or press Enter, to finish. Esc starts over.",
  box: "Drag a box on the map.",
  circle: "Drag from the middle outwards.",
  pick: "Click one to change its height. Drag it, or one of its corners, to move it. Delete takes it away.",
};
const FEET = [-10, 5, 10, 15, 20, 30, 40];

/** How high the ground lies, for the players to see. */
export function GroundPanel({ tool, things, picked, pick, snapping, shown, show, close }: { tool: GroundTool; things: Things<Zone>; picked: string | undefined; pick: (id: string | undefined) => void; snapping: boolean; /** On the DM's own map. */ shown: boolean; show: (on: boolean) => void; close: () => void }) {
  const [does, setDoes] = useState<GroundDoes>("hand");
  const [next, setNext] = useState(10);
  const [gentle, setGentle] = useState(false);
  const { all, change, undo } = things;
  const one = does === "pick" ? all.find((z) => z.id === picked) : undefined;
  useEffect(() => {
    tool.does = does;
    if (does !== "pick") pick(undefined);
    return () => tool.drop();
  }, [tool, does]);
  useEffect(() => void Object.assign(tool, { feet: next, slope: gentle, snapping }), [tool, next, gentle, snapping]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.code !== "KeyZ" || e.shiftKey || !undo || (e.target as HTMLElement).matches("input, textarea")) return;
      e.preventDefault();
      undo();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [undo]);
  const feet = one?.feet ?? next;
  const set = (n: number) => (one ? n !== one.feet && change({ remove: [], put: [{ ...one, feet: n }] }) : setNext(n));
  return (
    <section className="panel" aria-label="Heights of the ground">
      <div className="panel-head">
        <h2>Heights</h2>
        <button className="plain" onClick={close}>
          Close
        </button>
      </div>
      <div className="chips" role="radiogroup" aria-label="How to draw">
        {WAYS.map(([v, text]) => (
          <button key={v} type="button" className="chip" role="radio" aria-checked={does === v} aria-pressed={does === v} onClick={() => setDoes(v)}>
            {text}
          </button>
        ))}
      </div>
      <p className="small">{HOW[does]}</p>
      {(does !== "pick" || one) && (
        <>
          <div className="chips" role="group" aria-label="Height in feet">
            {FEET.map((n) => (
              <button key={n} type="button" className="chip" aria-pressed={feet === n} onClick={() => set(n)}>
                {feetText(n)}
              </button>
            ))}
          </div>
          <HeightField value={feet} set={set} label="Or type it (ft)" />
          <label className="row check">
            <input
              type="checkbox"
              checked={one ? !!one.slope : gentle}
              onChange={(e) => {
                if (!one) return setGentle(e.target.checked);
                const { slope: _, ...z } = one;
                change({ remove: [], put: [e.target.checked ? { ...z, slope: true } : z] });
              }}
            />
            <span>A slope: walked up, with no climbing</span>
          </label>
        </>
      )}
      {one && (
        <div className="ask-do">
          <button
            className="plain"
            onClick={() => {
              change({ remove: [one.id], put: [] });
              pick(undefined);
            }}
          >
            Delete
          </button>
          <button className="btn" onClick={() => pick(undefined)}>
            Done
          </button>
        </div>
      )}
      <p className="muted small">Without that, its edge is climbed: 2 feet of movement for each, up or down. It hides what's behind it, while Vision is on. Feet are from the scene's ground. Draw one within another for a higher part: the smaller one counts. Players see them only where they've been able to look.</p>
      <label className="row check">
        <input type="checkbox" checked={shown} onChange={(e) => show(e.target.checked)} />
        <span>Keep them on my map when this is closed</span>
      </label>
      <button className="btn plainer" disabled={!undo} onClick={undo}>
        Undo
      </button>
    </section>
  );
}

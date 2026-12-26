import { useEffect, useState } from "react";
import type { LightTool } from "./LightTool";
import { KINDS, kindOf, type Ambient, type Glow, type Light } from "./shared/lights";
import type { Sight } from "./shared/live";
import type { Things } from "./useThings";

const AMBIENTS: [Ambient, string][] = [["day", "Day"], ["dusk", "Dusk"], ["dark", "Dark"]];
const TELLS: Record<Ambient, string> = {
  day: "Everything in sight is lit.",
  dusk: "Everything in sight is dim, but for what's near a light. Darkvision sees it as by day, as far as it reaches.",
  dark: "Black, but for what's near a light. Darkvision sees shades of grey, as far as it reaches.",
};

/** The same few choices for any light, on the map or carried. */
export function GlowFields({ glow, change }: { glow: Glow; change: (g: Glow) => void }) {
  const kind = kindOf(glow);
  const feet = (name: "bright" | "dim", text: string) => (
    <label className="stack grow">
      <span>{text}</span>
      <input className="field" type="number" min={0} max={300} step={5} value={glow[name]} onChange={(e) => change({ ...glow, [name]: Math.max(0, Math.min(300, Math.round(Number(e.target.value) || 0))) })} />
    </label>
  );
  return (
    <>
      <label className="stack">
        <span>Kind</span>
        <select className="field" value={kind ?? ""} onChange={(e) => change(KINDS.find((k) => k.name === e.target.value)!.glow)}>
          {!kind && <option value="">Your own</option>}
          {KINDS.map((k) => (
            <option key={k.name}>{k.name}</option>
          ))}
        </select>
      </label>
      <div className="row">
        {feet("bright", "Bright (ft)")}
        {feet("dim", "Then dim (ft)")}
      </div>
      <div className="row">
        <label className="stack grow">
          <span>Flicker</span>
          <select className="field" value={glow.effect} onChange={(e) => change({ ...glow, effect: e.target.value as Glow["effect"] })}>
            <option value="steady">None</option>
            <option value="flame">Like a flame</option>
            <option value="pulse">Slow pulse</option>
          </select>
        </label>
        <label className="stack">
          <span>Colour</span>
          <input type="color" value={glow.color} onChange={(e) => change({ ...glow, color: e.target.value.toLowerCase() })} />
        </label>
      </div>
    </>
  );
}

/** How light a scene is, and its lights. */
export function LightsPanel({ tool, things, sight, setSight, picked, pick, close }: { tool: LightTool; things: Things<Light>; sight: Sight; setSight: (s: Sight) => void; picked: string | undefined; pick: (id: string | undefined) => void; close: () => void }) {
  const [next, setNext] = useState(KINDS[0]!.name);
  const { all, change, undo } = things;
  const one = all.find((l) => l.id === picked);
  useEffect(() => {
    tool.next = KINDS.find((k) => k.name === next)!.glow;
    return () => {
      tool.next = undefined;
    };
  }, [tool, next]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.code !== "KeyZ" || e.shiftKey || !undo) return;
      e.preventDefault();
      undo();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [undo]);
  return (
    <section className="panel" aria-label="Lights">
      <div className="panel-head">
        <h2>Lights</h2>
        <button className="plain" onClick={close}>
          Close
        </button>
      </div>
      <fieldset>
        <legend>This scene is by</legend>
        <div className="types three">
          {AMBIENTS.map(([v, text]) => (
            <label key={v}>
              <input type="radio" name="ambient" checked={sight.ambient === v} onChange={() => setSight({ ...sight, ambient: v })} />
              <span>{text}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="small">{TELLS[sight.ambient]}</p>
      {!sight.on && <p className="problem">Players see light and dark only while Vision is on for this scene.</p>}
      {one ? (
        <div className="numbers">
          <GlowFields glow={{ bright: one.bright, dim: one.dim, color: one.color, effect: one.effect }} change={(g) => change({ remove: [], put: [{ ...one, ...g }] })} />
          <label className="row check">
            <input type="checkbox" checked={!one.off} onChange={(e) => change({ remove: [], put: [{ ...one, off: !e.target.checked }] })} />
            <span>Lit</span>
          </label>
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
        </div>
      ) : (
        <>
          <label className="stack">
            <span>Click the map to set down a</span>
            <select className="field" value={next} onChange={(e) => setNext(e.target.value)}>
              {KINDS.map((k) => (
                <option key={k.name}>{k.name}</option>
              ))}
            </select>
          </label>
          <p className="muted small">Click a light to change it, drag it to move it. One that a creature carries is set on its token.</p>
        </>
      )}
      <p className="muted small" role="status">
        {all.length === 1 ? "1 light here." : `${all.length} lights here.`}
      </p>
      <button className="btn plainer" disabled={!undo} onClick={undo}>
        Undo
      </button>
    </section>
  );
}

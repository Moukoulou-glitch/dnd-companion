import { useEffect, useState } from "react";
import type { LightTool } from "./LightTool";
import { KINDS, glowOf, kindOf, type Ambient, type Glow, type Light } from "./shared/lights";
import type { Sight } from "./shared/live";
import type { Things } from "./useThings";
import { HeightField } from "./HeightField";
import { LAMP_FEET } from "./shared/tall";

const AMBIENTS: [Ambient, string][] = [["day", "Day"], ["dusk", "Dusk"], ["dark", "Dark"]];
const TELLS: Record<Ambient, string> = {
  day: "Everything in sight is lit.",
  dusk: "Everything in sight is dim, but for what's near a light. Darkvision sees it as by day, as far as it reaches.",
  dark: "Black, but for what's near a light. Darkvision sees shades of grey, as far as it reaches.",
};

/** The same few choices for any light, on the map or carried. */
export function GlowFields({ glow, change }: { glow: Glow; change: (g: Glow) => void }) {
  const kind = kindOf(glow);
  const angle = glow.angle ?? 360;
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
        <select className="field" value={kind ?? ""} onChange={(e) => change({ ...(glow.direction !== undefined ? { direction: glow.direction } : {}), ...KINDS.find((k) => k.name === e.target.value)!.glow })}>
          {!kind && <option value="">Your own</option>}
          {KINDS.map((k) => (
            <option key={k.name}>{k.name}</option>
          ))}
        </select>
      </label>
      {glow.darkness ? (
        <>
          {feet("bright", "Reaches (ft)")}
          <p className="muted small">Magical darkness: no light shines in it and nobody sees into it, or past it, but with truesight, blindsight or Devil's Sight.</p>
        </>
      ) : (
        <>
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
      <label className="row check">
        <input type="checkbox" checked={!!glow.vivid} onChange={(e) => change(glowOf({ ...glow, vivid: e.target.checked }))} />
        <span>Full colour: what it falls on takes its colour</span>
      </label>
      <label className="row">
        <span className="grow">Width {angle === 360 ? "all round" : `${angle}°`}</span>
        <input type="range" aria-label="Width in degrees" min={10} max={360} step={5} value={angle} onChange={(e) => change(Number(e.target.value) === 360 ? glowOf({ ...glow, angle: undefined, direction: undefined }) : { ...glow, angle: Number(e.target.value), direction: glow.direction ?? 0 })} />
      </label>
      {angle < 360 && (
        <label className="row">
          <span className="grow">Direction {glow.direction ?? 0}°</span>
          <input type="range" aria-label="Direction in degrees" min={0} max={355} step={5} value={glow.direction ?? 0} onChange={(e) => change({ ...glow, direction: Number(e.target.value) })} />
        </label>
      )}
        </>
      )}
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
          <GlowFields glow={glowOf(one)} change={(g) => change({ remove: [], put: [{ id: one.id, x: one.x, y: one.y, ...(one.off ? { off: true } : {}), ...(one.height !== undefined ? { height: one.height } : {}), ...g }] })} />
          {one.angle !== undefined && one.angle < 360 && <p className="muted small">Or drag the white dot on the map to aim it.</p>}
          <HeightField value={one.height ?? LAMP_FEET} set={(height) => change({ remove: [], put: [{ ...one, height: Math.max(0, Math.min(1000, height)) }] })} />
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

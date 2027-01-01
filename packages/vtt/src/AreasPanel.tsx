import { spellSlug, stays } from "./shared/casts";
import { useEffect, useMemo, useState } from "react";
import type { AreaTool } from "./AreaTool";
import type { BridgeCharacter } from "@dnd/vtt-contract";
import { RuleFields } from "./RuleFields";
import { burnsFor } from "./shared/fire";
import type { Work } from "./SquareTool";
import { acts, inWords, type Rule } from "./shared/hazards";
import { named } from "./RulerPanel";
import { HeightField } from "./HeightField";
import type { onGround } from "./shared/areas";
import { AREA_FEET, Shape, aims, tidy, tilts, wordsOf, type Area, type AreaKind, type SpellArea, type Touched } from "./shared/areas";
import type { Shown } from "./TokenLayer";
import type { Things } from "./useThings";

const NAMES: Record<Shape, string> = { sphere: "Sphere", cylinder: "Cylinder", cone: "Cone", cube: "Cube", line: "Line", patch: "Drawn" };
const SIZE: Record<Shape, string> = { sphere: "Radius (ft)", cylinder: "Radius (ft)", cone: "Length (ft)", cube: "Side (ft)", line: "Length (ft)", patch: "" };
const FIRST: Record<Shape, number> = { sphere: 20, cylinder: 10, cone: 15, cube: 15, line: 100, patch: 5 };

function KindFields({ kind, change, drawn = false }: { kind: AreaKind; /** Drawn by hand already: it can't become a circle, nor a circle that. */ drawn?: boolean; change: (k: Partial<AreaKind>) => void }) {
  const feet = (name: "size" | "width" | "tall", text: string) => <Feet key={`${name} ${kind.shape}`} text={text} value={kind[name] ?? (name === "size" || name === "width" ? 5 : kind.shape === "cube" ? kind.size : undefined)} set={(n) => change({ [name]: n })} />;
  return (
    <>
      <div className="chips" role="radiogroup" aria-label="Shape">
        {(drawn ? (["patch"] as const) : Shape.options).map((s) => (
          <button key={s} type="button" className="chip" role="radio" aria-checked={kind.shape === s} aria-pressed={kind.shape === s} onClick={() => kind.shape !== s && change({ shape: s, size: FIRST[s], ...(s === "cylinder" ? { tall: 40 } : {}) })}>
            {NAMES[s]}
          </button>
        ))}
      </div>
      <div className="row">
        {kind.shape !== "patch" && feet("size", SIZE[kind.shape])}
        {kind.shape === "line" && feet("width", "Width (ft)")}
        {(kind.shape === "cylinder" || kind.shape === "cube") && feet("tall", "Height (ft)")}
        <label className="stack">
          <span>Colour</span>
          <input type="color" value={kind.color} onChange={(e) => change({ color: e.target.value.toLowerCase() })} />
        </label>
      </div>
      <label className="row check">
        <input type="checkbox" checked={!!kind.rough} onChange={(e) => change({ rough: e.target.checked })} />
        <span>Difficult ground: each foot costs one more</span>
      </label>
    </>
  );
}
/** Kept when it's a size there can be; typed on meanwhile. */
function Feet({ text, value, set }: { text: string; value: number | undefined; set: (n: number) => void }) {
  const text1 = value === undefined ? "" : String(value);
  const [typed, setTyped] = useState(text1);
  useEffect(() => setTyped(text1), [text1]);
  return (
    <label className="stack grow">
      <span>{text}</span>
      <input
        className="field"
        type="number"
        min={5}
        max={AREA_FEET}
        step={5}
        value={typed}
        placeholder="Any"
        onChange={(e) => {
          setTyped(e.target.value);
          const n = Math.round(Number(e.target.value));
          if (n >= 5 && n <= AREA_FEET) set(n);
        }}
        onBlur={() => setTyped(text1)}
      />
    </label>
  );
}

/** Areas of effect: the next one's shape, or the one picked and whom it touches. */
export function AreasPanel({ work, setWork, tool, things, tokens, touched, grounded, aims: at, aimAt, walls, spells, picked, pick, select, close, characters, kept }: { /** What a press on one of its squares does. */ work: Work | undefined; setWork: (w: Work | undefined) => void; characters: BridgeCharacter[]; /** The spells kept up now, as their casters do. */ kept: { by?: string | undefined; name: string; rule?: Rule }[]; tool: AreaTool; things: Things<Area>; tokens: Shown[]; touched: Touched[]; /** Where the one picked touches the ground. */ grounded: ReturnType<typeof onGround> | undefined; /** Those where it was last pointed, when there are several, and which one it's pointed at. */ aims: { all: { id: string; name: string; height?: number | undefined }[]; of: string | undefined } | undefined; aimAt: (id: string) => void; walls: boolean; spells: SpellArea[]; picked: string | undefined; pick: (id: string | undefined) => void; select: (ids: string[]) => void; close: () => void }) {
  const [next, setNext] = useState<AreaKind & { self?: boolean; rule?: Rule; by?: string }>({ shape: "sphere", size: 20, color: "#ff7a45" });
  const [spell, setSpell] = useState("");
  const { all, change, undo } = things;
  const one = all.find((a) => a.id === picked);
  useEffect(() => {
    tool.next = next;
    return () => {
      tool.next = undefined;
    };
  }, [tool, next]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.code !== "KeyZ" || e.shiftKey || !undo || (e.target as HTMLElement).matches("input, textarea")) return;
      e.preventDefault();
      undo();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [undo]);
  const put = (c: Partial<Area>) => {
    if (!one) return;
    // Another shape has other squares.
    const anew = "shape" in c || "size" in c || "width" in c || "direction" in c;
    const next = { ...one, ...(anew ? { gone: undefined, fire: undefined, lit: undefined } : {}), ...c };
    change({ remove: [], put: [tidy({ ...next, ...(aims(next.shape) ? { direction: next.direction ?? 90 } : {}) })] });
  };
  /** A spell's rule as whoever keeps it up casts it now: their DC, their slot. */
  const keeper = (s: SpellArea) => kept.find((k) => spellSlug(k.name) === spellSlug(s.name));
  const ruleOf = (s: SpellArea) => keeper(s)?.rule ?? s.rule;
  const byName = useMemo(() => new Map(spells.map((s) => [s.name.toLowerCase(), s])), [spells]);
  const cast = (name: string) => {
    setSpell(name);
    const s = byName.get(name.trim().toLowerCase());
    if (s) setNext((n) => ({ shape: s.shape, size: s.size, ...(s.width ? { width: s.width } : {}), ...(s.tall ? { tall: s.tall } : {}), ...(s.rough ? { rough: true } : {}), color: n.color, label: s.name, self: s.self, ...(keeper(s)?.by && stays(s.name) ? { by: keeper(s)!.by! } : {}), ...(ruleOf(s) ? { rule: ruleOf(s)! } : {}) }));
  };
  /** Another shape or size isn't that spell's any more; another colour is. */
  const own = (k: Partial<AreaKind>) => {
    if ("color" in k || "rough" in k) return setNext((n) => ({ ...n, ...k }));
    setSpell("");
    setNext(({ label: _, rule: _r, by: _b, ...n }) => tidy({ ...n, ...k }));
  };
  const others = touched.filter((t) => !t.own);
  /** Ticked or not by hand; otherwise, those it covers. */
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  useEffect(() => setTicks({}), [picked]);
  const ticked = (t: Touched) => ticks[t.id] ?? t.how === "in";
  const chosen = others.filter(ticked).map((t) => t.id);
  const undoing = (
    <button className="plain" disabled={!undo} onClick={undo}>
      Undo
    </button>
  );
  return (
    <section className="panel" aria-label="Areas">
      <div className="panel-head">
        <h2>Areas</h2>
        <button className="plain" onClick={close}>
          Close
        </button>
      </div>
      {one ? (
        <>
          <KindFields kind={one} drawn={one.shape === "patch"} change={(k) => k.shape !== "patch" && put(k)} />
          {aims(one.shape) && (
            <label className="row">
              <span className="grow">Direction {one.direction ?? 0}°</span>
              <input type="range" aria-label="Direction in degrees" min={0} max={355} step={5} value={one.direction ?? 0} onChange={(e) => put({ direction: Number(e.target.value) })} />
            </label>
          )}
          {tilts(one.shape) && at && (
            <label className="stack">
              <span>Several stand there. Pointed at</span>
              <select className="field" value={at.of ?? ""} onChange={(e) => aimAt(e.target.value)}>
                {at.all.map((t) => (
                  <option key={t.id} value={t.id}>
                    {named(t)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {tilts(one.shape) && (
            <label className="row">
              <span className="grow">{one.tilt ? `${Math.abs(one.tilt)}° ${one.tilt > 0 ? "up" : "down"}` : "Level"}</span>
              <input type="range" aria-label="Up or down, in degrees" min={-90} max={90} step={5} value={one.tilt ?? 0} onChange={(e) => put({ tilt: Number(e.target.value) })} />
            </label>
          )}
          {!one.on && <HeightField value={one.height ?? 0} set={(height) => put({ height })} />}
          <Named key={one.id} area={one} put={put} />
          <label className="stack">
            <span>Goes with</span>
            <select
              className="field"
              value={one.on ?? ""}
              onChange={(e) => {
                const t = tokens.find((x) => x.id === (e.target.value || one.on));
                put({ on: e.target.value || undefined, ...(t ? { x: t.x, y: t.y } : {}) });
              }}
            >
              <option value="">Nobody: it stays there</option>
              {[...tokens].sort((a, b) => a.name.localeCompare(b.name)).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="row check">
            <input type="checkbox" checked={!!one.shown} onChange={(e) => put({ shown: e.target.checked })} />
            <span>{one.rule?.trap ? "All players see it" : "Players see it"}{one.shown ? ", also where it's dark" : ""}</span>
          </label>
          <Squares area={one} work={work} setWork={setWork} put={put} />
          <RuleFields rule={one.rule} characters={characters} set={(rule) => put({ rule })} />
          {grounded === "none" && <p className="muted small">Dashed: it doesn't touch the ground anywhere. Nobody standing there is in it.</p>}
          {typeof grounded === "object" && <p className="muted small">Filled: where it reaches someone standing on the ground. Dashed: the rest, up in the air or below.</p>}
          <fieldset>
            <legend>{others.length ? "Whom it touches" : "It touches nobody"}</legend>
            {others.length > 0 && (
                <button className="btn" disabled={!chosen.length} onClick={() => select(chosen)}>
                  Damage or conditions for {chosen.length}
                </button>
            )}
            {others.map((t) => (
              <label key={t.id} className="row check">
                <input type="checkbox" checked={ticked(t)} onChange={(e) => setTicks({ ...ticks, [t.id]: e.target.checked })} />
                <span className="grow">
                  {tokens.find((x) => x.id === t.id)?.name}
                  {(t.how !== "in" || t.covered) && <span className="muted small block">{[t.how === "edge" ? "only at its edge" : t.how === "past" ? `doesn't reach them${t.goes ? `: passes ${t.goes}` : ""}` : "", t.covered ? "maybe behind cover" : ""].filter(Boolean).join(", ")}</span>}
                </span>
              </label>
            ))}
            {others.length > 0 && (
              <p className="muted small">Counted in: at least half of one of its squares, by height too; a creature is taken to be as tall as it's wide. {walls ? "“Maybe behind cover”: no straight line to them from where it starts; some spells go round corners." : ""}</p>
            )}
          </fieldset>
          <div className="ask-do">
            {undoing}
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
        </>
      ) : (
        <>
          <label className="stack">
            <span>A spell, if you like</span>
            <input className="field" list="spell-areas" value={spell} placeholder="Fireball" onChange={(e) => cast(e.target.value)} />
            <datalist id="spell-areas">
              {spells.map((s) => (
                <option key={s.name} value={s.name}>
                  {wordsOf(s)}
                </option>
              ))}
            </datalist>
          </label>
          {next.rule && (
            <p className="small">
              By itself: {inWords(next.rule)}
              {next.rule.ability && !next.rule.dc ? " (its DC isn't known: set it once it's down)" : ""}.{" "}
              <button type="button" className="link" onClick={() => setNext(({ rule: _, ...n }) => n)}>
                Without that
              </button>
            </p>
          )}
          <KindFields kind={next} change={own} />
          {!aims(next.shape) && next.shape !== "patch" && (
            <label className="row check">
              <input type="checkbox" checked={!!next.self} onChange={(e) => setNext((n) => ({ ...n, self: e.target.checked }))} />
              <span>An aura: goes with the creature I click</span>
            </label>
          )}
          <p>{next.shape === "patch" ? "Press on the map and draw round the place; let go, and it closes." : aims(next.shape) ? "Press on the map where it starts, and drag where it points. On a creature, it starts at its side and goes with it." : next.self ? "Click the creature it goes with, or a place." : "Click where its middle is."}</p>
          <p className="muted small">It keeps to the squares; Alt, exactly there.{all.length ? " Take one by the dot where it starts to move it." : ""}</p>
          {all.length > 0 && (
            <ul className="who-list handout-list">
              {all.map((a) => (
                <li key={a.id}>
                  <button className="who-pick" onClick={() => pick(a.id)}>
                    <span className="swatch" style={{ background: a.color }} />
                    <span className="grow">
                      {a.label || NAMES[a.shape]}
                      <span className="muted small">{[wordsOf(a), a.on ? `with ${tokens.find((t) => t.id === a.on)?.name ?? "someone"}` : "", a.shown ? "players see it" : "", a.rule?.trap ? (a.rule.trap.sprung ? "trap, gone off" : "trap") : acts(a.rule) ? "acts by itself" : ""].filter(Boolean).join(" · ")}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {all.length > 1 && (
            <button className="plain" onClick={() => change({ remove: all.map((a) => a.id), put: [] })}>
              Clear them all
            </button>
          )}
          {undoing}
        </>
      )}
    </section>
  );
}
function Named({ area, put }: { area: Area; put: (c: Partial<Area>) => void }) {
  const [name, setName] = useState(area.label ?? "");
  return (
    <label className="stack">
      <span>Name (whoever sees it reads it)</span>
      <input className="field" value={name} maxLength={60} placeholder="None" onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() !== (area.label ?? "") && put({ label: name.trim() || undefined })} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
    </label>
  );
}
const WORKS: Record<Work, string> = { burn: "Set fire", out: "Put out", take: "Take away", back: "Put back" };
/** Its squares, one by one: on fire, or gone. */
function Squares({ area, work, setWork, put }: { area: Area; work: Work | undefined; setWork: (w: Work | undefined) => void; put: (c: Partial<Area>) => void }) {
  const may: Work[] = [...(burnsFor(area) ? (["burn"] as const) : []), ...(area.fire?.length ? (["out"] as const) : []), "take", ...(area.gone?.length ? (["back"] as const) : [])];
  return (
    <fieldset>
      <legend>Its squares</legend>
      <div className="chips" role="group" aria-label="Its squares">
        {may.map((w) => (
          <button key={w} type="button" className="chip" aria-pressed={work === w} onClick={() => setWork(work === w ? undefined : w)}>
            {WORKS[w]}
          </button>
        ))}
      </div>
      {work && <p className="small">Press a square of it on the map, or drag over several. Esc when you're done.</p>}
      {(area.fire?.length || area.gone?.length) && (
        <p className="muted small">
          {[area.fire?.length ? `${area.fire.length} on fire` : "", area.gone?.length ? `${area.gone.length} gone` : ""].filter(Boolean).join(", ")}
        </p>
      )}
      {burnsFor(area) && (
        <label className="row check">
          <input type="checkbox" checked={!!area.spreads} onChange={(e) => put({ spreads: e.target.checked ? true : undefined })} />
          <span>Its fire spreads each round</span>
        </label>
      )}
    </fieldset>
  );
}

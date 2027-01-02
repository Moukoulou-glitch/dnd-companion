import { SanctuaryNote } from "./SanctuaryNote";
import { useSanctuary } from "./useSanctuary";
import { useHeld } from "./useHeld";
import { ofWhom } from "./shared/casts";
import { statesOf } from "./shared/signs";
import { clingSigns } from "./shared/clings";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBesides, type Away } from "./useBesides";
import { besideRef, dmName, isOf, isThing, ownerOf, type BridgeCharacter, type Fight, type Fighter } from "@dnd/vtt-contract";
import { FightDm, useFightDo } from "./FightDm";
import { GroupPanel } from "./GroupPanel";
import { useChanges } from "./useChanges";
import { across, type CreatureFacts } from "./shared/numbers";
import { HEIGHT_MAX, HEIGHT_MIN, LABEL_MAX, freePlace, resized, snap, type Grid, type NewToken, type Scene } from "./shared/table";
import { api, ApiError } from "./api";
import { asError, useLoaded } from "./useLoaded";
import { Trouble } from "./Trouble";
import { MapView } from "./MapView";
import { GridPanel } from "./GridPanel";
import { TokenPanel, TokensPanel } from "./TokenPanels";
import { useNumbers } from "./useNumbers";
import { WallTool } from "./WallTool";
import { WallsPanel } from "./WallsPanel";
import { LightTool } from "./LightTool";
import { aurasOfSpells, auraTo, guardOf, within, type Aura, type Standing } from "./shared/auras";
import { LightsPanel } from "./LightsPanel";
import { useThings } from "./useThings";
import type { Light } from "./shared/lights";
import type { Wall } from "./shared/walls";
import { HandoutsPanel } from "./HandoutsPanel";
import type { Folder, Handout, Showing } from "./shared/handouts";
import { AreaTool } from "./AreaTool";
import { AreasPanel } from "./AreasPanel";
import { aimed, aims, cellKey, onGround, tidy, toGround, touched, type Area, type Cell, type SpellArea } from "./shared/areas";
import { inside } from "./shared/blocks";
import { Eyes } from "./shared/eyes";
import { under } from "./shared/stack";
import { HazardNote } from "./HazardNote";
import { useHazards } from "./useHazards";
import { useFire } from "./useFire";
import { FireNote } from "./FireNote";
import { SquareTool, type Work } from "./SquareTool";
import { EndedNote } from "./EndedNote";
import { PushForm } from "./PushForm";
import { PlaceNote } from "./PlaceNote";
import { PlaceTool, type Put } from "./PlaceTool";
import { toPlace, usePlaces, type Offer } from "./usePlaces";
import type { ToPlace } from "./shared/live";
import { castKey, driftFor } from "./shared/casts";
import { DriftBar } from "./DriftBar";
import { useDrifts } from "./useDrifts";
import { PushNote } from "./PushNote";
import { FallNote } from "./FallNote";
import { useFalls } from "./useFalls";
import { usePushes } from "./usePushes";
import { MoveBar } from "./MoveBar";
import { TokenMenu, type MenuAt } from "./TokenMenu";
import { Toolbar, type Icon, type ToolButton } from "./Toolbar";
import { feetToPx } from "./shared/tall";
import { useEnded } from "./useEnded";
import { useFaces } from "./useFaces";
import { AuraPick } from "./AuraPick";
import { FacePick } from "./FacePick";
import { GroundPanel } from "./GroundPanel";
import { GroundTool } from "./GroundTool";
import { Heights, landOf, over, settled, type Zone } from "./shared/ground";
import { useFxShown } from "./useFxShown";
import { useGroundShown } from "./useGroundShown";
import { pinger, useMapKeys } from "./useMapKeys";
import { useToolKeys } from "./useToolKeys";
import { CompanionWindows } from "./CompanionWindows";
import { sheetOf } from "./shared/windows";
import { useWindows } from "./useWindows";
import { useWay } from "./useWay";
import { useTurn } from "./useTurn";
import { TurnChips } from "./TurnChips";
import { marksOf, monsterMarks } from "./shared/turns";
import { DASH_MAX, heldBy, helplessBy, type Body, type Way } from "./shared/movement";
import { useEsc } from "./useEsc";
import { RulerPanel } from "./RulerPanel";
import { useRuler } from "./useRuler";
import { ScreenPanel } from "./ScreenPanel";
import { VisionPanel } from "./VisionPanel";
import { FogPanel } from "./FogPanel";
import { useFog } from "./useFog";
import { useRoom } from "./useRoom";
import { RoomNote } from "./PlayerScreen";
import { Vitals, type Screen, type Sight } from "./shared/live";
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
export default function SceneScreen({ campaign, id, companion }: { campaign: string; id: string; /** The companion's address, for its windows. */ companion: string }) {
  const [state, again] = useLoaded(async (s) => {
    const [{ scenes }, { characters }] = await Promise.all([api.scenes(campaign, s), api.campaign(campaign, s)]);
    const scene = scenes.find((x) => x.id === id);
    if (!scene) throw new ApiError("This scene isn't here any more.", "not-found");
    return { scene, characters };
  }, `${campaign}/${id}`);
  if (state.is === "ready") return <Table key={id} campaign={campaign} companion={companion} {...state.value} />;
  return (
    <div className="page">
      <a className="back" href={`#/c/${campaign}`}>
        ← Back to the campaign
      </a>
      {state.is === "loading" ? <p className="muted">Opening the scene…</p> : <Trouble error={state.error} again={again} />}
    </div>
  );
}

function Table({ campaign, companion, scene, characters }: { campaign: string; companion: string; scene: Scene; characters: BridgeCharacter[] }) {
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const view = useRef<MapView>();
  const [zoom, setZoom] = useState(100);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [full, setFull] = useState(false);
  const [grid, setGrid] = useState<Grid>(scene.grid);
  const [panel, setPanel] = useState<"grid" | "tokens" | "cover" | "walls" | "vision" | "lights" | "screen" | "handouts" | "ruler" | "areas" | "heights">();
  const windows = useWindows();
  const [handouts, setHandouts] = useState<{ all: Handout[]; folders: Folder[]; showing: Showing | null }>({ all: [], folders: [], showing: null });
  const [screen, setScreen] = useState<Screen>();
  const [selected, setSelected] = useState<string>();
  const [asking, setAsking] = useState<string>();
  const [snapping, setSnapping] = useState(snapKept);
  const [shown, setShown] = useState<string | null>();
  const [sight, setSight] = useState<Sight>({ on: false, shared: false, memory: false, ambient: "day" });
  const [counting, setCounting] = useState(false);
  const [ways, setWays] = useState<Record<string, Way>>({});
  const [here, setHere] = useState<string[]>([]);
  /** A spell being given its place on the map. */
  const [placing, setPlacing] = useState<Offer>();
  /** What a monster is about to do, on its way to the DM's hand. */
  const [aimKey, setAimKey] = useState<string>();
  const put1 = useRef<(p: Put) => void>(() => undefined);
  const [placer] = useState(() => new PlaceTool({ feet: (x, y) => view.current?.feet(x, y) ?? 0, put: (p) => put1.current(p), cancel: () => setPlacing(undefined), redraw: () => view.current?.redraw() }));
  Object.assign(placer, { what: placing?.placing });
  const casts = useRef<(character: string, d: { id: string; spell?: string }) => void>(() => undefined);
  const deed = useRef<(character: string, d: { id: string; spell?: string }) => void>(() => undefined);
  const { numbers, books, late, now: askNow, facts, hand: people, spells: spellsHere, shoves } = useNumbers(campaign, here.length > 0, (id, d) => deed.current(id, d));
  /** The companion's combat, while there's one. */
  const [heardFight, setFight] = useState<Fight | null>(null);
  const hand = useFightDo(campaign, heardFight, setError);
  const fight = hand.fight;
  const changes = useChanges(campaign, people, hand, setError);
  const { tokens: known, ready: tokensRead, change: change0, add, remove, heard } = useTokens(campaign, scene.id, characters, numbers, fight, setError);
  const groundTools = useThings<Zone>(async () => {
    const r = await api.ground(campaign, scene.id);
    return { edition: r.edition, all: r.zones };
  }, (c) => api.changeGround(campaign, scene.id, c), scene.id, setError);
  const zones = groundTools.all;
  const land = useMemo(() => landOf(zones, grid.size), [zones, grid.size]);
  const { feet } = land;
  const tokens = useMemo(() => known.map((t) => { const ground = feet(t.x, t.y, t.size); return ground ? { ...t, ground } : t; }), [known, feet]);
  /** As the room will have it: whoever stands on the ground goes up and down with it. */
  const change: typeof change0 = useCallback((id, c) => {
    const t = known.find((x) => x.id === id);
    const [x, y, h] = [c.x ?? t?.x, c.y ?? t?.y, t?.height ?? 0];
    const height = t && c.height === undefined && x !== undefined && y !== undefined ? settled(h, feet(t.x, t.y, t.size), feet(x, y, c.size ?? t.size)) : h;
    change0(id, height !== h ? { ...c, height } : c);
  }, [known, feet, change0]);
  const faces = useFaces(campaign, tokens, fight, tokensRead, change, setError);
  const fog = useFog(campaign, scene.id, scene.map, setError);
  const wallTools = useThings<Wall>(async () => {
    const r = await api.walls(campaign, scene.id);
    return { edition: r.edition, all: r.walls };
  }, (c) => api.changeWalls(campaign, scene.id, c), scene.id, setError);
  const walls = wallTools.all;
  const lightTools = useThings<Light>(async () => {
    const r = await api.lights(campaign, scene.id);
    return { edition: r.edition, all: r.lights };
  }, (c) => api.changeLights(campaign, scene.id, c), scene.id, setError);
  const lights = lightTools.all;
  const [zone, setZone] = useState<string>();
  const [hills, setHills] = useGroundShown();
  const [lively, setLively] = useFxShown();
  const changeGround = useRef(groundTools.change);
  changeGround.current = groundTools.change;
  const [digger] = useState(() => new GroundTool({ change: (c) => changeGround.current(c), pick: setZone, redraw: () => view.current?.redraw() }));
  useEffect(() => {
    Object.assign(digger, { zones, grid, picked: zone });
    view.current?.redraw();
  }, [digger, zones, grid, zone]);
  const areaTools = useThings<Area>(async () => {
    const r = await api.areas(campaign, scene.id);
    return { edition: r.edition, all: r.areas };
  }, (c) => api.changeAreas(campaign, scene.id, c), scene.id, setError);
  const areas = areaTools.all;
  const [sides] = useState(() => new Eyes());
  const [area, setArea] = useState<string>();
  const [spells, setSpells] = useState<SpellArea[]>([]);
  /** Where the area picked was last pointed, and at whom. */
  const [pointed, setPointed] = useState<{ area: string; x: number; y: number; of: string | undefined }>();
  const changeArea = useRef(areaTools.change);
  changeArea.current = areaTools.change;
  const [spread] = useState(() => new AreaTool({ feet: (x, y) => view.current?.feet(x, y) ?? 0, token: (x, y) => view.current?.tokenAt(x, y), bearer: (id) => view.current?.bearer(id), change: (c) => changeArea.current(c), pick: setArea, aimed: (area, x, y) => setPointed({ area, x, y, of: view.current?.tokenAt(x, y)?.id }), redraw: () => view.current?.redraw() }));
  const [light, setLight] = useState<string>();
  const changeLight = useRef(lightTools.change);
  changeLight.current = lightTools.change;
  const [lamp] = useState(() => new LightTool({ change: (c) => changeLight.current(c), pick: setLight, redraw: () => view.current?.redraw() }));
  useEffect(() => {
    Object.assign(lamp, { lights, cell: grid.size, picked: light });
    view.current?.redraw();
  }, [lamp, lights, grid, light]);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const pickWalls = useCallback((ids: string[], more = false) => setPicked((was) => new Set(more ? [...was, ...ids] : ids)), []);
  /** Tokens selected together. */
  const [group, setGroup] = useState<ReadonlySet<string>>(new Set());
  const [eyes, setEyes] = useState(false);
  /** A word on what was just asked for. */
  const [said, setSaid] = useState<string>();
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(undefined), 5000);
    return () => clearTimeout(t);
  }, [said]);
  const change1 = useRef(wallTools.change);
  change1.current = wallTools.change;
  const [tool] = useState(() => new WallTool({ change: (c) => change1.current(c), pick: pickWalls, redraw: () => view.current?.redraw() }));
  useEffect(() => {
    Object.assign(tool, { walls, grid, picked });
    view.current?.redraw();
  }, [tool, walls, grid, picked]);
  /** Each character's numbers as the room last got them from here: only what changed is told. */
  const told = useRef(new Map<string, string>());
  const tell = (say: ReturnType<typeof useRoom>["say"]) => {
    const news = [...numbers].flatMap(([id, n]) => {
      if (isThing(id)) return [];
      // One beside a character: only while it's on the map.
      if (besideRef(id) && !tokens.some((t) => t.character === id)) {
        told.current.delete(id);
        return [];
      }
      const v = n === "unread" ? undefined : Vitals.safeParse(n);
      const text = v?.success ? JSON.stringify(v.data) : undefined;
      return v?.success && text !== told.current.get(id) ? [[id, v.data, text!] as const] : [];
    });
    if (news.length && say({ type: "numbers", of: Object.fromEntries(news.map(([id, v]) => [id, v])) })) for (const [id, , text] of news) told.current.set(id, text);
  };
  const room = useRoom(
    campaign,
    (m) => {
      if (m.type === "drag") return view.current?.dragged(m.token, m.x, m.y);
      if (m.type === "fx") return view.current?.happen(m.fx);
      if (m.type === "burnt") return fire.heard(m);
      // The DM has just pressed it in the Companion: in hand at once.
      if (m.type === "aim") {
        const key = asked.aim(m);
        setAimKey(key);
        if (m.off && placing?.who === m.from) setPlacing(undefined);
        return;
      }
      if (m.type === "went") {
        const a = asked.went(m.from, m.what);
        return a && fire.went(a);
      }
      // A player set down a spell of theirs, or wants it gone.
      if (m.type === "put") {
        const o = asked.offers.find((x) => x.key === m.key && ownerOf(x.who) === m.of);
        if (!o) return;
        if (!m.at) return o.placed ? areaTools.change({ remove: [o.placed], put: [] }, true) : asked.skip(o.key);
        const { x, y, ...way } = m.at;
        const from = o.placing.from;
        return putDown(o, { x, y, ...(o.placing.area ? { area: tidy({ ...o.placing.area, x, y, ...way, ...(from ? { on: from.id } : {}) }) } : {}) }, true);
      }
      if (m.type === "ping") return view.current?.ping(m.by, m.x, m.y, !!m.focus);
      if (m.type === "saved") {
        windows.news();
        return askNow();
      }
      if (m.type === "asked") {
        if (m.landed) pushes.heard(m.landed);
        hazards.heard();
        sanctuary.heard();
        return windows.news("asks");
      }
      if (m.type === "use") return void changes.quietly(m.character, characters.find((c) => c.id === m.character)?.name ?? "a character", { do: "use", kind: m.kind, used: m.used });
      if (m.type === "fight") {
        windows.news();
        return setFight(m.fight);
      }
      ruler.heard(m);
      if (m.type === "handouts") return setHandouts({ all: m.all.flatMap((h) => ("to" in h ? [h] : [])), folders: m.folders ?? [], showing: m.showing });
      if (m.type !== "dm") return;
      setShown(m.shown);
      setHere(m.here);
      setScreen(m.screen);
      setCounting(m.counting);
      setWays(m.ways);
      if (m.scene !== scene.id) return;
      setSight(m.sight);
      heard(m.tokens);
      fog.heard(m.cover);
      wallTools.heard(m.walls);
      lightTools.heard(m.lights);
      areaTools.heard(m.areas);
      groundTools.heard(m.ground);
    },
    (say) => {
      say({ type: "look", scene: scene.id });
      told.current.clear();
      tell(say);
    },
  );
  const ruler = useRuler(view, scene.id, grid, room.say);
  // The one whose turn it is, and what it has to move by.
  const up = fight?.order.find((f) => f.key === fight.turn);
  const its = up ? tokens.filter((t) => isOf(up, t)) : [];
  const mover = counting ? (its.find((t) => t.id === selected) ?? its.find((t) => ways[t.id]) ?? its[0]) : undefined;
  /** What the stat blocks here say of those on the map. */
  const [blocks, setBlocks] = useState<Record<string, CreatureFacts>>({});
  const blockOf = (t: (typeof tokens)[number]) => (t.character ? undefined : (t.fighter?.creature ?? t.creature));
  const block = mover && blockOf(mover);
  const kinds = [...new Set(tokens.flatMap((t) => blockOf(t) ?? []))].sort().join(" ");
  useEffect(() => {
    if (!kinds) return;
    let gone = false;
    void facts(kinds.split(" ")).then((of) => !gone && setBlocks(of));
    return () => void (gone = true);
  }, [kinds, books.files, facts]);
  const held = mover?.fighter ? heldBy(mover.fighter.conditions) : [];
  /** Ray of Frost and the like: feet less, never under none. */
  const slowed = mover?.fighter?.speed ?? 0;
  const base = mover?.character ? mover.numbers?.speeds : mover && (mover.speed != null || (block && blocks[block])) ? { ...(block ? blocks[block]?.speeds : {}), ...(mover.speed != null ? { walk: mover.speed } : {}) } : undefined;
  const speeds = base && held.length ? Object.fromEntries(Object.keys(base).map((k) => [k, 0])) : base && slowed ? Object.fromEntries(Object.entries(base).map(([k, v]) => [k, Math.max(0, v + slowed)])) : base;
  const bodies = useMemo(
    () => tokens.map((t): Body => ({ id: t.id, name: t.name, x: t.x, y: t.y, size: t.size, height: t.height, side: t.character ? "hero" : t.fighter ? "foe" : undefined, down: t.floats !== undefined || t.fighter?.hp === 0 || (!!t.numbers?.of && t.numbers.hp === 0), helpless: helplessBy(t.fighter?.conditions ?? (t.numbers?.of ? t.numbers.conditions : undefined)), hidden: t.hidden, shares: !!(t.shares || t.numbers?.shares || blocks[blockOf(t) ?? ""]?.shares) })),
    [tokens, blocks],
  );
  const sees = useMemo(() => (walls.length ? (from: { x: number; y: number }) => {
    const open = sides.at(JSON.stringify(walls), 0, scene.map, () => walls, grid.size).from(from, undefined, feetToPx(5.5, grid.size));
    return (p: { x: number; y: number }) => inside(open, p);
  } : undefined), [walls, sides, scene.map, grid.size]);
  const around = useMemo(() => ({ grid, how: ruler.diagonals, map: scene.map, walls, land, bodies }), [grid, ruler.diagonals, scene.map, walls, land, bodies]);
  const falls = useFalls(tokens, changes);
  const pushes = usePushes(tokens, around, shoves, numbers, (id, to) => change(id, { ...to, pushed: true }), falls.fell);
  useEffect(() => view.current?.setPushes(pushes.planned), [pushes.planned, scene]);
  // The windows show how far everyone is.
  const places = tokens.map((t) => `${t.id} ${t.x} ${t.y} ${t.height ?? 0} ${t.size}`).join();
  const laid = areaTools.all.map((a) => `${a.id} ${a.x} ${a.y} ${a.size} ${a.on ?? ""} ${a.by ?? ""}`).join();
  useEffect(() => windows.news("moved"), [places, laid]);
  /** Who carries which auras, and who stands in them. */
  const carried = useMemo(
    () => tokens.map((t): Standing => ({ id: t.id, name: t.name, x: t.x, y: t.y, size: t.size, height: t.height, side: t.character ? "hero" : t.fighter ? "foe" : undefined, down: t.fighter?.hp === 0, auras: t.character ? t.numbers?.auras : t.fighter ? aurasOfSpells([...(t.fighter.effects ?? []), t.fighter.concentration]) : undefined })),
    [tokens],
  );
  const sanctuary = useSanctuary({ campaign, tokens, carried, grid, how: ruler.diagonals, changes });
  const fire = useFire({ campaign, scene: scene.id, ready: tokensRead, tokens, things: areaTools, fight, cell: grid.size, changes, numbers });
  const [work, setWork] = useState<Work>();
  const worked = work && areaTools.all.find((a) => a.id === area);
  const squared = useRef<(cells: Cell[]) => void>(() => undefined);
  squared.current = (cells) => {
    if (!worked) return;
    if (work === "burn") return fire.light(worked.id, cells, "");
    const is = new Set(cells.map(cellKey));
    const fires = (worked.fire ?? []).map((c, i) => [c, worked.lit?.[i] ?? { at: Date.now() }] as const).filter(([c]) => !is.has(cellKey(c)));
    const gone = work === "take" ? [...(worked.gone ?? []), ...cells] : work === "back" ? (worked.gone ?? []).filter((c) => !is.has(cellKey(c))) : worked.gone;
    areaTools.change({ remove: [], put: [tidy({ ...worked, gone, fire: fires.map(([c]) => c), lit: fires.map(([, l]) => l) })] });
  };
  const [squares] = useState(() => new SquareTool({ done: (c) => squared.current(c), cancel: () => setWork(undefined), redraw: () => view.current?.redraw() }));
  squares.of = worked && work ? { area: worked, work, cell: grid.size, bearer: worked.on ? tokens.find((t) => t.id === worked.on) : undefined } : undefined;
  useEffect(() => setWork(undefined), [area]);
  useEffect(() => view.current?.redraw(), [work, worked]);
  const hazards = useHazards({ ended: sanctuary.ended, campaign, scene: scene.id, ready: tokensRead, tokens, things: areaTools, carried, fight, cell: grid.size, land: feet, sees, blocks, changes, numbers, guard: (id) => guardOf(id, carried, tokens, grid, ruler.diagonals) });
  const drawnAuras = useMemo(() => {
    const on = carried.map((s, i) => (auraTo(tokens[i]!) === "off" ? { ...s, auras: undefined } : s));
    return { of: new Map(on.map((s) => [s.id, s.auras])), in: within(on.filter((_, i) => !isThing(tokens[i]!.character)), grid, ruler.diagonals) };
  }, [carried, tokens, grid, ruler.diagonals]);
  const aurasOn = (t: (typeof tokens)[number]) => (
    <AuraPick
      token={t}
      all={carried}
      nameOf={(id) => tokens.find((x) => x.id === id)?.name ?? ""}
      grid={grid}
      diagonals={ruler.diagonals}
      change={(c) => change(t.id, c)}
      pick={(ids) => {
        setMenu(undefined);
        now.many(ids);
      }}
    />
  );
  const sent = counting && up?.characterId ? tokens.filter((t) => t.floats !== undefined && ownerOf(t.character!) === up.characterId) : [];
  const drifting = useDrifts(view, scene.id, sent, ways, grid, ruler.diagonals, feet, (t) => driftFor(tokens.find((x) => x.id === t.id)?.character)?.by);
  /** Ctrl+Z: the thing in hand goes back, or the one whose turn it is. */
  const undoable = [sent.find((t) => t.id === selected), mover].find((t) => t && (ways[t.id]?.stops.length ?? 0) > 1);
  const walked = useWay(view, scene.id, mover, mover && ways[mover.id], grid, ruler.diagonals, speeds, areas, bodies, land, carried);
  const { crowded, close: uncrowd } = useEnded(fight?.turn ? `${fight.id} ${fight.round} ${fight.turn}` : undefined, mover, walked.ends, bodies, grid.size);
  // What it has left, on its token and in the list; and its feet, the same on the map and on its sheet.
  const upNumbers = up?.characterId ? numbers.get(up.characterId) : undefined;
  const upTurn = upNumbers && upNumbers !== "unread" ? upNumbers.turn : undefined;
  const upMarks = up && (up.kind === "monster" ? monsterMarks(up.used, true) : marksOf(upTurn, true, fight!.round));
  const upWay = mover?.character ? ways[mover.id] : undefined;
  useTurn(
    campaign,
    fight?.turn ? `${fight.id} ${fight.round} ${fight.turn}` : undefined,
    counting && mover?.character && !besideRef(mover.character) ? mover.character : undefined,
    upTurn,
    upWay && { spent: Math.round(walked.spent), dash: upWay.dash },
    (dash) => void (mover && room.say({ type: "way", token: mover.id, act: { do: "dash", dash: Math.min(DASH_MAX, dash) } })),
    (character, to) => void changes.quietly(character, up!.name, { do: "walk", ...to }),
  );
  const prone = (mover?.character ? mover.numbers?.conditions : mover?.fighter?.conditions)?.some((c) => /^prone/i.test(c));
  useEffect(() => view.current?.setShade(fog.on ? fog.shapes : undefined), [fog.on, fog.shapes, scene]);
  const beside = tokens.flatMap((t) => (t.character && besideRef(t.character) ? [t.character] : [])).join();
  useEffect(() => tell(room.say), [numbers, beside]);
  deed.current = (character, d) => {
    void room.say({ type: "cast", character, ...d });
    casts.current(character, d);
  };
  const chosen = tokens.find((t) => t.id === selected);
  const walling = panel === "walls" && !chosen;
  const lighting = panel === "lights" && !chosen;
  const digging = panel === "heights" && !chosen;
  const measuring = panel === "ruler" && !chosen;
  useEffect(() => ruler.setOn(measuring), [measuring]);
  const spreading = panel === "areas" && !chosen && group.size < 2;
  useEffect(() => {
    if (!spreading) setArea(undefined);
  }, [spreading]);
  useEffect(() => {
    let gone = false;
    void spellsHere().then((s) => !gone && setSpells(s));
    return () => void (gone = true);
  }, [books.files, spellsHere]);
  /** Whom the area picked touches, by where they stand (not while they're dragged). */
  const touching = useMemo(() => {
    const a = areas.find((x) => x.id === area);
    if (!a || !spreading) return [];
    return touched(a, tokens, grid.size, sees);
  }, [areas, area, spreading, tokens, grid.size, sees]);
  const grounded = useMemo(() => {
    const a = spreading ? areas.find((x) => x.id === area) : undefined;
    const bearer = a?.on ? tokens.find((t) => t.id === a.on) : undefined;
    if (!a || (a.on && !bearer)) return undefined;
    const [low, who] = toGround(a, bearer, bearer ? (bearer.ground ?? 0) : feet(a.x, a.y));
    return onGround(low, grid.size, who);
  }, [feet, areas, area, spreading, tokens, grid.size]);
  useEffect(() => {
    Object.assign(spread, { areas, grid, picked: area });
    view.current?.setAreas(areas, () => spread.doing, touching.flatMap((t) => (t.own || t.how === "past" ? [] : [{ id: t.id, how: t.how }])));
  }, [spread, areas, grid, area, touching, scene]);
  /** Opens a tool's panel, or shuts it. */
  const button = (is: Exclude<typeof panel, undefined>, icon: Icon, text: string, key: string, title: string): ToolButton => {
    const open = panel === is && !chosen;
    return {
      icon,
      text,
      key,
      title,
      open,
      act: () => {
        setSelected(undefined);
        setGroup(new Set());
        setPanel(open ? undefined : is);
      },
    };
  };
  const play = [button("ruler", "ruler", "Ruler", "M", "Measure"), button("areas", "areas", "Areas", "A", "Areas of effect"), button("tokens", "tokens", "Tokens", "T", "Tokens: who's here, and who may come")];
  const prepare = [button("cover", "cover", "Cover", "C", "Cover what players haven't found"), button("walls", "walls", "Walls", "W", "Walls, doors, windows"), button("vision", "vision", "Vision", "V", "What players see"), button("heights", "heights", "Heights", "E", "Heights of the ground, for the players to see"), button("lights", "lights", "Lights", "L", "Lights, and how dark it is"), button("grid", "grid", "Grid", "G", "The grid on the map")];
  const forPlayers = [button("handouts", "handouts", "Handouts", "H", "Pictures and words to show them"), button("screen", "screen", "Screen", "P", "Players' screen: a second one for those round the table")];
  // With the walls in hand, W is the wall itself (WallsPanel).
  useToolKeys([...play, ...prepare, ...forPlayers], (letter) => (letter === "W" || letter === "E") && walling);
  const ping = pinger(view, room.say, true);
  // With walls, lights or areas in hand, Ctrl+Z is theirs.
  /** What one sees, on this screen alone: of the one picked, else of the one whose turn it is. */
  const lookThrough = () => {
    const who = chosen ?? its[0];
    setSaid(!who ? "Pick a token first: then Ctrl+L shows what it sees." : !(walls.length || sight.ambient !== "day") ? "It sees all of it: there are no walls here, and it's day." : undefined);
    if (!who || !(walls.length || sight.ambient !== "day")) return;
    if (!chosen) {
      setPanel(undefined);
      setSelected(who.id);
      return setEyes(true);
    }
    setEyes(!eyes);
  };
  useMapKeys(view, ping, undoable && !walling && !lighting && !spreading && !digging ? () => void room.say({ type: "way", token: undoable.id, act: { do: "back" } }) : undefined, lookThrough);
  const showSheet = (t: (typeof tokens)[number]) => {
    const s = sheetOf(t, fight);
    if (s) windows.open(s.of, t.name);
  };
  const [menu, setMenu] = useState<MenuAt>();
  const menuOf = menu && tokens.find((t) => t.id === menu.id);
  useEffect(() => {
    view.current?.setTool(placing ? Object.assign(placer, { grid, how: ruler.diagonals }) : walling ? tool : lighting ? lamp : digging ? digger : measuring ? ruler.tool : spreading ? (squares.of ? squares : spread) : undefined);
    if (!lighting) setLight(undefined);
    if (!digging) setZone(undefined);
    if (!walling) pickWalls([]);
  }, [walling, lighting, digging, digger, measuring, spreading, tool, lamp, spread, scene, placing, placer, squares, !!worked && !!work]);
  const drawnZones = useMemo(() => new Heights(zones, scene.map).told(), [zones, scene]);
  useEffect(() => view.current?.setFx(lively), [lively, scene]);
  useEffect(() => view.current?.setGround(drawnZones, hills || digging, feet), [drawnZones, feet, hills, digging, scene]);
  // The DM's doors, all of them, to open and shut with a click.
  useEffect(() => view.current?.setDoors(walls.filter((w) => w.kind === "door").map((w) => ({ id: w.id, ax: w.points[0]![0], ay: w.points[0]![1], bx: w.points.at(-1)![0], by: w.points.at(-1)![1], open: !!w.open }))), [walls, scene]);
  const senses = JSON.stringify(chosen?.numbers?.senses ?? chosen?.senses ?? {});
  useEffect(() => view.current?.tryEyes(eyes && chosen ? { walls, lights, ambient: sight.ambient, tokens, senses: JSON.parse(senses) as Record<string, number>, feet, zones } : undefined), [zones, feet, eyes, !!chosen, walls, lights, sight.ambient, tokens, senses, scene]);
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
  const now = {
    select: (id: string | undefined) => {
      setSelected(id);
      // One of a group taken hold of: they stay together.
      setGroup((g) => (id && g.has(id) ? g : new Set()));
    },
    toggle: (id: string) => {
      const next = new Set(group.size ? group : selected ? [selected] : []);
      if (!next.delete(id)) next.add(id);
      now.many([...next]);
    },
    many: (ids: string[]) => {
      if (ids.length > 1) setPanel(undefined);
      setSelected(ids.length === 1 ? ids[0] : undefined);
      setGroup(new Set(ids.length > 1 ? ids : []));
    },
    moveAll: (to: { id: string; x: number; y: number }[]) => {
      for (const t of to) change(t.id, { x: t.x, y: t.y });
    }, move: (id: string, x: number, y: number) => change(id, { x, y }), drag: (id: string, x: number, y: number) => void room.say({ type: "drag", token: id, x, y }), remove: setAsking, raise: (by: number) => {
    const all = tokens.filter((t) => (group.size ? group.has(t.id) : t.id === selected));
    for (const t of all) change(t.id, { height: Math.max(HEIGHT_MIN, Math.min(HEIGHT_MAX, (t.height ?? 0) + by)) });
    return all.length > 0;
  }, door: (id: string) => {
    const w = walls.find((x) => x.id === id);
    if (w) wallTools.change({ remove: [], put: [{ ...w, open: !w.open }] });
  }, menu: (id: string, x: number, y: number) => setMenu({ id, x, y }), twice: (id: string) => {
    const t = tokens.find((x) => x.id === id);
    if (t) showSheet(t);
  } };
  const on = useRef({ ...now, ping });
  on.current = { ...now, ping };
  useEffect(() => {
    document.title = `${scene.name} · Tabletop`;
    const v = (view.current = new MapView(host.current!, campaign, scene.map, setZoom, setMissing, {
      select: (id) => on.current.select(id),
      many: (ids) => on.current.many(ids),
      toggle: (id) => on.current.toggle(id),
      moveAll: (to) => on.current.moveAll(to),
      move: (id, x, y) => on.current.move(id, x, y),
      drag: (id, x, y) => on.current.drag(id, x, y),
      remove: (id) => on.current.remove(id),
      raise: (by) => on.current.raise(by),
      door: (d) => on.current.door(d.id),
      menu: (id, x, y) => on.current.menu(id, x, y),
      twice: (id) => on.current.twice(id),
      ping: (x, y, focus) => on.current.ping(x, y, focus),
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
  useEffect(() => {
    // A monster's bar and shield: the combat's numbers.
    const drawn = tokens.map((t) => ({ ...t, signs: t.fighter ? [...(t.fighter.conditions ?? []), ...clingSigns(t.fighter.effects, true), ...statesOf({ hp: t.fighter.hp ?? 1, max: t.fighter.maxHp ?? 1, concentration: t.fighter.concentration, fallen: false })] : (t.numbers?.signs ?? []), numbers: t.fighter ? { hp: t.fighter.hp ?? 0, max: t.fighter.maxHp ?? 1, temp: t.fighter.temp ?? 0, ac: t.fighter.ac ?? 10, conditions: t.fighter.conditions ?? [] } : t.numbers, marks: t.fighter?.hp === 0 || t.numbers?.hp === 0 ? undefined : t.fighter ? (fight?.turn ? monsterMarks(t.fighter.used, t.fighter.key === fight.turn) : undefined) : fight?.turn && fight.order.some((f) => f.characterId && f.characterId === t.character && !f.out) ? marksOf(t.numbers?.turn, up?.characterId === t.character, fight.round) : undefined }));
    view.current?.setTokens(drawn.map(({ numbers, marks, ...t }) => ({ ...t, ...(crowded.some((c) => c.id === t.id) ? { crowded: true } : {}), ...(numbers ? { numbers } : {}), ...(marks ? { marks } : {}), auras: drawnAuras.of.get(t.id) as Aura[] | undefined, within: drawnAuras.in[t.id] })), selected, group);
  }, [drawnAuras, tokens, selected, group, fight, crowded.map((c) => c.id).join()]);
  // A monster given another stat block in the combat (polymorphed, or back): its token goes by that one. One placed
  // before tokens kept theirs only learns whose it is.
  const others = tokens.filter((t) => t.fighter?.creature && t.creature !== t.fighter.creature).map((t) => `${t.id} ${t.fighter!.creature}`).join();
  useEffect(() => {
    if (!others) return;
    let gone = false;
    const go = async () => {
      const of = await facts([...new Set(latest.current.flatMap((t) => t.fighter?.creature ?? []))]);
      if (gone) return;
      for (const t of latest.current) {
        const f = t.fighter;
        if (!f?.creature || t.creature === f.creature) continue;
        const now = of[f.creature];
        const size = f.size ? across(f.size) : now?.size;
        change(t.id, { creature: f.creature, senses: now?.senses ?? {}, ...(t.creature && size ? resized(grid, t, size) : {}) });
      }
    };
    void go().catch(() => undefined);
    return () => void (gone = true);
  }, [others]);
  /** The combat's monsters onto the map, side by side in the middle of the screen, each as big as its stat block says. */
  const placeAll = async (monsters: Fighter[], hidden: boolean) => {
    try {
      const of = await facts([...new Set(monsters.flatMap((f) => f.creature ?? []))]);
      const near = view.current!.middle();
      for (const f of monsters) {
        const size = f.size ? across(f.size) : ((f.creature && of[f.creature]?.size) || 1);
        const made = await place({ monster: f.key, size, ...(f.creature && of[f.creature] ? { creature: f.creature, senses: of[f.creature]!.senses } : {}), color: "#c23b48", hidden }, near, latest.current);
        latest.current = [...latest.current, { ...made, name: "" }];
      }
    } catch {
      /* said on the map */
    }
  };
  /** S1: those beside characters, onto the map: each next to the one it's beside. */
  const besides = useBesides({ campaign, tokens, characters, numbers, fight, remove, ready: tokensRead });
  const asked = usePlaces({ scene: scene.id, ready: tokensRead, tokens, characters, numbers, fight, spells, things: areaTools, besides, ended: (labels) => {
    // The conditions it gave to characters go with it.
    const targets = [...numbers].flatMap(([id, n]) => (n === "unread" ? [] : (n.given ?? []).filter((g) => labels.includes(g.from)).map((g) => ({ name: characters.find((c) => c.id === id)?.name ?? "", character: id, change: { do: "condition" as const, name: g.name, from: g.from, on: false } }))));
    if (targets.length) void changes.act("hazard", targets);
  } });
  useHeld({ campaign, fight, numbers });
  casts.current = asked.heard;
  /** `quiet`: by a player's hand, not the DM's: nothing of the DM's own page changes. */
  const putDown = (o: Offer, p: Put, quiet = false) => {
    asked.placed(o);
    const id = crypto.randomUUID();
    if (!o.thing) {
      areaTools.change({ remove: o.placed ? [o.placed] : [], put: [{ ...p.area!, id }] }, quiet);
      // One that points somewhere may need turning: it's picked, ready for that.
      if (!quiet && aims(p.area!.shape) && p.area!.shape !== "cube" && !o.placing.from) {
        setSelected(undefined);
        setGroup(new Set());
        setPanel("areas");
        setArea(id);
      }
      return;
    }
    void add({ character: o.thing.id, label: o.called.slice(0, LABEL_MAX).trim(), size: o.placing.thing!, fixed: true, color: "#2f9e8f", x: p.x, y: p.y, ...(p.area?.height ? { height: p.area.height } : {}) })
      .then((made) => p.area && areaTools.change({ remove: [], put: [tidy({ ...p.area, id, on: made.id, x: made.x, y: made.y })] }))
      .catch(() => undefined);
  };
  put1.current = (p) => {
    const o = placing;
    setPlacing(undefined);
    if (o) putDown(o, p);
  };
  // Each character's player may set theirs down as well: whoever's first.
  const theirs = asked.offers.filter((o) => !o.who.startsWith("m:"));
  const wanted = JSON.stringify([...new Set(theirs.map((o) => ownerOf(o.who)))].map((to) => ({ to, offers: theirs.filter((o) => ownerOf(o.who) === to).slice(0, 12).map(toPlace) })));
  const offered = useRef<string[]>([]);
  useEffect(() => {
    const now = JSON.parse(wanted) as { to: string; offers: ToPlace[] }[];
    const tell = () => {
      for (const o of now) room.say({ type: "offer", ...o });
    };
    for (const to of offered.current) if (!now.some((o) => o.to === to)) room.say({ type: "offer", to, offers: [] });
    offered.current = now.map((o) => o.to);
    tell();
    // For a page of theirs that has just been opened.
    const t = now.length ? setInterval(tell, 8000) : undefined;
    return () => clearInterval(t);
  }, [wanted, room.live]);
  // Its spell ended meanwhile.
  useEffect(() => {
    if (placing && !asked.offers.some((o) => o.key === placing.key)) setPlacing(undefined);
  }, [placing, asked.offers]);
  const startPlacing = (o: Offer) => {
    setPlacing(o);
    back();
  };
  const ready = aimKey ? asked.offers.find((o) => !o.placed && (o.key === aimKey || `aim ${o.key}` === aimKey)) : undefined;
  useEffect(() => {
    if (!ready) return;
    setAimKey(undefined);
    startPlacing(ready);
  }, [ready?.key]);
  const placeBeside = async (all: Away[]) => {
    const thing = all.find((a) => isThing(a.id));
    const offer = thing && asked.offers.find((o) => o.thing?.id === thing.id);
    if (thing) return startPlacing(offer ?? { key: thing.id, name: thing.name, called: ofWhom(thing.name, thing.whose), whose: thing.whose, who: thing.owner, thing, placing: { thing: thing.size } });
    try {
      for (const a of all) {
        const near = latest.current.find((t) => t.character === a.owner) ?? view.current!.middle();
        const made = await place({ character: a.id, label: a.name.slice(0, LABEL_MAX).trim(), size: a.size, fixed: false, color: "#2f9e8f" }, near, latest.current);
        latest.current = [...latest.current, { ...made, name: a.name }];
      }
    } catch {
      /* said on the map */
    }
  };
  useEffect(() => {
    if (view.current) view.current.snapping = snapping;
    try {
      localStorage.setItem(SNAP, snapping ? "on" : "off");
    } catch {
      /* the choice just won't be remembered */
    }
  }, [snapping]);
  useEsc(full, () => {
    if (menu) setMenu(undefined);
    else if (chosen || group.size) {
      setSelected(undefined);
      setGroup(new Set());
    } else if (panel) setPanel(undefined);
    else return false;
    back();
    return true;
  });
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : frame.current!.requestFullscreen()).catch((e) => setError(asError(e)));
  return (
    <div className="table" ref={frame}>
      <div ref={host} className="map" tabIndex={0} role="application" aria-label={`Map: ${scene.name}. Arrow keys move it, plus and minus zoom, 0 shows all of it.`} />
      {shown === scene.id && <div className="on-show" aria-hidden="true" />}
      <div className="bar left">
        <a href={`#/c/${campaign}`} aria-label="Back to the campaign" title="Back to the campaign">
          ←
        </a>
        <span className="scene-name">{scene.name}</span>
        <span className="here" title={here.length ? `At the table: ${here.join(" · ")}` : "No players at the table"} aria-label={here.length ? `At the table: ${here.join("; ")}` : "No players at the table"}>
          {here.length} {here.length === 1 ? "player" : "players"}
        </span>
      </div>
      <Toolbar
        effects={{ on: lively, act: () => setLively(!lively) }}
        zoom={zoom}
        by={(x) => view.current?.zoomBy(x)}
        fit={() => view.current?.fit()}
        {...(shown === undefined ? {} : { show: { on: shown === scene.id, act: () => void api.show(campaign, shown === scene.id ? null : scene.id).catch((e) => setError(asError(e))) } })}
        play={play}
        prepare={prepare}
        players={forPlayers}
        full={full}
        fullscreen={() => void fullscreen()}
        fighting={!!fight?.turn}
      />
      <CompanionWindows hand={windows} url={companion} aside={!!placing} />
      <div className="notes">
        <PlaceNote offers={asked.offers} now={placing} start={startPlacing} skip={(o) => (o.placed ? areaTools.change({ remove: [o.placed], put: [] }, true) : asked.skip(o.key))} cancel={() => setPlacing(undefined)} />
        {said && (
          <p className="ended" role="status">
            {said}
          </p>
        )}
        <PushNote pushes={pushes} />
        <FallNote falls={falls} changes={changes} />
        <FireNote fire={fire} areas={areaTools.all} changes={changes} />
        <HazardNote hazards={hazards} changes={changes} />
        <SanctuaryNote sanctuary={sanctuary} changes={changes} />
        <EndedNote crowded={crowded} close={uncrowd} />
      </div>
      {menu && menuOf && (
        <TokenMenu
          at={menu}
          token={menuOf}
          group={group.has(menuOf.id) ? tokens.filter((t) => group.has(t.id)) : []}
          here={under(tokens, grid.size, menuOf.x, menuOf.y).filter((t) => t.id !== menuOf.id)}
          marks={menuOf.fighter ? monsterMarks(menuOf.fighter.used, true) : menuOf.numbers?.turn && { action: menuOf.numbers.turn.action > 0, bonus: menuOf.numbers.turn.bonus, reaction: menuOf.numbers.turn.reaction }}
          changes={changes}
          change={change}
          fall={falls.fell}
          faces={<><FacePick campaign={campaign} token={menuOf} faces={faces} change={(c) => change(menuOf.id, c)} />{aurasOn(menuOf)}</>}
          sheet={(() => {
            const s = sheetOf(menuOf, fight);
            return s && { what: s.what, open: () => showSheet(menuOf) };
          })()}
          push={(() => {
            const them = group.has(menuOf.id) && group.size > 1 ? [...group] : [menuOf.id];
            const others = tokens.filter((t) => !them.includes(t.id)).map((t) => ({ id: t.id, name: t.name }));
            return (
              <PushForm
                key={menuOf.id}
                from={its.find((t) => !them.includes(t.id))?.id}
                others={others}
                offer={(from, shove) => {
                  pushes.offer(them, from, shove);
                  setMenu(undefined);
                }}
              />
            );
          })()}
          open={() => {
            setMenu(undefined);
            now.select(menuOf.id);
          }}
          other={(id) => setMenu({ ...menu, id })}
          close={() => {
            setMenu(undefined);
            back();
          }}
        />
      )}
      {fight && (
        <FightDm
          fight={fight}
          tokens={tokens}
          hand={hand}
          find={(id) => {
            const t = tokens.find((x) => x.id === id);
            if (!t) return;
            now.select(id);
            view.current?.look(t.x, t.y);
            back();
          }}
          place={placeAll}
          besides={besides.filter((b) => !isThing(b.id))}
          placeBeside={placeBeside}
          counting={counting}
          count={(on) => {
            setCounting(on);
            api.setCounting(campaign, on).catch((e) => setError(asError(e)));
          }}
          turn={
            up &&
            upMarks && (
              <TurnChips
                marks={upMarks}
                use={(kind, used) => {
                  const name = dmName(up, up.name);
                  void changes.act(up.key, [up.kind === "monster" ? { name, monster: up, change: { do: "used", key: up.key, what: kind, used } } : { name, character: up.characterId!, change: { do: "use", kind, used } }]);
                }}
              />
            )
          }
          move={
            mover && (
              <>
              <MoveBar
                way={ways[mover.id]}
                counted={walked}
                speeds={speeds}
                high={over(mover) > 0}
                notes={[...(held.length ? [`Can't move: ${held.join(", ")}`] : []), ...(prone ? [`Prone: standing up costs half its speed (${Math.floor((speeds?.walk ?? 0) / 2)} ft); otherwise it crawls`] : [])]}
                act={(act) => void room.say({ type: "way", token: mover.id, act })}
                {...(mover.character ? {} : { speed: { value: mover.speed ?? (block ? blocks[block]?.speeds.walk : undefined), set: (n) => change(mover.id, { speed: n ?? null }) } })}
              />
              <DriftBar all={drifting} act={(token, act) => void room.say({ type: "way", token, act })} />
              </>
            )
          }
          reveal={(ids) => ids.forEach((id) => change(id, { hidden: false }))}
        />
      )}
      {group.size > 1 && (
        <GroupPanel
          tokens={tokens.filter((t) => group.has(t.id))}
          changes={changes}
          facts={facts}
          one={(id) => now.many([id])}
          close={() => {
            now.many([]);
            back();
          }}
        />
      )}
      {chosen && group.size < 2 && (
        <TokenPanel
          key={chosen.id}
          campaign={campaign}
          token={chosen}
          here={under(tokens, grid.size, chosen.x, chosen.y).filter((t) => t.id !== chosen.id)}
          pick={now.select}
          characters={characters}
          fight={fight}
          changes={changes}
          faces={<><FacePick campaign={campaign} token={chosen} faces={faces} change={(c) => change(chosen.id, c)} />{aurasOn(chosen)}</>}
          sharing={chosen.numbers?.shares ? "by its sheet" : blocks[blockOf(chosen) ?? ""]?.shares}
          // Another size belongs elsewhere on the grid: a Large one stands on a corner.
          change={(c) => change(chosen.id, c.fixed === false && chosen.numbers ? { ...c, ...resized(grid, chosen, chosen.numbers.size) } : c.size !== undefined && snapping ? { ...c, ...snap(grid, c.size, chosen.x, chosen.y) } : c)}
          copy={() => {
            const { image, color, shape, size, rotation, hidden, glow, invisible, ethereal, truly, height, senses: own, creature, speed, label, name, x, y } = chosen;
            void place({ image, color, shape, size, rotation, hidden, ...(glow ? { glow } : {}), ...(invisible ? { invisible } : {}), ...(ethereal ? { ethereal } : {}), ...(truly ? { truly } : {}), ...(height ? { height } : {}), ...(own ? { senses: own } : {}), ...(creature ? { creature } : {}), ...(speed !== undefined ? { speed } : {}), character: null, label: nextName(label ?? name, tokens.map((t) => t.label ?? t.name)) }, { x, y }).then((t) => setSelected(t.id), () => undefined);
          }}
          remove={() => setAsking(chosen.id)}
          {...(walls.length || sight.ambient !== "day" ? { eyes, setEyes } : {})}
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
          besides={besides}
          placeBeside={placeBeside}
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
      {!chosen && panel === "cover" && view.current && (
        <FogPanel
          view={view.current}
          fog={fog}
          grid={grid}
          snapping={snapping}
          setSnapping={setSnapping}
          close={() => {
            setPanel(undefined);
            back();
          }}
        />
      )}
      {walling && (
        <WallsPanel
          tool={tool}
          tools={wallTools}
          grid={grid}
          picked={picked}
          pick={pickWalls}
          close={() => {
            setPanel(undefined);
            back();
          }}
        />
      )}
      {digging && (
        <GroundPanel
          tool={digger}
          things={groundTools}
          picked={zone}
          pick={setZone}
          snapping={snapping}
          shown={hills}
          show={setHills}
          close={() => {
            setPanel(undefined);
            back();
          }}
        />
      )}
      {lighting && (
        <LightsPanel
          tool={lamp}
          things={lightTools}
          sight={sight}
          setSight={(s) => {
            setSight(s);
            api.setSight(campaign, scene.id, s).catch((e) => setError(asError(e)));
          }}
          picked={light}
          pick={setLight}
          close={() => {
            setPanel(undefined);
            back();
          }}
        />
      )}
      {spreading && (
        <AreasPanel
          tool={spread}
          things={areaTools}
          work={work}
          setWork={setWork}
          characters={characters}
          kept={tokens.flatMap((t) => (t.numbers?.keeps && t.character ? [{ ...t.numbers.keeps, by: castKey(t.character, t.numbers.keeps.name) }] : t.fighter?.concentration ? [{ name: t.fighter.concentration, by: castKey(t.fighter.key, t.fighter.concentration) }] : []))}
          tokens={tokens}
          touched={touching}
          grounded={grounded}
          aims={(() => {
            const a = areas.find((x) => x.id === area);
            const all = a && pointed?.area === a.id ? (view.current?.allAt(pointed.x, pointed.y) ?? []).filter((t) => t.id !== a.on) : [];
            return all.length > 1 ? { all, of: all.find((t) => t.id === pointed!.of)?.id ?? all[0]!.id } : undefined;
          })()}
          aimAt={(id) => {
            const a = areas.find((x) => x.id === area);
            const t = view.current?.bearer(id);
            if (!a || !t) return;
            areaTools.change({ remove: [], put: [tidy({ ...a, ...aimed(a, grid.size, a.on ? view.current?.bearer(a.on) : undefined, t) })] });
            setPointed({ ...pointed!, of: id });
          }}
          walls={walls.length > 0}
          spells={spells}
          picked={area}
          pick={setArea}
          select={(ids) => now.many(ids)}
          close={() => {
            setPanel(undefined);
            back();
          }}
        />
      )}
      {measuring && (
        <RulerPanel
          hand={ruler}
          grid={grid}
          count={(how) => {
            ruler.setDiagonals(how);
            api.setDiagonals(campaign, how).catch((e) => setError(asError(e)));
          }}
          scale={(size) =>
            void api.changeScene(campaign, scene.id, { grid: { ...grid, size } }).then(
              (s) => {
                setGrid(s.grid);
                view.current?.setGrid(s.grid);
              },
              (e) => setError(asError(e)),
            )
          }
          close={() => {
            setPanel(undefined);
            back();
          }}
        />
      )}
      {!chosen && panel === "handouts" && (
        <HandoutsPanel
          campaign={campaign}
          handouts={handouts.all}
          folders={handouts.folders}
          showing={handouts.showing}
          characters={characters}
          close={() => {
            setPanel(undefined);
            back();
          }}
        />
      )}
      {!chosen && panel === "screen" && screen && (
        <ScreenPanel
          campaign={campaign}
          screen={screen}
          characters={characters}
          fighting={!!fight?.turn}
          eyes={sight.on}
          shown={shown === scene.id}
          set={(s) => {
            setScreen(s);
            api.setScreen(campaign, s).catch((e) => setError(asError(e)));
          }}
          close={() => {
            setPanel(undefined);
            back();
          }}
        />
      )}
      {!chosen && panel === "vision" && (
        <VisionPanel
          campaign={campaign}
          scene={scene.id}
          map={scene.map}
          sight={sight}
          walls={walls.length}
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
      {!missing && !error && <RoomNote room={room} joined={shown !== undefined} />}
      {late && room.live && !missing && !error && tokens.some((t) => t.character) && (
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

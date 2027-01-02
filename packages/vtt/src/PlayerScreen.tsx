import { useSearch } from "./useSearch";
import { FALLEN } from "./shared/signs";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "./api";
import { MapView } from "./MapView";
import { bytesOf, fromText } from "./shared/fog";
import { unpackBits } from "./shared/blocks";
import { Eye } from "./Eye";
import { FightList } from "./FightList";
import { TokenHeight } from "./TokenHeight";
import { HEIGHT_MAX, HEIGHT_MIN } from "./shared/table";
import { HandoutView } from "./HandoutView";
import { NotesPanel } from "./NotesPanel";
import { Thumb } from "./HandoutsPanel";
import type { Note, SeenHandout, Showing } from "./shared/handouts";
import type { SeenDoor, SeenFight, SeenScene, SeenToken } from "./shared/live";
import type { Drawn } from "./TokenLayer";
import type { SeenArea } from "./shared/areas";
import { EndedNote } from "./EndedNote";
import { DriftBar } from "./DriftBar";
import { useDrifts } from "./useDrifts";
import { MoveBar } from "./MoveBar";
import { useEnded } from "./useEnded";
import { useWay } from "./useWay";
import type { Standing } from "./shared/auras";
import { TurnChips } from "./TurnChips";
import { marksOf } from "./shared/turns";
import { warnings, type Body, type Way } from "./shared/movement";
import { useEsc } from "./useEsc";
import { RulerPanel } from "./RulerPanel";
import { LEVEL, landSeen, over, settled, type SeenZone } from "./shared/ground";
import { useFxShown } from "./useFxShown";
import { useGroundShown } from "./useGroundShown";
import { pinger, useMapKeys } from "./useMapKeys";
import { useRuler, useRulerKey } from "./useRuler";
import { useRoom } from "./useRoom";
import { CompanionWindows } from "./CompanionWindows";
import { useWindows } from "./useWindows";
import { PlaceNote } from "./PlaceNote";
import { PlaceTool, type Put } from "./PlaceTool";
import type { PutAt, ToPlace } from "./shared/live";

const NONE: SeenArea[] = [];
/** Not over and over, when a reload doesn't help. */
const mayReload = () => {
  try {
    if (Date.now() - Number(sessionStorage.getItem("tabletop-reloaded") ?? 0) < 60_000) return false;
    sessionStorage.setItem("tabletop-reloaded", String(Date.now()));
    return true;
  } catch {
    return false;
  }
};
/** A player's table: the scene the DM shows, and their own token to move. */
const NO_WAYS = {};
export default function PlayerScreen({ campaign, companion, shared = false }: { campaign: string; /** The companion's address, for their own sheets in windows. */ companion?: string; /** The one screen the players share round a table: it only shows. */ shared?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const view = useRef<MapView>();
  const [table, setTable] = useState<{ scene: SeenScene | null; tokens: SeenToken[]; doors: SeenDoor[]; through?: string | null | undefined; picked?: boolean | undefined; party?: { token: string; name: string }[] | undefined; areas: SeenArea[]; counting: boolean; ways: Record<string, Way> }>();
  const [handouts, setHandouts] = useState<{ all: SeenHandout[]; showing: Showing | null }>({ all: [], showing: null });
  /** The handout open here, and the list of them. */
  const [reading, setReading] = useState<string>();
  const [listed, setListed] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const [noting, setNoting] = useState(false);
  const [sought, setSought] = useState("");
  const hits = useSearch(campaign, listed ? sought : "", handouts.all);
  const [choosing, setChoosing] = useState(true);
  const before = useRef<Showing | null>(null);
  const [seen, setSeen] = useState<{ scene: string; bits: string }>();
  const [ground, setGround] = useState<{ scene: string; zones: SeenZone[] }>();
  const [hills, setHills] = useGroundShown();
  const [lively, setLively] = useFxShown();
  const [fight, setFight] = useState<SeenFight | null>(null);
  const [locked, setLocked] = useState(0);
  const [alone, setAlone] = useState(0);
  /** Moved here, not yet heard back. */
  const [moved, setMoved] = useState<Record<string, { x?: number; y?: number; height?: number; ground?: number }>>({});
  const [selected, setSelected] = useState<string>();
  const [zoom, setZoom] = useState(100);
  const windows = useWindows(false);
  /** Their spells that want a place on the map, by character; and the one in hand. */
  const [wants, setWants] = useState<Record<string, ToPlace[]>>({});
  const [inHand, setInHand] = useState<string>();
  const putting = useRef<(p: Put) => void>(() => undefined);
  const [placer] = useState(() => new PlaceTool({ feet: (x, y) => view.current?.feet(x, y) ?? 0, put: (p) => putting.current(p), cancel: () => setInHand(undefined), redraw: () => view.current?.redraw() }));
  const [missing, setMissing] = useState(false);
  const [broken, setBroken] = useState<string>();
  const [full, setFull] = useState(false);
  const zones = ground && ground.scene === table?.scene?.id ? ground.zones : undefined;
  const land = useMemo(() => (zones ? landSeen(zones, table?.scene?.grid.size) : LEVEL), [zones, table?.scene?.grid.size]);
  const { feet } = land;
  const room = useRoom(campaign, (m) => {
    ruler.heard(m);
    if (m.type === "asked") windows.news("asks");
    if (m.type === "offers") setWants((was) => ({ ...was, [m.of]: m.offers }));
    if (m.type === "table") {
      setTable(m);
      setMoved({});
    } else if (m.type === "seen") setSeen(m);
    else if (m.type === "ground") setGround(m);
    else if (m.type === "order") setFight(m.fight);
    else if (m.type === "handouts") {
      setHandouts({ all: m.all.flatMap((h) => ("to" in h ? [] : [h])), showing: m.showing });
      setNotes(m.notes ?? []);
      const was = before.current;
      before.current = m.showing;
      // Put before them: it opens; put away: it closes, unless they've gone on to another.
      if (m.showing && m.showing.at !== was?.at) setReading(m.showing.id);
      else if (!m.showing && was) setReading((r) => (r === was.id ? undefined : r));
    } else if (m.type === "locked") setLocked((n) => n + 1);
    else if (m.type === "alone") setAlone((n) => n + 1);
    else if (m.type === "drag") view.current?.dragged(m.token, m.x, m.y);
    else if (m.type === "fx") view.current?.happen(m.fx);
    else if (m.type === "ping") view.current?.ping(m.by, m.x, m.y, !!m.focus);
  });
  // Nothing of theirs is lost by it: a page from before a new version takes it by itself (once; then it's said).
  useEffect(() => {
    if (room.error?.code === "reload" && mayReload()) location.reload();
  }, [room.error]);
  const tokens = useMemo(
    () =>
      (table?.tokens ?? []).map((t): Drawn & { mine: boolean; sheet?: string | undefined } => {
        const i = fight?.order.findIndex((f) => f.token === t.id) ?? -1;
        const f = fight?.order[i];
        return { ...t, ...moved[t.id], hidden: false, ...(t.vitals ? { numbers: t.vitals, signs: t.vitals.signs ?? t.vitals.conditions } : t.clings ? { signs: t.clings } : {}), ...(f && i === fight!.turn ? { turn: true } : {}), ...(f && fight!.begun && !f.out && !f.monster && t.vitals ? { marks: marksOf(t.vitals.turn, i === fight!.turn, fight!.round) } : {}), ...(f?.health ? { health: f.health, ...(f.health === "down" ? { down: true, signs: FALLEN } : {}) } : {}) };
      }),
    [table, moved, fight],
  );
  /** Their own token selected, and how high it goes. */
  const own = tokens.find((t) => t.mine && t.id === selected);
  const fly = (height: number) => {
    if (own && room.say({ type: "height", token: own.id, height })) setMoved((m) => ({ ...m, [own.id]: { ...m[own.id], height } }));
  };
  const raise = (by: number) => {
    if (own) fly(Math.max(HEIGHT_MIN, Math.min(HEIGHT_MAX, (own.height ?? 0) + by)));
    return !!own;
  };
  const ping = pinger(view, room.say, false);
  /** Their own sheet, or a companion's of theirs, over the map. */
  const showSheet = (id: string) => {
    const t = tokens.find((x) => x.id === id);
    if (companion && t?.sheet) windows.open(`character:${t.sheet}`, t.name);
  };
  // Something of theirs changed, by the DM's hand or their phone's; or somebody moved.
  const theirs = JSON.stringify([table?.tokens.filter((t) => t.mine).map((t) => t.vitals), fight]);
  useEffect(() => windows.news(), [theirs]);
  const places = table?.tokens.map((t) => `${t.id} ${t.x} ${t.y} ${t.height ?? 0}`).join();
  const lie = JSON.stringify(table?.areas.map((a) => [a.id, a.x, a.y, a.direction]));
  useEffect(() => windows.news("moved"), [places, lie]);
  const latest = useRef({ tokens, room, raise, ping, feet, showSheet });
  latest.current = { tokens, room, raise, ping, feet, showSheet };
  const map = table?.scene?.map;
  useEffect(() => {
    if (!map) return;
    setMissing(false);
    setSelected(undefined);
    const v = (view.current = new MapView(host.current!, campaign, map, setZoom, setMissing, {
      select: setSelected,
      // Only their own, and only while the table hears it.
      mayMove: (id) => latest.current.room.live && !!latest.current.tokens.find((t) => t.id === id)?.mine,
      drag: (id, x, y) => void latest.current.room.say({ type: "drag", token: id, x, y }),
      move: (id, x, y) => {
        if (latest.current.room.say({ type: "move", token: id, x, y })) {
          const { tokens, feet } = latest.current;
          const t = tokens.find((t) => t.id === id);
          const g = feet(x, y, t?.size);
          setMoved((m) => ({ ...m, [id]: { ...m[id], x, y, ...(t ? { ground: g, height: settled(t.height ?? 0, t.ground ?? 0, g) } : {}) } }));
        }
      },
      raise: (by) => latest.current.raise(by),
      remove: () => undefined,
      twice: (id) => latest.current.showSheet(id),
      ...(shared ? {} : { ping: (x: number, y: number) => latest.current.ping(x, y, false) }),
      door: (d) => void (shared || latest.current.room.say({ type: "door", door: d.id, open: !d.open })),
    }));
    v.start().then(
      () => host.current?.focus({ preventScroll: true }),
      () => setBroken("This browser can't draw the map. Turn on hardware acceleration (WebGL), or try another browser."),
    );
    return () => {
      view.current = undefined;
      v.destroy();
    };
    // Another map: another view. The same one keeps where they were looking.
  }, [campaign, map?.id]);
  const grid = JSON.stringify(table?.scene?.grid);
  useEffect(() => {
    if (table?.scene) view.current?.setGrid(table.scene.grid);
  }, [grid, map?.id]);
  const ruler = useRuler(view, table?.scene?.id, table?.scene?.grid, room.say);
  // Their own turn: what they've walked, and what's left.
  const now = fight?.begun && fight.turn !== null ? fight.order[fight.turn] : undefined;
  const mover = table?.counting && now ? ((all) => all.find((t) => t.id === selected) ?? all[0])(tokens.filter((t) => (t.id === now.token || now.pack?.includes(t.id)) && (shared ? !now.monster : now.mine && t.mine))) : undefined;
  /** Their own in the fight, to mark its turn: the one whose turn it is, or the one picked, or the first. */
  const marked = shared || !fight?.begun ? undefined : ((f) => f.find((t) => t.id === now?.token) ?? f.find((t) => t.id === selected) ?? f[0])(tokens.filter((t) => t.mine && t.marks));
  /** What the one whose turn it is has left: their own on their page, any hero's on the shared screen. */
  const mine1 = shared ? (now && !now.monster ? tokens.find((t) => t.id === now.token)?.marks : undefined) : marked?.marks;
  const speeds = mover && table?.tokens.find((t) => t.id === mover.id)?.vitals?.speeds;
  const bodies = useMemo(
    () => tokens.map((t): Body => ({ id: t.id, name: t.name, x: t.x, y: t.y, size: t.size, height: t.height, side: t.numbers ? "hero" : fight?.order.some((f) => f.monster && f.token === t.id) ? "foe" : undefined, down: t.down || t.floats !== undefined, shares: !!(t.shares || t.numbers?.shares) })),
    [tokens, fight],
  );
  const carried = useMemo(() => bodies.map((b, i): Standing => ({ ...b, auras: tokens[i]!.auras })), [bodies, tokens]);
  const walked = useWay(view, map?.id, mover, mover && table?.ways[mover.id], table?.scene?.grid, ruler.diagonals, speeds, table?.areas ?? NONE, bodies, land, carried, true);
  useMapKeys(view, shared || !map ? undefined : ping, !shared && mover && (table?.ways[mover.id]?.stops.length ?? 0) > 1 ? () => void room.say({ type: "way", token: mover.id, act: { do: "back" } }) : undefined);
  // What they send about themselves; on the shared screen, whoever's turn it is.
  const sent = mover && table ? tokens.filter((t) => t.floats !== undefined && table.ways[t.id] !== undefined || (!shared && t.floats !== undefined && t.mine)) : [];
  const drifting = useDrifts(view, map?.id, sent, table?.ways ?? NO_WAYS, table?.scene?.grid, ruler.diagonals, feet);
  const { crowded, close: uncrowd } = useEnded(fight?.begun ? `${fight.round} ${fight.turn}` : undefined, mover, walked.ends, bodies, table?.scene?.grid.size ?? 100);
  const warned = warnings(walked, mover && table?.ways[mover.id]?.calm);
  const prone = mover?.numbers?.conditions.some((c) => /^prone/i.test(c));
  useEffect(() => view.current?.setGround(zones ?? [], shared || hills, feet), [zones, hills, shared, map?.id]);
  useEffect(() => view.current?.setFx(lively), [lively, map?.id]);
  useEffect(() => view.current?.setAreas(table?.areas ?? []), [table?.areas, map?.id]);
  // E7: a trap they've just noticed, or that has gone off: everyone who may see it looks there.
  const traps = useRef<{ map: string | undefined; ids: Set<string> }>();
  useEffect(() => {
    if (!table) return;
    const now = table.areas.filter((a) => a.trap);
    const was = traps.current;
    traps.current = { map: map?.id, ids: new Set(now.map((a) => a.id)) };
    if (was?.map === map?.id && was) for (const a of now) if (!was.ids.has(a.id)) view.current?.ping(a.label || "A trap!", a.x, a.y, false);
  }, [table?.areas, map?.id]);
  const offers = Object.entries(shared ? {} : wants).flatMap(([of, all]) =>
    all.map((o) => {
      const t = tokens.find((x) => x.id === o.token);
      return { ...o, of, whose: "", placed: o.placed ? "yes" : undefined, placing: { ...(o.area ? { area: o.area } : {}), ...(o.thing ? { thing: o.thing } : {}), ...(o.from && t ? { from: { id: t.id, x: t.x, y: t.y, size: t.size, height: t.height } } : {}), ...(o.reach && t ? { reach: { x: t.x, y: t.y, feet: o.reach } } : {}) } };
    }),
  );
  const held = offers.find((o) => o.key === inHand);
  Object.assign(placer, { what: held?.placing, how: ruler.diagonals, ...(table?.scene ? { grid: table.scene.grid } : {}) });
  const put = (o: (typeof offers)[number], at: PutAt | null) => void room.say({ type: "put", of: o.of, key: o.key, at });
  putting.current = (p) => {
    setInHand(undefined);
    if (held) put(held, { x: p.x, y: p.y, ...(p.area?.direction !== undefined ? { direction: p.area.direction } : {}), ...(p.area?.tilt ? { tilt: p.area.tilt } : {}), ...(p.area?.height ? { height: p.area.height } : {}) });
  };
  // One hand: a spell to set down, or the ruler, takes the map while it's up, and tokens stay where they are.
  useEffect(() => view.current?.setTool(held ? placer : ruler.on ? ruler.tool : undefined), [!!held, ruler.on, map?.id]);
  useRulerKey(host, () => !shared && ruler.setOn(!ruler.on));
  const cover = table?.scene?.cover;
  useEffect(() => {
    // One that can't be read opens nothing.
    if (map) view.current?.setOpen(cover == null ? undefined : (fromText(map, cover) ?? new Uint8Array()));
  }, [cover, map?.id]);
  const eyes = table?.scene?.sight;
  const areas = JSON.stringify(eyes ?? null);
  const bits = seen && seen.scene === table?.scene?.id ? seen.bits : "";
  useEffect(() => {
    if (map) view.current?.setSight(eyes ? { look: eyes, memory: !!table?.scene?.memory, seen: unpackBits(map, bytesOf(bits)), ...(cover == null ? {} : { cover: fromText(map, cover) ?? new Uint8Array() }) } : undefined);
  }, [areas, bits, cover, table?.scene?.memory, map?.id]);
  useEffect(() => view.current?.setDoors(table?.doors ?? []), [table?.doors, map?.id]);
  useEffect(() => {
    if (!locked) return;
    const t = setTimeout(() => setLocked(0), 2500);
    return () => clearTimeout(t);
  }, [locked]);
  useEffect(() => {
    if (!alone) return;
    const t = setTimeout(() => setAlone(0), 5000);
    return () => clearTimeout(t);
  }, [alone]);
  const packed = crowded.map((c) => c.id).join();
  useEffect(() => view.current?.setTokens(packed ? tokens.map((t) => (packed.split(",").includes(t.id) ? { ...t, crowded: true } : t)) : tokens, selected), [tokens, selected, map?.id, packed]);
  useEffect(() => {
    document.title = "Table · Tabletop";
    const f = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", f);
    return () => {
      document.title = "Tabletop";
      document.removeEventListener("fullscreenchange", f);
    };
  }, []);
  // The shared screen goes to whom it sees through, when that's someone else (and when a scene opens).
  const followed = useRef("");
  const through = tokens.find((t) => t.id === table?.through) ?? (shared && map && !followed.current.startsWith(map.id) ? tokens.find((t) => t.numbers) : undefined);
  // Where they are once a move is done, not all along it.
  const at = table?.tokens.find((t) => t.id === through?.id);
  useEffect(() => {
    if (!shared || !at || !map) return;
    const now = `${map.id} ${at.id}`;
    view.current?.follow(at.x, at.y, followed.current !== now);
    followed.current = now;
  }, [shared, at?.id, at?.x, at?.y, map?.id]);
  const mine = tokens.filter((t) => t.mine);
  const find = () => {
    const next = mine[(mine.findIndex((t) => t.id === selected) + 1) % mine.length]!;
    setSelected(next.id);
    view.current?.look(next.x, next.y);
    host.current?.focus({ preventScroll: true });
  };
  useEsc(full, () => {
    if (held) setInHand(undefined);
    else if (ruler.on) ruler.setOn(false);
    else if (listed) setListed(false);
    else if (selected) setSelected(undefined);
    else return false;
    host.current?.focus({ preventScroll: true });
    return true;
  });
  const wait = room.error ? undefined : !table ? "Joining the table…" : !table.scene ? (shared ? "Show a scene to the players, and it shows here by itself." : "Your DM hasn't put a scene on the table yet. It shows here by itself.") : eyes?.eyes.length === 0 ? (shared ? "None of the characters has a token on this map yet." : "Your character has no token on this map yet, so there's nothing to see. Ask your DM to place it.") : undefined;
  const party = table?.party ?? [];
  const see = (of: string | null) => void room.say({ type: "eyes", of });
  // The token itself may be out of what's told (under another's name): the party's list knows it.
  const seeing = table?.through ? `Through ${party.find((p) => p.token === table.through)?.name ?? through?.name ?? "someone"}'s eyes` : "The whole party's eyes";
  const all = party.length > 0 && (
    <div className="fight-do">
      <Eye open={table?.through === null} name="the whole party" pick={() => see("all")} />
      <span className="grow">The whole party</span>
      {table?.picked && (
        <button className="plain" title="As the DM set it: by turns, or whose eyes they chose" onClick={() => see(null)}>
          {fight ? "Follow turns" : "Reset"}
        </button>
      )}
    </div>
  );
  const open = handouts.all.find((h) => h.id === reading);
  return (
    <div className="table dark" ref={frame}>
      <div ref={host} className="map" tabIndex={0} role="application" aria-label="Map. Arrow keys move it, plus and minus zoom, 0 shows all of it. With your token selected, arrow keys move the token." />
      <div className="bar left">
        <a href={`#/c/${campaign.split("/")[0]}`} aria-label="Back to the campaign" title="Back to the campaign">
          ←
        </a>
        {shared && fight && <span className="scene-name">{seeing}</span>}
        {mine.length > 0 && <button onClick={find}>{mine.length === 1 ? "Find my token" : "Find my tokens"}</button>}
        {handouts.all.length > 0 && (
          <button aria-expanded={listed} onClick={() => (ruler.setOn(false), setNoting(false), setListed(!listed))}>
            Handouts ({handouts.all.length})
          </button>
        )}
        {!shared && (
          <button aria-expanded={noting} onClick={() => (ruler.setOn(false), setListed(false), setNoting(!noting))}>
            Notes
          </button>
        )}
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
        {!shared && !!zones?.length && (
          <button aria-pressed={hills} title="How high the ground lies, on the map" onClick={() => setHills(!hills)}>
            Heights
          </button>
        )}
        {!shared && map && (
          <button
            aria-pressed={ruler.on}
            title="Measure (M)"
            onClick={() => {
              setListed(false);
              setSelected(undefined);
              ruler.setOn(!ruler.on);
            }}
          >
            Ruler
          </button>
        )}
        <button aria-pressed={lively} title={lively ? "Spells and attacks move on your map. Click for a still one." : "See spells and attacks move on your map"} onClick={() => setLively(!lively)}>
          Effects
        </button>
        {document.fullscreenEnabled && <button onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : frame.current!.requestFullscreen()).catch(() => undefined)}>{full ? "Exit full screen" : "Full screen"}</button>}
      </div>
      {fight && (
        <FightList
          round={fight.round}
          begun={fight.begun}
          turn={fight.turn === null ? null : String(fight.turn)}
          rows={fight.order.map((f, i) => ({ key: String(i), name: f.name, init: f.init, monster: f.monster, mine: f.mine, after: f.after, beside: f.beside, token: f.token, eyes: f.eyes, ...(f.out ? { out: true } : {}), ...(f.health ? { note: f.health, down: f.health === "down" } : {}) }))}
          find={(id) => {
            const t = tokens.find((x) => x.id === id);
            if (t) view.current?.look(t.x, t.y);
            host.current?.focus({ preventScroll: true });
          }}
          {...(shared ? { through: table?.through, see: (id: string) => see(id) } : {})}
        >
          {shared && all}
          {mine1 && <TurnChips marks={mine1} {...(marked ? { use: (kind, used) => void room.say({ type: "use", token: marked.id, kind, used }) } : {})} />}
          {shared && warned.length > 0 && (
            <ul className="move-warn aside" role="status">
              {warned.map((w) => (
                <li key={w.long}>{w.long}</li>
              ))}
            </ul>
          )}
          {!shared && <DriftBar all={drifting} act={(token, act) => void room.say({ type: "way", token, act })} />}
          {mover && !shared && (
            <MoveBar
              way={table?.ways[mover.id]}
              counted={walked}
              speeds={speeds}
              high={over(mover) > 0}
              notes={prone ? [`Prone: standing up costs half your speed (${Math.floor((speeds?.walk ?? 0) / 2)} ft); otherwise you crawl`] : []}
              act={(act) => void room.say({ type: "way", token: mover.id, act })}
            />
          )}
        </FightList>
      )}
      {shared && !fight && table?.scene && party.length > 0 && (
        <section className="fight" aria-label="Whose eyes">
          <button className="fight-head" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
            <span className="muted small">Seeing</span>
            <strong role="status">{seeing}</strong>
          </button>
          {choosing && (
            <ol>
              {party.map((p) => (
                <li key={p.token}>
                  <Eye open={p.token === table.through} name={p.name} pick={() => see(p.token)} />
                  <button className="fighter" onClick={() => see(p.token)}>
                    <span className="grow">{p.name}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
          {choosing && all}
        </section>
      )}
      {wait && (
        <div className="waiting" role="status">
          <p>{wait}</p>
        </div>
      )}
      <RoomNote room={room} joined={!!table} />
      {ruler.on && table?.scene && (
        <RulerPanel
          hand={ruler}
          grid={table.scene.grid}
          close={() => {
            ruler.setOn(false);
            host.current?.focus({ preventScroll: true });
          }}
        />
      )}
      {own && !ruler.on && !listed && !shared && (
        <section className="panel slim" aria-label={`Your token: ${own.name}`}>
          <TokenHeight token={own} set={fly} label="You, over the ground (ft)" />
          {companion && own.sheet && (
            <button className="btn plainer block" title="Also with Shift and a double click on the token" onClick={() => showSheet(own.id)}>
              Open the sheet
            </button>
          )}
        </section>
      )}
      {companion && !shared && <CompanionWindows hand={windows} url={companion} aside={!!held} />}
      {noting && <NotesPanel campaign={campaign} notes={notes} handouts={handouts.all} read={setReading} close={() => setNoting(false)} />}
      {listed && handouts.all.length > 0 && (
        <section className="panel" aria-label="Handouts">
          <div className="panel-head">
            <h2>Handouts</h2>
            <button className="plain" onClick={() => setListed(false)}>
              Close
            </button>
          </div>
          {handouts.all.length > 5 && <input className="field" type="search" placeholder="Search names and words" aria-label="Search the handouts" value={sought} onChange={(e) => setSought(e.target.value)} />}
          {hits?.length === 0 && <p>Nothing has all of these words.</p>}
          {!shared && (
            <p>
              <a href={`#/c/${campaign}/journal`} target="_blank" rel="noreferrer">
                All of them in your journal ↗
              </a>
            </p>
          )}
          <ul className="who-list handout-list">
            {(hits?.map((x) => x.handout) ?? handouts.all).map((h) => (
              <li key={h.id}>
                <button className="who-pick" onClick={() => setReading(h.id)}>
                  <Thumb campaign={campaign} handout={h} />
                  <span className="grow">{h.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {open && <HandoutView key={open.id} campaign={campaign} handout={open} all={handouts.all} close={() => setReading(undefined)} />}
      {!shared && (
        <div className="notes over">
          <PlaceNote mine offers={offers} now={held} start={(o) => (setInHand(o.key), host.current?.focus({ preventScroll: true }))} skip={(o) => put(o, null)} cancel={() => setInHand(undefined)} />
        </div>
      )}
      <EndedNote crowded={crowded} {...(shared ? {} : { close: uncrowd })} />
      {alone > 0 && room.live && !locked && (
        <div className="bar note" role="status">
          <span>Your DM's map isn't open now, so it can't reach your sheet. Mark it in the Companion.</span>
        </div>
      )}
      {locked > 0 && room.live && !broken && !missing && (
        <div className="bar note" role="status">
          <span>It's locked.</span>
        </div>
      )}
      {!room.error && room.live && (broken || missing) && (
        <div className="bar note" role="alert">
          <span>{broken ?? "Some of the map didn't load."}</span>
          {!broken && (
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

/** Said when the table's line is down: at once when it's for good, after a moment when it's trying again. */
export function RoomNote({ room, joined }: { room: { live: boolean; error?: ApiError }; joined: boolean }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (room.live) return setLate(false);
    const t = setTimeout(() => setLate(true), 1500);
    return () => clearTimeout(t);
  }, [room.live]);
  if (room.error)
    return (
      <div className="bar note" role="alert">
        <span>{room.error.message}</span>
        {room.error.code !== "not-found" && <button onClick={() => location.reload()}>{room.error.code === "signed-out" ? "Sign in again" : "Reload"}</button>}
      </div>
    );
  if (room.live || !late) return null;
  return (
    <div className="bar note" role="status">
      <span>{joined ? "The connection dropped. Joining again…" : "Can't reach the table yet. Trying again…"}</span>
    </div>
  );
}

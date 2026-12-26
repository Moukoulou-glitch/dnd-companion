import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "./api";
import { MapView } from "./MapView";
import { bytesOf, fromText } from "./shared/fog";
import { unpackBits } from "./shared/blocks";
import { FightList } from "./FightList";
import type { SeenDoor, SeenFight, SeenScene, SeenToken } from "./shared/live";
import type { Drawn } from "./TokenLayer";
import { useRoom } from "./useRoom";

/** A player's table: the scene the DM shows, and their own token to move. */
export default function PlayerScreen({ campaign, shared = false }: { campaign: string; /** The one screen the players share round a table: it only shows. */ shared?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const view = useRef<MapView>();
  const [table, setTable] = useState<{ scene: SeenScene | null; tokens: SeenToken[]; doors: SeenDoor[]; through?: string | null | undefined }>();
  const [seen, setSeen] = useState<{ scene: string; bits: string }>();
  const [fight, setFight] = useState<SeenFight | null>(null);
  const [locked, setLocked] = useState(0);
  /** Moved here, not yet heard back. */
  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});
  const [selected, setSelected] = useState<string>();
  const [zoom, setZoom] = useState(100);
  const [missing, setMissing] = useState(false);
  const [broken, setBroken] = useState<string>();
  const [full, setFull] = useState(false);
  const room = useRoom(campaign, (m) => {
    if (m.type === "table") {
      setTable(m);
      setMoved({});
    } else if (m.type === "seen") setSeen(m);
    else if (m.type === "order") setFight(m.fight);
    else if (m.type === "locked") setLocked((n) => n + 1);
    else if (m.type === "drag") view.current?.dragged(m.token, m.x, m.y);
  });
  const tokens = useMemo(
    () =>
      (table?.tokens ?? []).map((t): Drawn & { mine: boolean } => {
        const i = fight?.order.findIndex((f) => f.token === t.id) ?? -1;
        const f = fight?.order[i];
        return { ...t, ...moved[t.id], hidden: false, ...(t.vitals ? { numbers: t.vitals } : {}), ...(f && i === fight!.turn ? { turn: true } : {}), ...(f?.health ? { health: f.health, ...(f.health === "down" ? { down: true } : {}) } : {}) };
      }),
    [table, moved, fight],
  );
  const latest = useRef({ tokens, room });
  latest.current = { tokens, room };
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
        if (latest.current.room.say({ type: "move", token: id, x, y })) setMoved((m) => ({ ...m, [id]: { x, y } }));
      },
      remove: () => undefined,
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
  useEffect(() => view.current?.setTokens(tokens, selected), [tokens, selected, map?.id]);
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
  const through = tokens.find((t) => t.id === table?.through) ?? (shared ? tokens.find((t) => t.numbers) : undefined);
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
  const wait = room.error ? undefined : !table ? "Joining the table…" : !table.scene ? (shared ? "Show a scene to the players, and it shows here by itself." : "Your DM hasn't put a scene on the table yet. It shows here by itself.") : eyes?.eyes.length === 0 ? (shared ? "None of the characters has a token on this map yet." : "Your character has no token on this map yet, so there's nothing to see. Ask your DM to place it.") : undefined;
  return (
    <div className="table dark" ref={frame}>
      <div ref={host} className="map" tabIndex={0} role="application" aria-label="Map. Arrow keys move it, plus and minus zoom, 0 shows all of it. With your token selected, arrow keys move the token." />
      <div className="bar left">
        <a href={`#/c/${campaign.split("/")[0]}`} aria-label="Back to the campaign" title="Back to the campaign">
          ←
        </a>
        {shared && <span className="scene-name">{table?.through && through ? `Through ${through.name}'s eyes` : "The party's eyes"}</span>}
        {mine.length > 0 && <button onClick={find}>{mine.length === 1 ? "Find my token" : "Find my tokens"}</button>}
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
        {document.fullscreenEnabled && <button onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : frame.current!.requestFullscreen()).catch(() => undefined)}>{full ? "Exit full screen" : "Full screen"}</button>}
      </div>
      {fight && (
        <FightList
          round={fight.round}
          begun={fight.begun}
          turn={fight.turn === null ? null : String(fight.turn)}
          rows={fight.order.map((f, i) => ({ key: String(i), name: f.name, init: f.init, monster: f.monster, mine: f.mine, token: f.token, ...(f.out ? { out: true } : {}), ...(f.health ? { note: f.health, down: f.health === "down" } : {}) }))}
          find={(id) => {
            const t = tokens.find((x) => x.id === id);
            if (t) view.current?.look(t.x, t.y);
            host.current?.focus({ preventScroll: true });
          }}
        />
      )}
      {wait && (
        <div className="waiting" role="status">
          <p>{wait}</p>
        </div>
      )}
      <RoomNote room={room} joined={!!table} />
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

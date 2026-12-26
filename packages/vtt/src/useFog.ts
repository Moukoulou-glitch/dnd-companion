import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ApiError } from "./api";
import { cutTile } from "./cutTiles";
import { COVERED, OPEN, SHAPES_MAX, cutState, fromText, tileIndex, toText, touched, type Shape } from "./shared/fog";
import { BATCH_BYTES, BATCH_TILES, packTiles, tileCount, type TileOf } from "./shared/table";
import { ApiError as Refused } from "./api";
import { asError } from "./useLoaded";

type Map_ = { id: string; width: number; height: number };
export interface FogTools {
  /** Nothing yet: still being read. */
  on?: boolean;
  shapes: Shape[];
  /** Still on its way to the players. */
  busy: boolean;
  turn(on: boolean): void;
  add(s: Shape): void;
  undo(): void;
  clear(): void;
}

/** A scene's cover. A change shows here at once; the players get it when all of its tiles are cut and kept. */
export function useFog(campaign: string, scene: string, map: Map_, failed: (e: ApiError) => void): FogTools & { heard(edition: number): void } {
  const [shown, setShown] = useState<{ on: boolean; shapes: Shape[] }>();
  const [busy, setBusy] = useState(0);
  /** As it's kept at the server. */
  const kept = useRef<{ on: boolean; edition: number; shapes: Shape[]; states: Uint8Array }>();
  const want = useRef<{ on: boolean; shapes: Shape[] }>();
  const line = useRef(Promise.resolve());
  const waiting = useRef(0);
  const say = useRef(failed);
  say.current = failed;

  const read = useCallback(async () => {
    const f = await api.fog(campaign, scene);
    kept.current = { on: f.on, edition: f.edition, shapes: f.shapes, states: fromText(map, f.states) ?? new Uint8Array(tileCount(map.width, map.height)) };
    want.current = { on: f.on, shapes: f.shapes };
    setShown(want.current);
  }, [campaign, scene, map]);
  useEffect(() => {
    read().catch((e) => say.current(asError(e)));
  }, [read]);

  const save = useCallback(
    async (on: boolean, shapes: Shape[], area?: Shape) => {
      const was = kept.current!;
      const states = shapes.length ? was.states.slice() : new Uint8Array(was.states.length);
      const edition = was.edition + 1;
      let drew = 0;
      if (area && shapes.length) {
        const cuts: TileOf[] = [];
        for (const t of touched(map, shapes, area)) t.now === "cut" ? cuts.push(t) : (states[tileIndex(map, t)] = t.now);
        let batch: (TileOf & { body: Uint8Array })[] = [];
        let bytes = 0;
        const send = async () => {
          if (batch.length) await api.fogTiles(campaign, scene, edition, drew === 0, packTiles(batch));
          drew += batch.length;
          batch = [];
          bytes = 0;
        };
        for (let i = 0; i < cuts.length; i += 8) {
          const some = cuts.slice(i, i + 8);
          const cut = await Promise.all(some.map((t) => cutTile(campaign, map, shapes, t)));
          for (const [n, c] of cut.entries()) {
            const t = some[n]!;
            states[tileIndex(map, t)] = c instanceof Uint8Array ? cutState(edition) : c === OPEN ? OPEN : COVERED;
            if (!(c instanceof Uint8Array)) continue;
            if (batch.length === BATCH_TILES || bytes + c.length > BATCH_BYTES) await send();
            batch.push({ z: t.z, x: t.x, y: t.y, body: c });
            bytes += c.length;
          }
        }
        await send();
      }
      await api.changeFog(campaign, scene, { on, edition: was.edition, shapes, states: toText(states), drew });
      kept.current = { on, edition, shapes, states };
    },
    [campaign, scene, map],
  );
  /** One after the other: each is cut from what the one before it left. */
  const change = useCallback(
    (next: (w: { on: boolean; shapes: Shape[] }) => { on: boolean; shapes: Shape[]; area?: Shape } | undefined) => {
      if (!want.current) return;
      const n = next(want.current);
      if (!n) return;
      want.current = { on: n.on, shapes: n.shapes };
      setShown(want.current);
      waiting.current++;
      setBusy((b) => b + 1);
      const mine = want.current;
      line.current = line.current.then(async () => {
        try {
          // One before it failed: what was drawn on top of it doesn't stand.
          if (want.current) await save(mine.on, mine.shapes, n.area);
        } catch (e) {
          want.current = undefined;
          say.current(asError(e));
        } finally {
          waiting.current--;
          setBusy((b) => b - 1);
          if (!waiting.current && !want.current) await read().catch(() => undefined);
        }
      });
    },
    [read, save],
  );
  const heard = useCallback(
    (edition: number) => {
      // Changed in another window of the DM's.
      if (kept.current && !waiting.current && edition !== kept.current.edition) read().catch(() => undefined);
    },
    [read],
  );
  // Closing the window in the middle of it asks first: the players don't have it yet.
  useEffect(() => {
    if (!busy) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [!busy]);
  return {
    ...(shown ? { on: shown.on } : {}),
    shapes: shown?.shapes ?? [],
    busy: busy > 0,
    heard,
    turn: (on) => change((w) => ({ on, shapes: w.shapes })),
    add: (s) =>
      change((w) => {
        if (w.shapes.length >= SHAPES_MAX) {
          say.current(new Refused("That's as many areas as a scene can hold. Start over, or show the whole map.", "too-many"));
          return undefined;
        }
        return { on: w.on, shapes: [...w.shapes, s], area: s };
      }),
    undo: () => change((w) => (w.shapes.length ? { on: w.on, shapes: w.shapes.slice(0, -1), area: w.shapes.at(-1)! } : undefined)),
    clear: () => change((w) => ({ on: w.on, shapes: [] })),
  };
}

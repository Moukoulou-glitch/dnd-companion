import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ApiError } from "./api";
import { saveCover } from "./saveCover";
import { SHAPES_MAX, fromText, type Shape } from "./shared/fog";
import { tileCount } from "./shared/table";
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
      kept.current = await saveCover(campaign, scene, map, kept.current!, on, shapes, area);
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

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ApiError } from "./api";
import { applied, inverse, type Wall, type WallsChange } from "./shared/walls";
import { asError } from "./useLoaded";

export interface WallTools {
  walls: Wall[];
  change(c: WallsChange): void;
  undo?: (() => void) | undefined;
}

/** A scene's walls. A change shows at once and is sent, one after the other; one that's refused goes back. */
export function useWalls(campaign: string, scene: string, failed: (e: ApiError) => void): WallTools & { heard(edition: number): void } {
  const [walls, setWalls] = useState<Wall[]>([]);
  const [back, setBack] = useState<WallsChange[]>([]);
  const now = useRef<Wall[]>([]);
  const edition = useRef(-1);
  const waiting = useRef(0);
  const line = useRef(Promise.resolve());
  const say = useRef(failed);
  say.current = failed;
  const read = useCallback(async () => {
    const w = await api.walls(campaign, scene);
    edition.current = w.edition;
    now.current = w.walls;
    setWalls(w.walls);
  }, [campaign, scene]);
  useEffect(() => {
    read().catch((e) => say.current(asError(e)));
  }, [read]);
  const send = useCallback(
    (c: WallsChange) => {
      // Not read yet: there's nothing to change.
      if (edition.current < 0 || (!c.remove.length && !c.put.length)) return undefined;
      const undo = inverse(now.current, c);
      now.current = applied(now.current, c);
      setWalls(now.current);
      waiting.current++;
      line.current = line.current.then(async () => {
        let bad = false;
        try {
          edition.current = (await api.changeWalls(campaign, scene, c)).edition;
        } catch (e) {
          bad = true;
          say.current(asError(e));
        }
        waiting.current--;
        if (bad) {
          setBack([]);
          await read().catch(() => undefined);
        }
      });
      return undo;
    },
    [campaign, scene, read],
  );
  const change = useCallback(
    (c: WallsChange) => {
      const undo = send(c);
      if (undo) setBack((b) => [...b.slice(-99), undo]);
    },
    [send],
  );
  const heard = useCallback(
    (e: number) => {
      // Changed elsewhere: another window of the DM's, or a door a player opened.
      if (edition.current >= 0 && !waiting.current && e !== edition.current) read().catch(() => undefined);
    },
    [read],
  );
  const last = back.at(-1);
  return {
    walls,
    change,
    heard,
    undo: last && (() => {
      setBack((b) => b.slice(0, -1));
      send(last);
    }),
  };
}

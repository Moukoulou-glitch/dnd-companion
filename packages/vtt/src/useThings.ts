import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiError } from "./api";
import { applied, inverse, type Change } from "./shared/walls";
import { asError } from "./useLoaded";

export interface Things<T> {
  all: T[];
  change(c: Change<T>, quiet?: boolean): void;
  undo?: (() => void) | undefined;
}

/** What a scene has many of (walls, lights). A change shows at once and is sent, one after the other; one that's refused goes back. */
export function useThings<T extends { id: string }>(get: () => Promise<{ edition: number; all: T[] }>, put: (c: Change<T>) => Promise<{ edition: number }>, key: string, failed: (e: ApiError) => void): Things<T> & { heard(edition: number): void } {
  const [all, setAll] = useState<T[]>([]);
  const [back, setBack] = useState<Change<T>[]>([]);
  const now = useRef<T[]>([]);
  const edition = useRef(-1);
  const waiting = useRef(0);
  const line = useRef(Promise.resolve());
  const latest = useRef({ failed, get, put });
  latest.current = { failed, get, put };
  const read = useCallback(async () => {
    const r = await latest.current.get();
    edition.current = r.edition;
    now.current = r.all;
    setAll(r.all);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    read().catch((e) => latest.current.failed(asError(e)));
  }, [read]);
  const send = useCallback(
    (c: Change<T>) => {
      // Not read yet: there's nothing to change.
      if (edition.current < 0 || (!c.remove.length && !c.put.length)) return undefined;
      const undo = inverse(now.current, c);
      now.current = applied(now.current, c);
      setAll(now.current);
      waiting.current++;
      line.current = line.current.then(async () => {
        let bad = false;
        try {
          edition.current = (await latest.current.put(c)).edition;
        } catch (e) {
          bad = true;
          latest.current.failed(asError(e));
        }
        waiting.current--;
        if (bad) {
          setBack([]);
          await read().catch(() => undefined);
        }
      });
      return undo;
    },
    [read],
  );
  const change = useCallback(
    (c: Change<T>, /** By itself, not the DM's hand: not theirs to undo. */ quiet = false) => {
      const undo = send(c);
      if (undo && !quiet) setBack((b) => [...b.slice(-99), undo]);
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
    all,
    change,
    heard,
    undo: last && (() => {
      setBack((b) => b.slice(0, -1));
      send(last);
    }),
  };
}

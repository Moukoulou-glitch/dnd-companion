import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiError } from "./api";
import type { Doc } from "./shared/doc";
import type { Page, PageSave } from "./shared/handouts";
import { asError } from "./useLoaded";

/** Saved so long after the last letter; or, for one who doesn't stop, so long after the first. */
const REST_MS = 1500;
const MOST_MS = 10_000;
const AGAIN_MS = 5000;

/** Where its words come from and go. The same one for as long as it's the same page. */
export interface PageIo {
  load(signal?: AbortSignal): Promise<Page>;
  save(p: PageSave): Promise<{ edition: number }>;
}
export interface PageDesk {
  page?: Page;
  /** Another number for other words than were being written: the place they're written in starts anew. */
  round: number;
  /** `waiting`: written and not sent yet. */
  state: "loading" | "saved" | "waiting" | "saving" | "failed";
  error?: ApiError;
  /** Saved from another window since: what it says there. */
  other?: Page;
  write(part: "doc" | "secret", d: Doc): void;
  /** Now, without waiting for a rest. False: it couldn't be. */
  flush(): Promise<boolean>;
  keepMine(): void;
  takeOther(): void;
  again(): void;
}

/** A document's words as they're written: saved by themselves, never over what another window saved. `edition`: the newest the room has told of. */
export function usePage(io: PageIo, edition: number): PageDesk {
  const [page, setPage] = useState<Page>();
  const [round, setRound] = useState(0);
  const [state, setState] = useState<PageDesk["state"]>("loading");
  const [error, setError] = useState<ApiError>();
  const [other, setOther] = useState<Page>();
  /** The edition these words are written over, and what's been written since. */
  const now = useRef<{ edition: number; mine: { doc?: Doc; secret?: Doc }; /** All that's here now, saved or not. */ here?: { doc: Doc; secret: Doc }; first?: number | undefined; going?: Promise<boolean> | undefined; stuck: boolean }>({ edition: -1, mine: {}, stuck: false });
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const p = await io.load(signal);
        if (signal?.aborted) return;
        // Something was written meanwhile: it isn't thrown away.
        if (Object.keys(now.current.mine).length && p.edition !== now.current.edition && now.current.edition >= 0) return void ((now.current.stuck = true), setOther(p), setState("waiting"));
        now.current.edition = p.edition;
        now.current.here = { doc: p.doc, secret: p.secret };
        setPage(p);
        setRound((n) => n + 1);
        setError(undefined);
        setState("saved");
      } catch (e) {
        if (signal?.aborted) return;
        setError(asError(e));
        setState("failed");
      }
    },
    [io],
  );
  useEffect(() => {
    const stop = new AbortController();
    void load(stop.signal);
    return () => stop.abort();
  }, [load]);

  const send = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    const n = now.current;
    if (n.going) await n.going;
    if (!Object.keys(n.mine).length) return true;
    if (n.stuck) return false;
    const mine = n.mine;
    n.mine = {};
    n.first = undefined;
    setState("saving");
    const go = (async () => {
      try {
        n.edition = (await io.save({ edition: n.edition, ...mine })).edition;
        setError(undefined);
        setState(Object.keys(n.mine).length ? "waiting" : "saved");
        return true;
      } catch (e) {
        // What was written since is newer than what didn't go.
        n.mine = { ...mine, ...n.mine };
        const why = asError(e);
        if (why.code === "changed") {
          const theirs = await io.load().catch(() => undefined);
          if (theirs) {
            n.stuck = true;
            setOther(theirs);
            setState("waiting");
          } else {
            setState("failed");
            timer.current = setTimeout(() => void send(), AGAIN_MS);
          }
        } else {
          setError(why);
          setState("failed");
          if (["offline", "error", "companion-down"].includes(why.code)) timer.current = setTimeout(() => void send(), AGAIN_MS);
        }
        return false;
      }
    })();
    n.going = go;
    const ok = await go;
    n.going = undefined;
    return ok;
  }, [io]);

  const write = useCallback(
    (part: "doc" | "secret", d: Doc) => {
      const n = now.current;
      n.mine = { ...n.mine, [part]: d };
      if (n.here) n.here = { ...n.here, [part]: d };
      setState("waiting");
      if (n.stuck) return;
      n.first ??= Date.now();
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void send(), Math.min(REST_MS, Math.max(0, n.first + MOST_MS - Date.now())));
    },
    [send],
  );

  // Another window saved it, and nothing's being written here: as it is there.
  useEffect(() => {
    const n = now.current;
    if (n.edition < 0 || edition <= n.edition || n.going || n.stuck) return;
    if (!Object.keys(n.mine).length) void load();
  }, [edition, load]);

  // Left in the middle of a word: saved all the same. A page that's closing asks first.
  useEffect(() => {
    const leaving = (e: BeforeUnloadEvent) => {
      if (!Object.keys(now.current.mine).length && !now.current.going) return;
      void send();
      e.preventDefault();
    };
    window.addEventListener("beforeunload", leaving);
    return () => {
      window.removeEventListener("beforeunload", leaving);
      void send();
    };
  }, [send]);

  const over = (p: Page | undefined) => {
    now.current.stuck = false;
    if (p) now.current.edition = p.edition;
    setOther(undefined);
  };
  return {
    ...(page ? { page } : {}),
    round,
    state,
    ...(error ? { error } : {}),
    ...(other ? { other } : {}),
    write,
    flush: send,
    keepMine: () => {
      // Both parts: what's read here is what's kept.
      if (now.current.here) now.current.mine = { ...now.current.here };
      over(other);
      void send();
    },
    takeOther: () => {
      now.current.mine = {};
      over(other);
      if (other) {
        now.current.here = { doc: other.doc, secret: other.secret };
        setPage(other);
      }
      setRound((n) => n + 1);
      setState("saved");
    },
    again: () => (page ? void send() : void load()),
  };
}

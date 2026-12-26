import { useCallback, useEffect, useState } from "react";
import { ApiError } from "./api";

export type Loaded<T> = { is: "loading" } | { is: "ready"; value: T } | { is: "failed"; error: ApiError };
export const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError(e instanceof Error ? e.message : String(e), "error"));

/** Something read from the server; read again when `key` changes, or on `again` (what's shown stays meanwhile). */
export function useLoaded<T>(read: (s: AbortSignal) => Promise<T>, key: string): [Loaded<T>, () => void] {
  const [state, setState] = useState<Loaded<T>>({ is: "loading" });
  const [turn, setTurn] = useState(0);
  useEffect(() => setState({ is: "loading" }), [key]);
  useEffect(() => {
    const stop = new AbortController();
    read(stop.signal).then(
      (value) => !stop.signal.aborted && setState({ is: "ready", value }),
      (e) => !stop.signal.aborted && setState({ is: "failed", error: asError(e) }),
    );
    return () => stop.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, turn]);
  return [state, useCallback(() => setTurn((t) => t + 1), [])];
}

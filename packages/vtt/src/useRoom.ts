import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, liveUrl } from "./api";
import { CLOSED, FromRoom, type ToRoom } from "./shared/live";
import { asError } from "./useLoaded";

const PING_MS = 25_000;
const ANSWER_MS = 10_000;
/** The room asks the companion again whether we may be here; it needs a word from us to do it. */
const HERE_MS = 4 * 60_000;

export interface RoomLink {
  /** Whether what's on the screen is what's at the table now. */
  live: boolean;
  /** Why it stopped trying. */
  error?: ApiError;
  say(m: ToRoom): boolean;
}

/** The table's live line: opened again by itself whenever it drops, and each time the room tells everything anew. */
export function useRoom(campaign: string, heard: (m: FromRoom) => void, opened?: (say: (m: ToRoom) => boolean) => void): RoomLink {
  const [live, setLive] = useState(false);
  const [error, setError] = useState<ApiError>();
  const socket = useRef<WebSocket>();
  const latest = useRef({ heard, opened });
  latest.current = { heard, opened };
  const say = useCallback((m: ToRoom) => {
    const s = socket.current;
    if (s?.readyState !== WebSocket.OPEN) return false;
    s.send(JSON.stringify(m));
    return true;
  }, []);
  useEffect(() => {
    let gone = false;
    let tries = 0;
    let again: ReturnType<typeof setTimeout> | undefined;
    let answer: ReturnType<typeof setTimeout> | undefined;
    const stop = (e: ApiError) => {
      gone = true;
      setError(e);
    };
    const ping = () => {
      const s = socket.current;
      if (s?.readyState !== WebSocket.OPEN) return;
      s.send("ping");
      clearTimeout(answer);
      // A line that died without a word (a laptop that slept, another Wi-Fi).
      answer = setTimeout(() => socket.current === s && lost(s), ANSWER_MS);
    };
    const lost = (s: WebSocket) => {
      if (socket.current !== s) return;
      socket.current = undefined;
      clearTimeout(answer);
      s.close();
      setLive(false);
      if (!gone) again = setTimeout(open, Math.min(15_000, 500 * 2 ** tries++) * (0.7 + Math.random() * 0.6));
    };
    const open = () => {
      if (gone || socket.current) return;
      clearTimeout(again);
      const s = (socket.current = new WebSocket(liveUrl(campaign)));
      let was = false;
      s.onopen = () => {
        if (gone) return s.close();
        was = true;
        setLive(true);
        latest.current.opened?.(say);
      };
      s.onmessage = (e) => {
        if (socket.current !== s) return;
        clearTimeout(answer);
        if (e.data === "pong") return;
        tries = 0;
        const m = FromRoom.safeParse(JSON.parse(String(e.data)));
        if (m.success) latest.current.heard(m.data);
        else stop(new ApiError("Reload this page for the latest version.", "reload"));
      };
      s.onclose = async (e) => {
        if (socket.current !== s) return;
        if (e.code === CLOSED.noAccess) stop(new ApiError("You aren't at this table any more.", "not-found"));
        if (e.code === CLOSED.reload) stop(new ApiError("Reload this page for the latest version.", "reload"));
        // A browser doesn't say why a socket was refused: asked in the ordinary way.
        if (!was && !gone) {
          const why = await api.whyNot(campaign).then(() => undefined, asError);
          if (why && ["signed-out", "not-found", "no-access", "reload"].includes(why.code)) stop(why);
        }
        lost(s);
      };
    };
    const back = () => {
      if (document.visibilityState !== "visible" || gone) return;
      tries = 0;
      if (socket.current) ping();
      else open();
    };
    setError(undefined);
    open();
    const p = setInterval(ping, PING_MS);
    const h = setInterval(() => say({ type: "here" }), HERE_MS);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    return () => {
      gone = true;
      clearInterval(p);
      clearInterval(h);
      clearTimeout(again);
      clearTimeout(answer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", back);
      const s = socket.current;
      socket.current = undefined;
      if (s?.readyState === WebSocket.OPEN) s.close();
    };
  }, [campaign, say]);
  return { live, ...(error ? { error } : {}), say };
}

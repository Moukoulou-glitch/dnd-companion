import { awake } from "./frame";
import { useCallback, useEffect, useRef, useState } from "react";
import { AdminApi, MessagesApi, type DmSending, type Message, type Thread } from "./cloud";

const playerApi = new MessagesApi();
const adminApi = new AdminApi();

export interface Inbox {
  /** A player's thread with the DM (empty for the DM). */
  messages: Message[];
  /** The DM's threads, one per player (empty for a player). */
  threads: Thread[];
  /** Unread: the DM's messages for a player; the players' answers for the DM. */
  unread: number;
  /** The newest unread one, for the banner. */
  newest?: Message;
  /** A player: the DM's Sendings to their characters not answered yet. The DM: answers not shown yet. */
  sendings: DmSending[];
  refresh: () => Promise<void>;
}

/**
 * Messages between the DM and the players, fetched every 20 seconds while the app is open on the
 * account (and when it comes back to the front). Nothing on a device-only app.
 */
export function useInbox(on: boolean, dm: boolean): Inbox {
  const [messages, setMessages] = useState<Message[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [sendings, setSendings] = useState<DmSending[]>([]);
  const busy = useRef(false);
  const refresh = useCallback(async () => {
    if (!on || busy.current) return;
    busy.current = true;
    try {
      if (dm) {
        const [r, a] = await Promise.all([adminApi.threads(), adminApi.sendingAnswers()]);
        if (!("error" in r)) setThreads(r.threads);
        if (!("error" in a)) setSendings(a.answers);
      } else {
        const [r, sd] = await Promise.all([playerApi.list(), playerApi.sendings()]);
        if (!("error" in r)) setMessages(r.messages);
        if (!("error" in sd)) setSendings(sd.sendings);
      }
    } finally {
      busy.current = false;
    }
  }, [on, dm]);
  useEffect(() => {
    if (!on) return;
    void refresh();
    const every = setInterval(() => awake() && void refresh(), 20_000);
    const visible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [on, refresh]);
  const unreadMine = messages.filter((m) => m.fromDm && !m.readAt);
  const unread = dm ? threads.reduce((t, x) => t + x.unread, 0) : unreadMine.length;
  const newest = dm ? threads.filter((t) => t.unread && t.latest && !t.latest.fromDm).map((t) => t.latest!)[0] : unreadMine.at(-1);
  return { messages, threads, unread, ...(newest ? { newest } : {}), sendings, refresh };
}

export { adminApi as messagesAdminApi, playerApi as messagesPlayerApi };

/** "28/11, 17:04" in the device's own time. */
export function when(at: number): string {
  const d = new Date(at);
  return `${d.toLocaleDateString(undefined, { day: "numeric", month: "numeric" })}, ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
}

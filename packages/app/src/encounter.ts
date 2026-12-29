import { awake, onNews } from "./frame";
import { useCallback, useEffect, useRef, useState } from "react";
import { MessagesApi, type Encounter } from "./cloud";

const api = new MessagesApi();

export interface Encounters {
  /** The DM's combats this account's characters are in. */
  encounters: Encounter[];
  /** This account's characters whose campaign is in session: their Start combat gives way to the DM's. */
  session: string[];
  /** At least one poll has answered: an encounter missing then means it ended. */
  loaded: boolean;
  refresh: () => Promise<void>;
}

/** C1: the DM's combats, polled every 4 seconds on the account (and when the app comes back to the front). */
export function useEncounters(on: boolean): Encounters {
  const [state, setState] = useState<{ encounters: Encounter[]; session: string[]; loaded: boolean }>({ encounters: [], session: [], loaded: false });
  const busy = useRef(false);
  const refresh = useCallback(async () => {
    if (!on || busy.current) return;
    busy.current = true;
    try {
      const r = await api.combats();
      if (!("error" in r)) setState({ encounters: r.encounters, session: r.session, loaded: true });
    } finally {
      busy.current = false;
    }
  }, [on]);
  useEffect(() => {
    if (!on) return;
    void refresh();
    const every = setInterval(() => awake() && void refresh(), 4000);
    const visible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", visible);
    const off = onNews("saved", () => void refresh());
    return () => {
      off();
      clearInterval(every);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [on, refresh]);
  return { ...state, refresh };
}

export const encounterApi = api;

/** Which DM's combat a character joined (this device): kept so its end can end theirs. */
export const joinedKey = (characterId: string) => `dnd-combat-joined:${characterId}`;

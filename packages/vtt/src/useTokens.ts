import { driftFor } from "./shared/casts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { besideRef, dmName, isOf, isThing, type BridgeCharacter, type Fight, type Fighter } from "@dnd/vtt-contract";
import { api, type ApiError } from "./api";
import type { NewToken, Token, TokenChange } from "./shared/table";
import { unseen, type Numbers } from "./shared/numbers";
import type { Shown } from "./TokenLayer";
import { asError } from "./useLoaded";

/** "Goblin" → "Goblin 2"; "Goblin 2" → "Goblin 3", past any there already. */
export function nextName(name: string, taken: string[]): string {
  const base = name.replace(/\s+\d+$/, "");
  const used = new Set(taken);
  for (let n = 2; ; n++) if (!used.has(`${base} ${n}`)) return `${base} ${n}`;
}

/**
 * A scene's tokens. A change shows at once and is sent: one at a time for each token, the newest of what gathered
 * meanwhile (a colour dragged through its shades isn't forty requests). One that's refused goes back as it was.
 */
export function useTokens(campaign: string, scene: string, characters: BridgeCharacter[], numbers: ReadonlyMap<string, Numbers | "unread">, fight: Fight | null, failed: (e: ApiError) => void) {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [ready, setReady] = useState(false);
  const waiting = useRef(new Map<string, TokenChange>());
  const sending = useRef(new Set<string>());
  const say = useRef(failed);
  say.current = failed;

  /** What the room said of tokens whose own change was still on its way: theirs once it's through. */
  const held = useRef(new Map<string, Token>());
  /** The scene as the room tells it (a player moved theirs; another of the DM's windows did). */
  const heard = useCallback((all: Token[]) => {
    setReady(true);
    setTokens((was) =>
      all.map((t) => {
        if (!waiting.current.has(t.id) && !sending.current.has(t.id)) return t;
        held.current.set(t.id, t);
        return was.find((w) => w.id === t.id) ?? t;
      }),
    );
  }, []);

  const read = useCallback(
    async (signal?: AbortSignal) => {
      const r = await api.tokens(campaign, scene, signal);
      setTokens(r.tokens);
      setReady(true);
    },
    [campaign, scene],
  );
  useEffect(() => {
    const stop = new AbortController();
    read(stop.signal).catch((e) => !stop.signal.aborted && say.current(asError(e)));
    return () => stop.abort();
  }, [read]);

  const send = useCallback(
    async (id: string) => {
      if (sending.current.has(id)) return;
      sending.current.add(id);
      try {
        for (let c = waiting.current.get(id); c; c = waiting.current.get(id)) {
          held.current.delete(id);
          waiting.current.delete(id);
          await api.changeToken(campaign, id, c);
        }
      } catch (e) {
        waiting.current.delete(id);
        say.current(asError(e));
        await read().catch(() => undefined);
      } finally {
        sending.current.delete(id);
        const last = held.current.get(id);
        held.current.delete(id);
        if (last && !waiting.current.has(id)) setTokens((all) => all.map((t) => (t.id === id ? last : t)));
      }
    },
    [campaign, read],
  );
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const change = useCallback(
    (id: string, c: TokenChange) => {
      const { pushed: _, ...shows } = c;
      setTokens((all) => all.map((t) => (t.id === id ? { ...t, ...shows, face: c.face === undefined ? t.face : (c.face ?? undefined) } : t)));
      waiting.current.set(id, { ...waiting.current.get(id), ...c });
      clearTimeout(timers.current.get(id));
      timers.current.set(id, setTimeout(() => void send(id), 150));
    },
    [send],
  );
  // The scene closed: what's still waiting goes now.
  useEffect(
    () => () => {
      for (const t of timers.current.values()) clearTimeout(t);
      for (const id of waiting.current.keys()) void send(id);
    },
    [send],
  );
  const add = useCallback(
    async (t: NewToken) => {
      try {
        const made = await api.addToken(campaign, scene, t);
        setTokens((all) => (all.some((x) => x.id === made.id) ? all : [...all, made]));
        return made;
      } catch (e) {
        say.current(asError(e));
        throw e;
      }
    },
    [campaign, scene],
  );
  const remove = useCallback(
    async (id: string) => {
      clearTimeout(timers.current.get(id));
      waiting.current.delete(id);
      await api.deleteToken(campaign, id);
      setTokens((all) => all.filter((t) => t.id !== id));
    },
    [campaign],
  );
  const numbersOf = (character: string | null) => {
    const n = character ? numbers.get(character) : undefined;
    return n === "unread" ? { unread: true } : n ? { numbers: n } : {};
  };
  const inFight = (t: Token): Pick<Shown, "fighter"> & { turn?: boolean; down?: boolean } => {
    const f: Fighter | undefined = fight?.order.find((x) => isOf(x, t));
    return f ? { ...(f.kind === "monster" ? { fighter: f, ...(f.hp === 0 ? { down: true } : {}) } : {}), ...(f.key === fight!.turn ? { turn: true } : {}) } : {};
  };
  const besideOf = (character: string | null) => {
    const n = character && besideRef(character) ? numbers.get(character) : undefined;
    return n && n !== "unread" ? n : undefined;
  };
  const shown: Shown[] = useMemo(() => tokens.map((t) => {
    const its = inFight(t);
    const seenAs: Shown["faint"] = t.ethereal ? "ethereal" : t.invisible || unseen(its.fighter) || (t.character && (numbers.get(t.character) as Numbers | undefined)?.invisible) ? "invisible" : undefined;
    return { ...(seenAs ? { faint: seenAs } : {}), ...t, name: dmName(its.fighter ?? {}, t.label || (t.character ? (characters.find((c) => c.id === t.character)?.name ?? besideOf(t.character)?.of?.name ?? (besideRef(t.character) ? "Gone" : "Missing character")) : (its.fighter?.name ?? "Creature"))), ...(isThing(t.character) ? { floats: driftFor(t.character)!.feet } : numbersOf(t.character)), ...(besideOf(t.character)?.hp === 0 ? { down: true } : {}), ...its };
  }), [tokens, characters, numbers, fight]);
  return { tokens: shown, ready, change, add, remove, heard };
}

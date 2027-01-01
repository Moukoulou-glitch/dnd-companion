import { useCallback, useEffect, useRef, useState } from "react";
import { besideRef, type Boon } from "@dnd/vtt-contract";
import { api } from "./api";
import { inAura, type Standing } from "./shared/auras";
import { roll } from "./shared/hazards";
import type { Diagonals } from "./shared/measure";
import type { Grid } from "./shared/table";
import type { Shown } from "./TokenLayer";
import type { Changes, Target } from "./useChanges";
import { asError } from "./useLoaded";

const SANCTUARY = "Twilight Sanctuary";
const LOOK_MS = 2000;
const KEPT_MS = 10 * 60_000;
const SAID_MS = 15_000;
/** One who ended its turn in somebody's Twilight Sanctuary: that one's player says what it gets, or the DM does. */
export interface Grant {
  id: string;
  /** Whose sphere. */
  by: string;
  of: string;
  token: string;
  who: string;
  dice: string;
  /** What charms or frightens it. */
  ends: { id?: string; name: string }[];
  /** Whoever answers first: the bearer's player, or the one's who stood in it. */
  asks?: string[] | undefined;
  said?: string | undefined;
  done?: boolean;
  since: number;
}
/** Who of these, their turn just over, stands in whose sphere. Its own bearer is asked by their own sheet. */
export function inSanctuary(ended: readonly Pick<Shown, "id" | "name" | "character" | "numbers">[], tokens: readonly Shown[], carried: readonly Standing[], grid: Grid, how: Diagonals): Omit<Grant, "id" | "since">[] {
  return carried.flatMap((s) => {
    const aura = s.auras?.find((a) => a.name === SANCTUARY);
    const bearer = aura && tokens.find((t) => t.id === s.id);
    const dice = bearer?.numbers?.dusk;
    if (!aura || !bearer?.character || !dice) return [];
    const there = new Set(inAura(aura, s, carried, grid, how));
    return ended.flatMap((t) => (t.id !== s.id && t.character && there.has(t.id) ? [{ by: bearer.character!, of: bearer.name, token: t.id, who: t.name, dice, ends: t.numbers?.spooked ?? [] }] : []));
  });
}
export function useSanctuary(o: { campaign: string; tokens: Shown[]; carried: readonly Standing[]; grid: Grid; how: Diagonals; changes: Changes }) {
  const [grants, setGrants] = useState<Grant[]>([]);
  const at = useRef(o);
  at.current = o;
  const now = useRef(grants);
  now.current = grants;
  const update = (id: string, c: Partial<Grant>) => setGrants((all) => all.map((g) => (g.id === id ? { ...g, ...c } : g)));
  const give = useCallback(async (g: Grant, boon: Boon) => {
    for (const id of g.asks ?? []) void api.hazard(at.current.campaign, { do: "stop", id }).catch(() => undefined);
    const t = at.current.tokens.find((x) => x.id === g.token);
    const end = boon.end === undefined ? undefined : g.ends.find((e) => e.name === boon.end);
    const temp = boon.temp ?? 0;
    const said = end ? `${end.name} ends` : !temp ? "nothing" : (t?.numbers?.temp ?? 0) >= temp ? `${temp} temporary hit points: it has as many already` : `${temp} temporary hit points`;
    update(g.id, { done: true, said, since: Date.now() });
    if (!t?.character || (!end && (!temp || (t.numbers?.temp ?? 0) >= temp))) return;
    const target: Target = { name: t.name, character: t.character, change: end ? (end.id ? { do: "endEffect", id: end.id, name: end.name } : { do: "condition", name: end.name.toLowerCase(), on: false }) : { do: "temp", amount: temp } };
    await at.current.changes.act("sanctuary", [target]);
  }, []);
  const ask = useCallback(async (g: Grant) => {
    try {
      const r = await api.hazard(at.current.campaign, { do: "grant", area: crypto.randomUUID(), name: SANCTUARY, character: g.by, who: g.who.slice(0, 60), dice: g.dice, ends: g.ends.map((e) => e.name).slice(0, 10) });
      // The one who stood in it may roll as well: with a sheet of its own, and a player of its own.
      const t = at.current.tokens.find((x) => x.id === g.token);
      const too = t?.character && !besideRef(t.character) ? await api.hazard(at.current.campaign, { do: "grant", area: crypto.randomUUID(), name: SANCTUARY, character: t.character, who: g.who.slice(0, 60), dice: g.dice, ends: g.ends.map((e) => e.name).slice(0, 10), by: g.of.slice(0, 60), bearer: g.by }).catch(() => undefined) : undefined;
      const asks = [...r.asks, ...(too?.asks ?? [])].map((a) => a.id);
      const names = [...(r.asks.length ? [g.of] : []), ...(too?.asks.length ? [g.who] : [])];
      update(g.id, asks.length ? { asks, said: `${names.join(" and ")} ${names.length > 1 ? "are" : "is"} asked: the first answer counts. Or say it here:` } : { said: `${g.of} isn't asked: ${r.why ?? "the Companion didn't say why"}` });
    } catch (e) {
      update(g.id, { said: `${g.of} isn't asked: ${asError(e).message}` });
    }
  }, []);
  const ended = (tokens: Shown[]) => {
    const list = inSanctuary(tokens, at.current.tokens, at.current.carried, at.current.grid, at.current.how).map((g): Grant => ({ ...g, id: crypto.randomUUID(), since: Date.now() }));
    if (!list.length) return;
    setGrants((all) => [...all, ...list].slice(-20));
    // One beside a character has no sheet of its own to be asked on.
    for (const g of list) if (!besideRef(g.by)) void ask(g);
  };
  const look = useCallback(async () => {
    const waiting = now.current.filter((g) => g.asks?.length && !g.done);
    if (!waiting.length) return;
    const r = await api.hazard(at.current.campaign, { do: "look", ids: waiting.flatMap((g) => g.asks!).slice(0, 40) }).catch(() => undefined);
    for (const a of r?.asks ?? []) {
      const g = now.current.find((x) => x.asks?.includes(a.id) && !x.done);
      if (g && a.boon) void give(g, a.boon);
    }
  }, [give]);
  const waiting = grants.some((g) => g.asks?.length && !g.done);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void look(), LOOK_MS);
    return () => clearInterval(t);
  }, [waiting, look]);
  useEffect(() => {
    if (!grants.length) return;
    const t = setInterval(() => setGrants((all) => ((left) => (left.length === all.length ? all : left))(all.filter((g) => Date.now() - g.since < (g.done ? SAID_MS : KEPT_MS)))), 1000);
    return () => clearInterval(t);
  }, [grants.length > 0]);
  /** The DM says it instead: nobody's asked any more. An answer that came first counts. */
  const settle = async (id: string, boon: "roll" | Boon) => {
    const g = now.current.find((x) => x.id === id);
    if (!g || g.done) return;
    for (const a of g.asks ?? []) {
      const r = await api.hazard(at.current.campaign, { do: "stop", id: a }).catch(() => undefined);
      if (now.current.find((x) => x.id === id)?.done) return;
      if (r?.asks[0]?.boon) return void give(g, r.asks[0].boon);
    }
    await give(g, boon === "roll" ? { temp: roll(g.dice).total } : boon);
  };
  const drop = (id: string) => setGrants((all) => all.filter((g) => g.id !== id));
  return { grants, ended, heard: () => void look(), settle: (id: string, boon: "roll" | Boon) => void settle(id, boon), drop };
}
export type Sanctuary = ReturnType<typeof useSanctuary>;

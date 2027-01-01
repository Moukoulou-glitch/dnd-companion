import { useCallback, useEffect, useRef, useState } from "react";
import type { Fight } from "@dnd/vtt-contract";
import { touched, type Area, type Bearer, type Cell } from "./shared/areas";
import { bare } from "./shared/casts";
import { ROUND_MS, alight, burnOn, burnsFor, isFire, isGas, isWind, momentOf, overlapped, under } from "./shared/fire";
import type { Numbers } from "./shared/numbers";
import type { Shown } from "./TokenLayer";
import type { Changes, Target } from "./useChanges";
import type { Things } from "./useThings";

const SAID_MS = 30_000;
/** What one blow sets on fire comes in several words: taken together. */
const GATHER_MS = 250;
export interface Blaze {
  id: string;
  /** `lit`: it burns. `asks`: whether it should. `wind`: gas that a wind would carry off. `gone`: burnt away. */
  is: "lit" | "asks" | "wind" | "gone";
  area: string;
  name: string;
  by: string;
  cells: Cell[];
  /** As it was, to go back to. */
  before?: Area | undefined;
  /** Who it holds no more. */
  freed?: string[] | undefined;
  since: number;
}
export interface Fire {
  notes: Blaze[];
  /** Fire touched these. */
  heard(m: { to: string; what: string }): void;
  /** By hand. */
  light(area: string, cells: Cell[], by: string): void;
  /** A spell aimed there went off. */
  went(area: Area): void;
  yes(id: string): void;
  undo(id: string): void;
  spread(area: string, on: boolean): void;
  drop(id: string): void;
}

/** What catches fire on the map, burns for a round and is gone; and what a wind carries off. The DM's page does it, one tab of it. */
export function useFire(o: { campaign: string; scene: string; ready: boolean; tokens: Shown[]; things: Things<Area>; fight: Fight | null; cell: number; changes: Changes; numbers: ReadonlyMap<string, Numbers | "unread"> }): Fire {
  const [notes, setNotes] = useState<Blaze[]>([]);
  const now = useRef(o);
  now.current = o;
  const first = useRef(!("locks" in navigator));
  useEffect(() => {
    if (!("locks" in navigator)) return;
    const over = new AbortController();
    let done: () => void = () => undefined;
    navigator.locks.request(`tabletop-fire ${o.campaign} ${o.scene}`, { signal: over.signal }, () => ((first.current = true), new Promise<void>((r) => (done = r)))).catch(() => undefined);
    return () => ((first.current = false), over.abort(), done());
  }, [o.campaign, o.scene]);
  /** As this page has just left them: several changes may come before it's drawn again. */
  const fresh = useRef(o.things.all);
  useEffect(() => void (fresh.current = o.things.all), [o.things.all]);
  const keep = (put: Area[], remove: string[] = []) => {
    fresh.current = [...fresh.current.filter((a) => !remove.includes(a.id) && !put.some((p) => p.id === a.id)), ...put];
    now.current.things.change({ remove, put }, true);
  };
  const bearer = (a: Area): Bearer | undefined => (a.on ? now.current.tokens.find((t) => t.id === a.on) : undefined);
  const say = (b: Omit<Blaze, "id" | "since">) => setNotes((all) => [...all.filter((x) => !(x.area === b.area && (b.is === "gone" ? x.is === "lit" || x.is === "gone" : x.is === b.is && x.by === b.by))), { ...b, id: crypto.randomUUID(), since: Date.now() }].slice(-5));
  const light = useCallback((id: string, cells: Cell[], by: string) => {
    const a = fresh.current.find((x) => x.id === id);
    if (!a) return;
    const next = alight(a, cells, momentOf(now.current.fight, Date.now()), now.current.cell, bearer(a));
    if (next === a) return;
    keep([next]);
    say({ is: "lit", area: id, name: bare(a.label ?? "") || "It", by, cells: next.fire!.slice(a.fire?.length ?? 0), before: a });
  }, []);

  // ---- Fire that touches someone in it ----

  const waiting = useRef<{ what: string; to: Set<string> }[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const heard = useCallback((m: { to: string; what: string }) => {
    if (!first.current) return;
    const had = waiting.current.find((w) => w.what === m.what);
    if (had) had.to.add(m.to);
    else waiting.current.push({ what: m.what, to: new Set([m.to]) });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const { tokens, cell } = now.current;
      for (const { what, to } of waiting.current.splice(0)) {
        const hit = tokens.filter((t) => to.has(t.character ?? t.fighter?.key ?? ""));
        for (const a of fresh.current) {
          if (!burnsFor(a)) continue;
          // Over them or under them, it doesn't catch.
          const inIt = new Set(touched(a, tokens, cell).flatMap((t) => (t.how === "past" ? [] : [t.id])));
          const cells = hit.filter((t) => inIt.has(t.id)).flatMap((t) => under(a, t, cell, bearer(a)));
          if (cells.length) light(a.id, cells, what);
        }
      }
    }, GATHER_MS);
  }, [light]);

  // ---- Fire, or a wind, set down over it ----

  const asked = useRef(new Set<string>());
  const where = o.things.all.map((a) => `${a.id} ${a.x} ${a.y} ${a.size} ${a.direction ?? 0} ${a.label ?? ""} ${a.gone?.length ?? 0} ${((t) => (t ? `${t.x} ${t.y}` : ""))(a.on ? o.tokens.find((t) => t.id === a.on) : undefined)}`).join("|");
  useEffect(() => {
    if (!o.ready || !first.current) return;
    for (const f of fresh.current) {
      const fire = isFire(f);
      const wind = isWind(f);
      // Aimed: it burns when it goes off, and not before.
      if ((!fire && !wind) || f.aim) continue;
      for (const a of fresh.current) {
        if (a.id === f.id || !(fire ? burnsFor(a) : isGas(a))) continue;
        const cells = overlapped(a, f, o.cell, bearer(a), bearer(f)).filter((c) => !a.fire?.some((x) => x[0] === c[0] && x[1] === c[1]));
        const k = `${f.id} ${a.id}`;
        if (!cells.length) {
          if (!fire?.lasting) asked.current.delete(k);
          continue;
        }
        if (fire?.lasting) light(a.id, cells, bare(f.label ?? "") || "Fire");
        else if (!asked.current.has(k)) {
          // Only measured with, perhaps: the DM says.
          asked.current.add(k);
          say({ is: fire ? "asks" : "wind", area: a.id, name: bare(a.label ?? ""), by: bare(f.label ?? ""), cells });
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [where, o.ready]);

  // ---- A round on ----

  const lit = o.things.all.some((a) => a.fire?.length);
  const on = useCallback(() => {
    if (!first.current) return;
    const { fight, cell, tokens, numbers, changes } = now.current;
    for (const a of fresh.current) {
      if (!a.fire?.length) continue;
      const who = bearer(a);
      const was = touched(a, tokens, cell).filter((t) => t.how === "in").map((t) => t.id);
      const { area: next, burnt } = burnOn(a, fight, Date.now(), cell, who);
      if (!burnt.length) continue;
      if (next) keep([next]);
      else keep([], [a.id]);
      // Nothing of it holds them any more, nor another like it.
      const name = bare(a.label ?? "");
      const same = fresh.current.filter((x) => x.id === a.id || bare(x.label ?? "") === name);
      const still = new Set(same.flatMap((x) => touched(x, tokens, cell).flatMap((t) => (t.how === "in" ? [t.id] : []))));
      const held = a.rule?.condition ?? "restrained";
      const targets = tokens.filter((t) => was.includes(t.id) && !still.has(t.id)).flatMap((t): Target[] => {
        if (t.fighter) {
          const conditions = t.fighter.conditions ?? [];
          // Only if this is what holds it: with something else on it that may, it stays. (Undo is beside it.)
          const its = t.fighter.held?.some((h) => bare(h.name).toLowerCase() === name.toLowerCase()) || t.fighter.effects?.some((e) => e.toLowerCase() === name.toLowerCase()) || (!t.fighter.held?.length && !t.fighter.effects?.length);
          return its && conditions.some((c) => c.toLowerCase() === held) ? [{ name: t.name, monster: t.fighter, change: { do: "conditions", key: t.fighter.key, conditions: conditions.filter((c) => c.toLowerCase() !== held), freed: name.slice(0, 60) } }] : [];
        }
        const n = t.character ? numbers.get(t.character) : undefined;
        if (!t.character || !n || n === "unread") return [];
        return [
          ...(n.netted ?? []).filter((x) => x.name.toLowerCase() === name.toLowerCase()).map((x): Target => ({ name: t.name, character: t.character!, change: { do: "endEffect", id: x.id, name: x.name } })),
          ...(n.given ?? []).filter((g) => bare(g.from).toLowerCase() === name.toLowerCase()).map((g): Target => ({ name: t.name, character: t.character!, change: { do: "condition", name: g.name, from: g.from, on: false } })),
        ];
      });
      if (targets.length) void changes.act("fire", targets);
      say({ is: "gone", area: a.id, name, by: "", cells: burnt, ...(targets.length ? { freed: [...new Set(targets.map((t) => t.name))] } : {}) });
    }
  }, []);
  const turn = `${o.fight?.id} ${o.fight?.round} ${o.fight?.turn}`;
  // Its fire hurts whoever's turn starts in it: that's looked at first.
  useEffect(() => {
    if (!lit || !o.ready) return;
    const t = setTimeout(on, 400);
    const by = setInterval(on, ROUND_MS / 6);
    return () => (clearTimeout(t), clearInterval(by));
  }, [turn, lit, o.ready, on]);

  useEffect(() => {
    if (!notes.length) return;
    const t = setInterval(() => setNotes((all) => ((left) => (left.length === all.length ? all : left))(all.filter((n) => n.is === "asks" || n.is === "wind" ? fresh.current.some((a) => a.id === n.area) : Date.now() - n.since < SAID_MS))), 1000);
    return () => clearInterval(t);
  }, [notes.length > 0]);
  const of = (id: string) => notes.find((n) => n.id === id);
  const drop = (id: string) => setNotes((all) => all.filter((n) => n.id !== id));
  return {
    notes,
    heard,
    light,
    went: (f) => {
      if (!first.current || !isFire(f)) return;
      for (const a of fresh.current) if (a.id !== f.id && burnsFor(a)) light(a.id, overlapped(a, f, now.current.cell, bearer(a), bearer(f)), bare(f.label ?? "") || "Fire");
    },
    yes: (id) => {
      const n = of(id);
      drop(id);
      if (n?.is === "asks") light(n.area, n.cells, n.by);
      if (n?.is === "wind") keep([], [n.area]);
    },
    undo: (id) => {
      const n = of(id);
      drop(id);
      const a = n?.before && fresh.current.find((x) => x.id === n.area);
      if (!a || !n) return;
      // Only these: another square may have caught since.
      const is = (c: Cell) => n.cells.some((x) => x[0] === c[0] && x[1] === c[1]);
      const left = (a.fire ?? []).map((c, i) => [c, a.lit?.[i] ?? { at: Date.now() }] as const).filter(([c]) => !is(c));
      keep([{ ...a, fire: left.map(([c]) => c), lit: left.map(([, l]) => l) }]);
    },
    spread: (id, on) => {
      const a = fresh.current.find((x) => x.id === id);
      if (a) keep([(({ spreads: _, ...rest }) => ({ ...rest, ...(on ? { spreads: true as const } : {}) }))(a)]);
    },
    drop,
  };
}

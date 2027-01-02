import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Landed } from "@dnd/vtt-contract";
import type { Numbers } from "./shared/numbers";
import { STEP, plan, type About, type Offer, type Planned, type Shove } from "./shared/pushes";
import type { Shown } from "./TokenLayer";

/** One that isn't dealt with is forgotten after so long. */
const KEPT_MS = 10 * 60_000;
const BACK_MS = 15_000;
export interface Pushes {
  planned: Planned[];
  /** Those just moved, and where they were: to be put back. */
  moved: { names: string[] } | undefined;
  /** The companion says something landed: offered, when it pushes. */
  heard(l: Landed): void;
  /** The DM's own, on whoever they pick. */
  offer(targets: string[], from: string, shove: Shove): void;
  /** None: all of them. */
  apply(id?: string): void;
  drop(id?: string): void;
  feet(id: string, feet: number): void;
  back(): void;
}
/** What's offered to the DM to be pushed or pulled, for as long as they stand where they stood. */
export function usePushes(tokens: readonly Shown[], about: About, shoves: (l: Landed, creature?: string) => Promise<Shove | undefined>, numbers: ReadonlyMap<string, Numbers | "unread">, move: (id: string, to: { x: number; y: number; height?: number }) => void, /** Pushed over an edge, so many feet down. */ fell?: (id: string, feet: number) => void): Pushes {
  const [offers, setOffers] = useState<(Offer & { since: number })[]>([]);
  const [last, setLast] = useState<{ was: { id: string; name: string; x: number; y: number; height: number }[] }>();
  const latest = useRef({ tokens, about, numbers });
  latest.current = { tokens, about, numbers };
  const planned = useMemo(() => plan(offers, about), [offers, about]);
  // Moved by hand, or gone: settled.
  useEffect(() => {
    if (planned.length < offers.length) setOffers((all) => all.filter((o) => planned.some((p) => p.id === o.id)));
  }, [planned, offers]);
  useEffect(() => {
    if (!offers.length) return;
    const t = setTimeout(() => setOffers((all) => all.filter((o) => Date.now() - o.since < KEPT_MS)), KEPT_MS);
    return () => clearTimeout(t);
  }, [offers]);
  useEffect(() => {
    if (!last) return;
    const t = setTimeout(() => setLast(undefined), BACK_MS);
    return () => clearTimeout(t);
  }, [last]);

  const put = useCallback((id: string, what: string, target: string, from: string, shove: Shove) => {
    const { bodies } = latest.current.about;
    const [who, by] = [bodies.find((b) => b.id === target), bodies.find((b) => b.id === from)];
    if (!who || !by || (shove.max && who.size > shove.max)) return;
    setLast(undefined);
    setOffers((all) => [...all.filter((o) => o.id !== id), { id, what, by: by.name, target, from: by, at: { x: who.x, y: who.y }, shove, feet: shove.feet, since: Date.now() }]);
  }, []);
  const heard = useCallback(
    (l: Landed) => {
      const { tokens, numbers } = latest.current;
      const of = (key: string) => tokens.filter((t) => t.character === key || t.fighter?.key === key);
      const [targets, froms] = [of(l.to), of(l.from)];
      if (!targets.length || !froms.length) return;
      // Several tokens for one: the two nearest each other.
      const [target, from] = targets.flatMap((t) => froms.map((f) => [t, f] as const)).sort(([a, b], [c, d]) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - d.x, c.y - d.y))[0]!;
      if (l.spell === "spell:eldritch-blast") {
        const n = from.character ? numbers.get(from.character) : undefined;
        if (n && n !== "unread" && l.kind === "attack") for (const b of n.blasts ?? []) put(`${l.id} ${b.what}`, b.what, target.id, from.id, b.shove);
        return;
      }
      void shoves(l, from.fighter?.creature ?? undefined).then((s) => s && put(l.id, l.what, target.id, from.id, s));
    },
    [shoves, put],
  );
  const drop = (id?: string) => setOffers((all) => (id ? all.filter((o) => o.id !== id) : []));
  return {
    planned,
    moved: last && { names: last.was.map((w) => w.name) },
    heard,
    offer: (targets, from, shove) => targets.forEach((t) => t !== from && put(`${t} by hand`, "", t, from, shove)),
    apply: (id) => {
      // One creature goes once, whatever else is offered for it.
      const now = planned.filter((p) => !id || p.id === id).filter((p, i, all) => all.findIndex((q) => q.target === p.target) === i);
      const go = now.filter((p) => p.to.feet > 0);
      const was = go.flatMap((p) => tokens.filter((t) => t.id === p.target).map((t) => ({ id: t.id, name: p.name, x: t.x, y: t.y, height: t.height ?? 0 })));
      for (const p of go) {
        move(p.target, { x: p.to.x, y: p.to.y });
        if (p.to.falls) fell?.(p.target, p.to.falls);
      }
      setOffers((all) => all.filter((o) => !now.some((p) => p.target === o.target)));
      setLast(was.length ? { was } : undefined);
    },
    drop,
    feet: (id, feet) => setOffers((all) => all.map((o) => (o.id === id ? { ...o, feet: Math.max(STEP, Math.min(o.shove.feet, feet)) } : o))),
    back: () => {
      for (const w of last?.was ?? []) move(w.id, { x: w.x, y: w.y, height: w.height });
      setLast(undefined);
    },
  };
}

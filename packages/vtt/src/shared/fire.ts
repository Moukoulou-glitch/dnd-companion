/**
 * What burns on a map: an area's squares of 5 feet catch one by one, burn for a round, and are gone (Web). Here: which
 * catch, when each has burnt out, and where its fire goes on to. Nothing here hurts anyone.
 */
import type { Fight } from "@dnd/vtt-contract";
import { cellKey, cellMiddle, cellUnder, cellsOf, lying, type Area, type Bearer, type Cell, type Lit } from "./areas";
import { bare, driftOf, spellSlug, stays } from "./casts";
import { lookOf, staysAs } from "./fx";

/** Out of a combat a round is so long. */
export const ROUND_MS = 6000;
type Spread = Omit<Area, "id" | "color">;
/** What its fire does to who starts a turn in it, for an area that catches fire (none: it doesn't). */
export const burnsFor = (a: Pick<Area, "label" | "rule">): string | undefined => a.rule?.burns ?? (spellSlug(bare(a.label ?? "")) === "web" ? "2d4" : undefined);
/** An area that is fire itself. `lasting`: it stays there; else it's only measured with, or went off and is over. */
export function isFire(a: Pick<Area, "label" | "rule">): { lasting: boolean } | undefined {
  const name = bare(a.label ?? "");
  if (!name || burnsFor(a)) return undefined;
  if (a.rule?.type !== "fire" && staysAs(name)?.as !== "fire" && lookOf({ spell: name }).look !== "fire") return undefined;
  return { lasting: stays(name) || !!driftOf(name) || !!a.rule };
}
/** Gas that a strong wind carries off. */
export const isGas = (a: Pick<Area, "label">) => /^(fog-cloud|stinking-cloud|cloudkill|incendiary-cloud)$/.test(spellSlug(bare(a.label ?? "")));
export const isWind = (a: Pick<Area, "label">) => spellSlug(bare(a.label ?? "")) === "gust-of-wind";

const has = (list: readonly Cell[] | undefined, c: Cell) => !!list?.some((x) => x[0] === c[0] && x[1] === c[1]);
/** Its squares that could still catch. */
export const unburnt = (a: Spread, cell: number, bearer?: Bearer): Cell[] => cellsOf(lying(a, cell, bearer), cell).filter((c) => !has(a.fire, c));
/** Those of its squares that one stands on, each more than a little. */
export function under(a: Spread, t: { x: number; y: number; size: number }, cell: number, bearer?: Bearer): Cell[] {
  const l = lying(a, cell, bearer);
  const n = Math.max(1, Math.round(t.size));
  const out = new Map<string, Cell>();
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const c = cellUnder(l, { x: t.x + (i - (n - 1) / 2) * cell, y: t.y + (j - (n - 1) / 2) * cell }, cell);
      if (c) out.set(cellKey(c), c);
    }
  return [...out.values()];
}
/** Those of its squares that another area lies over, at least half of each. */
export function overlapped(a: Spread, other: Spread, cell: number, bearer?: Bearer, otherBearer?: Bearer): Cell[] {
  const [l, o] = [lying(a, cell, bearer), lying(other, cell, otherBearer)];
  const over = (p: { x: number; y: number }) => !!cellUnder(o, p, cell);
  return cellsOf(l, cell).filter((c) => {
    const m = cellMiddle(l, c, cell);
    let n = 0;
    for (const u of [-0.375, -0.125, 0.125, 0.375]) for (const v of [-0.375, -0.125, 0.125, 0.375]) if (over({ x: m.x + u * cell, y: m.y + v * cell })) n++;
    return n >= 8;
  });
}
/** With these on fire too (the same area: they burnt already, or aren't there). */
export function alight<A extends Spread>(a: A, cells: readonly Cell[], now: Lit, cell: number, bearer?: Bearer): A {
  const free = unburnt(a, cell, bearer);
  const caught = cells.filter((c) => has(free, c));
  if (!caught.length) return a;
  return { ...a, fire: [...(a.fire ?? []), ...caught], lit: [...(a.lit ?? []), ...caught.map(() => now)] };
}
/** A moment: whose turn it is, and the time. */
export const momentOf = (fight: Pick<Fight, "id" | "round" | "turn"> | null, at: number): Lit => ({ at, ...(fight?.turn ? { fight: fight.id, turn: fight.turn, round: fight.round } : {}) });
/** Whether what caught then has burnt for a round: the same turn has come again, or has gone by. */
export function burntOut(l: Lit, fight: Pick<Fight, "id" | "round" | "turn" | "order"> | null, now: number): boolean {
  if (!l.turn || l.round === undefined || !fight?.turn || fight.id !== l.fight) return now - l.at >= ROUND_MS;
  if (fight.round !== l.round + 1) return fight.round > l.round;
  const place = (k: string) => fight.order.findIndex((f) => f.key === k);
  const [is, was] = [place(fight.turn), place(l.turn)];
  // Whoever's turn it was is out of it: with the round.
  return was < 0 || is >= was;
}
/** As time passes: what has burnt out is gone, and where it goes on, those beside it catch. Nothing left: none. */
export function burnOn<A extends Spread>(a: A, fight: Pick<Fight, "id" | "round" | "turn" | "order"> | null, now: number, cell: number, bearer?: Bearer): { area: A | undefined; burnt: Cell[] } {
  const over = (a.fire ?? []).filter((_, i) => burntOut(a.lit?.[i] ?? { at: 0 }, fight, now));
  if (!over.length) return { area: a, burnt: [] };
  const left = (a.fire ?? []).map((c, i) => [c, a.lit?.[i] ?? { at: now }] as const).filter(([c]) => !has(over, c));
  let next: A = { ...a, gone: [...(a.gone ?? []), ...over], fire: left.map(([c]) => c), lit: left.map(([, l]) => l) };
  if (a.spreads) next = alight(next, over.flatMap(([i, j]): Cell[] => [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]).filter(([i, j]) => i >= 0 && j >= 0).filter((c, k, all) => all.findIndex((x) => x[0] === c[0] && x[1] === c[1]) === k), momentOf(fight, now), cell, bearer);
  return { area: cellsOf(lying(next, cell, bearer), cell).length ? next : undefined, burnt: over };
}
/** The part of it that burns, as an area of its own. */
export const burningPart = <A extends Spread>(a: A, cell: number, bearer?: Bearer): A => ({ ...a, gone: [...(a.gone ?? []), ...unburnt(a, cell, bearer)] });

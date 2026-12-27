/**
 * Tokens over one another: who's drawn on top, and who a click means. Only how they're shown and picked: where they
 * stand is where they stand, and as many may as the DM likes. It knows only the tokens it's given: a player's page
 * can't count one that player isn't told of.
 */
export interface Standing {
  id: string;
  x: number;
  y: number;
  size: number;
  shape?: "circle" | "square" | undefined;
  height?: number | undefined;
  /** Out of the fight. */
  down?: boolean | undefined;
  /** This person's own. */
  mine?: boolean | undefined;
}
/** Those in one place and as big, by who comes first: one's own, those still up, the higher, the last to come. */
function first(a: [Standing, number], b: [Standing, number]): number {
  return Number(!!b[0].mine) - Number(!!a[0].mine) || Number(!!a[0].down) - Number(!!b[0].down) || (b[0].height ?? 0) - (a[0].height ?? 0) || b[1] - a[1];
}
/** One's place in its pile (0: on top) and how many are in it. */
export interface Place {
  at: number;
  of: number;
}
/** Those that would cover each other: as big, and nearly in one place. `front`: on top of its pile, whatever the rest are. */
export function piles(tokens: readonly Standing[], cell: number, front?: string): Map<string, Place> {
  const groups: [Standing, number][][] = [];
  tokens.forEach((t, i) => {
    const near = groups.find((g) => g[0]![0].size === t.size && Math.hypot(g[0]![0].x - t.x, g[0]![0].y - t.y) < 0.3 * t.size * cell);
    if (near) near.push([t, i]);
    else groups.push([[t, i]]);
  });
  const out = new Map<string, Place>();
  for (const g of groups) {
    g.sort((a, b) => Number(b[0].id === front) - Number(a[0].id === front) || first(a, b));
    g.forEach(([t], at) => out.set(t.id, { at, of: g.length }));
  }
  return out;
}
/** How far to the right one that isn't on top peeks out, in parts of its own size. */
export const peek = (p: Place | undefined) => (!p || p.at === 0 ? 0 : p.at * Math.min(0.3, 0.6 / (p.of - 1)));

export const covers = (t: Standing, cell: number, x: number, y: number) => {
  const r = (t.size * cell) / 2;
  return t.shape === "square" ? Math.max(Math.abs(t.x - x), Math.abs(t.y - y)) <= r : Math.hypot(t.x - x, t.y - y) <= r;
};
/** All who stand at a point, whoever's in front now: one's own, then the smaller, then as in a pile. */
export function under<T extends Standing>(tokens: readonly T[], cell: number, x: number, y: number): T[] {
  return tokens
    .map((t, i): [T, number] => [t, i])
    .filter(([t]) => covers(t, cell, x, y))
    .sort((a, b) => Number(!!b[0].mine) - Number(!!a[0].mine) || a[0].size - b[0].size || first(a, b))
    .map(([t]) => t);
}

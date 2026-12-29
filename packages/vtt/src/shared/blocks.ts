/**
 * The map as a player with eyes gets it: in blocks, each a tile of its own size and, for looking from afar, the
 * same place small. A block they've never seen any of isn't sent at any size, so an overview tells nothing.
 */
import { TILE, levelsOf, tilesAt, type TileOf } from "./table";
import { COVERED, OPEN } from "./fog";
import { statureOf, type Standing, type Stature } from "./tall";
import { Seen, about, type Point, type Polygon } from "./vision";

/** What's been seen is remembered in squares of this side: eight to a block. */
export const SEEN_STEP = TILE / 8;
/** A block's small copies in one picture, side by side: at half its size, a quarter and so on. */
export const MINI = { width: 192, height: 128 };
export const MINI_AT: readonly { x: number; y: number }[] = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 128, y: 0 }, { x: 128, y: 64 }, { x: 128, y: 96 }, { x: 144, y: 96 }, { x: 152, y: 96 }];
/** The "level" minis travel as. */
export const MINI_Z = 31;
export const FULL_AT_ONCE = 32;
export const MINIS_AT_ONCE = 150;
type Size = { width: number; height: number };

export const seenOf = (map: Size) => new Seen(map.width, map.height, SEEN_STEP);
/** Whether a point on the edge of an area isn't hidden: nor is what's just beside it, since what's hidden ends on that very edge. */
export function clearOf(shades: readonly Polygon[], p: Point): boolean {
  const near = about(shades, p.x - 2, p.y - 2, p.x + 2, p.y + 2);
  return !near.length || ![[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([x, y]) => near.some((s) => inside(s, { x: p.x + x!, y: p.y + y! })));
}
/** Marks what an area shows, and what bounds it: a wall in sight is seen itself. How much of it is new. */
export function note(seen: Seen, area: Polygon, /** What of it something low hides. */ but: readonly Polygon[] = []): number {
  return seen.fill(area, undefined, undefined, but) + seen.outline(area, but.length ? (p) => clearOf(but, p) : undefined);
}
export function packBits(s: Seen): Uint8Array {
  const out = new Uint8Array(Math.ceil(s.bits.length / 8));
  s.bits.forEach((b, i) => b && (out[i >> 3]! |= 1 << (i & 7)));
  return out;
}
export function unpackBits(map: Size, bytes: Uint8Array): Seen {
  const s = seenOf(map);
  if (bytes.length === Math.ceil(s.bits.length / 8)) for (let i = 0; i < s.bits.length; i++) s.bits[i] = (bytes[i >> 3]! >> (i & 7)) & 1;
  return s;
}
/** Whether any of a block has been seen, or of what touches it: a sliver of it may be in sight between the squares. */
export function blockSeen(s: Seen, x: number, y: number): boolean {
  for (let j = Math.max(0, y * 8 - 1); j < Math.min(s.down, y * 8 + 9); j++) for (let i = Math.max(0, x * 8 - 1); i < Math.min(s.across, x * 8 + 9); i++) if (s.bits[j * s.across + i]) return true;
  return false;
}
/**
 * A number for each tile at every level, that changes when what there is of it does (0: nothing). `cover`: the
 * cover's bytes, when there's one: what it hides stays hidden.
 */
export function blockStates(map: Size, seen: Seen, cover?: Uint8Array): Uint32Array[] {
  const levels: Uint32Array[] = [];
  for (let z = 0; z < levelsOf(map.width, map.height); z++) {
    const at = tilesAt(map.width, map.height, z);
    const now = new Uint32Array(at.across * at.down);
    const below = z ? tilesAt(map.width, map.height, z - 1) : at;
    for (let y = 0; y < at.down; y++)
      for (let x = 0; x < at.across; x++) {
        if (!z) {
          now[y * at.across + x] = blockSeen(seen, x, y) ? (cover ? (cover[y * at.across + x] ?? COVERED) : OPEN) : COVERED;
          continue;
        }
        let h = 2166136261;
        let any = false;
        for (let j = 0; j < 2; j++)
          for (let i = 0; i < 2; i++) {
            const s = x * 2 + i < below.across && y * 2 + j < below.down ? levels[z - 1]![(y * 2 + j) * below.across + x * 2 + i]! : 0;
            if (s) any = true;
            h = Math.imul(h ^ s, 16777619) >>> 0;
          }
        now[y * at.across + x] = any ? Math.max(2, h) : COVERED;
      }
    levels.push(now);
  }
  return levels;
}
/** The blocks a tile at any level is made of. */
export function blocksOf(map: Size, t: TileOf): { x: number; y: number }[] {
  const at = tilesAt(map.width, map.height, 0);
  const n = 2 ** t.z;
  const out: { x: number; y: number }[] = [];
  for (let y = t.y * n; y < Math.min(at.down, (t.y + 1) * n); y++) for (let x = t.x * n; x < Math.min(at.across, (t.x + 1) * n); x++) out.push({ x, y });
  return out;
}

export function inside(p: Polygon, { x, y }: Point): boolean {
  let is = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [a, b] = [p[i]!, p[j]!];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) is = !is;
  }
  return is;
}
/** Whether any of a token is in sight: the middle of a square it stands on, or well towards that square's corners. */
export function tokenInSight(sees: (p: Point, body: Stature) => boolean, cell: number, t: { x: number; y: number } & Standing): boolean {
  const body = statureOf(t, cell);
  const n = Math.max(1, Math.round(t.size));
  const by = cell * 0.35 * Math.min(1, t.size);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const [x, y] = [t.x + (i - (n - 1) / 2) * cell, t.y + (j - (n - 1) / 2) * cell];
      for (const [dx, dy] of [[0, 0], [-by, -by], [by, -by], [by, by], [-by, by]] as const) if (sees({ x: x + dx, y: y + dy }, body)) return true;
    }
  return false;
}

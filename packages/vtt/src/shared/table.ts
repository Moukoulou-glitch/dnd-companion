/**
 * Maps, scenes and grids: what the tabletop's page and its Worker agree on. The tabletop's own, so it isn't in
 * vtt-contract (which the companion is built from too).
 */
import { z } from "zod";

// ---- Maps and scenes (the tabletop's own; kept in each campaign's room) ----

/** A map is cut into square tiles of this side, at its own size (level 0) and halved again and again. */
export const TILE = 256;
/** The longest side a map may have, and how many pixels in all (a browser has to hold it whole to cut it). */
export const MAP_SIDE = 16_384;
export const MAP_PIXELS = 100_000_000;
export const NAME_MAX = 80;

/** A map's size at a level: halved `z` times, never below a pixel. */
export const sizeAt = (width: number, height: number, z: number) => ({ width: Math.max(1, Math.ceil(width / 2 ** z)), height: Math.max(1, Math.ceil(height / 2 ** z)) });
/** How many levels: until the whole map fits in one tile. */
export function levelsOf(width: number, height: number): number {
  let z = 0;
  while (Math.max(width, height) / 2 ** z > TILE) z++;
  return z + 1;
}
/** How many tiles across and down at a level. */
export function tilesAt(width: number, height: number, z: number): { across: number; down: number } {
  const s = sizeAt(width, height, z);
  return { across: Math.ceil(s.width / TILE), down: Math.ceil(s.height / TILE) };
}
export function tileCount(width: number, height: number): number {
  let n = 0;
  for (let z = 0; z < levelsOf(width, height); z++) {
    const t = tilesAt(width, height, z);
    n += t.across * t.down;
  }
  return n;
}

/** The size a picture is brought down to when it's more than a map may be; its shape stays. */
export function fitSize(width: number, height: number): { width: number; height: number } {
  const by = Math.min(1, MAP_SIDE / Math.max(width, height), Math.sqrt(MAP_PIXELS / (width * height)));
  return by === 1 ? { width, height } : { width: Math.max(1, Math.floor(width * by)), height: Math.max(1, Math.floor(height * by)) };
}

const Side = z.number().int().min(1).max(MAP_SIDE);
export const Name = z.string().trim().min(1).max(NAME_MAX);
export const NewMap = z.object({ name: Name, width: Side, height: Side }).strict().refine((m) => m.width * m.height <= MAP_PIXELS, "The map is too big.");
export type NewMap = z.infer<typeof NewMap>;
export const SceneMap = z.object({ id: z.string(), width: z.number(), height: z.number() });
/**
 * A scene's grid, in the map's pixels: `size` is a square's side, or a hex's width from flat side to flat side;
 * `x`, `y` where a corner of a square (the middle of a hex) lies. Only drawn: nothing moves or counts by it.
 */
export const Grid = z
  .object({
    type: z.enum(["none", "square", "hexRows", "hexColumns"]),
    size: z.number().min(8).max(MAP_SIDE),
    x: z.number().min(-MAP_SIDE).max(MAP_SIDE),
    y: z.number().min(-MAP_SIDE).max(MAP_SIDE),
    color: z.string().regex(/^#[0-9a-f]{6}$/),
    opacity: z.number().min(0.05).max(1),
    line: z.number().int().min(1).max(4),
  })
  .strict();
export type Grid = z.infer<typeof Grid>;
export const NO_GRID: Grid = { type: "none", size: 100, x: 0, y: 0, color: "#ffffff", opacity: 0.35, line: 1 };
export const Scene = z.object({ id: z.string(), name: z.string(), map: SceneMap, grid: Grid, updatedAt: z.number() });
export type Scene = z.infer<typeof Scene>;
export const Scenes = z.object({ scenes: z.array(Scene), bytes: z.number() });
export type Scenes = z.infer<typeof Scenes>;
export const SceneChange = z.object({ name: Name, grid: Grid }).partial().strict().refine((c) => c.name !== undefined || c.grid !== undefined);
export type SceneChange = z.infer<typeof SceneChange>;
export const MapStarted = z.object({ map: z.string() });
export const Ok = z.object({ ok: z.literal(true) });

/** Tiles travel many at a time: the length of a list (4 bytes), the list as JSON, then each tile's bytes in turn. */
export interface TileOf {
  z: number;
  x: number;
  y: number;
}
export const BATCH_TILES = 64;
export const BATCH_BYTES = 2_000_000;
/** One tile at most: 256 × 256 pixels, even uncompressed. */
export const TILE_BYTES = 300_000;
const TileList = z.array(z.object({ z: z.number().int().min(0), x: z.number().int().min(0), y: z.number().int().min(0), bytes: z.number().int().min(12).max(TILE_BYTES) })).min(1).max(BATCH_TILES);
export function packTiles(tiles: (TileOf & { body: Uint8Array })[]): Uint8Array {
  const list = new TextEncoder().encode(JSON.stringify(tiles.map(({ z, x, y, body }) => ({ z, x, y, bytes: body.length }))));
  const out = new Uint8Array(4 + list.length + tiles.reduce((n, t) => n + t.body.length, 0));
  new DataView(out.buffer).setUint32(0, list.length);
  out.set(list, 4);
  let at = 4 + list.length;
  for (const t of tiles) {
    out.set(t.body, at);
    at += t.body.length;
  }
  return out;
}
/** What was packed, or nothing when it isn't a whole, well-formed batch. */
export function unpackTiles(data: Uint8Array): (TileOf & { body: Uint8Array })[] | undefined {
  try {
    const size = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0);
    if (size > 20_000) return undefined;
    const list = TileList.parse(JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + size))));
    let at = 4 + size;
    if (at + list.reduce((n, t) => n + t.bytes, 0) !== data.length) return undefined;
    return list.map(({ z, x, y, bytes }) => ({ z, x, y, body: data.subarray(at, (at += bytes)) }));
  } catch {
    return undefined;
  }
}

// ---- Grids ----

/** An offset said in the smallest way: a grid moved by a whole square is the same grid. */
const within = (v: number, size: number) => {
  const r = v - Math.round(v / size) * size;
  return Math.abs(r) < 1e-6 ? 0 : r;
};
/** How far apart a hex grid's rows (or columns) are, for hexes `size` across the flats. */
export const hexStep = (size: number) => (size * Math.sqrt(3)) / 2;

/**
 * The square size that puts a whole (or half) number of squares on the map, when there is one within a hundredth of
 * `about`: maps are drawn that way, and a box drawn by hand is always a little off.
 */
export function wholeSize(map: { width: number; height: number }, about: number): number | undefined {
  // How far, in pixels, the map's far edge is from a line of the grid.
  const off = (side: number, size: number, step: number) => Math.abs(side / size - Math.round(side / size / step) * step) * size;
  for (const step of [1, 0.5]) {
    const found: number[] = [];
    const most = (map.width / about) * 1.01;
    for (let n = Math.max(step, Math.ceil((map.width / about) * (0.99 / step)) * step); n <= most; n += step) {
      const size = map.width / n;
      if (off(map.height, size, step) < 3) found.push(size);
    }
    if (found.length) return found.sort((a, b) => Math.abs(a - about) - Math.abs(b - about))[0];
  }
  return undefined;
}
/** The square grid a box drawn over `across` × `down` of the map's own squares gives. */
export function gridFromBox(map: { width: number; height: number }, box: { x: number; y: number; width: number; height: number }, across: number, down: number): { size: number; x: number; y: number } {
  const drawn = (box.width + box.height) / (across + down);
  // The box's middle is surer than any of its corners.
  const at = (size: number) => ({ size, x: within(box.x + box.width / 2 - (across * size) / 2, size), y: within(box.y + box.height / 2 - (down * size) / 2, size) });
  // Whole squares from edge to edge start at the map's corner. If the box says otherwise, they aren't this map's.
  const whole = wholeSize(map, drawn);
  if (whole) {
    const g = at(whole);
    if (Math.hypot(g.x, g.y) < whole * 0.12) return { size: whole, x: 0, y: 0 };
  }
  return at(drawn);
}

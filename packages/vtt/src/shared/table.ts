/**
 * Maps, scenes and grids: what the tabletop's page and its Worker agree on. The tabletop's own, so it isn't in
 * vtt-contract (which the companion is built from too).
 */
import { BESIDE_ID, PictureLink } from "@dnd/vtt-contract";
import { Face } from "./faces";
import { z } from "zod";
import { Glow } from "./lights";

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
export const Scenes = z.object({ scenes: z.array(Scene), bytes: z.number(), /** The one the players see. */ shown: z.string().nullable() });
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
/** A map's tiles are asked for this many across and down at a time. */
export const PACK = 4;
export const BATCH_TILES = 64;
export const BATCH_BYTES = 2_000_000;
/** One tile at most: 256 × 256 pixels, even uncompressed. */
export const TILE_BYTES = 300_000;
const TileList = z.array(z.object({ z: z.number().int().min(0), x: z.number().int().min(0), y: z.number().int().min(0), bytes: z.number().int().min(12).max(TILE_BYTES) })).min(1);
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
export function unpackTiles(data: Uint8Array, most = BATCH_TILES): (TileOf & { body: Uint8Array })[] | undefined {
  try {
    const size = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0);
    if (size > 20_000) return undefined;
    const list = TileList.parse(JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + size))));
    let at = 4 + size;
    if (list.length > most) return undefined;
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

// ---- Tokens ----

/** How many squares a creature takes across: Tiny, Small or Medium, Large, Huge, Gargantuan, and beyond. */
export const SIZES = [0.5, 1, 2, 3, 4, 5, 6] as const;
export const LABEL_MAX = 40;
export const TOKENS_MAX = 300;
/** A token's picture as kept: cut square in the DM's browser. */
export const IMAGE_SIDE = 512;
export const IMAGE_BYTES = 800_000;
const Coordinate = z.number().min(-MAP_SIDE).max(2 * MAP_SIDE);
const Color = z.string().regex(/^#[0-9a-f]{6}$/);
/**
 * A token: where it stands and how it looks. Of a character it holds the companion's id and nothing else; its
 * name and numbers are read there. `x`, `y`: its middle, in the map's pixels.
 */
const TokenLook = {
  image: z.string().uuid().nullable(),
  color: Color,
  shape: z.enum(["circle", "square"]),
};
const TokenPlace = {
  x: Coordinate,
  y: Coordinate,
  size: z.number().refine((n) => (SIZES as readonly number[]).includes(n)),
  rotation: z.number().min(0).max(359),
};
/** Feet from a scene's ground: how high, or how deep, something may be. */
export const [HEIGHT_MIN, HEIGHT_MAX] = [-1000, 10_000];
export const Height = z.number().int().min(HEIGHT_MIN).max(HEIGHT_MAX);
/** Who sees a token's auras. */
export const AuraTo = z.enum(["all", "dm", "off"]);
export type AuraTo = z.infer<typeof AuraTo>;
export const TokenData = z
  .object({
    ...TokenLook,
    ...TokenPlace,
    /** The character it stands for, in the companion; or one beside it (S1: `besideId`). */
    character: z.string().regex(BESIDE_ID).nullable(),
    /** Its own label. None: the character's name. */
    label: z.string().trim().max(LABEL_MAX).nullable(),
    /** Only the DM sees it. */
    hidden: z.boolean(),
    /** Its size is the DM's choice. Otherwise a character's token is as big as the character is now (Giant's Might). */
    fixed: z.boolean().optional(),
    /** The monster it stands for in the companion's combat, by its key there. */
    monster: z.string().regex(/^m:[A-Za-z0-9-]{1,60}$/).nullable().optional(),
    /** Can't be seen, but isn't hiding: others know where it is. (One with a sheet, or in the combat, goes by its conditions too.) */
    invisible: z.boolean().optional(),
    /** On the Ethereal Plane: only truesight finds it. */
    ethereal: z.boolean().optional(),
    /** What truesight makes of it: another form (its name, its picture; none: as it looks), or that it isn't there at all. */
    truly: z.object({ as: z.enum(["form", "illusion"]), name: z.string().trim().max(LABEL_MAX).nullable(), image: z.string().max(100).nullable() }).strict().nullable().optional(),
    /** The stat block a monster's size and senses are from: when the combat gives it another, they follow. */
    creature: z.string().max(120).optional(),
    /** A creature's own senses, in feet, when it has no sheet: from its stat block. */
    senses: z.record(z.string().max(40), z.number().min(0).max(100_000)).optional(),
    /** How high over the scene's ground it is, in feet (below it: less than 0; none: on it). */
    height: Height.optional(),
    /** Its walking speed in feet, when the DM says it: a creature's with no sheet. */
    speed: z.number().int().min(0).max(1000).nullable().optional(),
    /** It may end its turn where others are (Incorporeal Movement, a swarm): the DM says so, when its stat block isn't here to. */
    shares: z.boolean().optional(),
    /** Who sees its auras (none: a character's everyone, a monster's the DM). */
    aura: AuraTo.optional(),
    /** The light it carries. */
    glow: Glow.nullable().optional(),
  })
  .strict();
export type TokenData = z.infer<typeof TokenData>;
/** `face`: which of its pictures it wears, kept beside it (an older version of this app reads the token all the same). */
export const Token = TokenData.extend({ id: z.string(), face: Face.optional() });
export type Token = z.infer<typeof Token>;
export const Tokens = z.object({ tokens: z.array(Token) });
/** A new token: where, and what's known of it; the rest as that character looked last, or plain. */
export const NewToken = TokenData.partial().required({ x: true, y: true }).strict();
export type NewToken = z.infer<typeof NewToken>;
export const TokenChange = TokenData.partial().extend({ face: Face.nullable().optional(), /** Moved against its will: it costs it nothing. */ pushed: z.literal(true).optional() }).strict().refine((c) => Object.keys(c).length > 0);
export type TokenChange = z.infer<typeof TokenChange>;
export const ImageKept = z.object({ image: z.string() });
/** Pictures by link that are here: so each is fetched once, and players never ask the web for it. */
export const Links = z.object({ links: z.record(z.string()) });
export const NewLink = z.object({ link: PictureLink, image: z.string().uuid() }).strict();
export type NewLink = z.infer<typeof NewLink>;
export const PLAIN_TOKEN: Omit<TokenData, "x" | "y"> = { image: null, color: "#d9a441", shape: "circle", size: 1, rotation: 0, character: null, label: null, hidden: false };

/** Whether a token's size goes with its character's. (From before there was a choice: one of an unusual size was chosen.) */
export const followsSize = (t: { character: string | null; size: number; fixed?: boolean | undefined }) => !!t.character && !(t.fixed ?? t.size !== 1);
/** The same token grown or shrunk: on squares its top left one stays its own, so back again is where it was. */
export function resized(grid: Grid, t: { x: number; y: number; size: number }, size: number): { x: number; y: number; size: number } {
  const by = grid.type === "square" ? ((size - t.size) / 2) * grid.size : 0;
  return { x: t.x + by, y: t.y + by, size };
}

/** The middle of the place a token `size` squares across belongs in, nearest to a point. No grid: the point. */
export function snap(grid: Grid, size: number, x: number, y: number): { x: number; y: number } {
  const s = grid.size;
  if (grid.type === "square") {
    // One or three squares: in the middle of a square. Two or four: on a corner. Half: in a square's quarter.
    const [step, off] = size < 1 ? [s / 2, s / 4] : [s, size % 2 ? s / 2 : 0];
    const to = (v: number, start: number) => start + off + Math.round((v - start - off) / step) * step;
    return { x: to(x, grid.x), y: to(y, grid.y) };
  }
  if (grid.type === "none") return { x, y };
  const rows = grid.type === "hexRows";
  const step = hexStep(s);
  const [u, v, u0, v0] = rows ? [x, y, grid.x, grid.y] : [y, x, grid.y, grid.x];
  // The nearest middle is in one of the two rows around the point.
  const near = [Math.floor((v - v0) / step), Math.ceil((v - v0) / step)].map((r) => {
    const shift = Math.abs(r % 2) * (s / 2);
    return { u: u0 + shift + Math.round((u - u0 - shift) / s) * s, v: v0 + r * step };
  });
  const best = near.sort((a, b) => Math.hypot(a.u - u, a.v - v) - Math.hypot(b.u - u, b.v - v))[0]!;
  return rows ? { x: best.u, y: best.v } : { x: best.v, y: best.u };
}
/** A place near a point where a new token covers none of those there: around it in widening rings. */
export function freePlace(grid: Grid, size: number, x: number, y: number, taken: { x: number; y: number; size: number }[]): { x: number; y: number } {
  const s = grid.size;
  const step = Math.max(1, size);
  for (let ring = 0; ring < 12; ring++) {
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        const p = snap(grid, size, x + i * step * s, y + j * step * s);
        if (taken.every((t) => Math.max(Math.abs(t.x - p.x), Math.abs(t.y - p.y)) >= ((t.size + size) / 2) * s * 0.85)) return p;
      }
    }
  }
  return snap(grid, size, x, y);
}

import { z } from "zod";

/**
 * The companion's private entry point for the tabletop (VttBridge). Adding a field keeps the version; taking one
 * away or changing it makes a new one, and the companion answers both until the tabletop has moved.
 */
export const CONTRACT_VERSION = 1;

/** Who someone is: decided by the companion's list of players, as in its own app. */
export const BridgeMe = z.object({ allowed: z.boolean(), admin: z.boolean() });
export type BridgeMe = z.infer<typeof BridgeMe>;

/** A campaign, by an id that stays the same. `characters`: how many are in it (0: its name isn't used any more). */
export const BridgeCampaign = z.object({ id: z.string(), name: z.string(), active: z.boolean(), characters: z.number().int() });
export type BridgeCampaign = z.infer<typeof BridgeCampaign>;

/** A character of a campaign, as every member may see it. */
export const BridgeCharacter = z.object({ id: z.string(), name: z.string(), mine: z.boolean(), version: z.number().int() });
export type BridgeCharacter = z.infer<typeof BridgeCharacter>;

export type BridgeError = "denied" | "not-found";
export type BridgeResult<T> = { ok: true; value: T } | { ok: false; error: BridgeError };

/** What the tabletop's Worker calls. `email`: the address Cloudflare Access verified, never one a browser sent. */
export interface Bridge {
  contract(): Promise<number>;
  me(email: string): Promise<BridgeMe>;
  campaigns(email: string): Promise<BridgeResult<BridgeCampaign[]>>;
  characters(email: string, campaignId: string): Promise<BridgeResult<{ campaign: BridgeCampaign; characters: BridgeCharacter[] }>>;
}

/** The tabletop's own answers to its page. */
export const VttMe = z.object({ email: z.string(), dm: z.boolean(), companion: z.string() });
export type VttMe = z.infer<typeof VttMe>;
export const VttCampaigns = z.object({ campaigns: z.array(BridgeCampaign) });
export const VttCampaign = z.object({ campaign: BridgeCampaign, characters: z.array(BridgeCharacter) });
export type VttCampaign = z.infer<typeof VttCampaign>;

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

const Side = z.number().int().min(1).max(MAP_SIDE);
export const Name = z.string().trim().min(1).max(NAME_MAX);
export const NewMap = z.object({ name: Name, width: Side, height: Side }).strict().refine((m) => m.width * m.height <= MAP_PIXELS, "The map is too big.");
export type NewMap = z.infer<typeof NewMap>;
export const SceneMap = z.object({ id: z.string(), width: z.number(), height: z.number() });
export const Scene = z.object({ id: z.string(), name: z.string(), map: SceneMap, updatedAt: z.number() });
export type Scene = z.infer<typeof Scene>;
export const Scenes = z.object({ scenes: z.array(Scene), bytes: z.number() });
export type Scenes = z.infer<typeof Scenes>;
export const SceneChange = z.object({ name: Name }).strict();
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

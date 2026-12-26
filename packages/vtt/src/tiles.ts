import { packUrl } from "./api";
import { PACK, unpackTiles, type TileOf } from "./shared/table";

/** Packs asked for lately: the neighbours of a tile usually follow it. */
const lately = new Map<string, Promise<Map<string, Uint8Array>>>();
const KEPT = 24;

/** A few tiles come in one answer: each request counts against the day's, a tile's own size hardly matters. */
function pack(url: string): Promise<Map<string, Uint8Array>> {
  let p = lately.get(url);
  if (p) lately.delete(url);
  else {
    p = (async () => {
      const res = await fetch(url, { credentials: "same-origin", redirect: "manual" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const tiles = unpackTiles(new Uint8Array(await res.arrayBuffer()));
      if (!tiles) throw new Error("Some of the map didn't load.");
      return new Map(tiles.map((t) => [`${t.z}/${t.x}/${t.y}`, t.body]));
    })();
    // One that failed is asked for again the next time.
    p.catch(() => lately.get(url) === p && lately.delete(url));
  }
  lately.set(url, p);
  for (const old of lately.keys()) if (lately.size > KEPT) lately.delete(old);
  return p;
}
export const packOf = (t: TileOf) => `${t.z}/${Math.floor(t.x / PACK)}/${Math.floor(t.y / PACK)}`;
/** A tile as it's kept. */
export async function tileBytes(campaign: string, map: string, t: TileOf, version = ""): Promise<Uint8Array> {
  const body = (await pack(packUrl(campaign, map, packOf(t), version))).get(`${t.z}/${t.x}/${t.y}`);
  if (!body) throw new Error("Some of the map didn't load.");
  return body;
}
/** A tile's picture. `version`: which one, when it isn't the map's own whole one. */
export async function loadTile(campaign: string, map: string, t: TileOf, version = ""): Promise<ImageBitmap> {
  return createImageBitmap(new Blob([(await tileBytes(campaign, map, t, version)) as Uint8Array<ArrayBuffer>], { type: "image/webp" }));
}

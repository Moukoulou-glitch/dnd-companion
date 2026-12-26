import { api } from "./api";
import { MINI, MINIS_AT_ONCE, MINI_AT, MINI_Z } from "./shared/blocks";
import { BATCH_BYTES, TILE, levelsOf, packTiles, sizeAt, tilesAt, type TileOf } from "./shared/table";
import { loadTile } from "./tiles";

/** Makes a map's blocks small, here in the DM's browser, once for each map: from its own levels, so as sharp as they are. */
export async function makeMinis(campaign: string, map: { id: string; width: number; height: number }, progress: (done: number) => void, signal: AbortSignal): Promise<void> {
  const at = tilesAt(map.width, map.height, 0);
  const last = levelsOf(map.width, map.height) - 1;
  const lately = new Map<string, Promise<ImageBitmap>>();
  const tile = (t: TileOf) => {
    const key = `${t.z}/${t.x}/${t.y}`;
    let p = lately.get(key);
    if (p) lately.delete(key);
    else p = loadTile(campaign, map.id, t);
    lately.set(key, p);
    for (const [k, old] of lately) {
      if (lately.size <= 160) break;
      lately.delete(k);
      void old.then((b) => b.close(), () => undefined);
    }
    return p;
  };
  let batch: (TileOf & { body: Uint8Array })[] = [];
  let bytes = 0;
  const send = async () => {
    if (batch.length) await api.addMinis(campaign, map.id, packTiles(batch));
    batch = [];
    bytes = 0;
  };
  for (let y = 0; y < at.down; y++) {
    for (let x0 = 0; x0 < at.across; x0 += 8) {
      const some = await Promise.all(
        Array.from({ length: Math.min(8, at.across - x0) }, async (_, i) => {
          const x = x0 + i;
          const canvas = new OffscreenCanvas(MINI.width, MINI.height);
          const c = canvas.getContext("2d")!;
          for (let z = 1; z <= last; z++) {
            const side = TILE / 2 ** z;
            const p = { x: x * side, y: y * side };
            const s = sizeAt(map.width, map.height, z);
            const [w, h] = [Math.min(side, s.width - p.x), Math.min(side, s.height - p.y)];
            if (w <= 0 || h <= 0) continue;
            const t = { z, x: Math.floor(p.x / TILE), y: Math.floor(p.y / TILE) };
            c.drawImage(await tile(t), p.x - t.x * TILE, p.y - t.y * TILE, w, h, MINI_AT[z]!.x, MINI_AT[z]!.y, w, h);
          }
          return { z: MINI_Z, x, y, body: new Uint8Array(await (await canvas.convertToBlob({ type: "image/webp", quality: 0.9 })).arrayBuffer()) };
        }),
      );
      for (const m of some) {
        if (batch.length === MINIS_AT_ONCE || bytes + m.body.length > BATCH_BYTES) await send();
        batch.push(m);
        bytes += m.body.length;
      }
      signal.throwIfAborted();
    }
    progress((y + 1) / at.down);
  }
  await send();
}

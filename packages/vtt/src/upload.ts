import { BATCH_BYTES, BATCH_TILES, NAME_MAX, TILE, fitSize, levelsOf, packTiles, sizeAt, tileCount, tilesAt, type Scene, type TileOf } from "./shared/table";
import { api, ApiError } from "./api";

const TYPES = ["image/png", "image/jpeg", "image/webp"];
const refuse = (text: string) => new ApiError(text, "bad-file");

/** "Old_mill-v2.final.png" → "Old mill v2.final" */
export const nameOf = (file: string) => file.replace(/\.[^.]*$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, NAME_MAX) || "New scene";

/**
 * Cuts a map into tiles here, in the DM's browser, and sends them a batch at a time. `progress`: 0 to 1.
 * The picture itself is never sent whole: later, a player gets only the tiles they may see.
 */
export async function uploadMap(campaign: string, file: File, progress: (done: number) => void, signal: AbortSignal): Promise<Scene> {
  if (!TYPES.includes(file.type)) throw refuse("A map is a PNG, JPG or WebP picture.");
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file);
  } catch {
    throw refuse("This picture can't be opened. It may be damaged, or too big for this browser.");
  }
  // More than a map may be: brought down here, its shape kept, instead of sent back to the DM.
  const { width, height } = fitSize(picture.width, picture.height);
  let level: ImageBitmap | OffscreenCanvas = picture;
  try {
    if (width !== picture.width) {
      level = new OffscreenCanvas(width, height);
      const c = level.getContext("2d");
      if (!c) throw refuse("This map is too big for this browser. Try Chrome on a computer, or a smaller copy of it.");
      c.imageSmoothingQuality = "high";
      c.drawImage(picture, 0, 0, width, height);
      picture.close();
    }
    const { map } = await api.startMap(campaign, { name: nameOf(file.name), width, height }, signal);
    const all = tileCount(width, height);
    let sent = 0;
    let batch: (TileOf & { body: Uint8Array })[] = [];
    let bytes = 0;
    const send = async () => {
      if (!batch.length) return;
      const packed = packTiles(batch);
      const n = batch.length;
      batch = [];
      bytes = 0;
      // A moment's lost connection doesn't lose the map: a batch sent twice counts once.
      for (let tries = 1; ; tries++) {
        try {
          await api.sendTiles(campaign, map, packed, signal);
          break;
        } catch (e) {
          if (signal.aborted || tries === 4 || !(e instanceof ApiError) || !["offline", "companion-down", "error"].includes(e.code)) throw e;
          await new Promise((r) => setTimeout(r, 1000 * tries));
        }
      }
      sent += n;
      progress(sent / all);
    };
    for (let z = 0; z < levelsOf(width, height); z++) {
      const size = sizeAt(width, height, z);
      if (z > 0) {
        // Each level from the one before it, halved: sharp, without the shimmer of one big step.
        const half: OffscreenCanvas = new OffscreenCanvas(size.width, size.height);
        const c = half.getContext("2d")!;
        c.imageSmoothingQuality = "high";
        c.drawImage(level, 0, 0, size.width, size.height);
        if (level instanceof ImageBitmap) level.close();
        level = half;
      }
      const { across, down } = tilesAt(width, height, z);
      for (let y = 0; y < down; y++) {
        const row = await Promise.all(
          Array.from({ length: across }, async (_, x) => {
            const w = Math.min(TILE, size.width - x * TILE);
            const h = Math.min(TILE, size.height - y * TILE);
            const tile = new OffscreenCanvas(w, h);
            tile.getContext("2d")!.drawImage(level, x * TILE, y * TILE, w, h, 0, 0, w, h);
            const blob = await tile.convertToBlob({ type: "image/webp", quality: 0.86 });
            return { z, x, y, body: new Uint8Array(await blob.arrayBuffer()) };
          }),
        );
        for (const t of row) {
          if (batch.length === BATCH_TILES || bytes + t.body.length > BATCH_BYTES) await send();
          batch.push(t);
          bytes += t.body.length;
        }
        signal.throwIfAborted();
      }
    }
    await send();
    return await api.finishMap(campaign, map, signal);
  } finally {
    if (level instanceof ImageBitmap) level.close();
  }
}

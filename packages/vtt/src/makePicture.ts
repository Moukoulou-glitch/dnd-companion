import { api, ApiError } from "./api";
import { PICTURE_BYTES, PICTURE_SIDE, type Picture } from "./shared/handouts";

/** A picture as it's kept for players: whole, brought down to a size that opens at once on a phone too. */
export async function makePicture(campaign: string, file: File): Promise<Picture> {
  const b = await createImageBitmap(file).catch(() => {
    throw new ApiError(`${file.name} can't be opened. Use a PNG, JPG or WebP picture.`, "bad-file");
  });
  try {
    for (let side = PICTURE_SIDE, quality = 0.88; ; side *= 0.85, quality = Math.max(0.7, quality - 0.06)) {
      const by = Math.min(1, side / Math.max(b.width, b.height));
      const [width, height] = [Math.max(1, Math.round(b.width * by)), Math.max(1, Math.round(b.height * by))];
      const to = new OffscreenCanvas(width, height);
      const c = to.getContext("2d")!;
      c.imageSmoothingQuality = "high";
      c.drawImage(b, 0, 0, width, height);
      let blob = await to.convertToBlob({ type: "image/webp", quality });
      // A browser that makes no WebP made a PNG, which can be too big.
      if (blob.type !== "image/webp" && blob.size > PICTURE_BYTES) blob = await to.convertToBlob({ type: "image/jpeg", quality });
      if (blob.size <= PICTURE_BYTES) return { id: (await api.addPicture(campaign, new Uint8Array(await blob.arrayBuffer()))).picture, width, height };
    }
  } finally {
    b.close();
  }
}

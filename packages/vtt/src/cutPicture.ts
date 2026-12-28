import { api } from "./api";
import { IMAGE_BYTES, IMAGE_SIDE } from "./shared/table";

/** A square of a picture, in its own pixels, kept as a token's. */
export async function cutPicture(campaign: string, picture: ImageBitmap, s: { x: number; y: number; side: number }): Promise<string> {
  const side = Math.min(IMAGE_SIDE, Math.max(64, Math.round(s.side)));
  const cut = new OffscreenCanvas(side, side);
  const c = cut.getContext("2d")!;
  c.imageSmoothingQuality = "high";
  c.drawImage(picture, s.x, s.y, s.side, s.side, 0, 0, side, side);
  let blob = await cut.convertToBlob({ type: "image/webp", quality: 0.9 });
  // A browser that makes no WebP made a PNG, which can be too big.
  if (blob.size > IMAGE_BYTES) blob = await cut.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  return (await api.addImage(campaign, new Uint8Array(await blob.arrayBuffer()))).image;
}
/** The part a token shows when nobody has said: of a portrait its top, where the face is; else the middle. */
export const faceOf = (p: { width: number; height: number }) => {
  const side = Math.min(p.width, p.height);
  return { side, x: (p.width - side) / 2, y: 0 + (p.height > p.width ? 0 : (p.height - side) / 2) };
};

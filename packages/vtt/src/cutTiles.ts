import { COVERED, OPEN, tileRect, type Shape } from "./shared/fog";
import { TILE, type TileOf } from "./shared/table";
import { tileUrl } from "./api";

/** Draws the shapes over each other in a canvas already set to the map's coordinates: what's open is painted. */
export function paintOpen(c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, shapes: Shape[], fill: string) {
  c.fillStyle = fill;
  for (const s of shapes) {
    c.globalCompositeOperation = s.open ? "source-over" : "destination-out";
    c.beginPath();
    s.points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.fill("evenodd");
  }
  c.globalCompositeOperation = "source-over";
}

/** A tile without what's covered: those pixels aren't in it at all. Or that it turned out whole, or empty. */
export async function cutTile(campaign: string, map: { id: string; width: number; height: number }, shapes: Shape[], t: TileOf): Promise<typeof COVERED | typeof OPEN | Uint8Array> {
  const by = 2 ** t.z;
  const r = tileRect(map, t);
  const [w, h] = [Math.max(1, Math.ceil((r.right - r.x) / by)), Math.max(1, Math.ceil((r.bottom - r.y) / by))];
  const mask = new OffscreenCanvas(w, h);
  const m = mask.getContext("2d", { willReadFrequently: true })!;
  m.setTransform(1 / by, 0, 0, 1 / by, -t.x * TILE, -t.y * TILE);
  paintOpen(m, shapes, "#fff");
  // Each pixel wholly open or not at all: no faint line where two shapes meet.
  const px = m.getImageData(0, 0, w, h);
  let open = 0;
  for (let i = 3; i < px.data.length; i += 4) open += (px.data[i] = px.data[i]! >= 128 ? 255 : 0) && 1;
  if (open === 0) return COVERED;
  if (open === w * h) return OPEN;
  m.putImageData(px, 0, 0);
  const res = await fetch(tileUrl(campaign, map.id, t.z, t.x, t.y), { credentials: "same-origin", redirect: "manual" });
  if (!res.ok) throw new Error("Some of the map didn't load.");
  const picture = await createImageBitmap(await res.blob());
  const out = new OffscreenCanvas(w, h);
  const c = out.getContext("2d")!;
  c.drawImage(mask, 0, 0);
  c.globalCompositeOperation = "source-in";
  c.drawImage(picture, 0, 0);
  picture.close();
  return new Uint8Array(await (await out.convertToBlob({ type: "image/webp", quality: 0.86 })).arrayBuffer());
}

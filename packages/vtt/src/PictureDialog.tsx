import { useEffect, useRef, useState } from "react";
import { IMAGE_BYTES, IMAGE_SIDE } from "./shared/table";
import { api, ApiError } from "./api";
import { asError } from "./useLoaded";

const VIEW = 320;

/** A token's picture: moved and zoomed inside the token's outline, then cut and sent. */
export function PictureDialog({ campaign, file, shape, color, done, close }: { campaign: string; file: File; shape: "circle" | "square"; color: string; done: (image: string) => void; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [picture, setPicture] = useState<ImageBitmap>();
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  // The part of the picture in the view: its zoom (1: as much as fills it) and its middle, 0 to 1.
  const [part, setPart] = useState({ zoom: 1, x: 0.5, y: 0.5 });
  const hold = useRef<{ x: number; y: number }>();
  useEffect(() => box.current?.showModal(), []);
  useEffect(() => {
    let gone = false;
    let made: ImageBitmap | undefined;
    createImageBitmap(file).then(
      (b) => {
        if (gone) return b.close();
        made = b;
        setPicture(b);
        // A portrait: its top, where the face is.
        if (b.height > b.width) setPart({ zoom: 1, x: 0.5, y: b.width / 2 / b.height });
      },
      () => !gone && setError(new ApiError("This picture can't be opened. Use a PNG, JPG or WebP one.", "bad-file")),
    );
    return () => {
      gone = true;
      made?.close();
    };
  }, [file]);

  /** The square of the picture that's in the view, in its own pixels. */
  const square = (b: ImageBitmap, p = part) => {
    const side = Math.min(b.width, b.height) / p.zoom;
    const keep = (v: number, whole: number) => Math.max(0, Math.min(whole - side, v * whole - side / 2));
    return { side, x: keep(p.x, b.width), y: keep(p.y, b.height) };
  };
  const move = (dx: number, dy: number, zoom = part.zoom) =>
    setPart((p) => {
      if (!picture) return p;
      const s = square(picture, p);
      const next = { zoom, x: (s.x + s.side / 2 - (dx * s.side) / VIEW) / picture.width, y: (s.y + s.side / 2 - (dy * s.side) / VIEW) / picture.height };
      const kept = square(picture, next);
      return { zoom, x: (kept.x + kept.side / 2) / picture.width, y: (kept.y + kept.side / 2) / picture.height };
    });
  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c || !picture) return;
    const s = square(picture);
    const outline = (by: number) => {
      c.beginPath();
      if (shape === "circle") c.arc(VIEW, VIEW, VIEW - by, 0, 2 * Math.PI);
      else c.roundRect(by, by, 2 * (VIEW - by), 2 * (VIEW - by), 50);
    };
    c.imageSmoothingQuality = "high";
    c.clearRect(0, 0, 2 * VIEW, 2 * VIEW);
    c.globalAlpha = 0.25;
    c.drawImage(picture, s.x, s.y, s.side, s.side, 0, 0, 2 * VIEW, 2 * VIEW);
    c.globalAlpha = 1;
    c.save();
    outline(18);
    c.clip();
    c.drawImage(picture, s.x, s.y, s.side, s.side, 0, 0, 2 * VIEW, 2 * VIEW);
    c.restore();
    outline(16);
    c.lineWidth = 32;
    c.strokeStyle = color;
    c.stroke();
  }, [picture, part, shape, color]);

  const send = async () => {
    if (!picture) return;
    setBusy(true);
    setError(undefined);
    try {
      const s = square(picture);
      const side = Math.min(IMAGE_SIDE, Math.max(64, Math.round(s.side)));
      const cut = new OffscreenCanvas(side, side);
      const c = cut.getContext("2d")!;
      c.imageSmoothingQuality = "high";
      c.drawImage(picture, s.x, s.y, s.side, s.side, 0, 0, side, side);
      let blob = await cut.convertToBlob({ type: "image/webp", quality: 0.9 });
      // A browser that makes no WebP made a PNG, which can be too big.
      if (blob.size > IMAGE_BYTES) blob = await cut.convertToBlob({ type: "image/jpeg", quality: 0.9 });
      done((await api.addImage(campaign, new Uint8Array(await blob.arrayBuffer()))).image);
    } catch (e) {
      setError(asError(e));
      setBusy(false);
    }
  };
  return (
    <dialog ref={box} className="picture" onClose={close} aria-labelledby="picture-title">
      <h2 id="picture-title">Place the picture</h2>
      <canvas
        ref={canvas}
        width={2 * VIEW}
        height={2 * VIEW}
        tabIndex={0}
        role="img"
        aria-label="The picture in the token. Drag it, or use the arrow keys."
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          hold.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          if (!hold.current) return;
          const by = VIEW / e.currentTarget.clientWidth;
          move((e.clientX - hold.current.x) * by, (e.clientY - hold.current.y) * by);
          hold.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => (hold.current = undefined)}
        onPointerCancel={() => (hold.current = undefined)}
        onKeyDown={(e) => {
          const way = ({ ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] } as Record<string, [number, number]>)[e.key];
          if (!way) return;
          e.preventDefault();
          move(...way);
        }}
      />
      <label className="row">
        <span className="grow">Zoom</span>
        <input type="range" min={1} max={6} step={0.05} value={part.zoom} onChange={(e) => move(0, 0, Number(e.target.value))} />
      </label>
      {error && (
        <p className="problem" role="alert">
          {error.message}
        </p>
      )}
      <div className="ask-do">
        <button type="button" className="plain" onClick={close}>
          Cancel
        </button>
        <button type="button" className="btn" disabled={!picture || busy} onClick={() => void send()}>
          Use picture
        </button>
      </div>
    </dialog>
  );
}

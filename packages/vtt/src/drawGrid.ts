import type { Graphics } from "pixi.js";
import { hexStep, type Grid } from "./shared/table";

/** The grid over the part of the map in sight. Its lines stay as thin on the screen at any zoom. */
export function drawGrid(g: Graphics, grid: Grid, view: { x: number; y: number; right: number; bottom: number }, scale: number): void {
  g.clear();
  const { size } = grid;
  if (grid.type === "none" || view.right <= view.x || view.bottom <= view.y) return;
  const onScreen = size * scale;
  // From far away the lines would only be a haze over the map: they fade, then go.
  const least = grid.type === "square" ? 5 : 9;
  if (onScreen < least) return;
  const alpha = grid.opacity * Math.min(1, (onScreen - least) / 8 + 0.35);
  if (grid.type === "square") {
    for (let x = grid.x + Math.ceil((view.x - grid.x) / size - 1e-9) * size; x <= view.right; x += size) g.moveTo(x, view.y).lineTo(x, view.bottom);
    for (let y = grid.y + Math.ceil((view.y - grid.y) / size - 1e-9) * size; y <= view.bottom; y += size) g.moveTo(view.x, y).lineTo(view.right, y);
  } else {
    // Rows of hexes standing on a point; for columns the same, with across and down changed places.
    const rows = grid.type === "hexRows";
    const step = hexStep(size);
    const point = size / Math.sqrt(3);
    const [u0, v0] = rows ? [grid.x, grid.y] : [grid.y, grid.x];
    const [from, to, top, bottom] = rows ? [view.x, view.right, view.y, view.bottom] : [view.y, view.bottom, view.x, view.right];
    const at = (u: number, v: number): [number, number] => (rows ? [u, v] : [v, u]);
    for (let r = Math.floor((top - v0) / step) - 1; r <= Math.ceil((bottom - v0) / step) + 1; r++) {
      const v = v0 + r * step;
      const shift = Math.abs(r % 2) * (size / 2);
      const first = Math.floor((from - u0 - shift) / size) - 1;
      const last = Math.ceil((to - u0 - shift) / size) + 1;
      // The zigzag along the row's upper edge, then the straight side left of each hex.
      g.moveTo(...at(u0 + shift + (first - 0.5) * size, v - point / 2));
      for (let c = first; c <= last; c++) g.lineTo(...at(u0 + shift + c * size, v - point)).lineTo(...at(u0 + shift + (c + 0.5) * size, v - point / 2));
      for (let c = first; c <= last; c++) g.moveTo(...at(u0 + shift + (c - 0.5) * size, v - point / 2)).lineTo(...at(u0 + shift + (c - 0.5) * size, v + point / 2));
    }
  }
  g.stroke({ color: grid.color, alpha, width: grid.line / scale });
}

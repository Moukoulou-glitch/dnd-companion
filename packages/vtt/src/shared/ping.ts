/** Pings: a point of the map shown to the rest of the table for a moment. */

/** Between two of the same person's, at the room: more are let go by. */
export const PING_GAP_MS = 250;
/** Where one out of sight is pointed to from: on the screen's edge, on the line from its middle (none: it's in sight). `turn`: which way, in radians. */
export function atEdge(x: number, y: number, width: number, height: number, margin = 44): { x: number; y: number; turn: number } | undefined {
  if (x >= 0 && x <= width && y >= 0 && y <= height) return undefined;
  const [cx, cy] = [width / 2, height / 2];
  const [dx, dy] = [x - cx, y - cy];
  const by = Math.min(dx ? Math.max(1, cx - margin) / Math.abs(dx) : Infinity, dy ? Math.max(1, cy - margin) / Math.abs(dy) : Infinity);
  return { x: cx + dx * by, y: cy + dy * by, turn: Math.atan2(dy, dx) };
}
/** One under a panel is pointed to from beside it: from its right, or its left when there's no room. */
export function beside(x: number, y: number, over: { left: number; right: number }, width: number, height: number, margin = 44): { x: number; y: number; turn: number } {
  const right = over.right + margin < width;
  return { x: right ? over.right + 26 : Math.max(margin, over.left - 26), y: Math.max(margin, Math.min(height - margin, y)), turn: right ? Math.PI : 0 };
}

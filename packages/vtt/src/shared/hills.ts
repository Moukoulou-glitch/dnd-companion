/**
 * What the ground itself hides. A hill hides what's behind it, from eyes and lamps that don't clear its top; never
 * what's on it, whoever looks, and nothing from whoever stands on it. From deep in a pit nothing's seen of the ground
 * about it. Heights in the map's pixels, as in vision.ts.
 */
import { areaOf, holds, type Zone } from "./ground";
import { feetToPx } from "./tall";
import type { Point, Polygon } from "./vision";
import type { Corner } from "./walls";

export interface Hill {
  points: Corner[];
  /** How high it is, and the ground it rises from (or lies in). */
  top: number;
  base: number;
  box: [number, number, number, number];
}
export function hillsOf(zones: readonly Zone[], cell: number): Hill[] {
  return zones.flatMap((z) => {
    const first = z.points[0]!;
    const about = zones.filter((o) => o.id !== z.id && areaOf(o) > areaOf(z) && holds(o.points, ...first)).sort((a, b) => areaOf(a) - areaOf(b))[0]?.feet ?? 0;
    if (about === z.feet) return [];
    const [xs, ys] = [z.points.map((p) => p[0]), z.points.map((p) => p[1])];
    return [{ points: z.points, top: feetToPx(z.feet, cell), base: feetToPx(about, cell), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }];
  });
}
/** How far along a direction from a point a side is met; none: it isn't. */
const along = (ax: number, ay: number, bx: number, by: number, c: number, d: number): number | undefined => {
  const [ex, ey] = [bx - ax, by - ay];
  const n = c * ey - d * ex;
  if (Math.abs(n) < 1e-9) return undefined;
  const u = (ax * d - ay * c) / n;
  return u < -1e-9 || u > 1 + 1e-9 ? undefined : (ax * ey - ay * ex) / n;
};
const FINE = 0.25;
/** The ground a hill hides from an eye so high, of what's in sight (`area`, seen from `p`, in the order of its angles): of the rest nothing is said. */
export function behind(p: Point, eye: number, hill: Hill, area: Polygon, reach: number, past: number): Polygon[] {
  const inside = holds(hill.points, p.x, p.y);
  const pit = hill.top < hill.base;
  // On it, or looking down into it; or out of it, over its rim.
  if (inside !== pit || (pit && eye > hill.base)) return [];
  const [x0, y0, x1, y1] = hill.box;
  if (Math.hypot(Math.max(x0 - p.x, 0, p.x - x1), Math.max(y0 - p.y, 0, p.y - y1)) > reach) return [];
  const [e, h] = [eye - hill.base, hill.top - hill.base];
  const far = !pit && e > h + 1e-6 ? e / (e - h) : Infinity;
  const q = hill.points.map(([x, y]): Corner => [x - p.x, y - p.y]);
  const seen = area.map((s) => ({ x: s.x - p.x, y: s.y - p.y, at: Math.atan2(s.y - p.y, s.x - p.x) })).sort((a, b) => a.at - b.at);
  if (seen.length < 3) return [];
  /** How far one sees that way. */
  const limit = (angle: number, c: number, d: number) => {
    let [lo, hi] = [0, seen.length];
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (seen[m]!.at < angle) lo = m + 1;
      else hi = m;
    }
    const [a, b] = [seen[(lo + seen.length - 1) % seen.length]!, seen[lo % seen.length]!];
    return along(a.x, a.y, b.x, b.y, c, d) ?? Math.max(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y));
  };
  // Only the ways that may meet it at all.
  const [mx, my] = [(x0 + x1) / 2 - p.x, (y0 + y1) / 2 - p.y];
  const [round, off] = [Math.hypot(x1 - x0, y1 - y0) / 2, Math.hypot(mx, my)];
  const [mid, wide] = [Math.atan2(my, mx), off > round ? Math.asin(round / off) + 0.01 : Math.PI];
  const about = (a: number) => wide === Math.PI || Math.abs(((a - mid + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) <= wide;
  const turns = [-Math.PI, Math.PI, ...q.map(([x, y]) => Math.atan2(y, x)), ...seen.flatMap((s) => (about(s.at) ? [s.at] : []))];
  for (let a = -Math.PI + FINE; a < Math.PI; a += FINE) turns.push(a);
  turns.sort((a, b) => a - b);
  const out: Polygon[] = [];
  let near: Polygon = [];
  let end: Polygon = [];
  const close = () => {
    if (near.length > 1) out.push([...near, ...end.reverse()]);
    [near, end] = [[], []];
  };
  for (let i = 1; i < turns.length; i++) {
    const [a, b] = [turns[i - 1]!, turns[i]!];
    if (b - a < 1e-7) continue;
    const m = (a + b) / 2;
    const [c, d] = [Math.cos(m), Math.sin(m)];
    // Where it ends that way: past that is behind it.
    let last = 0;
    let side = -1;
    for (let k = 0; k < q.length && about(m); k++) {
      const [s, t] = [q[k]!, q[(k + 1) % q.length]!];
      const r = along(s[0], s[1], t[0], t[1], c, d);
      if (r !== undefined && r > last) [last, side] = [r, k];
    }
    if (side < 0 || limit(m, c, d) <= last + past || last * far <= last + past) {
      close();
      continue;
    }
    const [s, t] = [q[side]!, q[(side + 1) % q.length]!];
    for (const angle of [a, b]) {
      const [u, v] = [Math.cos(angle), Math.sin(angle)];
      const [ex, ey] = [t[0] - s[0], t[1] - s[1]];
      const r = Math.max(0, Math.min(reach * 4, (s[0] * ey - s[1] * ex) / (u * ey - v * ex) || last));
      const to = far === Infinity ? reach * 4 : r * far;
      near.push({ x: p.x + u * (r + past), y: p.y + v * (r + past) });
      end.push({ x: p.x + u * Math.max(to, r + past), y: p.y + v * Math.max(to, r + past) });
    }
  }
  close();
  return out;
}
/** Whether the line between two points in the air passes over every hill neither of them is on, and out of a pit the first is in. */
export function overHills(hills: readonly Hill[], a: Point, az: number, b: Point, bz: number): boolean {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  return hills.every((h) => {
    const [x0, y0, x1, y1] = h.box;
    if (Math.max(a.x, b.x) < x0 || Math.min(a.x, b.x) > x1 || Math.max(a.y, b.y) < y0 || Math.min(a.y, b.y) > y1) return true;
    const pit = h.top < h.base;
    const least = Math.max(h.top, h.base);
    if (Math.min(az, bz) > least || holds(h.points, a.x, a.y) !== pit || holds(h.points, b.x, b.y)) return true;
    return h.points.every(([ax, ay], i) => {
      const [bx, by] = h.points[(i + 1) % h.points.length]!;
      const [ex, ey] = [bx - ax, by - ay];
      const n = dx * ey - dy * ex;
      if (Math.abs(n) < 1e-9) return true;
      const [ox, oy] = [ax - a.x, ay - a.y];
      const t = (ox * ey - oy * ex) / n;
      const u = (ox * dy - oy * dx) / n;
      return t <= 0 || t >= 1 || u < 0 || u > 1 || az + (bz - az) * t > least;
    });
  });
}

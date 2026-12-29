/**
 * What the ground itself hides. A hill hides what's behind it, from eyes and lamps that don't clear its top, and what
 * lies too far in on its top for them; nothing from whoever stands on it. Heights in the map's pixels, as in vision.ts.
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
/** Steps no wider than this: between two of them, what hides what is taken not to change. */
const FINE = 0.03;
/** The land as it lies, ready to be looked over: each zone's outline, how high it is, and how wide (the smallest there counts). */
export interface Relief {
  points: Corner[];
  top: number;
  area: number;
  box: [number, number, number, number];
}
export const reliefOf = (zones: readonly Zone[], cell: number): Relief[] =>
  zones.map((z) => {
    const [xs, ys] = [z.points.map((p) => p[0]), z.points.map((p) => p[1])];
    return { points: z.points, top: feetToPx(z.feet, cell), area: areaOf(z), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
/** A border of what's hidden: a side of a zone, brought so many times as far. */
interface Border {
  id: number;
  from: Corner;
  to: Corner;
  by: number;
}
/** What may hide ground past it: a zone's nearer side, when it's over the eye; its further one, when it's under. */
interface Rim {
  zone: number;
  top: number;
  side: Border;
  r: number;
}
/**
 * The ground hidden from an eye so high, of what's in sight (`area`, seen from `p`): each place by its own height,
 * so that a ledge shows over a lower one before it. The top of a hill higher than the eye is seen as far in as one
 * would see somebody standing there: nothing of it from the foot of a cliff, more from further off. One the eye stands
 * on hides nothing. Of what's out of sight anyway nothing is said, nor of how the hidden ground lies.
 */
export function hidden(spot: Point, eye: number, relief: readonly Relief[], area: Polygon, reach: number, /** How tall one is who'd stand on it. */ man: number, /** The middles of the squares it stands on, when it's bigger than one. */ feet: readonly Point[] = []): Polygon[] {
  // Off the lines by a hair: a big one's middle is on the corners of squares, where the edges of zones run too.
  const p = { x: spot.x + 0.0137, y: spot.y + 0.0071 };
  const within = relief.map((z) => holds(z.points, p.x, p.y));
  const here = relief.map((z, i) => within[i]! || feet.some((f) => holds(z.points, f.x, f.y)));
  const near = relief.map((z, i) => i).filter((i) => {
    const [x0, y0, x1, y1] = relief[i]!.box;
    return Math.hypot(Math.max(x0 - p.x, 0, p.x - x1), Math.max(y0 - p.y, 0, p.y - y1)) <= reach;
  });
  if (!near.length) return [];
  // By the very place it was seen from: the two ends of a line of sight have one angle, and keep their order.
  const seen = area.map((s) => ({ x: s.x - spot.x, y: s.y - spot.y, at: Math.atan2(s.y - spot.y, s.x - spot.x) })).sort((a, b) => a.at - b.at);
  if (seen.length < 3) return [];
  /** How far one sees that way. */
  const limit = (angle: number, c: number, d: number) => {
    const lo = firstAt(seen.length, (m) => seen[m]!.at >= angle);
    const [a, b] = [seen[(lo + seen.length - 1) % seen.length]!, seen[lo % seen.length]!];
    return along(a.x, a.y, b.x, b.y, c, d) ?? Math.max(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y));
  };
  // Every side, by the angles it's seen between.
  const sides: { zone: number; side: Border; a: number; b: number }[] = [];
  let id = 0;
  for (const zone of near) {
    const { points } = relief[zone]!;
    points.forEach(([x, y], k) => {
      const [x2, y2] = points[(k + 1) % points.length]!;
      const [from, to]: [Corner, Corner] = [[x - p.x, y - p.y], [x2 - p.x, y2 - p.y]];
      const side = { id: id++, from, to, by: 1 };
      const [u, v] = [Math.atan2(from[1], from[0]), Math.atan2(to[1], to[0])];
      const [a, b] = [Math.min(u, v), Math.max(u, v)];
      if (b - a > Math.PI) sides.push({ zone, side, a: -Math.PI, b: a }, { zone, side, a: b, b: Math.PI });
      else sides.push({ zone, side, a, b });
    });
  }
  const turns = [-Math.PI, Math.PI, ...sides.flatMap((s) => [s.a, s.b]), ...seen.map((s) => s.at)];
  for (let a = -Math.PI + FINE; a < Math.PI; a += FINE) turns.push(a);
  turns.sort((a, b) => a - b);
  const met: (typeof sides)[] = turns.map(() => []);
  for (const s of sides) for (let i = firstAt(turns.length, (m) => turns[m]! >= s.a) + 1; i < turns.length && turns[i]! <= s.b; i++) met[i]!.push(s);
  const out: Polygon[] = [];
  // Between two sides it's straight: its corners alone are told.
  interface Strip { from: Border; to: Border | undefined; a: number; b: number }
  let open = new Map<string, Strip>();
  const far = reach * 4;
  const close = (s: Strip) => {
    // A hair wider: a line along the seam of two is in one of them.
    const [a, b] = [s.a - 2e-5, s.b + 2e-5];
    const place = (angle: number, line: Border | undefined, least = 0) => {
      const [u, v] = [Math.cos(angle), Math.sin(angle)];
      let r = far;
      if (line) {
        const [ex, ey] = [line.to[0] - line.from[0], line.to[1] - line.from[1]];
        const n = u * ey - v * ex;
        const at = Math.abs(n) < 1e-9 ? far : ((line.from[0] * ey - line.from[1] * ex) / n) * line.by;
        r = at < 0 ? far : Math.min(far, at);
      }
      return { x: p.x + u * Math.max(r, least), y: p.y + v * Math.max(r, least), r };
    };
    const [n0, n1] = [place(a, s.from), place(b, s.from)];
    const ends = [b];
    if (!s.to) for (let x = b - 0.5; x > a; x -= 0.5) ends.push(x);
    ends.push(a);
    out.push([n0, n1, ...ends.map((x) => place(x, s.to, x === b ? n1.r : x === a ? n0.r : 0))].map(({ x, y }) => ({ x, y })));
  };
  for (let i = 1; i < turns.length; i++) {
    const [a, b] = [turns[i - 1]!, turns[i]!];
    if (b - a < 1e-7) continue;
    const next: typeof open = new Map();
    const crossed = met[i]!;
    if (crossed.length) {
      const m = (a + b) / 2;
      const [c, d] = [Math.cos(m), Math.sin(m)];
      const end = limit(m, c, d);
      const hits = crossed.flatMap((s) => {
        const r = along(...s.side.from, ...s.side.to, c, d);
        return r !== undefined && r > 0 && r < end ? [{ ...s, r }] : [];
      }).sort((x, y) => x.r - y.r);
      for (const [from, to] of dark(hits, end, eye, relief, within, here, man)) {
        const key = `${from.id} ${from.by} ${to?.id} ${to?.by}`;
        const strip = open.get(key) ?? { from, to, a, b };
        open.delete(key);
        strip.b = b;
        next.set(key, strip);
      }
    }
    open.forEach(close);
    open = next;
  }
  open.forEach(close);
  return out;
}
/** The first of so many for which it's so, when it is for all after it. */
function firstAt(n: number, so: (i: number) => boolean): number {
  let [lo, hi] = [0, n];
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (so(m)) hi = m;
    else lo = m + 1;
  }
  return lo;
}
/** Along one line, by the sides it meets in turn: from where to where the ground is hidden (none: as far as one sees). */
function dark(hits: readonly { zone: number; side: Border; r: number }[], end: number, eye: number, relief: readonly Relief[], within: readonly boolean[], here: readonly boolean[], man: number): [Border, Border | undefined][] {
  const inside = new Set(within.flatMap((h, i) => (h ? [i] : [])));
  const lowest = () => {
    let best = -1;
    for (const i of inside) if (best < 0 || relief[i]!.area < relief[best]!.area) best = i;
    return best;
  };
  const rims: Rim[] = [];
  const out: [Border, Border | undefined, number][] = [];
  const hide = (from: Border, to: Border | undefined, until: number, at: number) => {
    const last = out.at(-1);
    // One dark stretch after another is one: how the land lies in it isn't told.
    if (last && last[2] >= at - 1e-6) [last[1], last[2]] = [to, until];
    else out.push([from, to, until]);
  };
  for (let k = 0; k <= hits.length; k++) {
    const before = hits[k - 1];
    const after = hits[k];
    if (before) inside.delete(before.zone) || inside.add(before.zone);
    const [r0, r1] = [before?.r ?? 0, after?.r ?? end];
    if (r1 - r0 < 1e-6) continue;
    const zone = lowest();
    const top = zone < 0 ? 0 : relief[zone]!.top;
    const own = zone < 0 || here[zone]!;
    // Out of a pit, over its rim; or up a zone's nearer side, which hides what's far in on its own top too.
    if (before && (own ? top > eye : top >= eye)) rims.push({ zone, top, side: before.side, r: r0 });
    if (before) {
      /** Seen from the one on, and as far as the other. */
      let near: { side: Border; r: number } = { side: before.side, r: r0 };
      let far: { side: Border | undefined; r: number } = { side: after?.side, r: r1 };
      for (const f of rims) {
        const high = f.top - eye;
        // Higher ground is seen where someone standing there would be: a step back from a cliff, only its edge.
        const up = top - eye + (top >= f.top ? man : 0);
        if (high >= 0 ? up <= 0 && !(high === 0 && up === 0) : false) far = { side: before.side, r: r0 };
        else if (high > 0 && (f.r * up) / high < far.r - 1e-6) far = (f.r * up) / high <= r0 ? { side: before.side, r: r0 } : { side: { ...f.side, by: up / high }, r: (f.r * up) / high };
        else if (high < 0 && up < 0 && (f.r * up) / high > near.r + 1e-6) near = (f.r * up) / high >= r1 ? { side: after?.side ?? before.side, r: r1 } : { side: { ...f.side, by: up / high }, r: (f.r * up) / high };
      }
      if (near.r >= far.r - 1e-6) hide(before.side, after?.side, r1, r0);
      else {
        if (near.r > r0 + 1e-6) hide(before.side, near.side, near.r, r0);
        if (far.r < r1 - 1e-6) hide(far.side!, after?.side, r1, far.r);
      }
    }
    if (!own && top < eye && after) rims.push({ zone, top, side: after.side, r: r1 });
  }
  return out.map(([from, to]) => [from, to]);
}
/** Whether the line from one point in the air to another passes over every hill the first isn't on (its own top, where the other may stand, among them), and out of a pit the first is in. */
export function overHills(hills: readonly Hill[], a: Point, az: number, b: Point, bz: number, /** The middles of the squares the first stands on. */ feet: readonly Point[] = [a]): boolean {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  return hills.every((h) => {
    const [x0, y0, x1, y1] = h.box;
    if (Math.max(a.x, b.x) < x0 || Math.min(a.x, b.x) > x1 || Math.max(a.y, b.y) < y0 || Math.min(a.y, b.y) > y1) return true;
    const pit = h.top < h.base;
    const least = Math.max(h.top, h.base);
    if (Math.min(az, bz) > least || (pit ? !feet.every((f) => holds(h.points, f.x, f.y)) : feet.some((f) => holds(h.points, f.x, f.y))) || (pit && holds(h.points, b.x, b.y))) return true;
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

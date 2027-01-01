import { bare, ofWhom } from "./shared/casts";
import { Container, Graphics, Text } from "pixi.js";
import type { Aura } from "./shared/auras";
import { FLAT, type Feet } from "./shared/ground";
import { cellKey, cellMiddle, cellsOf, cornerOf, lying, onGround, toGround, type Bearer, type Cell, type Lying, type SeenArea } from "./shared/areas";

const ring = (at: { x: number; y: number }, r: number) => Array.from({ length: 96 }, (_, i) => ({ x: at.x + r * Math.cos((i * Math.PI) / 48), y: at.y + r * Math.sin((i * Math.PI) / 48) }));
/** So long a stroke, so long a gap, round a shape. */
function dashes(g: Graphics, points: { x: number; y: number }[], on: number, off: number) {
  let left = on;
  let pen = true;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]!;
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    if (pen) g.moveTo(a.x, a.y);
    for (let d = 0; d < long; ) {
      const step = Math.min(left, long - d);
      d += step;
      left -= step;
      const [x, y] = [a.x + ((b.x - a.x) * d) / long, a.y + ((b.y - a.y) * d) / long];
      if (pen) g.lineTo(x, y);
      if (left > 1e-9) continue;
      pen = !pen;
      left = pen ? on : off;
      if (pen) g.moveTo(x, y);
    }
  });
}

/** Slanting lines over a shape, whatever its sides do: difficult ground. */
function hatch(g: Graphics, points: { x: number; y: number }[], apart: number) {
  const of = points.map((p) => p.x + p.y);
  for (let c = Math.ceil(Math.min(...of) / apart) * apart; c < Math.max(...of); c += apart) {
    const cuts = points.flatMap((a, i) => {
      const b = points[(i + 1) % points.length]!;
      const [u, v] = [a.x + a.y - c, b.x + b.y - c];
      return u > 0 === v > 0 ? [] : [a.x + ((b.x - a.x) * u) / (u - v)];
    });
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) g.moveTo(cuts[i]!, c - cuts[i]!).lineTo(cuts[i + 1]!, c - cuts[i + 1]!);
  }
}

type P = { x: number; y: number };
/** What of a shape lies over one square. */
function clipped(shape: readonly P[], x0: number, y0: number, side: number): P[] {
  let out = [...shape];
  for (const [axis, at, sign] of [["x", x0, 1], ["x", x0 + side, -1], ["y", y0, 1], ["y", y0 + side, -1]] as const) {
    const had = out;
    out = [];
    had.forEach((a, i) => {
      const b = had[(i + 1) % had.length]!;
      const [u, v] = [(a[axis] - at) * sign, (b[axis] - at) * sign];
      if (u >= 0) out.push(a);
      if (u >= 0 !== v >= 0) out.push({ x: a.x + ((b.x - a.x) * u) / (u - v), y: a.y + ((b.y - a.y) * u) / (u - v) });
    });
  }
  return out;
}
/** What's left of one with squares gone: a piece for each, and the lines round them all. */
function pieces(l: Lying, outline: readonly P[], cell: number): { of: P[][]; edges: [P, P][]; cells: Cell[] } {
  const c = cornerOf(l);
  const cells = cellsOf(l, cell);
  const there = new Set(cells.map(cellKey));
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
  const of: P[][] = [];
  const edges: [P, P][] = [];
  for (const [i, j] of cells) {
    const [x, y] = [c.x + i * cell, c.y + j * cell];
    const p = clipped(outline, x, y, cell);
    if (p.length < 3) continue;
    of.push(p);
    p.forEach((a, k) => {
      const b = p[(k + 1) % p.length]!;
      const side: Cell | undefined = near(a.x, x) && near(b.x, x) ? [i - 1, j] : near(a.x, x + cell) && near(b.x, x + cell) ? [i + 1, j] : near(a.y, y) && near(b.y, y) ? [i, j - 1] : near(a.y, y + cell) && near(b.y, y + cell) ? [i, j + 1] : undefined;
      if (!side || !there.has(cellKey(side))) edges.push([a, b]);
    });
  }
  return { of, edges, cells };
}

/** One as it lies on the ground now, for what moves in it. */
export interface Lain {
  /** One that goes with a token by itself: its colour. */
  color?: number | undefined;
  id: string;
  label?: string | undefined;
  from: { x: number; y: number };
  circle?: number | undefined;
  corners?: { x: number; y: number }[] | undefined;
  /** How far it has come: 1 is all of it. */
  at?: number | undefined;
  /** Whether a point of it isn't there any more. */
  gone?: ((p: P) => boolean) | undefined;
  /** Another for each way it's been broken. */
  broken?: string | undefined;
  /** The middles of its squares that burn, by which they are. */
  fire?: { key: string; x: number; y: number }[] | undefined;
}
/** Areas of effect as they lie on the map, under the tokens; their names over it. */
export class AreaLayer {
  readonly shapes = new Graphics();
  /** Round those the one picked touches. */
  readonly rings = new Graphics();
  readonly words = new Container();
  areas: SeenArea[] = [];
  feet: Feet = FLAT;
  /** In hand: in place of its own, or a new one. */
  doing?: (() => SeenArea | undefined) | undefined;
  /** Those that go with a token by themselves, by the token's id. */
  auras: { on: string; is: Aura }[] = [];
  /** How far out each is: it grows as it comes, and fades as it goes. */
  private readonly out = new Map<string, { on: string; is: Aura; at: number }>();
  private last = 0;
  /** Those just drawn that reach the ground. */
  readonly lain: Lain[] = [];
  touched: { id: string; how: "in" | "edge" }[] = [];
  private readonly texts: Text[] = [];
  constructor(private readonly resolution: () => number, private readonly bearer: (id: string) => Bearer | undefined, /** Where a token is seen, for its ring. */ private readonly seen: (id: string) => Bearer | undefined) {}

  private readonly broken = new Map<string, { key: string; is: ReturnType<typeof pieces> }>();
  private left(a: SeenArea, l: Lying, outline: P[], cell: number) {
    const key = JSON.stringify([a.gone, a.shape, a.size, l.from, l.corners?.[0], cell]);
    const had = this.broken.get(a.id);
    if (had?.key === key) return had.is;
    if (this.broken.size > 60) this.broken.clear();
    const is = pieces(l, outline, cell);
    this.broken.set(a.id, { key, is });
    return is;
  }
  /** Worked out once for each as it is. */
  private readonly grounds = new Map<string, { key: string; is: ReturnType<typeof onGround> }>();
  private ground(a: SeenArea, cell: number, who: Bearer | undefined) {
    const key = JSON.stringify([a.gone, a.shape, a.size, a.width, a.tall, a.height, a.tilt, a.direction, a.x, a.y, a.points, cell, who?.x, who?.y, who?.size, who?.height]);
    const had = this.grounds.get(a.id);
    if (had?.key === key) return had.is;
    const is = onGround(a, cell, who);
    if (this.grounds.size > 200) this.grounds.clear();
    this.grounds.set(a.id, { key, is });
    return is;
  }
  /** Whether one of the auras is still on its way. */
  draw(cell: number, scale: number, left: number, top: number, calm = true): boolean {
    const g = this.shapes.clear();
    const rings = this.rings.clear();
    const px = 1 / scale;
    const doing = this.doing?.();
    let used = 0;
    this.lain.length = 0;
    const now = performance.now();
    const step = calm ? 1 : 1 - Math.exp(-Math.min(50, now - this.last) / 130);
    this.last = now;
    let more = false;
    // One the DM drew by hand for the same thing stands in for it.
    const wanted = new Map<string, { on: string; is: Aura }>(this.auras.flatMap((x) => (this.areas.some((a) => a.on === x.on && bare(a.label ?? "") === x.is.name) ? [] : [[`${x.on} ${x.is.name} ${x.is.feet}`, x] as const])));
    for (const [k, x] of wanted) this.out.set(k, { ...x, at: this.out.get(k)?.at ?? 0 });
    const auras: (SeenArea & { at: number; quiet: boolean })[] = [];
    for (const [k, x] of this.out) {
      const to = wanted.has(k) ? 1 : 0;
      x.at = Math.abs(to - x.at) < 0.01 ? to : x.at + (to - x.at) * step;
      if (x.at !== to) more = true;
      if (x.at) auras.push({ id: k, shape: "sphere", size: x.is.feet, color: x.is.color, on: x.on, x: 0, y: 0, at: x.at, quiet: !!x.is.quiet, ...(x.is.quiet ? {} : { label: x.is.name }) });
      else if (!to) this.out.delete(k);
    }
    const all: (SeenArea & { at?: number; quiet?: boolean })[] = [...auras, ...this.areas.filter((x) => x.id !== doing?.id), ...(doing ? [doing] : [])];
    for (const a of all) {
      const { at = 1, quiet = false } = a;
      const own = a.at !== undefined;
      const who = a.on ? this.bearer(a.on) : undefined;
      if (a.on && !who) continue;
      const [low, on1] = toGround(a, who, who ? (who.ground ?? 0) : this.feet(a.x, a.y));
      const l = lying(low, cell, on1);
      const color = parseInt(a.color.slice(1), 16);
      const down = this.ground(low, cell, on1);
      if (down !== "all") {
        // From above; what isn't at the ground there is only an outline.
        for (const [width, c, alpha] of [[5, 0x0c1018, 0.55], [2.5, color, 1]] as const) {
          dashes(g, l.corners ?? ring(l.from, l.circle! * at), 11 * px, 8 * px);
          g.stroke({ color: c, width: width * px, alpha: alpha * at * (quiet ? 0.5 : 1) });
        }
      }
      if (down !== "none") {
        const on = down === "all" ? l : down;
        this.lain.push({ id: a.id, /* Only aimed with: it lies still till it goes off. */ label: own ? a.id.slice(a.on!.length + 1) : a.aim ? undefined : a.label, from: l.from, ...(on.circle !== undefined ? { circle: on.circle * at } : { corners: on.corners! }), at: quiet ? 0.45 * at : at, ...(own ? { color } : {}), ...(l.gone ? { broken: a.gone!.join(";"), gone: (p: P) => l.gone!.cells.has(cellKey([Math.floor((p.x - l.gone!.corner.x) / cell + 1e-6), Math.floor((p.y - l.gone!.corner.y) / cell + 1e-6)])) } : {}), ...(a.fire?.length ? { fire: a.fire.map((c) => ({ key: cellKey(c), ...cellMiddle(l, c, cell) })) } : {}) });
        if (l.gone) {
          const { of, edges } = this.left(a, l, on.corners ?? ring(l.from, on.circle!), cell);
          for (const p of of) g.poly(p).fill({ color, alpha: 0.24 * at });
          for (const [width, c, alpha] of [[5, 0x0c1018, 0.55], [2.5, color, 1]] as const) {
            for (const [p, q] of edges) g.moveTo(p.x, p.y).lineTo(q.x, q.y);
            g.stroke({ color: c, width: width * px, alpha: alpha * at, cap: "round" });
          }
          if (a.rough) {
            for (const p of of) hatch(g, p, cell / 3);
            g.stroke({ color, width: 1.5 * px, alpha: 0.75 });
          }
        } else {
        const shape = () => (on.circle !== undefined ? g.circle(l.from.x, l.from.y, on.circle * at) : g.poly(on.corners!));
        shape().fill({ color, alpha: (quiet ? 0.07 : 0.24) * at }).stroke({ color: 0x0c1018, width: (quiet ? 3 : 5) * px, alpha: (quiet ? 0.3 : 0.55) * at, join: "round" });
        shape().stroke({ color, width: (quiet ? 1.5 : 2.5) * px, alpha: (quiet ? 0.7 : 1) * at, join: "round" });
        if (a.rough) {
          hatch(g, on.corners ?? ring(l.from, on.circle!), cell / 3);
          g.stroke({ color, width: 1.5 * px, alpha: 0.75 });
        }
        }
      }
      if (quiet) continue;
      // The token in its middle says the same: once is enough.
      const words = [own ? ofWhom(a.label ?? "", who?.name) : who && who.name === a.label ? "" : a.label, l.up ? `${Math.abs(l.up)} ft ${l.up > 0 ? "up" : "down"}` : ""].filter(Boolean).join(" · ");
      if (!words) continue;
      let t = this.texts[used];
      if (!t) {
        t = new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 16, fill: "#ffffff", stroke: { color: "#0c1018", width: 4, join: "round" } }, resolution: this.resolution() });
        t.anchor.set(0.5, 1);
        this.texts.push(t);
        this.words.addChild(t);
      }
      used++;
      if (t.text !== words) t.text = words;
      t.visible = true;
      t.alpha = at;
      // Over its highest point.
      const [x, y] = l.circle !== undefined ? [l.from.x, l.from.y - l.circle] : [l.corners!.reduce((s, p) => s + p.x, 0) / l.corners!.length, Math.min(...l.corners!.map((p) => p.y))];
      // One that goes with a token by itself has its name below: over it are the signs of those inside.
      t.anchor.set(0.5, own ? 0 : 1);
      t.position.set(Math.round(left + x * scale), Math.round(own && l.circle !== undefined ? top + (l.from.y + l.circle * at) * scale + 4 : top + y * scale - 4));
    }
    for (const t of this.texts.slice(used)) t.visible = false;
    for (const { id, how } of this.touched) {
      const t = this.seen(id);
      if (t) rings.circle(t.x, t.y, (t.size * cell) / 2 + 3 * px).stroke({ color: how === "in" ? 0xff7a59 : 0xf2d27a, width: (how === "in" ? 4 : 2.5) * px });
    }
    return more;
  }
}

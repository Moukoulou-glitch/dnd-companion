import { Container, Graphics, Sprite, Texture } from "pixi.js";
import { COLORS, gather, spanOf, staysAs, type Fx, type Look, type Mark, type Playing } from "./shared/fx";
import type { Lain } from "./AreaLayer";

type P = { x: number; y: number };
/** The same numbers every frame: what a spark does is worked out from when it began, nothing's kept. */
const rand = (seed: number, i: number) => {
  const s = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return s - Math.floor(s);
};
const seedOf = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7);
const out = (t: number) => 1 - (1 - t) ** 3;
const part = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));
/** Up quickly, down slowly. */
const flash = (t: number) => (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85);
const SPARKS_MAX = 420;

function spot(soft: boolean): Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, a] of soft ? ([[0, 0.55], [0.45, 0.38], [0.8, 0.1], [1, 0]] as const) : ([[0, 1], [0.18, 0.85], [0.45, 0.28], [1, 0]] as const)) r.addColorStop(at, `rgba(255,255,255,${a})`);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return Texture.from(c);
}

/** Sprites kept from frame to frame: only as many as were ever needed at once. */
class Sparks {
  readonly all = new Container();
  private readonly made: Sprite[] = [];
  used = 0;
  constructor(private readonly soft: boolean, private readonly blend: "add" | "normal") {}
  private texture?: Texture;
  put(x: number, y: number, size: number, tint: number, alpha: number, long = 1, turn = 0) {
    if (this.used >= SPARKS_MAX || alpha <= 0.01 || size <= 0) return;
    let s = this.made[this.used];
    if (!s) {
      s = new Sprite((this.texture ??= spot(this.soft)));
      s.anchor.set(0.5);
      s.blendMode = this.blend;
      this.made.push(s);
      this.all.addChild(s);
    }
    this.used++;
    s.visible = true;
    s.position.set(x, y);
    s.scale.set((size * long) / 64, size / 64);
    s.rotation = turn;
    s.tint = tint;
    s.alpha = Math.min(1, alpha);
  }
  /** The rest of them away. */
  done() {
    for (let i = this.used; i < this.made.length && this.made[i]!.visible; i++) this.made[i]!.visible = false;
    this.used = 0;
  }
  destroy() {
    this.texture?.destroy(true);
  }
}

/** From 0 to 1, each far from those before it (Halton's): no clumps and no rows. */
const even = (i: number, base: number) => {
  let [f, r] = [1, 0];
  for (let n = i + 1; n > 0; n = Math.floor(n / base)) r += (f /= base) * (n % base);
  return r;
};
/** Points spread in a shape, the same ones each time. */
function spread(l: Lain, n: number): P[] {
  const pts: P[] = [];
  const seed = seedOf(l.id);
  if (l.circle !== undefined) {
    for (let i = 0; i < n; i++) {
      const [r, a] = [l.circle * Math.sqrt((i + 0.5) / n), i * 2.39996 + seed];
      pts.push({ x: l.from.x + r * Math.cos(a), y: l.from.y + r * Math.sin(a) });
    }
    return pts;
  }
  const c = l.corners!;
  const [x0, x1, y0, y1] = [Math.min(...c.map((p) => p.x)), Math.max(...c.map((p) => p.x)), Math.min(...c.map((p) => p.y)), Math.max(...c.map((p) => p.y))];
  for (let i = 0; i < n * 8 && pts.length < n; i++) {
    const p = { x: x0 + even(i + seed, 2) * (x1 - x0), y: y0 + even(i + seed, 3) * (y1 - y0) };
    if (inside(c, p)) pts.push(p);
  }
  return pts;
}
function inside(c: readonly P[], p: P) {
  let is = false;
  for (let i = 0, j = c.length - 1; i < c.length; j = i++) if (c[i]!.y > p.y !== c[j]!.y > p.y && p.x < ((c[j]!.x - c[i]!.x) * (p.y - c[i]!.y)) / (c[j]!.y - c[i]!.y) + c[i]!.x) is = !is;
  return is;
}

/**
 * E8: what happens, seen on the map: bolts, blows, blasts, healing; and what stays there, moving as long as it does.
 * Everything's drawn here from circles and lines. No picture of anyone's, and nothing's kept but when each began.
 */
export class FxLayer {
  /** Under the tokens: what lies on the ground. */
  readonly low = new Container();
  /** Over them. */
  readonly high = new Container();
  private readonly mist = new Sparks(true, "normal");
  private readonly embers = new Sparks(false, "add");
  private readonly ground = new Graphics();
  private readonly glow = new Sparks(false, "add");
  private readonly lines = new Graphics();
  private playing: Playing[] = [];
  private readonly spots = new Map<string, { key: string; pts: P[] }>();
  /** Whether any of it is shown (each one's own choice). */
  on = true;
  /** Fewer sparks where frames come slowly: 1 is all of them. */
  private plenty = 1;
  private last = 0;
  constructor() {
    this.low.addChild(this.mist.all, this.embers.all, this.ground);
    this.high.addChild(this.glow.all, this.lines);
    this.low.eventMode = this.high.eventMode = "none";
  }
  destroy() {
    for (const s of [this.mist, this.embers, this.glow]) s.destroy();
  }
  add(fx: Fx) {
    if (this.on && document.visibilityState === "visible") this.playing = gather(this.playing, fx, performance.now());
  }
  /** `bursting`: frames as fast as they come; `alive`: something lies there and moves, slowly. */
  draw(cell: number, areas: readonly Lain[], still: boolean): { bursting: boolean; alive: boolean } {
    const now = performance.now();
    const took = now - this.last;
    this.last = now;
    if (this.playing.length && took < 400) this.plenty = Math.max(0.3, Math.min(1, this.plenty + (took > 34 ? -0.06 : 0.02)));
    this.lines.clear();
    this.ground.clear();
    let alive = false;
    if (this.on) {
      for (const a of areas) alive = this.stay(a, cell, still ? 0 : now / 1000) || alive;
      this.playing = this.playing.filter((p) => this.play(p, cell, now - p.at, still));
    } else this.playing = [];
    for (const s of [this.mist, this.embers, this.glow]) s.done();
    return { bursting: this.playing.length > 0, alive: alive && !still };
  }

  // ---- What happens ----

  private count(n: number) {
    return Math.max(3, Math.round(n * this.plenty));
  }
  /** Whether there's more of it to come. */
  private play(p: Playing, cell: number, age: number, still: boolean): boolean {
    if (age < 0) return true;
    // No motion: a ring round each, there and gone.
    if (still) {
      const [t, [c]] = [age / 900, COLORS[p.look]];
      if (t >= 1) return false;
      for (const m of p.act === "burst" ? p.over : [p.to ?? p.from!]) this.lines.circle(m.x, m.y, m.size * cell * 0.56).stroke({ color: c, width: cell * 0.07, alpha: (1 - t) * (m.off ? 0.35 : 0.9) });
      return true;
    }
    const seed = seedOf(p.group);
    switch (p.act) {
      case "bolt":
        return this.bolt(p, cell, age, seed);
      case "strike":
        return this.strike(p, cell, age / 480, seed);
      case "burst":
        return this.burst(p, cell, age, seed);
      case "land":
        return this.land(p.to!, p.look, cell, age / (p.look === "heal" ? 1300 : 700), seed);
      case "cast":
        return this.cast(p.from!, p.look, cell, age / 850);
    }
  }
  /** Where one aimed at `to` ends: a miss goes past it. */
  private aim(from: P, to: Mark, cell: number): P {
    if (!to.off) return to;
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const d = Math.hypot(dx, dy) || 1;
    const by = to.size * cell * 0.62;
    return { x: to.x + (dx / d) * by - (dy / d) * by, y: to.y + (dy / d) * by + (dx / d) * by };
  }
  private bolt(p: Playing, cell: number, age: number, seed: number): boolean {
    const to = p.to!;
    // From someone unseen: it only lands.
    if (!p.from) return this.land(to, p.look, cell, age / 700, seed);
    const [c, bright] = COLORS[p.look];
    const from = p.from;
    const end = this.aim(from, to, cell);
    const far = Math.hypot(end.x - from.x, end.y - from.y);
    if (p.look === "lightning") {
      const t = age / 520;
      if (t < 1) this.zigzag(from, end, cell, seed + Math.floor(age / 130), 1 - t, c, bright);
      return (to.off ? false : this.land(to, p.look, cell, (age - 60) / 700, seed)) || t < 1;
    }
    const fly = Math.min(620, Math.max(200, (far / cell) * 36));
    const many = p.many ?? 1;
    let more = false;
    for (let i = 0; i < many; i++) {
      const t = (age - i * 90) / fly;
      if (t < 1) more = true;
      if (t < 0 || t >= 1) continue;
      // Several, each on its own way round.
      const bend = many > 1 ? (i - (many - 1) / 2) * cell * 0.9 : 0;
      const at = (k: number) => {
        const s = Math.sin(Math.PI * k) * bend;
        return { x: from.x + (end.x - from.x) * k - ((end.y - from.y) / (far || 1)) * s, y: from.y + (end.y - from.y) * k + ((end.x - from.x) / (far || 1)) * s };
      };
      const [q, back] = [at(t), at(Math.max(0, t - 0.03))];
      const turn = Math.atan2(q.y - back.y, q.x - back.x) || Math.atan2(end.y - from.y, end.x - from.x);
      if (p.look === "arrow") {
        const l = cell * 0.62;
        const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
        const w = (a: number, b: number): [number, number] => [q.x + cos * a - sin * b, q.y + sin * a + cos * b];
        for (const [color, width] of [[0x0c1018, 0.085], [0xc9a77a, 0.045]] as const) this.lines.moveTo(...w(-l, 0)).lineTo(...w(0, 0)).stroke({ color, width: cell * width, cap: "round" });
        this.lines.poly([...w(cell * 0.12, 0), ...w(-cell * 0.08, cell * 0.075), ...w(-cell * 0.08, -cell * 0.075)]).fill(0xf3f6fb).stroke({ color: 0x0c1018, width: cell * 0.015 });
        for (const s of [1, -1]) this.lines.moveTo(...w(-l, 0)).lineTo(...w(-l - cell * 0.1, s * cell * 0.08)).stroke({ color: 0xf3f6fb, width: cell * 0.03 });
        this.glow.put(q.x - cos * l, q.y - sin * l, cell * 0.25, 0xffffff, 0.35, 5, turn);
        continue;
      }
      for (let k = 0; k < this.count(12); k++) {
        const b = at(Math.max(0, t - (k * 0.022 * 200) / fly));
        const j = (rand(seed + i, k) - 0.5) * cell * 0.16;
        this.glow.put(b.x + j, b.y - j, cell * (0.5 - k * 0.03), k < 3 ? bright : c, 0.75 - k * 0.055);
      }
      this.glow.put(q.x, q.y, cell * 1.3, c, 0.75);
      this.glow.put(q.x, q.y, cell * 0.55, 0xffffff, 1);
    }
    if (age > fly && !to.off) return this.land(to, p.look, cell, (age - fly) / 700, seed) || more;
    return more;
  }
  private zigzag(a: P, b: P, cell: number, seed: number, alpha: number, c: number, bright: number) {
    const far = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(3, Math.min(26, Math.round(far / (cell * 0.45))));
    const [nx, ny] = [-(b.y - a.y) / (far || 1), (b.x - a.x) / (far || 1)];
    const pts = Array.from({ length: n + 1 }, (_, i) => {
      const s = i && i < n ? (rand(seed, i) - 0.5) * cell * 0.62 : 0;
      return { x: a.x + ((b.x - a.x) * i) / n + nx * s, y: a.y + ((b.y - a.y) * i) / n + ny * s };
    });
    for (const [color, width, al] of [[c, 0.3, 0.28], [c, 0.14, 0.7], [bright, 0.055, 1]] as const) {
      pts.forEach((p, i) => (i ? this.lines.lineTo(p.x, p.y) : this.lines.moveTo(p.x, p.y)));
      this.lines.stroke({ color, width: cell * width, alpha: al * alpha, cap: "round", join: "round" });
    }
    // Small ones branch off.
    for (let i = 2; i < n; i += 3) {
      const [p, turn, l] = [pts[i]!, Math.atan2(b.y - a.y, b.x - a.x) + (rand(seed, i + 50) > 0.5 ? 0.8 : -0.8), cell * (0.3 + 0.5 * rand(seed, i + 70))];
      this.lines.moveTo(p.x, p.y).lineTo(p.x + Math.cos(turn) * l, p.y + Math.sin(turn) * l).stroke({ color: bright, width: cell * 0.03, alpha: alpha * 0.8, cap: "round" });
    }
    pts.forEach((p) => this.glow.put(p.x, p.y, cell * 0.9, c, 0.35 * alpha));
  }
  private strike(p: Playing, cell: number, t: number, seed: number): boolean {
    const to = p.to!;
    if (t >= 1) return false;
    const [c, bright] = COLORS[p.look];
    const from = p.from ?? { x: to.x - 1, y: to.y - 1 };
    const turn = Math.atan2(to.y - from.y, to.x - from.x);
    const r = Math.max(0.62, to.size * 0.62) * cell;
    // The middle of the swing, on the side it came from; a miss falls short.
    const m = { x: to.x - Math.cos(turn) * r * (to.off ? 1.35 : 0.75), y: to.y - Math.sin(turn) * r * (to.off ? 1.35 : 0.75) };
    const [a0, a1] = [turn - 1.25, turn - 1.25 + 2.5 * out(part(t, 0, 0.5))];
    const tail = turn - 1.25 + 2.5 * part(t, 0.3, 1);
    const fade = 1 - part(t, 0.5, 1);
    const n = 14;
    // A crescent: thick in the middle, nothing at its ends.
    const side = (thick: number, back: boolean) =>
      Array.from({ length: n + 1 }, (_, i) => {
        const k = back ? 1 - i / n : i / n;
        const a = Math.max(a0, tail) + (a1 - Math.max(a0, tail)) * k;
        const by = r * (1 + (back ? -1 : 0.25) * thick * Math.sin(Math.PI * k));
        return { x: m.x + Math.cos(a) * by, y: m.y + Math.sin(a) * by };
      });
    if (a1 > tail) for (const [color, thick, al] of [[c, 0.42, 0.4], [bright, 0.2, 0.95]] as const) this.lines.poly([...side(thick, false), ...side(thick, true)]).fill({ color, alpha: al * fade * (to.off ? 0.55 : 1) });
    this.glow.put(m.x + Math.cos(a1) * r, m.y + Math.sin(a1) * r, cell * 0.7, bright, 0.8 * fade);
    if (!to.off && t > 0.2) this.sparks(to, p.look === "blade" ? "fire" : p.look, cell, part(t, 0.2, 1), seed, 10, to.size * 0.75);
    return true;
  }
  /** Out from a point, slowing down. */
  private sparks(at: P, look: Look, cell: number, t: number, seed: number, n: number, reach: number) {
    const [c, bright] = COLORS[look];
    for (let i = 0; i < this.count(n); i++) {
      const a = rand(seed, i) * Math.PI * 2;
      const d = out(t) * reach * cell * (0.4 + 0.7 * rand(seed, i + 40));
      this.glow.put(at.x + Math.cos(a) * d, at.y + Math.sin(a) * d, cell * (0.12 + 0.16 * rand(seed, i + 80)) * (1 - t * 0.5), i % 3 ? c : bright, 1 - t, 2.2, a);
    }
  }
  /** What came of it, on one: hurt by it, warded off, or healed. */
  private land(to: Mark, look: Look, cell: number, t: number, seed: number): boolean {
    if (t >= 1) return false;
    if (t < 0) return true;
    const [c, bright] = COLORS[look];
    const r = to.size * cell * 0.5;
    if (look === "heal") {
      this.glow.put(to.x, to.y, r * 3.2, c, 0.5 * Math.sin(Math.PI * t));
      this.lines.circle(to.x, to.y, r * (0.75 + 0.45 * out(t))).stroke({ color: bright, width: cell * 0.05 * (1 - t), alpha: 1 - t });
      for (let i = 0; i < this.count(16); i++) {
        const k = (t * 1.35 - rand(seed, i) * 0.35) / 1;
        if (k <= 0 || k >= 1) continue;
        const a = rand(seed, i + 30) * Math.PI * 2;
        this.glow.put(to.x + Math.cos(a) * r * 0.85 + Math.sin(k * 6 + i) * cell * 0.05, to.y + Math.sin(a) * r * 0.6 + r * 0.5 - k * r * 1.9, cell * 0.24, i % 2 ? c : bright, Math.sin(Math.PI * k));
      }
      for (let i = 0; i < 3; i++) {
        const k = part(t, i * 0.14, 0.7 + i * 0.14);
        if (!k || k >= 1) continue;
        const [x, y, s] = [to.x + (i - 1) * r * 0.75, to.y + r * 0.2 - k * r * 1.3 - (i === 1 ? r * 0.3 : 0), cell * 0.1];
        this.lines.moveTo(x - s, y).lineTo(x + s, y).moveTo(x, y - s).lineTo(x, y + s).stroke({ color: bright, width: cell * 0.06, alpha: Math.sin(Math.PI * k), cap: "round" });
      }
      return true;
    }
    if (to.off) {
      // Its save made: a shield of light turns it aside.
      const by = r * (1.18 - 0.08 * t);
      this.lines.circle(to.x, to.y, by).stroke({ color: 0xdfeaff, width: cell * 0.07 * (1 - t), alpha: flash(t) });
      this.glow.put(to.x, to.y, r * 2.8, 0x9fc0ff, 0.28 * flash(t));
      return true;
    }
    // An arrow or a blade sheds no light of its own.
    const lit = look === "arrow" || look === "blade" ? 0.3 : 1;
    this.glow.put(to.x, to.y, r * (2.6 + t), c, 0.85 * lit * flash(t));
    this.glow.put(to.x, to.y, r * 1.2, bright, 0.9 * lit * flash(Math.min(1, t * 1.6)));
    this.lines.circle(to.x, to.y, r * (0.5 + 0.75 * out(t))).stroke({ color: bright, width: cell * 0.06 * (1 - t), alpha: 1 - t });
    this.sparks(to, look, cell, t, seed, 14, to.size * 0.95);
    if (look === "lightning") for (let i = 0; i < 3; i++) this.zigzag(to, { x: to.x + Math.cos(i * 2.1 + seed) * r * 1.2, y: to.y + Math.sin(i * 2.1 + seed) * r * 1.2 }, cell * 0.5, seed + i + Math.floor(t * 4), 0.8 * (1 - t), c, bright);
    return true;
  }
  private burst(p: Playing, cell: number, age: number, seed: number): boolean {
    const [c, bright] = COLORS[p.look];
    const { x, y, r } = spanOf(p, cell);
    if (p.shape === "each" || !p.shape || ((p.shape === "cone" || p.shape === "line") && !p.from)) {
      const t = age / 750;
      if (t >= 1) return false;
      for (const m of p.over) {
        // Down on each from above.
        const h = cell * 2.2;
        const down = out(part(t, 0, 0.3));
        if (p.look === "lightning") this.zigzag({ x: m.x + cell * 0.3, y: m.y - h }, m, cell, seed + Math.floor(t * 4), 1 - t, c, bright);
        else this.glow.put(m.x, m.y - h * (1 - down * 0.5) * 0.5, h * 0.9, c, 0.55 * (1 - t), 1.6, Math.PI / 2);
        this.glow.put(m.x, m.y, m.size * cell * 1.7, c, 0.6 * flash(t));
        this.sparks(m, p.look, cell, t, seed, 8, m.size * 0.6);
      }
      return true;
    }
    if (p.shape === "sphere") {
      // On its way there first, unless it goes off round its caster.
      const far = p.from ? Math.hypot(x - p.from.x, y - p.from.y) : 0;
      const fly = far > cell ? Math.min(480, (far / cell) * 34) : 0;
      if (age < fly && p.from) {
        const k = age / fly;
        for (let i = 0; i < 8; i++) {
          const b = Math.max(0, k - i * 0.035);
          this.glow.put(p.from.x + (x - p.from.x) * b, p.from.y + (y - p.from.y) * b, cell * (0.8 - i * 0.07), i < 2 ? 0xffffff : c, 0.95 - i * 0.1);
        }
        return true;
      }
      const t = (age - fly) / 950;
      if (t >= 1) return false;
      const wide = r * out(part(t, 0, 0.45));
      this.glow.put(x, y, wide * 2.9, c, 0.8 * flash(t));
      this.glow.put(x, y, wide * 1.6, bright, 0.85 * flash(Math.min(1, t * 1.7)));
      const quake = p.look === "thunder";
      for (let i = 0; i < (quake ? 3 : 1); i++) {
        const k = part(t, i * 0.14, 0.6 + i * 0.14);
        if (k > 0 && k < 1) this.lines.circle(x, y, r * out(k)).stroke({ color: bright, width: cell * 0.16 * (1 - k), alpha: 0.9 * (1 - k) });
      }
      for (let i = 0; i < this.count(quake ? 18 : 60); i++) {
        const a = i * 2.39996 + seed;
        const d = r * Math.sqrt(rand(seed, i)) * out(part(t, 0, 0.55));
        const own = part(t, 0.05 + 0.25 * rand(seed, i + 100), 0.7 + 0.3 * rand(seed, i + 200));
        if (own <= 0 || own >= 1) continue;
        // Fire curls up; cold falls as it's flung.
        const lift = p.look === "fire" ? -own * cell * 0.7 : p.look === "cold" ? own * cell * 0.25 : 0;
        this.glow.put(x + Math.cos(a) * d, y + Math.sin(a) * d + lift, cell * (0.55 + 0.7 * rand(seed, i + 300)) * (1 - own * 0.4), i % 4 ? c : bright, 0.55 * (1 - own));
      }
      return true;
    }
    // A cone or a line, from its caster towards those it's over.
    const from = p.from!;
    const t = age / 900;
    if (t >= 1) return false;
    const turn = Math.atan2(y - from.y, x - from.x);
    const long = Math.max(p.reach ?? 0, Math.max(cell * 3, ...p.over.map((m) => Math.hypot(m.x - from.x, m.y - from.y) + m.size * cell * 0.6)));
    if (p.shape === "line") {
      const end = { x: from.x + Math.cos(turn) * long, y: from.y + Math.sin(turn) * long };
      if (p.look === "lightning") for (let i = 0; i < 2; i++) this.zigzag(from, end, cell * 1.35, seed + i * 9 + Math.floor(age / 150), 1 - t, c, bright);
      else for (let i = 0; i < this.count(60); i++) this.stream(from, turn + (rand(seed, i) - 0.5) * 0.05, long, i, seed, t, cell, c, bright);
      return true;
    }
    for (let i = 0; i < this.count(90); i++) this.stream(from, turn + (rand(seed, i) - 0.5) * 0.92, long, i, seed, t, cell, c, bright);
    this.glow.put(from.x + Math.cos(turn) * cell * 0.5, from.y + Math.sin(turn) * cell * 0.5, cell * 1.8, bright, 0.6 * (1 - t));
    return true;
  }
  private stream(from: P, a: number, long: number, i: number, seed: number, t: number, cell: number, c: number, bright: number) {
    const k = part(t, rand(seed, i + 20) * 0.45, 0.5 + rand(seed, i + 20) * 0.45);
    if (k <= 0 || k >= 1) return;
    const d = long * out(k) * (0.75 + 0.25 * rand(seed, i + 60));
    this.glow.put(from.x + Math.cos(a) * d, from.y + Math.sin(a) * d, cell * (0.25 + (0.9 * d) / long) * (0.7 + 0.5 * rand(seed, i + 90)), i % 4 ? c : bright, 0.7 * (1 - k), 1.5, a);
  }
  /** A ring of signs round a caster, turning as it closes. */
  private cast(m: Mark, look: Look, cell: number, t: number): boolean {
    if (t >= 1) return false;
    const [c, bright] = COLORS[look];
    const r = m.size * cell * (0.62 + 0.14 * out(t));
    const a = Math.sin(Math.PI * Math.min(1, t * 1.1)) * 0.9;
    const turn = t * 1.6;
    this.glow.put(m.x, m.y, r * 3.4, c, 0.4 * a);
    this.lines.circle(m.x, m.y, r).stroke({ color: c, width: cell * 0.045, alpha: a }).circle(m.x, m.y, r * 1.16).stroke({ color: bright, width: cell * 0.02, alpha: a * 0.8 });
    for (let i = 0; i < 8; i++) {
      const [k, s] = [turn + (i * Math.PI) / 4, cell * 0.055];
      const [x, y] = [m.x + Math.cos(k) * r * 1.08, m.y + Math.sin(k) * r * 1.08];
      this.lines.poly(i % 2 ? [x, y - s, x + s, y, x, y + s, x - s, y] : [x, y - s, x + s, y + s, x - s, y + s]).fill({ color: bright, alpha: a });
    }
    return true;
  }

  // ---- What stays ----

  /** An area with a name that says how it moves. `s`: seconds, always the same when nothing may move. */
  private stay(l: Lain, cell: number, s: number): boolean {
    const how = staysAs(l.label);
    if (!how) return false;
    const [c, bright] = COLORS[how.look];
    const wide = l.circle ?? Math.sqrt(Math.abs(l.corners!.reduce((n, p, i) => n + p.x * l.corners![(i + 1) % l.corners!.length]!.y - l.corners![(i + 1) % l.corners!.length]!.x * p.y, 0)) / 2 / Math.PI);
    const cells = (Math.PI * wide * wide) / (cell * cell);
    const pts = (each: number, most: number) => {
      const n = Math.round(Math.min(most, Math.max(6, cells * each)));
      const key = `${n} ${l.from.x} ${l.from.y} ${l.circle} ${l.corners?.map((p) => `${p.x},${p.y}`).join()}`;
      const had = this.spots.get(l.id);
      if (had?.key === key) return had.pts;
      if (this.spots.size > 60) this.spots.clear();
      const made = spread(l, n);
      this.spots.set(l.id, { key, pts: made });
      return made;
    };
    const within = l.at ?? 1;
    const seed = seedOf(l.id);
    switch (how.as) {
      case "cloud":
      case "murk":
        pts(2.2, 110).forEach((p, i) => {
          const [a, w] = [i * 1.7, 0.25 + 0.2 * rand(seed, i)];
          const dark = how.as === "murk";
          // Each thickens and thins in its own time: that's what makes it billow.
          const thick = 0.5 + 0.5 * Math.sin(s * (0.45 + 0.4 * rand(seed, i + 3)) + i * 2.3);
          const color = dark ? (i % 4 ? 0x05030a : 0x2c2148) : i % 3 === 0 ? bright : i % 3 === 1 ? c : how.look === "poison" ? 0x2f5a22 : 0x5a6478;
          this.mist.put(p.x + Math.sin(s * w + a) * cell * 0.4, p.y + Math.cos(s * w * 0.8 + a) * cell * 0.3, cell * (1.2 + 0.7 * rand(seed, i + 6) + 0.25 * thick), color, (dark ? 0.55 + 0.45 * thick : 0.25 + 0.65 * thick) * within);
        });
        return true;
      case "fire":
        pts(9, 190).forEach((p, i) => {
          const k = (s * (0.55 + 0.4 * rand(seed, i)) + rand(seed, i + 9)) % 1;
          this.embers.put(p.x + Math.sin(k * 5 + i) * cell * 0.08, p.y - k * cell * 0.75, cell * (1.05 - k * 0.75), k < 0.25 ? bright : k < 0.6 ? c : 0xc02a10, 0.8 * Math.sin(Math.PI * Math.min(1, k + 0.12)) * within, 1.35, Math.PI / 2);
        });
        return true;
      case "tentacles":
        pts(1.5, 60).forEach((p, i) => {
          const tall = cell * (0.75 + 0.5 * rand(seed, i));
          const sway = (k: number) => Math.sin(s * (1.1 + 0.5 * rand(seed, i + 5)) + i * 2 + k * 2.6) * cell * 0.3 * k;
          const lean = (rand(seed, i + 7) - 0.5) * cell * 0.5;
          this.mist.put(p.x, p.y, cell * 0.8, 0x08060f, 0.6 * within, 1.4);
          for (const [color, thick] of [[0x07050c, 1], [0x5b4390, 0.66]] as const) {
            const [left, right]: [P[], P[]] = [[], []];
            for (let j = 0; j <= 8; j++) {
              const k = j / 8;
              const at = { x: p.x + lean * k + sway(k), y: p.y - tall * k };
              const w = cell * 0.16 * thick * (1 - k * 0.88);
              left.push({ x: at.x - w, y: at.y });
              right.unshift({ x: at.x + w, y: at.y });
            }
            this.ground.poly([...left, ...right]).fill({ color, alpha: within });
          }
        });
        return true;
      case "web": {
        // It lies still: only drawn.
        const edge = l.corners ?? Array.from({ length: 12 }, (_, i) => ({ x: l.from.x + wide * Math.cos((i * Math.PI) / 6), y: l.from.y + wide * Math.sin((i * Math.PI) / 6) }));
        const mid = { x: edge.reduce((n, p) => n + p.x, 0) / edge.length, y: edge.reduce((n, p) => n + p.y, 0) / edge.length };
        // Threads from the middle to all round, at uneven steps; and rings that sag between them.
        const rays = edge.flatMap((p, i) => {
          const q = edge[(i + 1) % edge.length]!;
          const n = Math.max(1, Math.min(5, Math.round(Math.hypot(q.x - p.x, q.y - p.y) / cell)));
          return Array.from({ length: n }, (_, j) => ((j + 0.35 * rand(seed + i, j)) / n)).map((k) => ({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k }));
        });
        const on = (r: P, k: number) => ({ x: mid.x + (r.x - mid.x) * k, y: mid.y + (r.y - mid.y) * k });
        const rings = Math.max(3, Math.min(9, Math.round((wide / cell) * 2)));
        rays.forEach((r, i) => {
          this.ground.moveTo(mid.x, mid.y).lineTo(r.x, r.y);
          const next = rays[(i + 1) % rays.length]!;
          for (let j = 1; j <= rings; j++) {
            const k = (j - 0.3 * rand(seed + j, 1)) / (rings + 0.4);
            const [a, b] = [on(r, k), on(next, k)];
            const sag = on({ x: (r.x + next.x) / 2, y: (r.y + next.y) / 2 }, k * 0.84);
            this.ground.moveTo(a.x, a.y).quadraticCurveTo(sag.x, sag.y, b.x, b.y);
          }
        });
        this.ground.stroke({ color: 0xf2f4f8, width: cell * 0.028, alpha: 0.7 * within });
        return false;
      }
      case "storm":
        pts(2.4, 130).forEach((p, i) => {
          const k = (s * (0.8 + 0.5 * rand(seed, i)) + rand(seed, i + 9)) % 1;
          this.embers.put(p.x + k * cell * 0.4, p.y + (k - 0.5) * cell * 1.1, cell * 0.17, bright, 0.85 * Math.sin(Math.PI * k) * within, 2.6, 1.2);
        });
        pts(2.4, 130).forEach((p, i) => i % 5 === 0 && this.mist.put(p.x + Math.sin(s * 0.3 + i) * cell * 0.4, p.y, cell * 2, c, 0.2 * within));
        return true;
      case "spirits":
        for (let i = 0; i < 9; i++) {
          const a = s * (0.5 + 0.12 * (i % 3)) * (i % 2 ? 1 : -1) + i * 1.9;
          const d = wide * (0.45 + 0.42 * rand(seed, i));
          for (let k = 0; k < 6; k++) {
            const b = a - k * 0.075 * (i % 2 ? 1 : -1);
            this.embers.put(l.from.x + Math.cos(b) * d, l.from.y + Math.sin(b) * d + Math.sin(s * 2 + i) * cell * 0.08, cell * (0.62 - k * 0.075), k ? c : bright, (0.75 - k * 0.11) * within);
          }
        }
        return true;
      case "light":
        this.embers.put(l.from.x, l.circle === undefined ? pts(1.2, 50)[0]!.y : l.from.y, wide * 2.7, c, (0.28 + 0.06 * Math.sin(s * 1.3)) * within);
        pts(1.2, 50).forEach((p, i) => {
          const k = (s * (0.22 + 0.2 * rand(seed, i)) + rand(seed, i + 9)) % 1;
          this.embers.put(p.x, p.y - k * cell * 0.9, cell * 0.22, bright, 0.9 * Math.sin(Math.PI * k) * within);
        });
        return true;
      case "growth":
        pts(3.2, 130).forEach((p, i) => {
          const [w, h] = [Math.sin(s * 0.9 + i) * cell * 0.07, cell * (0.3 + 0.28 * rand(seed, i))];
          const lean = (rand(seed, i + 3) - 0.5) * cell * 0.4 + w;
          this.ground.moveTo(p.x, p.y).quadraticCurveTo(p.x + lean * 0.2, p.y - h * 0.7, p.x + lean, p.y - h).stroke({ color: 0x1c2a10, width: cell * 0.075, alpha: 0.9 * within, cap: "round" });
          this.ground.moveTo(p.x, p.y).quadraticCurveTo(p.x + lean * 0.2, p.y - h * 0.7, p.x + lean, p.y - h).stroke({ color: i % 3 ? c : bright, width: cell * 0.04, alpha: within, cap: "round" });
        });
        return true;
      case "blades":
        pts(4, 40).forEach((p, i) => {
          const [a, h] = [s * (2.2 + rand(seed, i)) + i, cell * 0.2];
          const [x, y] = [p.x + Math.sin(s + i) * cell * 0.12, p.y + Math.cos(s * 0.9 + i) * cell * 0.12];
          const w = (f: number, b: number): [number, number] => [x + Math.cos(a) * f - Math.sin(a) * b, y + Math.sin(a) * f + Math.cos(a) * b];
          this.ground.poly([...w(h, 0), ...w(-h * 0.5, h * 0.22), ...w(-h * 0.5, -h * 0.22)]).fill({ color: bright, alpha: within }).stroke({ color: 0x0c1018, width: cell * 0.015, alpha: within });
        });
        return true;
    }
  }
}

import type { Cling } from "./shared/clings";
import { Container, Graphics, Sprite, Texture } from "pixi.js";
import { COLORS, gather, spanOf, staysAs, stirsAs, type Fx, type Look, type Mark, type Playing } from "./shared/fx";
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
      const p = { x: l.from.x + r * Math.cos(a), y: l.from.y + r * Math.sin(a) };
      if (!l.gone?.(p)) pts.push(p);
    }
    return pts;
  }
  const c = l.corners!;
  const [x0, x1, y0, y1] = [Math.min(...c.map((p) => p.x)), Math.max(...c.map((p) => p.x)), Math.min(...c.map((p) => p.y)), Math.max(...c.map((p) => p.y))];
  for (let i = 0; i < n * 8 && pts.length < n; i++) {
    const p = { x: x0 + even(i + seed, 2) * (x1 - x0), y: y0 + even(i + seed, 3) * (y1 - y0) };
    if (inside(c, p) && !l.gone?.(p)) pts.push(p);
  }
  return pts;
}
function inside(c: readonly P[], p: P) {
  let is = false;
  for (let i = 0, j = c.length - 1; i < c.length; j = i++) if (c[i]!.y > p.y !== c[j]!.y > p.y && p.x < ((c[j]!.x - c[i]!.x) * (p.y - c[i]!.y)) / (c[j]!.y - c[i]!.y) + c[i]!.x) is = !is;
  return is;
}

/** Somebody with something of a spell's on them. */
export interface Clinging { id: string; x: number; y: number; size: number; all: Cling[] }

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
  /** Squares that burn, by area: where, and since when; and those that have just burnt away. */
  private readonly fires = new Map<string, Map<string, P & { at: number }>>();
  private ashes: (P & { at: number })[] = [];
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
  draw(cell: number, areas: readonly Lain[], still: boolean, clinging: readonly Clinging[] = []): { bursting: boolean; alive: boolean } {
    const now = performance.now();
    const took = now - this.last;
    this.last = now;
    if (this.playing.length && took < 400) this.plenty = Math.max(0.3, Math.min(1, this.plenty + (took > 34 ? -0.06 : 0.02)));
    this.lines.clear();
    this.ground.clear();
    let alive = false;
    if (this.on) {
      for (const a of areas) alive = this.stay(a, cell, still ? 0 : now / 1000) || alive;
      alive = this.burning(areas, cell, now, still) || alive;
      for (const c of clinging) for (const k of c.all) alive = this.cling(c, k, cell, still ? 0.6 : now / 1000) || alive;
      this.playing = this.playing.filter((p) => this.play(p, cell, now - p.at, still));
    } else this.playing = [];
    for (const s of [this.mist, this.embers, this.glow]) s.done();
    return { bursting: this.playing.length > 0 || this.ashes.length > 0, alive: alive && !still };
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
      case "strike": {
        const more = p.act === "bolt" ? this.bolt(p, cell, age, seed) : this.strike(p, cell, age / 480, seed);
        const lands = p.act === "strike" || !p.from ? 130 : Math.min(620, Math.max(200, (Math.hypot(p.to!.x - p.from.x, p.to!.y - p.from.y) / cell) * 36));
        const grand = p.crit ? this.crit(p.to!, cell, (age - lands) / 850, seed) : p.fumble && p.from ? this.fumble(p.from, cell, age / 800, seed) : false;
        return more || grand;
      }
      case "burst":
        return this.burst(p, cell, age, seed);
      case "land":
        return this.land(p.to!, p.look, cell, age / (p.look === "heal" ? 1300 : 700), seed);
      case "cast":
        return this.cast(p.from!, p.look, cell, age / 850);
      case "power":
        return this.power(p.from!, p.style ?? "arcane", p.look, cell, age / 1150, seed);
      case "sneak":
        return this.sneak(p, cell, age, seed);
      case "smite":
        return this.smite(p, cell, age, seed);
    }
  }
  /** A feature or an item used, on who used it. */
  private power(m: Mark, style: NonNullable<Fx["style"]>, look: Look, cell: number, t: number, seed: number): boolean {
    if (t >= 1) return false;
    const [c, bright] = COLORS[look];
    const r = m.size * cell * 0.5;
    const a = Math.sin(Math.PI * Math.min(1, t * 1.05));
    switch (style) {
      case "arcane":
        this.cast(m, look, cell, t);
        break;
      case "speed":
        // Round it and round again, faster than the eye; then streaks behind.
        for (let i = 0; i < 3; i++)
          for (let k = 0; k < 14; k++) {
            const b = out(t) * 15 + (i * Math.PI * 2) / 3 - k * 0.11;
            this.glow.put(m.x + Math.cos(b) * r * 1.25, m.y + Math.sin(b) * r * 1.25, cell * (0.34 - k * 0.018), k < 3 ? 0xffffff : 0xffd58a, a * (0.9 - k * 0.06), 1.8, b + Math.PI / 2);
          }
        for (let i = 0; i < 7; i++) {
          const k = part(t, 0.1 + i * 0.05, 0.6 + i * 0.05);
          if (!k || k >= 1) continue;
          const [y, l] = [m.y + (i - 3) * r * 0.3, r * (0.9 + rand(seed, i))];
          this.lines.moveTo(m.x - r * 0.9 - k * r * 1.3, y).lineTo(m.x - r * 0.9 - k * r * 1.3 - l * (1 - k), y).stroke({ color: 0xffe9bd, width: cell * 0.04, alpha: 1 - k, cap: "round" });
        }
        break;
      case "rage":
        this.glow.put(m.x, m.y, r * 4, 0xff2a10, 0.6 * a);
        for (let i = 0; i < 2; i++) {
          const k = part(t, i * 0.2, 0.6 + i * 0.2);
          if (k > 0 && k < 1) this.lines.circle(m.x, m.y, r * (0.8 + out(k) * 1.1)).stroke({ color: 0xff4a20, width: cell * 0.12 * (1 - k), alpha: 1 - k });
        }
        for (let i = 0; i < this.count(34); i++) {
          const k = part(t, rand(seed, i) * 0.45, 0.55 + rand(seed, i) * 0.45);
          if (!k || k >= 1) continue;
          const b = rand(seed, i + 30) * Math.PI * 2;
          this.glow.put(m.x + Math.cos(b) * r, m.y + Math.sin(b) * r * 0.8 - k * r * 1.7, cell * (0.5 - k * 0.35), i % 3 ? 0xff5a1a : 0xffd070, 1 - k, 1.7, Math.PI / 2);
        }
        break;
      case "wings":
        this.glow.put(m.x, m.y, r * 3, c, 0.4 * a);
        for (const s of [-1, 1])
          for (let i = 0; i < 6; i++) {
            const [open, l] = [out(part(t, 0, 0.45)), r * (2.1 - i * 0.22)];
            const b = -0.95 * open + i * 0.27 * open + 0.12 * Math.sin(t * 14) * open;
            const [x, y] = [m.x + s * r * 0.45, m.y - r * 0.1];
            const [ex, ey] = [x + s * Math.cos(b) * l, y + Math.sin(b) * l];
            for (const [color, w, al] of [[c, 0.15, 0.45], [bright, 0.06, 0.95]] as const) this.lines.moveTo(x, y).quadraticCurveTo(x + s * Math.cos(b - 0.5) * l * 0.6, y + Math.sin(b - 0.5) * l * 0.6, ex, ey).stroke({ color, width: cell * w, alpha: al * a, cap: "round" });
          }
        break;
      case "ward": {
        const by = r * (1.05 + 0.25 * out(t));
        this.glow.put(m.x, m.y, by * 2.9, c, 0.45 * a);
        this.lines.circle(m.x, m.y, by).fill({ color: c, alpha: 0.13 * a }).stroke({ color: bright, width: cell * 0.06, alpha: a });
        for (let i = 0; i < 6; i++) {
          const b = (i * Math.PI) / 3 + t * 0.8;
          const [x, y, s] = [m.x + Math.cos(b) * by * 0.55, m.y + Math.sin(b) * by * 0.55, by * 0.29];
          this.lines.poly(Array.from({ length: 6 }, (_, k) => [x + Math.cos((k * Math.PI) / 3 + b) * s, y + Math.sin((k * Math.PI) / 3 + b) * s]).flat()).stroke({ color: bright, width: cell * 0.022, alpha: 0.7 * a * part(t, i * 0.05, i * 0.05 + 0.2) });
        }
        break;
      }
      case "holy":
        this.glow.put(m.x, m.y, r * 4, c, 0.6 * a);
        for (let i = 0; i < 12; i++) {
          const [b, l] = [(i * Math.PI) / 6 + t * 0.7, r * (i % 2 ? 1.75 : 2.3) * out(part(t, 0, 0.5))];
          this.lines.poly([m.x + Math.cos(b - 0.09) * r, m.y + Math.sin(b - 0.09) * r, m.x + Math.cos(b) * (r + l * 0.6), m.y + Math.sin(b) * (r + l * 0.6), m.x + Math.cos(b + 0.09) * r, m.y + Math.sin(b + 0.09) * r]).fill({ color: bright, alpha: 0.75 * a });
        }
        this.sparks(m, "radiant", cell, t, seed, 14, m.size * 1.2);
        break;
      case "shadow":
        for (let i = 0; i < 16; i++) {
          const b = i * 2.4 + t * 3;
          const d = r * (0.3 + 0.95 * out(t) * (0.5 + 0.5 * rand(seed, i)));
          this.lines.circle(m.x + Math.cos(b) * d, m.y + Math.sin(b) * d, r * (0.5 - 0.2 * t)).fill({ color: 0x0c0818, alpha: 0.32 * a });
        }
        for (let i = 0; i < this.count(14); i++) {
          const b = -t * 4 + i * 0.9;
          this.glow.put(m.x + Math.cos(b) * r * (0.8 + 0.6 * t), m.y + Math.sin(b) * r * (0.8 + 0.6 * t), cell * 0.2, 0x9a74ff, 0.8 * a);
        }
        break;
      case "blade": {
        // A blade raised, and a gleam that runs up it.
        const up = out(part(t, 0, 0.3));
        const [x, y, l] = [m.x + r * 0.95, m.y + r * 0.7, r * 2.1 * up];
        const w = cell * 0.075;
        if (look === "fire") for (let i = 0; i < this.count(20); i++) this.glow.put(x + Math.sin(i * 3 + t * 20) * cell * 0.07, y - (l * i) / 20 - rand(seed, i) * cell * 0.12, cell * 0.36, i % 3 ? c : bright, 0.8 * a);
        else this.glow.put(x, y - l / 2, l * 0.8, 0xbfd2ff, 0.5 * a, 1.9, Math.PI / 2);
        this.lines.poly([x - w, y, x - w, y - l * 0.86, x, y - l, x + w, y - l * 0.86, x + w, y]).fill({ color: 0xf0f4ff, alpha: a }).stroke({ color: 0x0c1018, width: cell * 0.02, alpha: a });
        this.lines.moveTo(x - w * 2.8, y).lineTo(x + w * 2.8, y).moveTo(x, y).lineTo(x, y + r * 0.35).stroke({ color: 0xd9a93e, width: cell * 0.06, alpha: a, cap: "round" });
        const g = part(t, 0.3, 0.7);
        if (g > 0 && g < 1) this.glow.put(x, y - l * g, cell * 0.8, 0xffffff, Math.sin(Math.PI * g));
        break;
      }
    }
    return true;
  }
  /** Out of the shadows: the more it hurt, the more blades, the wider and the darker. */
  private sneak(p: Playing, cell: number, age: number, seed: number): boolean {
    const [to, tier] = [p.to!, p.tier ?? 1];
    const cuts = [1, 2, 3, 4, 6, 9, 14][tier - 1]!;
    const each = tier > 5 ? 60 : 85;
    const ms = 480 + 130 * tier;
    const t = age / ms;
    if (t >= 1) return false;
    const r = to.size * cell * (0.5 + 0.09 * tier);
    const a = Math.sin(Math.PI * Math.min(1, t * 1.05));
    for (let i = 0; i < 5 + tier * 2; i++) {
      const b = i * 2.4 + seed - t * 2;
      const d = r * (1.35 - 0.75 * out(t)) * (0.55 + 0.45 * rand(seed, i));
      this.lines.circle(to.x + Math.cos(b) * d, to.y + Math.sin(b) * d, r * 0.42).fill({ color: 0x08050f, alpha: (0.2 + 0.03 * tier) * a });
    }
    for (let i = 0; i < cuts; i++) {
      const k = (age - 60 - i * each) / 260;
      if (k <= 0 || k >= 1) continue;
      const b = (cuts === 1 ? -0.8 : -0.8 + i * 2.05) + rand(seed, i) * 0.5;
      const off = cuts > 2 ? (rand(seed, i + 9) - 0.5) * r * 0.9 : 0;
      const l = r * (1.25 + 0.3 * rand(seed, i + 5));
      const [cos, sin] = [Math.cos(b), Math.sin(b)];
      const w = (f: number, s: number): [number, number] => [to.x - sin * off + cos * f - sin * s, to.y + cos * off + sin * f + cos * s];
      const [head, tail] = [-l + 2 * l * out(part(k, 0, 0.45)), -l + 2 * l * part(k, 0.35, 1)];
      const mid = (head + tail) / 2;
      const wide = cell * (0.1 + 0.018 * tier) * (1 - k * 0.5);
      this.lines.poly([...w(tail, 0), ...w(mid, wide * 1.7), ...w(head, 0), ...w(mid, -wide * 1.7)]).fill({ color: 0xb0122e, alpha: 0.75 * (1 - k * 0.4) });
      this.lines.poly([...w(tail, 0), ...w(mid, wide * 0.6), ...w(head, 0), ...w(mid, -wide * 0.6)]).fill({ color: 0xfff2f2, alpha: 1 - k * 0.3 });
      this.glow.put(...w(head, 0), cell * 0.55, 0xff5a70, 0.8 * (1 - k));
    }
    if (tier >= 3) {
      const k = part(t, 0.35, 1);
      if (k > 0 && k < 1) this.lines.circle(to.x, to.y, r * (0.6 + out(k) * (0.5 + 0.14 * tier))).stroke({ color: tier >= 6 ? 0x9a5cff : 0xe0304a, width: cell * 0.03 * tier * (1 - k), alpha: 1 - k });
    }
    const s = part(t, 0.15, 1);
    for (let i = 0; i < this.count(6 + tier * 6); i++) {
      const b = rand(seed, i + 60) * Math.PI * 2;
      const d = out(s) * r * (0.6 + 0.8 * rand(seed, i + 90));
      this.glow.put(to.x + Math.cos(b) * d, to.y + Math.sin(b) * d, cell * (0.14 + 0.02 * tier) * (1 - s * 0.5), i % 3 ? 0xd01f3c : 0xffb0ba, 1 - s, 2.4, b);
    }
    if (tier >= 5) this.glow.put(to.x, to.y, r * 3.2, 0x7a1fd0, 0.5 * a);
    return true;
  }
  /** A pillar of light on it: taller, brighter and with more rays the more it hurt. */
  private smite(p: Playing, cell: number, age: number, seed: number): boolean {
    const [to, tier] = [p.to!, p.tier ?? 1];
    const t = age / (650 + 110 * tier);
    if (t >= 1) return false;
    const [c, bright] = COLORS[p.look];
    const r = to.size * cell * 0.5;
    const down = out(part(t, 0, 0.18));
    const a = 1 - part(t, 0.35, 1);
    const [h, w] = [cell * (2 + 0.45 * tier), r * (0.35 + 0.07 * tier)];
    const top = to.y - h;
    const low = top + h * down;
    for (const [color, k, al] of [[c, 1.5, 0.3], [c, 1, 0.45], [bright, 0.45, 0.9]] as const) this.lines.poly([to.x - w * k * 0.7, top, to.x + w * k * 0.7, top, to.x + w * k, low, to.x - w * k, low]).fill({ color, alpha: al * a });
    if (down < 1) return true;
    const k = part(t, 0.15, 1);
    this.glow.put(to.x, to.y, r * (3 + 0.5 * tier), c, 0.85 * a);
    this.glow.put(to.x, to.y, r * 1.5, bright, 0.9 * a);
    this.lines.circle(to.x, to.y, r * (0.5 + out(k) * (0.7 + 0.16 * tier))).stroke({ color: bright, width: cell * 0.09 * (1 - k), alpha: 1 - k });
    for (let i = 0; i < 4 + tier * 2; i++) {
      const b = (i * Math.PI * 2) / (4 + tier * 2) + 0.2;
      const [d0, d1] = [r * (0.4 + out(k)), r * (0.7 + out(k) * (1 + 0.17 * tier))];
      this.lines.moveTo(to.x + Math.cos(b) * d0, to.y + Math.sin(b) * d0).lineTo(to.x + Math.cos(b) * d1, to.y + Math.sin(b) * d1).stroke({ color: bright, width: cell * 0.05, alpha: (1 - k) * 0.9, cap: "round" });
    }
    this.sparks(to, p.look, cell, k, seed, 8 + tier * 5, to.size * (0.7 + 0.12 * tier));
    return true;
  }
  /** A natural 20: a star of gold bursts over it. */
  private crit(to: Mark, cell: number, t: number, seed: number): boolean {
    if (t >= 1) return false;
    if (t < 0) return true;
    const r = to.size * cell * 0.5;
    const wide = r * (0.8 + 1.1 * out(t));
    this.lines.poly(Array.from({ length: 16 }, (_, i) => ((b, d) => [to.x + Math.cos(b) * d, to.y + Math.sin(b) * d])((i * Math.PI) / 8 + 0.2, i % 2 ? wide * 0.52 : wide)).flat()).stroke({ color: 0xffd45e, width: cell * 0.09 * (1 - t), alpha: 1 - t, join: "round" });
    this.glow.put(to.x, to.y, r * 4, 0xffc23a, 0.8 * flash(t));
    this.sparks(to, "radiant", cell, t, seed + 5, 22, to.size * 1.25);
    return true;
  }
  /** A natural 1: a puff of dust at who fumbled it. */
  private fumble(m: Mark, cell: number, t: number, seed: number): boolean {
    if (t >= 1) return false;
    for (let i = 0; i < 9; i++) {
      const b = rand(seed, i) * Math.PI * 2;
      const d = m.size * cell * (0.3 + 0.4 * out(t) * rand(seed, i + 3));
      this.lines.circle(m.x + Math.cos(b) * d, m.y + Math.sin(b) * d - t * cell * 0.15, cell * (0.1 + 0.12 * t)).fill({ color: 0xb5a78f, alpha: 0.5 * (1 - t) });
    }
    return true;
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

  /** An aura with no way of its own: it breathes, and something small goes about in it. Never much: it's always there. */
  private stir(l: Lain, wide: number, color: number, cell: number, s: number): boolean {
    const how = stirsAs(l.label ?? "");
    const seed = seedOf(l.id);
    const { x, y } = l.from;
    // Those always there are fainter, but still there.
    const at = Math.min(1, (l.at ?? 1) * 1.35);
    const breath = 0.5 + 0.5 * Math.sin(s * 0.9 + seed);
    this.embers.put(x, y, wide * 2.5, color, (0.07 + 0.05 * breath) * at);
    this.ground.circle(x, y, wide * (0.985 - 0.02 * breath)).stroke({ color, width: cell * 0.05, alpha: (0.12 + 0.22 * breath) * at });
    const n = Math.round(Math.min(26, Math.max(9, (wide / cell) * 4)));
    for (let i = 0; i < n; i++) {
      const [a0, r0, own] = [i * 2.39996 + seed, Math.sqrt((i + 0.5) / n), rand(seed, i)];
      if (how === "wind") {
        const [dir, d] = [i % 4 ? 1 : -1, wide * (0.55 + 0.42 * own)];
        const b = a0 + dir * s * (0.5 + 0.35 * own);
        for (let k = 0; k < 5; k++) this.embers.put(x + Math.cos(b - dir * k * 0.09) * d, y + Math.sin(b - dir * k * 0.09) * d, cell * (0.24 - k * 0.03), color, (0.44 - k * 0.08) * at, 2, b + Math.PI / 2);
      } else if (how === "mist") {
        const b = a0 + s * 0.09 * (i % 2 ? 1 : -1);
        const d = wide * (0.62 + 0.3 * own);
        this.mist.put(x + Math.cos(b) * d, y + Math.sin(b) * d, cell * (1 + 0.5 * own), color, (0.1 + 0.12 * Math.sin(s * 0.6 + i * 2) ** 2) * at, 1.5, b + Math.PI / 2);
      } else if (how === "stars") {
        const tw = Math.max(0, Math.sin(s * (0.7 + 0.6 * own) + i * 2.1)) ** 2;
        const [px, py, z] = [x + Math.cos(a0) * r0 * wide * 0.94, y + Math.sin(a0) * r0 * wide * 0.94, cell * (0.09 + 0.1 * own) * (0.5 + tw)];
        this.embers.put(px, py, cell * 0.36, color, 0.7 * tw * at);
        this.ground.moveTo(px - z, py).lineTo(px + z, py).moveTo(px, py - z).lineTo(px, py + z).stroke({ color: 0xffffff, width: cell * 0.025, alpha: 0.85 * tw * at, cap: "round" });
      } else if (how === "runes") {
        if (i >= 12) break;
        const b = (i * Math.PI) / 6 + s * 0.12;
        const [px, py, z] = [x + Math.cos(b) * wide * 0.93, y + Math.sin(b) * wide * 0.93, cell * 0.12];
        const glow = 0.35 + 0.65 * Math.max(0, Math.sin(s * 1.1 - i * 0.52));
        this.ground.poly(i % 2 ? [px, py - z, px + z, py, px, py + z, px - z, py] : [px, py - z, px + z, py + z * 0.8, px - z, py + z * 0.8]).stroke({ color, width: cell * 0.03, alpha: 0.9 * glow * at });
        this.embers.put(px, py, cell * 0.5, color, 0.4 * glow * at);
      } else {
        const k = (s * (0.13 + 0.12 * own) + rand(seed, i + 9)) % 1;
        this.embers.put(x + Math.cos(a0) * r0 * wide * 0.95 + Math.sin(s + i) * cell * 0.08, y + Math.sin(a0) * r0 * wide * 0.95 - k * cell * 0.7, cell * (0.15 + 0.1 * own), color, 0.95 * Math.sin(Math.PI * k) * at);
      }
    }
    return true;
  }
  /** What a spell left on somebody: round their token, never over their face. */
  private cling(t: Clinging, k: Cling, cell: number, s: number): boolean {
    const [c, bright] = COLORS[k.look];
    const seed = seedOf(t.id + k.way);
    const r = (t.size * cell) / 2;
    const u = Math.min(cell, r * 2);
    const rim = (a: number, d = 0.98) => ({ x: t.x + Math.cos(a) * r * d, y: t.y + Math.sin(a) * r * d });
    const n = Math.round((7 + 5 * t.size) * Math.max(0.6, this.plenty));
    const beat = 0.5 + 0.5 * Math.sin(s * 2.2 + seed);
    const halo = (color: number, alpha: number) => {
      this.lines.circle(t.x, t.y, r * 1.02).stroke({ color, width: u * 0.045, alpha: alpha * (0.5 + 0.5 * beat) });
      for (let i = 0; i < 12; i++) ((p) => this.glow.put(p.x, p.y, u * 0.5, color, alpha * 0.28 * (0.6 + 0.4 * beat)))(rim((i / 12) * Math.PI * 2));
    };
    if (k.way === "glitter" || k.way === "blessed") {
      const calm = k.way === "blessed" ? 0.5 : 1;
      halo(c, 0.8 * calm);
      for (let i = 0; i < n * 2 * calm; i++) {
        const a = i * 2.39996 + seed + s * 0.25;
        const tw = Math.max(0, Math.sin(s * (1.6 + rand(seed, i)) + i * 1.7)) ** 3;
        const p = rim(a, 0.82 + 0.34 * rand(seed, i + 7));
        const z = u * (0.05 + 0.07 * rand(seed, i + 3)) * (0.4 + tw);
        this.glow.put(p.x, p.y, u * 0.3, bright, 0.8 * tw * calm);
        this.lines.moveTo(p.x - z, p.y).lineTo(p.x + z, p.y).moveTo(p.x, p.y - z).lineTo(p.x, p.y + z).stroke({ color: 0xffffff, width: u * 0.022, alpha: 0.95 * tw, cap: "round" });
      }
    } else if (k.way === "frost") {
      halo(c, 0.6);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand(seed, i) * 0.3;
        const [p, q] = [rim(a, 1.04), rim(a + (rand(seed, i + 5) - 0.5) * 0.16, 0.74 + 0.12 * rand(seed, i + 9))];
        this.lines.moveTo(p.x, p.y).lineTo(q.x, q.y).stroke({ color: bright, width: u * 0.035, alpha: 0.75, cap: "round" });
        const d = (s * 0.25 + rand(seed, i + 30)) % 1;
        const f = rim(a + 0.3, 0.7 + 0.4 * rand(seed, i + 12));
        this.glow.put(f.x, f.y + (d - 0.5) * u * 0.5, u * 0.14, bright, 0.9 * Math.sin(Math.PI * d));
      }
    } else if (k.way === "hand") {
      // Fingers of bone, holding on.
      halo(c, 0.5);
      const a = seed + Math.sin(s * 0.8) * 0.08;
      for (let i = 0; i < 5; i++) {
        const b = a + (i - 2) * 0.27;
        const [p, m, q] = [rim(b, 1.18), rim(b + 0.03, 0.96), rim(b + 0.06, 0.7 + (i === 0 || i === 4 ? 0.12 : 0) - 0.03 * beat)];
        this.lines.moveTo(p.x, p.y).lineTo(m.x, m.y).lineTo(q.x, q.y).stroke({ color: 0x10180f, width: u * 0.095, alpha: 0.55, cap: "round", join: "round" }).moveTo(p.x, p.y).lineTo(m.x, m.y).lineTo(q.x, q.y).stroke({ color: bright, width: u * 0.055, alpha: 0.9, cap: "round", join: "round" });
      }
      for (let i = 0; i < n; i++) ((d, p) => this.mist.put(p.x, p.y - d * u * 0.35, u * 0.35, c, 0.35 * Math.sin(Math.PI * d)))((s * 0.3 + rand(seed, i)) % 1, rim(rand(seed, i + 4) * 6.28));
    } else if (k.way === "arcs") {
      const beatAt = Math.floor(s * 7);
      for (let i = 0; i < 4; i++) {
        if (rand(seed + beatAt, i) < 0.35) continue;
        const a = rand(seed + beatAt, i + 9) * Math.PI * 2;
        for (let j = 0; j <= 5; j++) {
          const p = rim(a + j * 0.13, 0.95 + (rand(seed + beatAt, i * 9 + j) - 0.5) * 0.24);
          if (j) this.lines.lineTo(p.x, p.y);
          else this.lines.moveTo(p.x, p.y);
          if (j === 2) this.glow.put(p.x, p.y, u * 0.55, c, 0.7);
        }
        this.lines.stroke({ color: bright, width: u * 0.035, alpha: 0.95, cap: "round", join: "round" });
      }
    } else if (k.way === "mind") {
      for (let i = 0; i < 3; i++) {
        const a = seed + s * 0.7 + (i * Math.PI * 2) / 3;
        const p = rim(a, 0.98);
        for (let j = 0; j <= 14; j++) {
          const [b, d] = [j * 0.62 - s * 2, u * 0.011 * j];
          const q = { x: p.x + Math.cos(b) * d, y: p.y + Math.sin(b) * d };
          if (j) this.lines.lineTo(q.x, q.y);
          else this.lines.moveTo(q.x, q.y);
        }
        this.lines.stroke({ color: bright, width: u * 0.03, alpha: 0.85, cap: "round" });
        this.glow.put(p.x, p.y, u * 0.6, c, 0.5);
      }
    } else if (k.way === "drip" || k.way === "flames" || k.way === "shadow") {
      if (k.way !== "drip") halo(c, 0.5);
      for (let i = 0; i < n * 1.6; i++) {
        const d = (s * (0.35 + 0.35 * rand(seed, i)) + rand(seed, i + 8)) % 1;
        const p = rim(rand(seed, i + 15) * Math.PI * 2, 0.9 + 0.14 * rand(seed, i + 25));
        const a = Math.sin(Math.PI * d);
        if (k.way === "drip") (this.glow.put(p.x, p.y + d * u * 0.28, u * 0.17, d < 0.5 ? bright : c, a), i % 3 ? undefined : this.mist.put(p.x, p.y - d * u * 0.3, u * 0.3, c, 0.3 * a));
        else if (k.way === "flames") this.glow.put(p.x, p.y - d * u * 0.4, u * (0.36 - 0.22 * d), d < 0.3 ? 0xffe08a : d < 0.65 ? 0xff7a1f : 0xc02a10, 0.9 * a, 1.5, Math.PI / 2);
        else this.mist.put(p.x, p.y - d * u * 0.25, u * 0.4, i % 2 ? 0x2a1640 : c, 0.5 * a);
      }
    } else {
      // Slow: the hands of a clock that hardly go.
      for (let i = 0; i < 12; i++) ((p, q) => this.lines.moveTo(p.x, p.y).lineTo(q.x, q.y).stroke({ color: bright, width: u * 0.03, alpha: 0.35 + 0.5 * Math.max(0, Math.cos(s * 0.5 - (i * Math.PI) / 6)), cap: "round" }))(rim((i * Math.PI) / 6, 1.06), rim((i * Math.PI) / 6, 0.92));
    }
    return true;
  }
  /** Squares on fire: they flare up as they catch, burn, and leave ash as they go. */
  private burning(areas: readonly Lain[], cell: number, now: number, still: boolean): boolean {
    const s = still ? 0 : now / 1000;
    for (const [id, had] of this.fires) {
      const a = areas.find((x) => x.id === id);
      const on = new Set(a?.fire?.map((f) => f.key));
      // Out, and not because it was put out: what was there is gone.
      for (const [k, p] of had)
        if (!on.has(k)) {
          had.delete(k);
          if (!still && (!a || a.gone?.(p))) this.ashes.push({ x: p.x, y: p.y, at: now });
        }
      if (!had.size) this.fires.delete(id);
    }
    let any = false;
    for (const a of areas) {
      if (!a.fire?.length) continue;
      any = true;
      const had = this.fires.get(a.id) ?? new Map<string, P & { at: number }>();
      this.fires.set(a.id, had);
      for (const f of a.fire) {
        if (!had.has(f.key)) had.set(f.key, { x: f.x, y: f.y, at: now });
        const seed = seedOf(f.key + a.id);
        const since = still ? 9999 : now - had.get(f.key)!.at;
        const up = part(since, 0, 500);
        const flare = still ? 0 : 1 - part(since, 0, 700);
        this.ground.rect(f.x - cell / 2, f.y - cell / 2, cell, cell).fill({ color: 0x1a0b04, alpha: 0.42 * up });
        this.ground.rect(f.x - cell * 0.46, f.y - cell * 0.46, cell * 0.92, cell * 0.92).stroke({ color: 0xff8a2a, width: cell * 0.05, alpha: (0.55 + 0.25 * Math.sin(s * 5 + seed)) * up });
        this.embers.put(f.x, f.y, cell * (1.7 + 0.15 * Math.sin(s * 7 + seed)), 0xff6a1f, 0.5 * up);
        if (flare > 0) this.glow.put(f.x, f.y, cell * 2.6, 0xffc060, 0.9 * flare);
        const n = Math.max(6, Math.round((a.fire.length > 30 ? 8 : 16) * this.plenty));
        for (let i = 0; i < n; i++) {
          const k = (s * (0.7 + 0.5 * rand(seed, i)) + rand(seed, i + 9)) % 1;
          const [x, y] = [f.x + (rand(seed, i + 20) - 0.5) * cell * 0.85, f.y + (rand(seed, i + 40) - 0.35) * cell * 0.8];
          this.embers.put(x + Math.sin(k * 6 + i) * cell * 0.07, y - k * cell * 0.85, cell * (0.62 - k * 0.45) * (0.5 + 0.5 * up), k < 0.25 ? 0xffe08a : k < 0.6 ? 0xff7a1f : 0xc02a10, 0.95 * Math.sin(Math.PI * Math.min(1, k + 0.12)) * up, 1.5, Math.PI / 2);
          // Some of it licks over whoever stands there, lower down: they're in it, not on it.
          if (i % 3 === 0) this.glow.put(x, f.y + cell * 0.46 - k * cell * 0.55, cell * (0.42 - k * 0.3), k < 0.3 ? 0xffd070 : 0xff7a1f, 0.7 * Math.sin(Math.PI * k) * up, 1.6, Math.PI / 2);
        }
      }
    }
    this.ashes = this.ashes.filter((p) => {
      const t = (now - p.at) / 1500;
      if (t >= 1) return false;
      const seed = seedOf(`${p.x} ${p.y}`);
      this.glow.put(p.x, p.y, cell * 1.6 * (1 - t), 0xff5a1a, 0.6 * (1 - t) ** 3);
      for (let i = 0; i < this.count(20); i++) {
        const [a, d] = [rand(seed, i) * Math.PI * 2, cell * (0.15 + 0.6 * out(t) * rand(seed, i + 30))];
        const y = p.y + Math.sin(a) * d - t * cell * (0.3 + 0.8 * rand(seed, i + 60));
        if (i % 3) this.mist.put(p.x + Math.cos(a) * d, y, cell * (0.35 + 0.5 * t), 0x3a3634, 0.5 * (1 - t));
        else this.glow.put(p.x + Math.cos(a) * d, y, cell * 0.14, 0xff8a3a, 1 - t);
      }
      return true;
    });
    return any;
  }
  /** An area with a name that says how it moves. `s`: seconds, always the same when nothing may move. */
  private stay(l: Lain, cell: number, s: number): boolean {
    const how = staysAs(l.label);
    if (!how) return l.color !== undefined && l.circle !== undefined ? this.stir(l, l.circle, l.color, cell, s) : false;
    const [c, bright] = COLORS[how.look];
    const wide = l.circle ?? Math.sqrt(Math.abs(l.corners!.reduce((n, p, i) => n + p.x * l.corners![(i + 1) % l.corners!.length]!.y - l.corners![(i + 1) % l.corners!.length]!.x * p.y, 0)) / 2 / Math.PI);
    const cells = (Math.PI * wide * wide) / (cell * cell);
    const pts = (each: number, most: number) => {
      const n = Math.round(Math.min(most, Math.max(6, cells * each)));
      const key = `${l.broken ?? ""} ${n} ${l.from.x} ${l.from.y} ${l.circle} ${l.corners?.map((p) => `${p.x},${p.y}`).join()}`;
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
        // Where squares of it are gone, its threads are cut.
        const { gone } = l;
        const thread = (from: P, to: P, via?: P) => {
          if (!gone) return void (via ? this.ground.moveTo(from.x, from.y).quadraticCurveTo(via.x, via.y, to.x, to.y) : this.ground.moveTo(from.x, from.y).lineTo(to.x, to.y));
          const n = Math.max(2, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / (cell / 7)));
          const at = (k: number) => (via ? { x: (1 - k) ** 2 * from.x + 2 * k * (1 - k) * via.x + k * k * to.x, y: (1 - k) ** 2 * from.y + 2 * k * (1 - k) * via.y + k * k * to.y } : { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k });
          for (let i = 0; i < n; i++) {
            const [p, q] = [at(i / n), at((i + 1) / n)];
            if (!gone(at((i + 0.5) / n))) this.ground.moveTo(p.x, p.y).lineTo(q.x, q.y);
          }
        };
        rays.forEach((r, i) => {
          thread(mid, r);
          const next = rays[(i + 1) % rays.length]!;
          for (let j = 1; j <= rings; j++) {
            const k = (j - 0.3 * rand(seed + j, 1)) / (rings + 0.4);
            const [a, b] = [on(r, k), on(next, k)];
            const sag = on({ x: (r.x + next.x) / 2, y: (r.y + next.y) / 2 }, k * 0.84);
            thread(a, b, sag);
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

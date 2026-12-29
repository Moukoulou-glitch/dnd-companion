import { clears, shade, sight, splitWalls, type Point, type Polygon, type View, type Wall as Side } from "./vision";
import { FLAT, covered, feetOf, type Zone } from "./ground";
import { hidden, hillsOf, overHills, reliefOf, type Hill, type Relief } from "./hills";
import { MAN_FEET, feetToPx } from "./tall";
import { blocks, type Wall } from "./walls";

/** What's in sight of a point of a scene, worked out once for each place and each change of the walls. */
export class Eyes {
  private key = "";
  private sides: Side[] = [];
  private walls: Wall[] = [];
  /** Those that may be seen over, whole; how high each of them is, once, the lowest first. */
  private low: Side[] = [];
  private tops: number[] = [];
  private cell = 100;
  private hills: Hill[] = [];
  private relief: Relief[] = [];
  private readonly areas = new Map<string, Polygon>();
  private readonly views = new Map<string, View>();

  /** Which scene, and its walls when they aren't the ones already here. */
  at(scene: string, edition: number | string, map: { width: number; height: number }, read: () => Wall[], /** The grid's: heights are in feet. */ cell = 100, zones: readonly Zone[] = []): this {
    const key = `${scene} ${edition} ${cell}`;
    if (key === this.key) return this;
    this.key = key;
    this.walls = read();
    this.cell = cell;
    this.areas.clear();
    this.views.clear();
    this.known.clear();
    this.big.clear();
    const { width: w, height: h } = map;
    // Nothing's seen past the map's own edge.
    const all = blocks(this.walls, cell, zones.length ? feetOf(zones) : FLAT);
    this.hills = hillsOf(zones, cell);
    this.relief = reliefOf(zones, cell);
    this.low = all.filter((s) => s.top !== undefined);
    this.tops = [...new Set(this.low.map((s) => s.top!))].sort((a, b) => a - b);
    this.sides = splitWalls([...all, { ax: 0, ay: 0, bx: w, by: 0 }, { ax: w, ay: 0, bx: w, by: h }, { ax: w, ay: h, bx: 0, by: h }, { ax: 0, ay: h, bx: 0, by: 0 }]);
    this.reach = Math.max(w, h) + 1;
    this.size = map;
    return this;
  }
  private readonly known = new Map<string, unknown>();
  /** Those as big as the map (a hundred thousand squares): only a few of them, the latest. */
  private readonly big = new Map<string, unknown>();
  /** Something that follows from the walls and `key` alone: worked out once, until the walls change. */
  once<T>(key: string, make: () => T, big = false): T {
    const kept = big ? this.big : this.known;
    if (kept.has(key)) return kept.get(key) as T;
    const made = make();
    if (kept.size >= (big ? 24 : 1000)) kept.clear();
    kept.set(key, made);
    return made;
  }
  private reach = 0;
  private size = { width: 1, height: 1 };
  /** Whether anything here may be seen over. */
  get lows(): boolean {
    return this.low.length > 0;
  }
  /** `range`: no further than that (a square of it), when there's no need. `eye`: how high it is (px): walls lower than that don't stop it (none: only those with no top do). */
  from(p: Point, range = this.reach, eye = Infinity): Polygon {
    const x = Math.max(1, Math.min(this.size.width - 1, p.x));
    const y = Math.max(1, Math.min(this.size.height - 1, p.y));
    // Eyes between the same two tops see the same.
    const over = this.tops.filter((t) => t < eye).length;
    const key = `${x} ${y} ${range} ${over}`;
    let area = this.areas.get(key);
    if (!area) {
      if (this.areas.size > 300) this.areas.clear();
      this.areas.set(key, (area = sight({ x, y }, over ? this.sides.filter((s) => s.top === undefined || s.top >= eye) : this.sides, range)));
    }
    return area;
  }
  /** The ground seen by an eye so high: what the walls it can't see over leave, and what the lower ones hide of that. */
  view(p: Point & { size?: number | undefined }, eye: number, range = this.reach): View {
    if (!this.low.length && !this.hills.length) return { area: this.from(p, range), shades: [] };
    const key = `${p.x} ${p.y} ${eye} ${range} ${p.size ?? 1}`;
    let v = this.views.get(key);
    if (!v) {
      if (this.views.size > 300) this.views.clear();
      const area = this.from(p, range, eye);
      const past = this.cell * 0.04;
      this.views.set(key, (v = { area, shades: [...this.low.flatMap((w) => shade(p, eye - (w.base ?? 0), w.base ? { ...w, top: w.top! - w.base } : w, area, range * Math.SQRT2, past)), ...(this.hills.length ? hidden(p, eye, this.relief, area, range * Math.SQRT2, feetToPx(MAN_FEET, this.cell), covered(p, this.cell)) : [])] }));
    }
    return v;
  }
  /** Whether the line from one point in the air to another passes over the low walls and the hills between them. */
  clear(a: Point & { size?: number | undefined }, az: number, b: Point, bz: number): boolean {
    return (!this.low.length || clears(this.low, a, az, b, bz)) && overHills(this.hills, a, az, b, bz, covered(a, this.cell));
  }
  /** The doors seen from either side; a secret one that's shut, never. */
  doors(sees: (p: Point) => boolean): Wall[] {
    return this.walls.filter((w) => {
      if (w.kind !== "door" || (w.secret && !w.open)) return false;
      const [a, b] = [w.points[0]!, w.points.at(-1)!];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [nx, ny] = [(-(b[1] - a[1]) / long) * 4, ((b[0] - a[0]) / long) * 4];
      return [0.5, 0.2, 0.8].some((t) => [1, -1].some((s) => sees({ x: a[0] + (b[0] - a[0]) * t + nx * s, y: a[1] + (b[1] - a[1]) * t + ny * s })));
    });
  }
}

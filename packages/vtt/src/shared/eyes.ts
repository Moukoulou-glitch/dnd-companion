import { sight, splitWalls, type Point, type Polygon, type Wall as Side } from "./vision";
import { blocks, type Wall } from "./walls";

/** What's in sight of a point of a scene, worked out once for each place and each change of the walls. */
export class Eyes {
  private key = "";
  private sides: Side[] = [];
  private walls: Wall[] = [];
  private readonly areas = new Map<string, Polygon>();

  /** Which scene, and its walls when they aren't the ones already here. */
  at(scene: string, edition: number, map: { width: number; height: number }, read: () => Wall[]): this {
    const key = `${scene} ${edition}`;
    if (key === this.key) return this;
    this.key = key;
    this.walls = read();
    this.areas.clear();
    this.known.clear();
    this.big.clear();
    const { width: w, height: h } = map;
    // Nothing's seen past the map's own edge.
    this.sides = splitWalls([...blocks(this.walls), { ax: 0, ay: 0, bx: w, by: 0 }, { ax: w, ay: 0, bx: w, by: h }, { ax: w, ay: h, bx: 0, by: h }, { ax: 0, ay: h, bx: 0, by: 0 }]);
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
  /** `range`: no further than that (a square of it), when there's no need. */
  from(p: Point, range = this.reach): Polygon {
    const x = Math.max(1, Math.min(this.size.width - 1, p.x));
    const y = Math.max(1, Math.min(this.size.height - 1, p.y));
    const key = `${x} ${y} ${range}`;
    let area = this.areas.get(key);
    if (!area) {
      if (this.areas.size > 300) this.areas.clear();
      this.areas.set(key, (area = sight({ x, y }, this.sides, range)));
    }
    return area;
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

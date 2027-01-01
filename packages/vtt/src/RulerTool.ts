import type { Graphics } from "pixi.js";
import { NO_GRID, type Grid } from "./shared/table";
import { SPOTS_MAX, spotAt, type Diagonals, type Ruler, type Spot } from "./shared/measure";
import type { Corner } from "./shared/walls";
import type { How, Tool } from "./WallTool";

/**
 * Measures: a drag from one place to another, or a click for each corner of a way round, and a double click (or a
 * right one, or Enter) at its end. What it draws is RulerLayer's.
 */
export class RulerTool implements Tool {
  grid: Grid = NO_GRID;
  diagonals: Diagonals = "five";
  range: number | undefined;
  private spots: Spot[] = [];
  /** Corners are being clicked: the line goes on to the pointer. */
  private going = false;
  private pointer?: Spot | undefined;
  private press?: { p: Corner; dragging: boolean } | undefined;
  private scale = 1;
  /** `token`: who stands at a point: measured from the side of them that's nearest. */
  constructor(private readonly on: { token(x: number, y: number): Spot | undefined; /** How high the ground is there. */ feet?(x: number, y: number): number; changed(r: Ruler | undefined): void }) {}

  /** What's measured now. */
  get ruler(): Ruler | undefined {
    const spots = this.pointer ? [...this.spots, this.pointer] : this.spots;
    return spots.length ? { spots, ...(this.range ? { range: this.range } : {}) } : undefined;
  }
  tell() {
    this.on.changed(this.ruler);
  }
  clear() {
    this.spots = [];
    this.going = false;
    this.pointer = this.press = undefined;
    this.tell();
  }
  private spot(p: Corner, how: How): Spot {
    const [x, y] = p;
    const at = how.free ? { x, y } : spotAt(this.grid, this.diagonals, x, y);
    // Anywhere in the square someone stands in is them: a token is round, and its square's corners are theirs too.
    const who = how.free ? undefined : (this.on.token(x, y) ?? this.on.token(at.x, at.y));
    if (who) return who;
    const height = this.on.feet?.(at.x, at.y);
    return { ...at, ...(height ? { height } : {}) };
  }
  /** Another of those standing where it starts, or where it ends. */
  swap(end: "first" | "last", s: Spot) {
    if (this.going || !this.spots.length) return;
    if (end === "first") this.spots[0] = s;
    // From one to another in the same place.
    else if (this.spots.length === 1) this.spots.push(s);
    else this.spots[this.spots.length - 1] = s;
    this.tell();
  }
  /** Whether it's done, and not on its way to the pointer. */
  get still(): boolean {
    return !this.going && !this.pointer && !this.press;
  }
  private near(a: { x: number; y: number }, b: { x: number; y: number }, by = 5) {
    return Math.hypot(a.x - b.x, a.y - b.y) * this.scale < by;
  }
  private end() {
    this.going = false;
    this.pointer = undefined;
    this.tell();
  }
  /** A finger's drag moves the map; its taps set corners. */
  down(p: Corner, _how: How, mouse: boolean): boolean {
    if (mouse) this.press = { p, dragging: false };
    return mouse;
  }
  move(p: Corner, how: How) {
    const { press } = this;
    if (press && !press.dragging) {
      if (this.near({ x: press.p[0], y: press.p[1] }, { x: p[0], y: p[1] }, 4)) return;
      press.dragging = true;
      if (!this.going) this.spots = [this.spot(press.p, how)];
    }
    if (!press && !this.going) return;
    const to = this.spot(p, how);
    if (this.pointer && (["x", "y", "size", "height", "ground"] as const).every((k) => this.pointer![k] === to[k])) return;
    this.pointer = to;
    this.tell();
  }
  up(p: Corner, how: How) {
    const { press } = this;
    this.press = undefined;
    if (!press) return;
    if (!press.dragging) return this.click(p, how);
    this.add(this.spot(p, how));
    // A drag alone is a whole measurement; in the middle of a way round, one more corner.
    if (!this.going) this.end();
    else this.tell();
  }
  private add(s: Spot) {
    const last = this.spots.at(-1);
    if (!(last && last.x === s.x && last.y === s.y) && this.spots.length < SPOTS_MAX - 1) this.spots.push(s);
  }
  click(p: Corner, how: How) {
    const s = this.spot(p, how);
    const last = this.spots.at(-1);
    if (this.going && last && last.x === s.x && last.y === s.y) return this.end();
    if (!this.going) {
      this.spots = [];
      this.going = true;
    }
    this.add(s);
    this.pointer = undefined;
    this.tell();
  }
  key(key: string): boolean {
    if (key === "Escape" && this.spots.length) {
      this.clear();
      return true;
    }
    if (key === "Enter" && this.going) {
      this.end();
      return true;
    }
    if ((key === "Backspace" || key === "Delete") && this.spots.length) {
      this.spots.pop();
      if (!this.spots.length) this.clear();
      else this.tell();
      return true;
    }
    return false;
  }
  draw(_g: Graphics, scale: number) {
    this.scale = scale;
  }
}

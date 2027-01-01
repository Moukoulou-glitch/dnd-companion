import type { Graphics } from "pixi.js";
import { cellKey, cellMiddle, cellsOf, lying, type Area, type Bearer, type Cell } from "./shared/areas";
import type { Corner } from "./shared/walls";
import type { How, Tool } from "./WallTool";

export type Work = "burn" | "out" | "take" | "back";
/** Squares of one area under the pointer, pressed or painted over: to burn, put out, take away or put back. */
export class SquareTool implements Tool {
  /** What it works on, and how. */
  of?: { area: Area; work: Work; bearer?: Bearer | undefined; cell: number } | undefined;
  private at?: Cell | undefined;
  private painted?: Map<string, Cell> | undefined;
  constructor(private readonly on: { done(cells: Cell[]): void; cancel(): void; redraw(): void }) {}

  /** Those it may work on, by where they'd be were all of it there. */
  private free(): { l: ReturnType<typeof lying>; cells: Map<string, Cell> } | undefined {
    if (!this.of) return undefined;
    const { area, work, bearer, cell } = this.of;
    const { gone, ...all } = area;
    const l = lying(all, cell, bearer);
    const [away, fire] = [new Set(gone?.map(cellKey)), new Set(area.fire?.map(cellKey))];
    const may = (k: string) => (work === "back" ? away.has(k) : !away.has(k) && (work === "burn" ? !fire.has(k) : work === "out" ? fire.has(k) : true));
    return { l, cells: new Map(cellsOf(l, cell).map((c) => [cellKey(c), c] as const).filter(([k]) => may(k))) };
  }
  private under(p: Corner): Cell | undefined {
    const f = this.free();
    const cell = this.of?.cell ?? 1;
    return f && [...f.cells.values()].find((c) => ((m) => Math.abs(m.x - p[0]) <= cell / 2 && Math.abs(m.y - p[1]) <= cell / 2)(cellMiddle(f.l, c, cell)));
  }
  down(p: Corner, _how: How, mouse: boolean) {
    const c = this.under(p);
    if (!c || !mouse) return false;
    this.painted = new Map([[cellKey(c), c]]);
    this.on.redraw();
    return true;
  }
  move(p: Corner) {
    const c = this.under(p);
    if (c && this.painted) this.painted.set(cellKey(c), c);
    this.at = c;
    this.on.redraw();
  }
  up() {
    const cells = [...(this.painted?.values() ?? [])];
    this.painted = undefined;
    if (cells.length) this.on.done(cells);
  }
  click(p: Corner) {
    const c = this.under(p);
    if (c) this.on.done([c]);
  }
  key(key: string) {
    if (key !== "Escape") return false;
    this.painted = undefined;
    this.on.cancel();
    return true;
  }
  draw(g: Graphics, scale: number) {
    const f = this.free();
    if (!f || !this.of) return;
    const { cell, work } = this.of;
    const color = work === "burn" ? 0xff7a1f : work === "back" ? 0x7fe0a0 : 0xf3f6fb;
    const box = (c: Cell) => ((m) => g.rect(m.x - cell / 2, m.y - cell / 2, cell, cell))(cellMiddle(f.l, c, cell));
    for (const c of f.cells.values()) box(c).stroke({ color, width: 1.5 / scale, alpha: 0.6 });
    for (const c of [...(this.painted?.values() ?? []), ...(this.at && !this.painted ? [this.at] : [])]) box(c).fill({ color, alpha: 0.45 }).stroke({ color, width: 3 / scale });
  }
}

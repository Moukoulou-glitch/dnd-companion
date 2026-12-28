import { describe, expect, it } from "vitest";
import { cut, type Corner, type Wall } from "../../vtt/src/shared/walls.js";
import { WallTool } from "../../vtt/src/WallTool.js";

let n = 0;
const id = () => `n${++n}`;
const wall = (points: Corner[], more: Partial<Wall> = {}): Wall => ({ id: "w", kind: "wall", points, ...more });
const go = (walls: Wall[], from: Corner, to: Corner) => cut(walls, from, to, 12, id);
const left = (walls: Wall[], from: Corner, to: Corner) => go(walls, from, to)?.change.put.map((w) => w.points);
const L = wall([[0, 0], [100, 0], [100, 100]]);
const ROOM = wall([[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]);

describe("E1: a piece of a wall taken away", () => {
  it("from the middle: two are left; from an end: one; all of it: none", () => {
    expect(left([L], [20, 3], [60, -4])).toEqual([[[0, 0], [20, 0]], [[60, 0], [100, 0], [100, 100]]]);
    expect(left([L], [60, 0], [100, 50])).toEqual([[[0, 0], [60, 0]], [[100, 50], [100, 100]]]);
    expect(left([L], [0, 0], [40, 0])).toEqual([[[40, 0], [100, 0], [100, 100]]]);
    expect(left([L], [0, 0], [100, 100])).toEqual([]);
  });
  it("a click: one straight side", () => {
    expect(left([L], [50, 2], [50, 2])).toEqual([[[100, 0], [100, 100]]]);
    expect(go([L], [98, 60], [98, 60])!.piece).toEqual([[100, 0], [100, 100]]);
    expect(left([L], [100, 100], [100, 100])).toEqual([[[0, 0], [100, 0]]]);
  });
  it("of a room: it opens, and is one wall still; the shorter way round, past where it begins too", () => {
    expect(left([ROOM], [20, 0], [60, 0])).toEqual([[[60, 0], [100, 0], [100, 100], [0, 100], [0, 0], [20, 0]]]);
    expect(left([ROOM], [30, 0], [0, 30])).toEqual([[[30, 0], [100, 0], [100, 100], [0, 100], [0, 30]]]);
    expect(go([ROOM], [30, 0], [0, 30])!.piece).toEqual([[0, 30], [0, 0], [30, 0]]);
  });
  it("a window's stays a window; a door isn't cut; nor what isn't near", () => {
    expect(go([wall([[0, 0], [100, 0]], { kind: "window" })], [20, 0], [60, 0])!.change.put.map((w) => w.kind)).toEqual(["window", "window"]);
    expect(go([wall([[0, 0], [100, 0]], { kind: "door" })], [20, 0], [60, 0])).toBeUndefined();
    expect(go([L], [50, 50], [60, 50])).toBeUndefined();
  });
  it("by hand: dragged, clicked; Undo is the panel's", () => {
    const got: string[] = [];
    const t = new WallTool({ change: (c) => got.push(`-${c.remove.length} +${c.put.length}`), pick: () => undefined, redraw: () => undefined });
    t.walls = [L];
    t.drawing = { does: "erase" };
    const HOW = { free: false, straight: false };
    t.down([20, 0], HOW, true);
    t.move([60, 0], HOW);
    t.up([60, 0], HOW);
    t.down([50, 0], HOW, true);
    t.up([50, 0], HOW);
    t.down([50, 60], HOW, true);
    t.up([50, 60], HOW);
    expect(got).toEqual(["-1 +2", "-1 +1"]);
  });
});

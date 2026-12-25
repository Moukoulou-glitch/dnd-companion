import { describe, expect, it } from "vitest";
import { Grid, MAP_PIXELS, MAP_SIDE, NO_GRID, NewMap, SceneChange, fitSize, gridFromBox, wholeSize } from "../../vtt/src/shared/table.js";
import { RoomStore } from "../src/room.js";
import { sql } from "./fakes.js";

const SKELETON = { width: 13_200, height: 15_150 };

describe("2b: maps of any size", () => {
  it("too big: brought down to what a map may be, its shape kept; others left alone", () => {
    const s = fitSize(SKELETON.width, SKELETON.height);
    expect(NewMap.safeParse({ name: "x", ...s }).success).toBe(true);
    expect(s.width * s.height).toBeGreaterThan(MAP_PIXELS * 0.99);
    expect(s.width / s.height).toBeCloseTo(SKELETON.width / SKELETON.height, 3);
    expect(fitSize(8000, 6000)).toEqual({ width: 8000, height: 6000 });
    expect(NewMap.safeParse({ name: "x", ...fitSize(60_000, 200) }).success).toBe(true);
    expect(fitSize(60_000, 200).width).toBe(MAP_SIDE);
  });
});

describe("2b: a grid that matches the map's own", () => {
  it("a box drawn by hand, a few pixels off, still gives the map's exact squares", () => {
    for (const map of [SKELETON, fitSize(SKELETON.width, SKELETON.height)]) {
      const cell = map.width / 88;
      const g = gridFromBox(map, { x: cell * 20 + 2, y: cell * 30 - 2.5, width: cell * 5 - 3, height: cell * 5 + 1.5 }, 5, 5);
      expect(Math.abs(g.size * 88 - map.width)).toBeLessThan(0.01);
      expect([g.x, g.y]).toEqual([0, 0]);
      // At the far edges the lines are where the map's are.
      expect(Math.abs(g.size * 101 - map.height)).toBeLessThan(2);
    }
  });
  it("a map whose squares don't fit its edges: as drawn, moved to where they are", () => {
    const map = { width: 5000, height: 3127 };
    const g = gridFromBox(map, { x: 33 + 70 * 4, y: 12 + 70 * 6, width: 700, height: 350 }, 10, 5);
    expect(g.size).toBeCloseTo(70, 1);
    expect([Math.abs(g.x - 33) < 1.5, Math.abs(g.y - 12) < 1.5]).toEqual([true, true]);
    // Half a square at an edge is common too.
    expect(wholeSize({ width: 1400, height: 1050 }, 100.4)).toBeCloseTo(100, 5);
  });
});

describe("2b: a scene keeps its grid", () => {
  const add = (s: RoomStore) => {
    const { map } = s.startMap({ name: "Dot", width: 9, height: 9 });
    const tile = new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80]);
    const list = new TextEncoder().encode(JSON.stringify([{ z: 0, x: 0, y: 0, bytes: 12 }]));
    s.addTiles(map, new Uint8Array([0, 0, 0, list.length, ...list, ...tile]));
    s.finishMap(map);
    return map;
  };
  it("none at first; set, and its name left alone; a name changed leaves the grid", () => {
    const s = new RoomStore(sql());
    const id = add(s);
    expect(s.scenes(0).scenes[0]!.grid).toEqual(NO_GRID);
    const grid: Grid = { type: "hexRows", size: 70.5, x: -3, y: 12, color: "#112233", opacity: 0.5, line: 2 };
    expect(s.changeScene(id, { grid })).toMatchObject({ ok: true, value: { name: "Dot", grid } });
    expect(s.changeScene(id, { name: "New" })).toMatchObject({ ok: true, value: { name: "New", grid } });
  });
  it("a room from before grids opens as it was", () => {
    const db = sql();
    db.exec("CREATE TABLE scenes (id TEXT PRIMARY KEY, name TEXT NOT NULL, map INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)");
    const s = new RoomStore(db);
    const id = add(s);
    db.exec("UPDATE scenes SET grid = ?", "{broken");
    expect(new RoomStore(db).scenes(0).scenes).toMatchObject([{ id, grid: NO_GRID }]);
  });
  it("only a sensible change is taken", () => {
    for (const bad of [{}, { grid: { ...NO_GRID, size: 0 } }, { grid: { ...NO_GRID, color: "red" } }, { grid: { ...NO_GRID, size: Infinity } }, { name: "a", owner: "me" }]) expect(SceneChange.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});

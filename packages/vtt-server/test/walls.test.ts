import { describe, expect, it } from "vitest";
import type { Bridge } from "@dnd/vtt-contract";
import { packTiles } from "../../vtt/src/shared/table.js";
import { WALLS_MAX, applied, blocks, chains, closed, inverse, moveCorner, nearCorner, opening, simplify, type Corner, type Wall } from "../../vtt/src/shared/walls.js";
import { sight, splitWalls } from "../../vtt/src/shared/vision.js";
import { handle, type Env } from "../src/index.js";
import { RoomStore } from "../src/room.js";
import { rooms, sql } from "./fakes.js";

const PICTURE = new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 1, 2, 3]);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ids = () => {
  let n = 500;
  return () => id(n++);
};
const wall = (n: number, points: Corner[], more: Partial<Wall> = {}): Wall => ({ id: id(n), kind: "wall", points, ...more });
const room = wall(1, [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]);
const long = (w: Wall) => w.points.slice(1).reduce((n, c, i) => n + Math.hypot(c[0] - w.points[i]![0], c[1] - w.points[i]![1]), 0);

describe("4c: doors and windows take a wall's place", () => {
  it("in the middle of a straight wall: two pieces and a door between them", () => {
    const w = wall(1, [[0, 0], [100, 0]]);
    const after = applied([w], opening([w], "door", [40, 3], [60, -2], 10, ids()));
    expect(after.map((x) => [x.kind, x.points])).toEqual([["wall", [[0, 0], [40, 0]]], ["wall", [[60, 0], [100, 0]]], ["door", [[40, 0], [60, 0]]]]);
  });
  it("in a closed room: one wall left, whole but for the door, wherever it was begun", () => {
    for (const [a, b] of [[[40, 0], [60, 0]], [[60, 0], [40, 0]], [[0, 60], [0, 40]], [[100, 30], [100, 55]]] as [Corner, Corner][]) {
      const after = applied([room], opening([room], "door", a, b, 5, ids()));
      expect(after.map((x) => x.kind)).toEqual(["wall", "door"]);
      expect(long(after[0]!)).toBeCloseTo(400 - long(after[1]!), 6);
      expect(closed(after[0]!)).toBe(false);
    }
    // Over the corner it was begun at: the short way round.
    const after = applied([room], opening([room], "window", [0, 10], [10, 0], 5, ids()));
    expect(long(after[0]!)).toBeCloseTo(380, 6);
  });
  it("at a wall's end nothing is left over; beside any wall it stands by itself", () => {
    const w = wall(1, [[0, 0], [100, 0]]);
    expect(applied([w], opening([w], "door", [0, 0], [30, 0], 5, ids())).map((x) => x.points)).toEqual([[[30, 0], [100, 0]], [[0, 0], [30, 0]]]);
    expect(opening([w], "door", [0, 50], [30, 50], 5, ids())).toMatchObject({ remove: [], put: [{ kind: "door" }] });
  });
  it("what stops the eye: walls and shut doors, secret ones too; not windows, nor doors that are open", () => {
    const door = wall(2, [[40, 0], [60, 0]], { kind: "door" });
    const n = (w: Wall) => blocks([w]).length;
    expect([n(room), n(door), n({ ...door, secret: true }), n({ ...door, open: true }), n({ ...door, kind: "window" })]).toEqual([4, 1, 1, 0, 0]);
    const eye = (d: Wall) => {
      const walls = applied([room], opening([room], "door", [40, 0], [60, 0], 5, ids())).map((w) => (w.kind === "door" ? { ...w, open: !!d.open } : w));
      return Math.min(...sight({ x: 50, y: 50 }, splitWalls(blocks(walls)), 500).map((p) => p.y));
    };
    expect([eye(door) > -1, eye({ ...door, open: true }) < -100]).toEqual([true, true]);
  });
});

describe("4c: drawing", () => {
  it("a line by hand keeps its shape in few corners; a very long one goes in several that meet", () => {
    const by = Array.from({ length: 400 }, (_, i): Corner => [i, i < 200 ? Math.sin(i) * 0.5 : i - 200]);
    const s = simplify(by, 2);
    expect(s.length).toBeLessThan(8);
    expect([s[0], s.at(-1)]).toEqual([by[0], by.at(-1)]);
    const parts = chains(by);
    expect(parts.map((p) => p.length)).toEqual([200, 200, 2]);
    expect(parts[1]![0]).toEqual(parts[0]!.at(-1));
  });
  it("a corner moved takes along the walls that meet there; a closed one stays closed", () => {
    const other = wall(2, [[100, 100], [300, 100]]);
    const moved = moveCorner([room, other, wall(3, [[5, 5], [9, 9]])], [100, 100], [120, 130]);
    expect(moved.map((w) => w.id)).toEqual([id(1), id(2)]);
    expect(closed(moveCorner([room], [0, 0], [-9, -9])[0]!)).toBe(true);
    expect(nearCorner([room], [97, 4], 10)).toEqual([100, 0]);
  });
  it("undo brings back exactly what was", () => {
    const c = opening([room], "door", [40, 0], [60, 0], 5, ids());
    const after = applied([room, wall(9, [[1, 1], [2, 2]])], c);
    const back = applied(after, inverse([room, wall(9, [[1, 1], [2, 2]])], c));
    expect(back.map((w) => w.id).sort()).toEqual([id(1), id(9)]);
    expect(back.find((w) => w.id === id(1))).toEqual(room);
  });
});

describe("4c: kept for the DM alone", () => {
  const sceneIn = (s: RoomStore) => {
    const { map } = s.startMap({ name: "Dot", width: 9, height: 9 });
    s.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: PICTURE }]));
    s.finishMap(map);
    return map;
  };
  it("kept, changed, taken away, and gone with their scene; only so many", () => {
    const s = new RoomStore(sql());
    const scene = sceneIn(s);
    expect(s.changeWalls(scene, { remove: [], put: [room, wall(2, [[1, 1], [2, 2]])] })).toEqual({ ok: true, value: { edition: 1 } });
    s.changeWalls(scene, { remove: [id(2)], put: [{ ...room, kind: "window" }] });
    expect(s.walls(scene)).toEqual({ ok: true, value: { edition: 2, walls: [{ ...room, kind: "window" }] } });
    const many = Array.from({ length: WALLS_MAX }, (_, i) => wall(i + 10, [[0, 0], [1, 1]]));
    expect(s.changeWalls(scene, { remove: [], put: many })).toEqual({ ok: false, error: "too-many" });
    expect(s.wallsEdition(scene)).toBe(2);
    // The players' table says nothing of them.
    s.show(scene);
    expect(s.table([])).toMatchObject({ doors: [], scene: { sight: null } });
    expect(JSON.stringify(s.table([]))).not.toContain(id(10));
    s.deleteScene(scene);
    expect([s.walls(scene).ok, s.wallsEdition(scene)]).toEqual([false, 0]);
  });
  it("a player gets none and changes none; nonsense isn't kept", async () => {
    const RED = "11111111-1111-4111-8111-111111111111";
    const red = { id: RED, name: "Red", active: true, characters: 1 };
    const bridge: Bridge = { contract: async () => 2, saved: async () => ({ ok: false, error: "not-found" }), me: async (e) => ({ allowed: true, admin: e === "dm@x.gr" }), campaigns: async () => ({ ok: true, value: [red] }), characters: async () => ({ ok: true, value: { campaign: red, characters: [] } }) };
    const env: Env = { COMPANION: bridge, ROOMS: rooms(), TEAM_DOMAIN: "t", ACCESS_AUD: "vtt", COMPANION_URL: "" };
    const call = async (as: string, method: string, path: string, body?: unknown) =>
      handle(new Request(`https://vtt.example/api/campaigns/${RED}/${path}`, { method, headers: { origin: "https://vtt.example" }, ...(body === undefined ? {} : { body: body instanceof Uint8Array ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) }) }), env, { access: { aud: "vtt", getIdentity: async () => ({ email: as }) } });
    const { map } = (await (await call("dm@x.gr", "POST", "maps", { name: "Mill", width: 9, height: 9 })).json()) as { map: string };
    await call("dm@x.gr", "POST", `maps/${map}/tiles`, packTiles([{ z: 0, x: 0, y: 0, body: PICTURE }]));
    const { id: scene } = (await (await call("dm@x.gr", "POST", `maps/${map}/done`)).json()) as { id: string };
    await call("dm@x.gr", "PUT", "shown", { scene });
    const path = `scenes/${scene}/walls`;
    expect((await call("dm@x.gr", "PATCH", path, { remove: [], put: [room] })).status).toBe(200);
    expect(((await (await call("dm@x.gr", "GET", path)).json()) as { walls: unknown[] }).walls).toEqual([room]);
    for (const [m, b] of [["GET", undefined], ["PATCH", { remove: [room.id], put: [] }]] as const) expect((await call("p@x.gr", m, path, b)).status).toBe(404);
    for (const bad of [{ put: [room] }, { remove: [], put: [{ ...room, points: [[0, 0]] }] }, { remove: [], put: [{ ...room, hp: 3 }] }, { remove: [], put: [{ ...room, id: "x" }] }]) expect((await call("dm@x.gr", "PATCH", path, bad)).status).toBe(400);
  });
});

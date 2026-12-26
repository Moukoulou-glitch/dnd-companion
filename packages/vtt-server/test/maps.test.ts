import { beforeEach, describe, expect, it } from "vitest";
import { BATCH_TILES, NewMap, levelsOf, packTiles, sizeAt, tileCount, tilesAt, unpackTiles, type Scene } from "../../vtt/src/shared/table.js";
import type { Bridge } from "@dnd/vtt-contract";
import { RoomStore, type Sql } from "../src/room.js";
import { handle, type Env } from "../src/index.js";
import { rooms, sql } from "./fakes.js";

/** A picture's first bytes, and something to tell it by. */
const webp = (n: number) => new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, n % 256, n >> 8]);
const every = (w: number, h: number) =>
  Array.from({ length: levelsOf(w, h) }, (_, z) => z).flatMap((z) => {
    const { across, down } = tilesAt(w, h, z);
    return Array.from({ length: across * down }, (_, i) => ({ z, x: i % across, y: Math.floor(i / across), body: webp(z * 1000 + i) }));
  });
const fill = (s: RoomStore, name: string, w: number, h: number) => {
  const { map } = s.startMap({ name, width: w, height: h });
  const all = every(w, h);
  for (let i = 0; i < all.length; i += BATCH_TILES) expect(s.addTiles(map, packTiles(all.slice(i, i + BATCH_TILES))).ok).toBe(true);
  return map;
};
const count = (db: Sql, table: string) => Number(db.exec(`SELECT COUNT(*) AS n FROM ${table}`).toArray()[0]!.n);

describe("2a: a map in tiles", () => {
  it("levels halve until one tile holds the map; odd sizes lose no edge", () => {
    expect([levelsOf(256, 256), levelsOf(257, 10), levelsOf(8000, 6000), levelsOf(16384, 100)]).toEqual([1, 2, 6, 7]);
    expect(tilesAt(8000, 6000, 0)).toEqual({ across: 32, down: 24 });
    expect(tilesAt(8000, 6000, 5)).toEqual({ across: 1, down: 1 });
    expect(sizeAt(1001, 1, 3)).toEqual({ width: 126, height: 1 });
    expect(tileCount(1000, 600)).toBe(every(1000, 600).length);
  });
  it("a batch opens as it was packed; a cut or padded one doesn't", () => {
    const tiles = every(600, 300);
    const packed = packTiles(tiles);
    expect(unpackTiles(packed)).toEqual(tiles);
    for (const bad of [packed.subarray(0, packed.length - 1), new Uint8Array([...packed, 0]), new Uint8Array([255, 255, 255, 255]), new Uint8Array(2)]) expect(unpackTiles(bad)).toBeUndefined();
  });
  it("becomes a scene once every tile is here; each tile comes back as sent, and only this map's", () => {
    const s = new RoomStore(sql());
    const { map } = s.startMap({ name: "Mill", width: 600, height: 300 });
    const all = every(600, 300);
    s.addTiles(map, packTiles(all.slice(1)));
    expect(s.finishMap(map)).toEqual({ ok: false, error: "incomplete" });
    expect(s.scenes(0).scenes).toEqual([]);
    // The same batch again changes nothing.
    s.addTiles(map, packTiles(all.slice(1)));
    s.addTiles(map, packTiles(all.slice(0, 1)));
    const made = s.finishMap(map);
    expect(made).toMatchObject({ ok: true, value: { name: "Mill", map: { id: map, width: 600, height: 300 } } });
    expect(s.finishMap(map)).toEqual(made);
    const other = fill(s, "Cave", 5000, 5000);
    s.finishMap(other);
    for (const t of all) {
      const got = s.tile(map, t.z, t.x, t.y, true)!;
      expect([got.type, new Uint8Array(got.body)]).toEqual(["image/webp", t.body]);
    }
    expect([s.tile(map, 0, 3, 0, true), s.tile(map, 2, 0, 1, true), s.tile(map, 9, 0, 0, true), s.tile("none", 0, 0, 0, true)]).toEqual([null, null, null, null]);
    // Finished: it can't be written over.
    expect(s.addTiles(map, packTiles(all.slice(0, 1))).ok).toBe(false);
  });
  it("refuses what isn't a picture or isn't on the map, whole batch at once", () => {
    const db = sql();
    const s = new RoomStore(db);
    const { map } = s.startMap({ name: "Mill", width: 600, height: 300 });
    const good = { z: 0, x: 0, y: 0, body: webp(1) };
    const script = new TextEncoder().encode("<svg onload=alert(1)>");
    for (const bad of [{ ...good, x: 1, body: script }, { ...good, x: 3 }, { ...good, z: 7 }]) expect(s.addTiles(map, packTiles([good, bad]))).toEqual({ ok: false, error: "bad-request" });
    expect(count(db, "tiles")).toBe(0);
    expect(NewMap.safeParse({ name: "x", width: 16384, height: 16384 }).success).toBe(false);
    expect(NewMap.safeParse({ name: " ", width: 10, height: 10 }).success).toBe(false);
  });
  it("deleted: its tiles go too, the others' stay; uploads given up on go after a day", () => {
    const db = sql();
    let now = 1_000_000_000_000;
    const s = new RoomStore(db, () => now);
    const [a, b] = [fill(s, "A", 600, 300), fill(s, "B", 300, 300)];
    s.finishMap(a);
    s.finishMap(b);
    expect(s.changeScene(a, { name: "Old mill" })).toMatchObject({ ok: true, value: { name: "Old mill" } });
    expect(s.deleteScene(a)).toMatchObject({ ok: true });
    expect(s.deleteScene(a)).toEqual({ ok: false, error: "not-found" });
    expect([count(db, "tiles"), count(db, "maps")]).toEqual([tileCount(300, 300), 1]);
    fill(s, "Given up", 600, 300);
    now += 86_400_001;
    s.startMap({ name: "New", width: 10, height: 10 });
    expect([count(db, "tiles"), count(db, "maps")]).toEqual([tileCount(300, 300), 2]);
  });
});

describe("2a: whose maps they are", () => {
  const RED = "11111111-1111-4111-8111-111111111111";
  const BLUE = "22222222-2222-4222-8222-222222222222";
  let env: Env;
  let house: ReturnType<typeof rooms>;
  const call = async (as: string, method: string, path: string, body?: unknown, origin: string | null = "https://vtt.example") => {
    const res = await handle(
      new Request(`https://vtt.example/api/campaigns/${path}`, { method, headers: origin && method !== "GET" ? { origin } : {}, ...(body === undefined ? {} : { body: body instanceof Uint8Array ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) }) }),
      env,
      { access: { aud: "vtt", getIdentity: async () => ({ email: as }) } },
    );
    return { status: res.status, type: res.headers.get("content-type"), cache: res.headers.get("cache-control"), bytes: new Uint8Array(await res.clone().arrayBuffer()), data: await res.json().catch(() => undefined) as any };
  };
  beforeEach(() => {
    house = rooms();
    const list = [RED, BLUE].map((id) => ({ id, name: id, active: true, characters: 1 }));
    const bridge: Bridge = { contract: async () => 2, saved: async () => ({ ok: false, error: "not-found" }), me: async (e) => ({ allowed: true, admin: e === "dm@x.gr" }), campaigns: async () => ({ ok: true, value: list }), characters: async () => ({ ok: false, error: "not-found" }) };
    env = { COMPANION: bridge, ROOMS: house, TEAM_DOMAIN: "t", ACCESS_AUD: "vtt", COMPANION_URL: "" };
  });
  const add = async (campaign: string): Promise<Scene> => {
    const { map } = (await call("dm@x.gr", "POST", `${campaign}/maps`, { name: "Mill", width: 300, height: 200 })).data;
    expect((await call("dm@x.gr", "POST", `${campaign}/maps/${map}/tiles`, packTiles(every(300, 200)))).status).toBe(200);
    return (await call("dm@x.gr", "POST", `${campaign}/maps/${map}/done`)).data;
  };
  it("the DM adds, sees, renames and deletes; each campaign has its own", async () => {
    const s = await add(RED);
    expect((await call("dm@x.gr", "GET", `${RED}/scenes`)).data.scenes.map((x: Scene) => x.name)).toEqual(["Mill"]);
    expect((await call("dm@x.gr", "GET", `${BLUE}/scenes`)).data.scenes).toEqual([]);
    const tile = await call("dm@x.gr", "GET", `${RED}/maps/${s.map.id}/0/1/0`);
    expect([tile.status, tile.type, tile.bytes]).toEqual([200, "image/webp", webp(1)]);
    expect(tile.cache).toContain("private");
    expect((await call("dm@x.gr", "GET", `${BLUE}/maps/${s.map.id}/0/1/0`)).status).toBe(404);
    expect((await call("dm@x.gr", "PATCH", `${RED}/scenes/${s.id}`, { name: "Old mill" })).data.name).toBe("Old mill");
    expect((await call("dm@x.gr", "PATCH", `${RED}/scenes/${s.id}`, { name: "" })).status).toBe(400);
    expect((await call("dm@x.gr", "DELETE", `${RED}/scenes/${s.id}`)).status).toBe(200);
  });
  it("a player gets nothing of it, even with a tile's address", async () => {
    const s = await add(RED);
    for (const [m, p] of [["GET", "scenes"], ["GET", `maps/${s.map.id}/0/0/0`], ["POST", "maps"], ["DELETE", `scenes/${s.id}`], ["PATCH", `scenes/${s.id}`]] as const) expect((await call("p@x.gr", m, `${RED}/${p}`, m === "GET" ? undefined : {})).status, `${m} ${p}`).toBe(404);
    expect((await call("dm@x.gr", "GET", `${RED}/scenes`)).data.scenes.length).toBe(1);
  });
  it("no change from another site, and no room for a campaign that isn't there", async () => {
    for (const from of ["https://evil.example", null]) expect((await call("dm@x.gr", "POST", `${RED}/maps`, { name: "x", width: 9, height: 9 }, from)).status).toBe(403);
    expect((await call("dm@x.gr", "GET", "33333333-3333-4333-8333-333333333333/scenes")).status).toBe(404);
    expect(house.made.size).toBe(0);
  });
});

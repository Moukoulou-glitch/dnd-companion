import { beforeEach, describe, expect, it } from "vitest";
import type { Bridge } from "@dnd/vtt-contract";
import { NO_GRID, PLAIN_TOKEN, TOKENS_MAX, freePlace, packTiles, snap, type Grid, type Token } from "../../vtt/src/shared/table.js";
import { handle, type Env } from "../src/index.js";
import { RoomStore } from "../src/room.js";
import { rooms, sql } from "./fakes.js";

const PICTURE = new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 1, 2, 3]);
const sceneIn = (s: RoomStore) => {
  const { map } = s.startMap({ name: "Dot", width: 9, height: 9 });
  s.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: PICTURE }]));
  s.finishMap(map);
  return map;
};
const value = <T>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

describe("2c: where a token stands", () => {
  const grid: Grid = { ...NO_GRID, type: "square", size: 100, x: 10, y: -20 };
  it("squares: odd sizes in a square, even ones on a corner, Tiny in a quarter", () => {
    expect(snap(grid, 1, 175, 95)).toEqual({ x: 160, y: 130 });
    expect(snap(grid, 3, 175, 95)).toEqual({ x: 160, y: 130 });
    expect(snap(grid, 2, 175, 95)).toEqual({ x: 210, y: 80 });
    expect(snap(grid, 0.5, 112, 81)).toEqual({ x: 135, y: 105 });
    expect(snap(NO_GRID, 1, 1.5, 2.5)).toEqual({ x: 1.5, y: 2.5 });
  });
  it("hexes: the nearest middle, whichever way they lie; there already, it stays", () => {
    for (const type of ["hexRows", "hexColumns"] as const) {
      const g: Grid = { ...NO_GRID, type, size: 60, x: 7, y: 3 };
      for (let i = 0; i < 200; i++) {
        const p = { x: (i * 37.3) % 900, y: (i * 91.7) % 700 };
        const m = snap(g, 1, p.x, p.y);
        // Never further than a hex's point.
        expect(Math.hypot(m.x - p.x, m.y - p.y)).toBeLessThanOrEqual(60 / Math.sqrt(3) + 1e-6);
        const again = snap(g, 1, m.x, m.y);
        expect(Math.hypot(again.x - m.x, again.y - m.y)).toBeLessThan(1e-6);
      }
    }
  });
  it("a new one covers none of those there", () => {
    const there: { x: number; y: number; size: number }[] = [];
    for (const size of [1, 2, 1, 3, 1, 1, 4, 0.5, 2, 1]) {
      const p = freePlace(grid, size, 500, 500, there);
      for (const t of there) expect(Math.max(Math.abs(t.x - p.x), Math.abs(t.y - p.y))).toBeGreaterThanOrEqual(((t.size + size) / 2) * 85 - 1e-6);
      there.push({ ...p, size });
    }
  });
});

describe("2c: tokens in a room", () => {
  it("added, changed, moved, deleted; gone with their scene", () => {
    const s = new RoomStore(sql());
    const scene = sceneIn(s);
    const t = value(s.addToken(scene, { x: 5, y: 6, label: " Goblin " }));
    expect(t).toEqual({ ...PLAIN_TOKEN, id: t.id, x: 5, y: 6, label: "Goblin" });
    expect(value(s.changeToken(t.id, { x: 50, hidden: true }))).toMatchObject({ x: 50, y: 6, hidden: true, label: "Goblin" });
    expect(value(s.tokens(scene)).tokens).toMatchObject([{ id: t.id, x: 50 }]);
    s.addToken(scene, { x: 1, y: 1 });
    expect(s.deleteToken(t.id).ok).toBe(true);
    expect(s.deleteToken(t.id)).toEqual({ ok: false, error: "not-found" });
    s.deleteScene(scene);
    expect(s.tokens(scene)).toEqual({ ok: false, error: "not-found" });
    expect(s.addToken(scene, { x: 1, y: 1 })).toEqual({ ok: false, error: "not-found" });
  });
  it("a character's token looks in the next scene as it did in the last", () => {
    const s = new RoomStore(sql());
    const [a, b] = [sceneIn(s), sceneIn(s)];
    const { image } = value(s.addImage(PICTURE));
    const t = value(s.addToken(a, { x: 1, y: 1, character: "c1" }));
    s.changeToken(t.id, { image, color: "#aa0000", size: 2, label: "In disguise", hidden: true });
    s.deleteToken(t.id);
    // Its looks; not its label or where it was hidden.
    expect(value(s.addToken(b, { x: 3, y: 3, character: "c1" }))).toMatchObject({ image, color: "#aa0000", size: 2, label: null, hidden: false });
    expect(value(s.addToken(b, { x: 3, y: 3, character: "c2" }))).toMatchObject({ image: null, color: PLAIN_TOKEN.color });
  });
  it("pictures: only pictures, only ones that are here; unused ones go after a day", () => {
    let now = 1e12;
    const s = new RoomStore(sql(), () => now);
    const scene = sceneIn(s);
    expect(s.addImage(new TextEncoder().encode("<svg onload=alert(1)>"))).toEqual({ ok: false, error: "bad-request" });
    const [used, unused] = [value(s.addImage(PICTURE)).image, value(s.addImage(PICTURE)).image];
    const t = value(s.addToken(scene, { x: 1, y: 1, image: used }));
    expect(s.changeToken(t.id, { image: "00000000-0000-4000-8000-000000000000" })).toEqual({ ok: false, error: "bad-request" });
    now += 2 * 86_400_000;
    s.deleteToken(value(s.addToken(scene, { x: 1, y: 1 })).id);
    expect([s.image(used, true)?.type, s.image(unused, true)]).toEqual(["image/webp", null]);
  });
  it("a scene holds only so many", () => {
    const s = new RoomStore(sql());
    const scene = sceneIn(s);
    for (let i = 0; i < TOKENS_MAX; i++) s.addToken(scene, { x: i, y: 0 });
    expect(s.addToken(scene, { x: 0, y: 0 })).toEqual({ ok: false, error: "too-many" });
  });
});

describe("2c: whose tokens they are", () => {
  const RED = "11111111-1111-4111-8111-111111111111";
  let env: Env;
  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const res = await handle(new Request(`https://vtt.example/api/campaigns/${RED}/${path}`, { method, headers: { origin: "https://vtt.example" }, ...(body === undefined ? {} : { body: body instanceof Uint8Array ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) }) }), env, { access: { aud: "vtt", getIdentity: async () => ({ email: as }) } });
    return { status: res.status, type: res.headers.get("content-type"), data: (await res.json().catch(() => undefined)) as any };
  };
  let scene: string;
  beforeEach(async () => {
    const red = { id: RED, name: "Red", active: true, characters: 1 };
    const bridge: Bridge = { contract: async () => 2, saved: async () => ({ ok: false, error: "not-found" }), me: async (e) => ({ allowed: true, admin: e === "dm@x.gr" }), campaigns: async () => ({ ok: true, value: [red] }), characters: async () => ({ ok: true, value: { campaign: red, characters: [{ id: "lyra", name: "Lyra", mine: false, version: 1 }] } }) };
    env = { COMPANION: bridge, ROOMS: rooms(), TEAM_DOMAIN: "t", ACCESS_AUD: "vtt", COMPANION_URL: "" };
    const { map } = (await call("dm@x.gr", "POST", "maps", { name: "Mill", width: 9, height: 9 })).data;
    await call("dm@x.gr", "POST", `maps/${map}/tiles`, packTiles([{ z: 0, x: 0, y: 0, body: PICTURE }]));
    scene = (await call("dm@x.gr", "POST", `maps/${map}/done`)).data.id;
  });
  it("the DM's; a character's only when it's in this campaign; a player's none yet", async () => {
    const made = await call("dm@x.gr", "POST", `scenes/${scene}/tokens`, { x: 1, y: 2, character: "lyra" });
    expect([made.status, (made.data as Token).character]).toEqual([201, "lyra"]);
    expect((await call("dm@x.gr", "POST", `scenes/${scene}/tokens`, { x: 1, y: 2, character: "someone-elses" })).status).toBe(400);
    expect((await call("dm@x.gr", "PATCH", `tokens/${made.data.id}`, { character: "someone-elses" })).status).toBe(400);
    // Numbers of a character's have no place on a token.
    expect((await call("dm@x.gr", "PATCH", `tokens/${made.data.id}`, { hp: 45 })).status).toBe(400);
    expect((await call("dm@x.gr", "PATCH", `tokens/${made.data.id}`, { x: 9 })).data.x).toBe(9);
    const { image } = (await call("dm@x.gr", "POST", "images", PICTURE)).data;
    expect((await call("dm@x.gr", "GET", `images/${image}`)).type).toBe("image/webp");
    for (const [m, p] of [["GET", `scenes/${scene}/tokens`], ["PATCH", `tokens/${made.data.id}`], ["DELETE", `tokens/${made.data.id}`], ["GET", `images/${image}`], ["POST", "images"]] as const) expect((await call("p@x.gr", m, p, m === "GET" ? undefined : { x: 1 })).status, `${m} ${p}`).toBe(404);
  });
});

describe("3c: a character's size", () => {
  const NOW = { hp: 36, max: 36, temp: 0, ac: 18, conditions: [] };
  const table = () => {
    const s = new RoomStore(sql());
    const scene = sceneIn(s);
    value(s.changeScene(scene, { grid: { ...NO_GRID, type: "square", size: 100 } }));
    const at = (id: string) => {
      const t = value(s.tokens(scene)).tokens.find((x) => x.id === id)!;
      return [t.x, t.y, t.size];
    };
    return { s, scene, at };
  };
  it("Giant's Might: its token grows, and back again stands where it stood, however often", () => {
    const { s, scene, at } = table();
    const id = value(s.addToken(scene, { x: 150, y: 250, character: "mauros" })).id;
    const other = value(s.addToken(scene, { x: 50, y: 50, character: "never" })).id;
    for (let i = 0; i < 3; i++) {
      expect(s.setVitals({ mauros: { ...NOW, size: 2 } })).toBe(true);
      expect(at(id)).toEqual([200, 300, 2]);
      s.setVitals({ mauros: { ...NOW, size: 1 } });
      expect(at(id)).toEqual([150, 250, 1]);
    }
    s.setVitals({ mauros: { ...NOW, size: 0.5 } });
    expect(at(id)).toEqual([125, 225, 0.5]);
    s.setVitals({ mauros: { ...NOW, size: 4 } });
    expect(at(id)).toEqual([300, 400, 4]);
    expect(at(other)).toEqual([50, 50, 1]);
  });
  it("one the DM sized by hand stays so, until it's told to go by the character again", () => {
    const { s, scene, at } = table();
    s.setVitals({ mauros: { ...NOW, size: 2 } });
    const id = value(s.addToken(scene, { x: 150, y: 150, character: "mauros" })).id;
    expect(at(id)).toEqual([200, 200, 2]);
    value(s.changeToken(id, { size: 3, fixed: true }));
    s.setVitals({ mauros: { ...NOW, size: 1 } });
    expect(at(id)[2]).toBe(3);
    value(s.changeToken(id, { fixed: false }));
    expect(at(id)[2]).toBe(1);
  });
  it("a token from before there was a choice: an unusual size was the DM's; one that starts standing for a character takes its size", () => {
    const { s, scene, at } = table();
    const big = value(s.addToken(scene, { x: 200, y: 200, size: 2, character: "ogre" })).id;
    s.setVitals({ ogre: { ...NOW, size: 1 }, mauros: { ...NOW, size: 2 } });
    expect(at(big)[2]).toBe(2);
    const plain = value(s.addToken(scene, { x: 50, y: 50 })).id;
    value(s.changeToken(plain, { character: "mauros" }));
    expect(at(plain)[2]).toBe(2);
  });
});

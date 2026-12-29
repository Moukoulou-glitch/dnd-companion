import { describe, expect, it } from "vitest";
import { FromRoom } from "../../vtt/src/shared/live.js";
import { PING_GAP_MS, atEdge, beside } from "../../vtt/src/shared/ping.js";
import { packTiles } from "../../vtt/src/shared/table.js";
import { Live, type Seat, type Viewer } from "../src/live.js";
import { RoomStore } from "../src/room.js";
import { sql } from "./fakes.js";

function table() {
  const s = new RoomStore(sql());
  const pic = new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 0, 0, 0, 1]);
  const scene = () => {
    const { map } = s.startMap({ name: "Secret mill", width: 256, height: 256 });
    s.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: pic }]));
    const r = s.finishMap(map);
    if (!r.ok) throw new Error(r.error);
    return r.value.id;
  };
  s.setNames({ lyra: "Lyra", borin: "Borin" });
  const clock = { now: 1_000_000 };
  const seats: (Seat & { got: string[]; closed?: number })[] = [];
  const live = new Live(s, () => seats, async (v) => ({ characters: v.characters, names: {} }), () => clock.now);
  const sit = (v: Partial<Viewer>) => {
    const p: (typeof seats)[number] = { viewer: { email: "p@x.gr", campaign: "c", dm: false, characters: [], checked: clock.now, look: null, ...v }, got: [], keep: (n) => void (p.viewer = n), send: (t) => void p.got.push(t), close: (code) => void (p.closed = code) };
    seats.push(p);
    return p;
  };
  const pings = (p: { got: string[] }) => p.got.map((g) => FromRoom.parse(JSON.parse(g))).filter((m) => m.type === "ping");
  return { s, scene, clock, sit, pings, ping: (p: Seat, more: object = {}) => live.said(p, p, JSON.stringify({ type: "ping", x: 10, y: 20, ...more })) };
}

describe("pings", () => {
  it("reach all with the same scene before them, by name; the shared screen too, but it makes none", async () => {
    const t = table();
    const [mill, cave] = [t.scene(), t.scene()];
    t.s.show(mill);
    const dm = t.sit({ dm: true, look: mill });
    const [p, q, screen] = [t.sit({ characters: ["lyra"] }), t.sit({ characters: ["borin"] }), t.sit({ dm: false, screen: true })];
    await t.ping(p);
    expect([dm, q, screen].map(t.pings)).toEqual(Array(3).fill([{ type: "ping", by: "Lyra", x: 10, y: 20 }]));
    expect(t.pings(p)).toEqual([]);
    await t.ping(screen);
    expect(t.pings(q)).toHaveLength(1);
    // The DM at another scene: nobody there to show it to.
    dm.viewer.look = cave;
    await t.ping(dm);
    await t.ping(q);
    expect([t.pings(p).length, t.pings(dm).length]).toEqual([1, 1]);
  });
  it("only the DM's takes everyone's map there", async () => {
    const t = table();
    const mill = t.scene();
    t.s.show(mill);
    const [dm, p, q] = [t.sit({ dm: true, look: mill }), t.sit({ characters: ["lyra"] }), t.sit({ characters: ["borin"] })];
    await t.ping(p, { focus: true });
    await t.ping(dm, { focus: true });
    expect(t.pings(q)).toEqual([{ type: "ping", by: "Lyra", x: 10, y: 20 }, { type: "ping", by: "DM", x: 10, y: 20, focus: true }]);
  });
  it("too many, too fast, are let go by, and nobody's thrown out for it", async () => {
    const t = table();
    const mill = t.scene();
    t.s.show(mill);
    const [p, q] = [t.sit({ characters: ["lyra"] }), t.sit({ characters: ["borin"] })];
    for (let i = 0; i < 10; i++) await t.ping(p);
    expect([t.pings(q).length, p.closed]).toEqual([1, undefined]);
    t.clock.now += PING_GAP_MS;
    await t.ping(p);
    expect(t.pings(q)).toHaveLength(2);
  });
  it("one out of sight is pointed to from the edge, on the line to it", () => {
    expect(atEdge(500, 400, 1000, 800)).toBeUndefined();
    expect(atEdge(3000, 400, 1000, 800)).toMatchObject({ x: 956, y: 400, turn: 0 });
    expect(atEdge(500, -900, 1000, 800)).toMatchObject({ x: 500, y: 44 });
    const e = atEdge(-2000, 5000, 1000, 800)!;
    expect(e.x >= 44 && e.y <= 756).toBe(true);
    expect(Math.atan2(e.y - 400, e.x - 500)).toBeCloseTo(e.turn);
  });
  it("one under a panel, from beside it", () => {
    expect(beside(100, 300, { left: 10, right: 290 }, 700, 800)).toEqual({ x: 316, y: 300, turn: Math.PI });
    expect(beside(600, 5, { left: 400, right: 690 }, 700, 800)).toEqual({ x: 374, y: 44, turn: 0 });
  });
});

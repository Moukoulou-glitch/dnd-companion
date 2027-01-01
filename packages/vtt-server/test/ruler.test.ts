import { beforeEach, describe, expect, it } from "vitest";
import type { Bridge } from "@dnd/vtt-contract";
import { FromRoom } from "../../vtt/src/shared/live.js";
import { beneath, inWords, measure, scaleFrom, type Ruler, type Spot } from "../../vtt/src/shared/measure.js";
import { NO_GRID, hexStep, snap, type Grid } from "../../vtt/src/shared/table.js";
import { RulerTool } from "../../vtt/src/RulerTool.js";
import { handle, type Env } from "../src/index.js";
import { Live, type Seat, type Viewer } from "../src/live.js";
import { RoomStore } from "../src/room.js";
import { rooms, sql } from "./fakes.js";

const grid = (type: Grid["type"], more: Partial<Grid> = {}): Grid => ({ ...NO_GRID, type, size: 100, ...more });
const SQUARES = grid("square");
/** The middle of a square; or of a creature whose top left square it is. */
const sq = (c: number, r: number, size?: number): Spot => ({ x: (c + (size ?? 1) / 2) * 100, y: (r + (size ?? 1) / 2) * 100, ...(size ? { size } : {}) });

describe("to one who flies, and to the ground beneath them", () => {
  const up = (s: Spot, height: number, ground = 0): Spot => ({ ...s, ...(height ? { height } : {}), ...(height === ground ? {} : { ground }) });
  it("his: ten feet across and ten up is 14 ft to them, 10 to the floor; from the other end as well", () => {
    const [elf, never] = [sq(1, 0, 1), up(sq(0, 2, 1), 10)];
    expect(inWords(measure(SQUARES, "alternate", [elf, never]))).toBe("14 ft (10 across, 10 up)");
    expect(inWords(beneath(SQUARES, "alternate", [elf, never]).last!)).toBe("10 ft");
    expect(beneath(SQUARES, "alternate", [elf, never]).first).toBeUndefined();
    expect(inWords(beneath(SQUARES, "alternate", [never, elf]).first!)).toBe("10 ft");
  });
  it("who stands on the ground, be it a hill, has one distance; the ground under one over a hill is the hill's", () => {
    expect(beneath(SQUARES, "five", [sq(0, 0, 1), up(sq(3, 0, 1), 20, 20)])).toEqual({});
    expect(beneath(SQUARES, "five", [sq(0, 0, 1), up(sq(3, 0, 1), 40, 20)]).last).toMatchObject({ total: 15, up: 20, whole: 25 });
    // A big one doesn't make the floor beneath it any nearer.
    expect(beneath(SQUARES, "five", [up(sq(0, 0, 1), 20, 20), up(sq(3, 0, 3), 30)]).last).toMatchObject({ up: -20 });
    expect(beneath(SQUARES, "five", [sq(0, 0)])).toEqual({});
  });
  it("the same however the pointer came into their square, and wherever in it", () => {
    const never = up(sq(2, 0, 1), 10);
    let last: Ruler | undefined;
    const tool = new RulerTool({ token: (x, y) => (Math.hypot(x - never.x, y - never.y) <= 50 ? never : undefined), changed: (r) => (last = r) });
    tool.grid = SQUARES;
    const how = { free: false, straight: false };
    tool.down([50, 50], how, true);
    for (const p of [[203, 3], [250, 50], [297, 97]] as [number, number][]) {
      tool.move(p, how);
      expect(last!.spots.at(-1), String(p)).toEqual(never);
    }
    tool.up([297, 3], how);
    expect(last!.spots.at(-1)).toEqual(never);
  });
});

describe("D1: how far, on squares", () => {
  const total = (how: "five" | "alternate" | "true", ...s: Spot[]) => measure(SQUARES, how, s).total;
  it("the PHB's way: every square 5 feet, slanting too", () => {
    expect(total("five", sq(0, 0), sq(6, 0))).toBe(30);
    expect(total("five", sq(0, 0), sq(4, 4))).toBe(20);
    expect(total("five", sq(3, 1), sq(0, 6))).toBe(25);
    expect(total("five", sq(2, 2), sq(2, 2))).toBe(0);
  });
  it("the DMG's option: 5, 10, 5, 10, on from corner to corner", () => {
    expect([1, 2, 3, 4, 5].map((n) => total("alternate", sq(0, 0), sq(n, n)))).toEqual([5, 15, 20, 30, 35]);
    expect(total("alternate", sq(0, 0), sq(5, 2))).toBe(30);
    // One slanting square, then another round a corner: the second counts 10.
    expect(measure(SQUARES, "alternate", [sq(0, 0), sq(1, 1), sq(2, 0)])).toMatchObject({ feet: [5, 15], total: 15, squares: 2 });
  });
  it("a way round: each corner, and all of it", () => {
    expect(measure(SQUARES, "five", [sq(0, 0), sq(3, 0), sq(3, 4), sq(1, 4)])).toMatchObject({ feet: [15, 35, 45], total: 45, squares: 9 });
  });
  it("the line's own length", () => {
    expect(measure(SQUARES, "true", [sq(0, 0), sq(3, 4)])).toMatchObject({ feet: [25], total: 25 });
    expect(total("true", sq(0, 0), sq(4, 4))).toBe(28);
  });
  it("between big creatures: from the nearest square of one to the nearest of the other", () => {
    const huge = sq(4, 0, 3);
    // Beside each other: 5 feet, whatever their size.
    expect([total("five", sq(3, 1), huge), total("five", sq(3, 3), huge), total("five", sq(7, 0, 2), huge), total("true", sq(3, 1), huge)]).toEqual([5, 5, 5, 5]);
    expect(total("five", sq(0, 1), huge)).toBe(20);
    expect(total("five", huge, sq(0, 1))).toBe(20);
    // Within its own room, and a Tiny one in a square's corner.
    expect(total("five", sq(5, 1), huge)).toBe(0);
    expect(total("five", { x: 25, y: 75, size: 0.5 }, sq(2, 0))).toBe(10);
  });
  it("wherever the grid starts, whatever its squares", () => {
    const g = grid("square", { size: 70, x: 33, y: -12 });
    const at = (c: number, r: number) => snap(g, 1, 33 + (c + 0.4) * 70, -12 + (r + 0.6) * 70);
    expect(measure(g, "five", [at(-3, 2), at(9, 7)]).total).toBe(60);
  });
});
describe("D1: hexes, and maps with no grid", () => {
  it.each(["hexRows", "hexColumns"] as const)("%s: as many steps as it takes", (type) => {
    const g = grid(type, { x: 17, y: 41 });
    // Step by step over the middles of neighbours, from every hex of a patch: the same count.
    const middles: { x: number; y: number }[] = [];
    for (let r = -4; r <= 4; r++)
      for (let c = -4; c <= 4; c++) {
        const [u, v] = [c * 100 + (Math.abs(r % 2) * 100) / 2, r * hexStep(100)];
        middles.push(type === "hexRows" ? { x: 17 + u, y: 41 + v } : { x: 17 + v, y: 41 + u });
      }
    const steps = (from: number) => {
      const far = new Map([[from, 0]]);
      for (const i of far.keys()) middles.forEach((m, j) => !far.has(j) && Math.hypot(m.x - middles[i]!.x, m.y - middles[i]!.y) < 110 && far.set(j, far.get(i)! + 1));
      return far;
    };
    for (const from of [40, 31]) for (const [j, n] of steps(from)) if (n <= 3) expect(measure(g, "five", [middles[from]!, middles[j]!]).squares, `${from} ${j}`).toBe(n);
  });
  it("no grid: the line, by the scale; and the scale from a line", () => {
    expect(measure(grid("none"), "five", [{ x: 0, y: 0 }, { x: 300, y: 400 }])).toMatchObject({ feet: [25], total: 25 });
    const size = scaleFrom(500, 100);
    expect(size).toBe(25);
    expect(measure(grid("none", { size }), "five", [{ x: 0, y: 0 }, { x: 300, y: 400 }]).total).toBe(100);
  });
});

describe("D1: the ruler in hand", () => {
  const FREE = { free: false, straight: false };
  function hand() {
    let now: Ruler | undefined;
    const t = new RulerTool({ token: (x) => (x > 1000 ? { x: 1150, y: 150, size: 3 } : undefined), changed: (r) => void (now = r) });
    Object.assign(t, { grid: SQUARES });
    const at = () => now?.spots.map((s) => [s.x, s.y]);
    return { t, at, ruler: () => now, press: (x: number, y: number) => t.down([x, y], FREE, true), move: (x: number, y: number) => t.move([x, y], FREE), up: (x: number, y: number) => t.up([x, y], FREE), click: (x: number, y: number) => (t.down([x, y], FREE, true), t.up([x, y], FREE)) };
  }
  it("a drag: from square to square, or to all a creature takes; the next one starts anew", () => {
    const h = hand();
    h.press(20, 30);
    h.move(320, 60);
    expect(h.at()).toEqual([[50, 50], [350, 50]]);
    h.up(1100, 100);
    expect(h.ruler()!.spots).toEqual([{ x: 50, y: 50 }, { x: 1150, y: 150, size: 3 }]);
    h.move(700, 700);
    expect(h.at()).toHaveLength(2);
    h.press(520, 520);
    h.move(620, 520);
    h.up(620, 520);
    expect(h.at()).toEqual([[550, 550], [650, 550]]);
  });
  it("clicks: a corner each, on to the pointer; twice in one place ends it; Backspace takes one back, Esc all", () => {
    const h = hand();
    h.click(20, 20);
    h.move(320, 20);
    h.click(320, 20);
    h.move(320, 420);
    expect(h.at()).toEqual([[50, 50], [350, 50], [350, 450]]);
    h.click(320, 420);
    h.click(320, 420);
    h.move(900, 900);
    expect(h.at()).toEqual([[50, 50], [350, 50], [350, 450]]);
    expect(h.t.key("Backspace")).toBe(true);
    expect(h.at()).toHaveLength(2);
    expect([h.t.key("Escape"), h.ruler(), h.t.key("Escape")]).toEqual([true, undefined, false]);
  });
  it("Alt: exactly there, whoever stands there", () => {
    const h = hand();
    h.t.down([12, 13], { free: true, straight: false }, true);
    h.t.move([1111, 99], { free: true, straight: false });
    expect(h.at()).toEqual([[12, 13], [1111, 99]]);
  });
});

describe("D1: a ruler the others see", () => {
  const R: Ruler = { spots: [{ x: 1, y: 2 }, { x: 3, y: 4 }], range: 30 };
  function table() {
    const s = new RoomStore(sql());
    const { map } = s.startMap({ name: "x", width: 10, height: 10 });
    s.setNames({ lyra: "Lyra" });
    const seats: (Seat & { got: string[] })[] = [];
    const live = new Live(s, () => seats, async (v) => ({ characters: v.characters, names: {} }));
    const sit = (v: Partial<Viewer>) => {
      const p: (typeof seats)[number] = { viewer: { email: "p@x.gr", campaign: "c", dm: false, characters: [], checked: Date.now(), look: null, ...v }, got: [], keep: (n) => void (p.viewer = n), send: (t) => void p.got.push(t), close: () => undefined };
      seats.push(p);
      return p;
    };
    const rulers = (p: { got: string[] }) => p.got.map((g) => FromRoom.parse(JSON.parse(g))).flatMap((m) => (m.type === "ruler" ? [[m.by, m.ruler]] : []));
    return { s, map, live, sit, rulers, say: (p: Seat, ruler: Ruler | null) => live.said(p, p, JSON.stringify({ type: "ruler", ruler })), seats };
  }
  it("goes to those with the same scene before them, not back; and away with who leaves", async () => {
    const t = table();
    (t.s as unknown as { shown(): string }).shown = () => "shown";
    const [dm, p, q, screen] = [t.sit({ dm: true, look: "another" }), t.sit({ characters: ["lyra"] }), t.sit({ email: "q@x.gr" }), t.sit({ screen: true })];
    // The DM is preparing another scene: nobody hears of it.
    await t.say(dm, R);
    expect([p, q, screen].flatMap(t.rulers)).toEqual([]);
    dm.viewer = { ...dm.viewer, look: "shown" };
    await t.say(dm, R);
    expect([p, q, screen].map(t.rulers)).toEqual(Array(3).fill([["DM", R]]));
    await t.say(p, R);
    expect([t.rulers(dm), t.rulers(p)]).toEqual([[["Lyra", R]], [["DM", R]]]);
    // The shared screen only shows.
    await t.say(screen, R);
    expect(t.rulers(q)).toHaveLength(2);
    t.seats.splice(1, 1);
    t.live.left(p);
    expect(t.rulers(dm).at(-1)).toEqual(["Lyra", null]);
  });

  const RED = "11111111-1111-4111-8111-111111111111";
  let env: Env;
  beforeEach(() => {
    const red = { id: RED, name: "Red", active: true, characters: 1 };
    env = { COMPANION: { contract: async () => 2, me: async (e: string) => ({ allowed: true, admin: e === "dm@x.gr" }), campaigns: async () => ({ ok: true, value: [red] }), characters: async () => ({ ok: true, value: { campaign: red, characters: [] } }) } as unknown as Bridge, ROOMS: rooms(), TEAM_DOMAIN: "t", ACCESS_AUD: "vtt", COMPANION_URL: "" } as Env;
  });
  it("how squares are counted is the DM's to say, for everyone", async () => {
    const put = async (as: string, diagonals: string) => (await handle(new Request(`https://vtt.example/api/campaigns/${RED}/measure`, { method: "PUT", headers: { origin: "https://vtt.example" }, body: JSON.stringify({ diagonals }) }), env, { access: { aud: "vtt", getIdentity: async () => ({ email: as }) } })).status;
    expect([await put("p@x.gr", "true"), await put("dm@x.gr", "seven"), await put("dm@x.gr", "alternate")]).toEqual([404, 400, 200]);
    const t = table();
    t.s.setDiagonals("alternate");
    for (const p of [t.sit({}), t.sit({ dm: true })]) {
      t.live.joined(p);
      expect(p.got.map((g) => JSON.parse(g)).find((m) => m.type === "table" || m.type === "dm").diagonals).toBe("alternate");
    }
  });
});

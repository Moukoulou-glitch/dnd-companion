import { describe, expect, it } from "vitest";
import { aimed, covers, lying, onGround, spellArea, tidy, touched, wordsOf, type Area } from "../../vtt/src/shared/areas.js";
import { inWords, measure } from "../../vtt/src/shared/measure.js";
import { SeenToken, ToRoom } from "../../vtt/src/shared/live.js";
import { MINI_Z } from "../../vtt/src/shared/blocks.js";
import { NO_GRID, packTiles, type Grid, type NewToken } from "../../vtt/src/shared/table.js";
import { RoomStore } from "../src/room.js";
import { Live, type Seat, type Viewer } from "../src/live.js";
import { sql } from "./fakes.js";

const GRID: Grid = { ...NO_GRID, type: "square", size: 100 };
const who = (id: string, c: number, r: number, height = 0, size = 1) => ({ id, x: (c + size / 2) * 100, y: (r + size / 2) * 100, size, height });
const area = (shape: Area["shape"], size: number, x: number, y: number, more: Partial<Area> = {}) => ({ shape, size, x, y, ...more });
const says = (a: ReturnType<typeof area>, ...t: ReturnType<typeof who>[]) => Object.fromEntries(touched(a, t, 100).map((x) => [x.id, x.how]));

describe("D2: how far, by height too", () => {
  const far = (a: ReturnType<typeof who>, b: ReturnType<typeof who>) => {
    const spot = ({ id: _, ...s }: ReturnType<typeof who>) => s;
    return inWords(measure(GRID, "five", [spot(a), spot(b)]));
  };
  it("across, up or down, and the straight line", () => {
    expect(far(who("a", 0, 0), who("b", 6, 0, 40))).toBe("50 ft (30 across, 40 up)");
    expect(far(who("b", 6, 0, 40), who("a", 0, 0))).toBe("50 ft (30 across, 40 down)");
    expect(far(who("a", 0, 0), who("b", 0, 0, 30))).toBe("30 ft (0 across, 30 up)");
    // Both up there: as on the ground. One down a pit.
    expect(far(who("a", 0, 0, 60), who("b", 4, 0, 60))).toBe("20 ft");
    expect(far(who("a", 0, 0), who("b", 3, 0, -20))).toBe("25 ft (15 across, 20 down)");
  });
  it("a creature is as tall as it's wide: from its nearest level", () => {
    const giant = who("g", 0, 0, 0, 3);
    expect(far(giant, who("b", 3, 0, 10))).toBe("5 ft");
    expect(far(giant, who("b", 3, 0, 15))).toBe("7 ft (5 across, 5 up)");
    expect(far(who("b", 3, 0, 15), giant)).toBe("7 ft (5 across, 5 down)");
  });
  it("a place on the map is on the ground", () => {
    const { id: _, ...flyer } = who("f", 0, 0, 30);
    expect(measure(GRID, "five", [flyer, { x: 450, y: 50 }])).toMatchObject({ total: 20, up: -30, whole: 36 });
  });
});

describe("D2: whom an area touches, by height", () => {
  it("a fireball on the ground, and one up there", () => {
    const at = (h: number) => who(String(h), 5, 5, h);
    expect(says(area("sphere", 20, 500, 500), at(0), at(15), at(20), at(60))).toEqual({ 0: "in", 15: "in", 20: "past", 60: "past" });
    expect(says(area("sphere", 20, 500, 500, { height: 60 }), at(0), at(60), at(80))).toEqual({ 0: "past", 60: "in", 80: "past" });
    // Rounder further up: who's at its rim on the ground isn't in it 15 feet higher.
    expect(says(area("sphere", 20, 500, 500), who("low", 8, 5), who("high", 8, 5, 15))).toEqual({ low: "in", high: "past" });
  });
  it("an aura goes with who has it, up there too; from all of them", () => {
    const aura = area("sphere", 15, 0, 0, { on: "c" });
    expect(says(aura, who("c", 5, 5, 30), who("under", 5, 6), who("beside", 6, 5, 30), who("above", 5, 6, 40))).toEqual({ c: "in", under: "past", beside: "in", above: "in" });
    expect(says(aura, who("c", 4, 4, 0, 3), who("over", 5, 5, 25), who("higher", 5, 5, 30))).toEqual({ c: "in", over: "in", higher: "past" });
  });
  it("a cylinder and a cube, as high as they are; one whose height isn't said, any", () => {
    const h = (n: number) => who(String(n), 5, 5, n);
    expect(says(area("cylinder", 10, 500, 500, { tall: 40 }), h(35), h(40), h(-10))).toEqual({ 35: "in", 40: "past", "-10": "past" });
    expect(says(area("cylinder", 10, 500, 500), h(400))).toEqual({ 400: "in" });
    expect(says(area("cube", 15, 550, 550), h(10), h(15))).toEqual({ 10: "in", 15: "past" });
    // Grease: a square on the ground.
    expect(says(area("cube", 10, 600, 600, { tall: 5 }), h(0), h(5))).toEqual({ 0: "in", 5: "past" });
  });
  it("a dragon's breath from above: level it passes over them; pointed at them it doesn't", () => {
    const dragon = who("d", 0, 4, 30, 3);
    const [near, far] = [who("near", 7, 5), who("far", 14, 5)];
    const breath = area("cone", 60, 0, 0, { on: "d", direction: 90 });
    expect(says(breath, dragon, near)).toEqual({ near: "past" });
    const at = aimed(breath, 100, dragon, near);
    expect(at.direction).toBe(90);
    expect(at.tilt).toBeLessThan(-30);
    expect(says({ ...breath, ...at }, dragon, near)).toMatchObject({ near: "in" });
    // Straight down, on who's right under it.
    expect(says({ ...breath, tilt: -90 }, dragon, who("under", 1, 5), far)).toEqual({ d: "past", under: "in" });
    // Up at a flyer, from the ground.
    const mage = who("m", 0, 0);
    const flyer = who("f", 6, 0, 30);
    const line = area("line", 100, 0, 0, { on: "m", direction: 90, width: 5 });
    expect(says(line, mage, flyer)).toEqual({ f: "past" });
    const up = aimed(line, 100, mage, flyer, true);
    expect(up.tilt).toBeGreaterThan(40);
    expect(says({ ...line, ...up }, mage, flyer)).toMatchObject({ f: "in" });
  });
  it("on one level it points level, whatever the level", () => {
    const [a, b] = [who("a", 0, 0, 50), who("b", 5, 0, 50)];
    expect(aimed(area("cone", 30, 0, 0, { on: "a" }), 100, a, b)).toEqual({ direction: 90, tilt: 0 });
    expect(aimed(area("cone", 30, 200, 200), 100, undefined, { x: 200, y: 700 })).toEqual({ direction: 180, tilt: 0 });
  });
  it("seen from above, aslant: shorter, with a round end", () => {
    const l = lying(area("cone", 40, 0, 0, { direction: 90, tilt: -60, height: 40 }), 100);
    const x = l.corners!.map((p) => p.x);
    // 40 feet at 60 degrees: 20 across, and half of its end's 40 aslant.
    expect(Math.max(...x)).toBeCloseTo(400 + 400 * Math.sin(Math.PI / 3), 0);
    expect([Math.min(...x), l.up]).toEqual([0, 40]);
  });
  it("a 20-foot cone from 30 feet up, 45 degrees down: over the one it seems to lie on", () => {
    // As Giorgos had it: 20 feet across, 36 in a straight line.
    const [g1, g2] = [who("g1", 0, 0, 30), who("g2", 4, 0)];
    const cone = area("cone", 20, 0, 0, { on: "g1", direction: 90, tilt: -45 });
    expect(covers(lying(cone, 100, g1), { x: 450, y: 50 })).toBe(true);
    expect(touched(cone, [g1, g2], 100).find((t) => t.id === "g2")).toMatchObject({ how: "past", goes: "above" });
    expect(onGround(cone, 100, g1)).toBe("none");
    // The same from the ground at someone up there: under them.
    expect(touched(area("sphere", 20, 500, 500), [who("up", 5, 5, 60)], 100)).toMatchObject([{ how: "past", goes: "below" }]);
  });
  it("what's filled on the map is just where someone on the ground would be in it", () => {
    const dragon = who("d", 0, 4, 30, 3);
    for (const a of [area("cone", 60, 0, 0, { on: "d", direction: 90, tilt: -40 }), area("line", 60, 0, 0, { on: "d", direction: 120, tilt: -45, width: 10 }), area("cone", 60, 0, 0, { on: "d", tilt: -90 })]) {
      const on = onGround(a, 100, dragon);
      if (typeof on === "string") throw new Error(on);
      const l = { from: { x: 0, y: 0 }, up: 0, ...on };
      let [same, all, inside] = [0, 0, 0];
      for (let x = -300; x < 1500; x += 50)
        for (let y = -300; y < 1500; y += 50) {
          // A point: a creature too small to matter, but as tall as one that stands.
          const hit = touched(a, [dragon, { id: "p", x, y, size: 0.01, height: 0 }, { id: "q", x, y, size: 0.01, height: 2.5 }], 100).some((t) => t.id !== "d" && t.how !== "past");
          all++;
          if (hit) inside++;
          if (hit === covers(l, { x, y })) same++;
        }
      expect(inside).toBeGreaterThan(5);
      expect(same / all).toBeGreaterThan(0.985);
    }
  });
  it("a sphere up there: a smaller circle, or none; on the ground, all of it", () => {
    expect(onGround(area("sphere", 20, 500, 500), 100)).toBe("all");
    expect(onGround(area("sphere", 20, 500, 500, { height: 17 }), 100)).toEqual({ circle: 320 });
    expect(onGround(area("sphere", 20, 500, 500, { height: 30 }), 100)).toBe("none");
    expect([onGround(area("cylinder", 10, 0, 0, { tall: 40, height: 10 }), 100), onGround(area("cylinder", 10, 0, 0, { tall: 40, height: -10 }), 100), onGround(area("cube", 15, 0, 0, { height: 20 }), 100), onGround(area("cone", 15, 0, 0, { direction: 90 }), 100)]).toEqual(["none", "all", "none", "all"]);
  });
  it("tidied: nothing its shape has no use for", () => {
    expect(tidy({ shape: "sphere", tall: 5, width: 5, tilt: 10, height: 0 })).toEqual({ shape: "sphere" });
    expect(tidy({ shape: "cone", tilt: 10, height: 20, on: "x" })).toEqual({ shape: "cone", tilt: 10, on: "x" });
  });
  it("a spell's height, where it's written", () => {
    const of = (area: string, text: string) => spellArea({ name: "x", area, range: "120 feet", text: [text] });
    expect(of("40-foot cylinder", "in a 10-foot-radius, 40-foot-high cylinder")).toMatchObject({ size: 10, tall: 40 });
    expect(of("40-foot cylinder", "fall in a 20-foot-tall cylinder with a 40-foot radius")).toMatchObject({ size: 40, tall: 20 });
    expect(of("20-foot cube", "weeds sprout in a 20-foot square starting")).toMatchObject({ shape: "cube", size: 20, tall: 5 });
    expect(of("20-foot cube", "each creature in a 20-foot cube")).not.toHaveProperty("tall");
    expect(wordsOf(of("20-foot cube", "")!)).toBe("20 ft cube");
  });
});

describe("D2: at the table", () => {
  const pic = (n: number) => new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 0, 0, 0, n]);
  function table() {
    const s = new RoomStore(sql());
    const { map } = s.startMap({ name: "Hall", width: 256, height: 256 });
    s.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: pic(1) }]));
    const done = s.finishMap(map);
    if (!done.ok) throw new Error(done.error);
    s.addMinis(map, packTiles([{ z: MINI_Z, x: 0, y: 0, body: pic(2) }]));
    s.show(done.value.id);
    const add = (t: Partial<NewToken>) => {
      const r = s.addToken(done.value.id, { x: 50, y: 50, ...t });
      if (!r.ok) throw new Error(r.error);
      return r.value.id;
    };
    return { s, scene: done.value.id, add };
  }
  it("a player raises their own, nobody else's; and the others are told, but not of the hidden", async () => {
    const t = table();
    const [mine, theirs, lurker] = [t.add({ character: "lyra" }), t.add({ character: "bren" }), t.add({ hidden: true, height: 45 })];
    const sent: string[] = [];
    const v: Viewer = { email: "p@x.gr", campaign: "c", dm: false, characters: ["lyra"], checked: 0, look: null };
    const seat: Seat = { viewer: v, keep: (n) => (seat.viewer = n), send: (x) => void sent.push(x), close: () => undefined };
    const live = new Live(t.s, () => [seat], async () => ({ characters: ["lyra"], names: {} }), () => 0);
    const raise = (token: string, height: number) => live.said(seat, seat, JSON.stringify({ type: "height", token, height }));
    await raise(mine, 30);
    await raise(theirs, 30);
    await raise(lurker, 5);
    const of = (id: string) => {
      const all = t.s.tokens(t.scene);
      return all.ok ? all.value.tokens.find((x) => x.id === id) : undefined;
    };
    expect([of(mine)?.height, of(theirs)?.height, of(lurker)?.height]).toEqual([30, undefined, 45]);
    const seen = t.s.table(["bren"]).tokens;
    expect(seen.map((x) => [x.id, x.height])).toEqual([[mine, 30], [theirs, undefined]]);
    for (const x of seen) SeenToken.parse(x);
    expect(sent.join()).not.toMatch(/"height":45/);
    // Back on the ground there's nothing to keep: a page from before can read it again.
    await raise(mine, 0);
    expect(of(mine)).not.toHaveProperty("height");
  });
  it("only whole feet, within reason; a move keeps the height", () => {
    for (const height of [20_000, 2.5, "9"]) expect(ToRoom.safeParse({ type: "height", token: "a", height }).success).toBe(false);
    const t = table();
    const id = t.add({ height: 20 });
    t.s.changeToken(id, { x: 90, y: 90 });
    const all = t.s.tokens(t.scene);
    expect(all.ok && all.value.tokens[0]).toMatchObject({ x: 90, height: 20 });
  });
});

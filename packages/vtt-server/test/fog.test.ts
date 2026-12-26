import { describe, expect, it } from "vitest";
import { COVERED, OPEN, cutState, fromText, openAt, tileIndex, tileRect, toText, tokenOpen, touched, type Shape } from "../../vtt/src/shared/fog.js";
import { packTiles, tileCount, unpackTiles, type TileOf } from "../../vtt/src/shared/table.js";
import { RoomStore } from "../src/room.js";
import { sql } from "./fakes.js";

const box = (x: number, y: number, w: number, h: number, open = true): Shape => ({ open, points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
/** A picture whose last byte says which one it is. */
const pic = (n: number) => new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 0, 0, 0, n]);

describe("3b: what's open", () => {
  it("the last shape over a point decides; outside them all, covered", () => {
    const shapes = [box(0, 0, 100, 100), box(40, 40, 20, 20, false), box(45, 45, 5, 5)];
    expect([[10, 10], [42, 42], [47, 47], [200, 5]].map(([x, y]) => openAt(shapes, x!, y!))).toEqual([true, false, true, false]);
  });
  it("a token beside a wall doesn't show through it; a big one shows by any of its squares", () => {
    const room = [box(0, 0, 100, 100)];
    expect(tokenOpen(room, 100, { x: 150, y: 50, size: 1 })).toBe(false);
    expect(tokenOpen(room, 100, { x: 100, y: 100, size: 2 })).toBe(true);
    expect(tokenOpen(room, 100, { x: 250, y: 50, size: 3 })).toBe(false);
  });
  it("which tiles are whole, cut or covered agrees with every point of them", () => {
    const map = { width: 2000, height: 1300 };
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let round = 0; round < 25; round++) {
      const shapes: Shape[] = [];
      const now = new Map<string, number | "cut">();
      for (let i = 0; i < 6; i++) {
        const s: Shape = rnd(2) ? box(rnd(1500), rnd(1000), 60 + rnd(900), 60 + rnd(700), rnd(3) > 0) : { open: rnd(3) > 0, points: Array.from({ length: 3 + rnd(4) }, () => [rnd(2000), rnd(1300)] as [number, number]) };
        shapes.push(s);
        for (const t of touched(map, shapes, s)) now.set(`${t.z}/${t.x}/${t.y}`, t.now);
      }
      // One taken back: the same as if it had never been.
      const gone = shapes.pop()!;
      for (const t of touched(map, shapes, gone)) now.set(`${t.z}/${t.x}/${t.y}`, t.now);
      for (let z = 0; z < 4; z++)
        for (let y = 0; y * 256 * 2 ** z < map.height; y++)
          for (let x = 0; x * 256 * 2 ** z < map.width; x++) {
            const is = now.get(`${z}/${x}/${y}`) ?? COVERED;
            if (is === "cut") continue;
            const r = tileRect(map, { z, x, y });
            for (let i = 0; i < 40; i++) {
              const [px, py] = [r.x + ((r.right - r.x) * (rnd(998) + 1)) / 1000, r.y + ((r.bottom - r.y) * (rnd(998) + 1)) / 1000];
              expect(openAt(shapes, px, py), `${round} ${z}/${x}/${y} at ${px},${py}`).toBe(is === OPEN);
            }
          }
    }
  });
  it("a box along the tiles' own edges cuts none", () => {
    expect(touched({ width: 1024, height: 1024 }, [box(256, 256, 256, 256)], box(256, 256, 256, 256)).filter((t) => t.z === 0)).toEqual([{ z: 0, x: 1, y: 1, now: OPEN }]);
  });
});

describe("3b: what a player is sent", () => {
  const SIZE = { width: 600, height: 300 };
  /** A shown scene of 3 × 2 tiles and the levels above. */
  function table() {
    const s = new RoomStore(sql());
    const { map } = s.startMap({ name: "Crypt", ...SIZE });
    const tiles: TileOf[] = [];
    for (const [z, a, d] of [[0, 3, 2], [1, 2, 1], [2, 1, 1]] as const) for (let y = 0; y < d; y++) for (let x = 0; x < a; x++) tiles.push({ z, x, y });
    expect(tiles.length).toBe(tileCount(SIZE.width, SIZE.height));
    value(s.addTiles(map, packTiles(tiles.map((t) => ({ ...t, body: pic(1) })))));
    const scene = value(s.finishMap(map)).id;
    s.show(scene);
    const gets = (t: TileOf, dm = false) => {
      const f = s.tile(map, t.z, t.x, t.y, dm);
      return f && [new Uint8Array(f.body).at(-1), !!f.cut];
    };
    const states = (of: [TileOf, number][]) => {
      const b = new Uint8Array(tileCount(SIZE.width, SIZE.height));
      for (const [t, n] of of) b[tileIndex(SIZE, t)] = n;
      return toText(b);
    };
    return { s, map, scene, gets, states };
  }
  const [WHOLE, CUT, DARK, TOP] = [{ z: 0, x: 0, y: 0 }, { z: 0, x: 1, y: 0 }, { z: 0, x: 2, y: 1 }, { z: 2, x: 0, y: 0 }];

  it("covered: nothing at any size; open: the tile; at an edge: only the cut one, never the whole", () => {
    const { s, scene, gets, states } = table();
    expect(gets(TOP)).toEqual([1, false]);
    value(s.changeCover(scene, { on: true, edition: 0, shapes: [], states: states([]), drew: 0 }));
    expect([WHOLE, CUT, DARK, TOP].map((t) => gets(t))).toEqual([null, null, null, null]);
    expect(gets(TOP, true)).toEqual([1, false]);
    // Cut tiles on their way are nobody's yet.
    value(s.coverTiles(scene, 2, true, packTiles([{ ...CUT, body: pic(7) }, { ...TOP, body: pic(8) }])));
    expect(gets(CUT)).toBeNull();
    value(s.changeCover(scene, { on: true, edition: 1, shapes: [box(0, 0, 400, 256)], states: states([[WHOLE, OPEN], [CUT, cutState(2)], [TOP, cutState(2)]]), drew: 2 }));
    expect([WHOLE, CUT, DARK, TOP].map((t) => gets(t))).toEqual([[1, false], [7, true], null, [8, true]]);
    // Covered again: gone, the cut ones too.
    value(s.changeCover(scene, { on: true, edition: 2, shapes: [], states: states([]), drew: 0 }));
    expect([WHOLE, CUT, TOP].map((t) => gets(t))).toEqual([null, null, null]);
  });
  it("a pack of tiles holds what each of them would give, and is kept only when it's the map's own", () => {
    const { s, map, scene, states } = table();
    const pack = (dm = false) => {
      const p = s.pack(map, 0, 0, 0, dm);
      return p && { keep: p.keep, tiles: unpackTiles(new Uint8Array(p.body))!.map((t) => [t.x, t.y, t.body.at(-1)]) };
    };
    const all = { keep: true, tiles: [[0, 0, 1], [1, 0, 1], [2, 0, 1], [0, 1, 1], [1, 1, 1], [2, 1, 1]] };
    expect(pack()).toEqual(all);
    value(s.coverTiles(scene, 1, true, packTiles([{ ...CUT, body: pic(7) }])));
    value(s.changeCover(scene, { on: true, edition: 0, shapes: [box(0, 0, 400, 256)], states: states([[WHOLE, OPEN], [CUT, cutState(1)]]), drew: 1 }));
    expect(pack()).toEqual({ keep: false, tiles: [[0, 0, 1], [1, 0, 7]] });
    expect(pack(true)).toEqual(all);
    value(s.changeCover(scene, { on: true, edition: 1, shapes: [], states: states([]), drew: 0 }));
    expect(pack()).toBeNull();
    s.show(null);
    expect([pack(), s.pack(map, 0, 9, 0, true), s.pack(map, 9, 0, 0, true)]).toEqual([null, null, null]);
  });
  it("a change that isn't whole, or built on an older one, changes nothing", () => {
    const { s, scene, gets, states } = table();
    value(s.changeCover(scene, { on: true, edition: 0, shapes: [], states: states([]), drew: 0 }));
    const c = { on: true, edition: 1, shapes: [box(0, 0, 400, 256)], states: states([[CUT, cutState(2)]]), drew: 1 };
    expect(s.changeCover(scene, c)).toEqual({ ok: false, error: "incomplete" });
    expect(s.changeCover(scene, { ...c, drew: 0 })).toEqual({ ok: false, error: "incomplete" });
    expect(s.changeCover(scene, { ...c, edition: 0 })).toEqual({ ok: false, error: "bad-request" });
    expect(s.changeCover(scene, { ...c, states: "AAAA" })).toEqual({ ok: false, error: "bad-request" });
    expect(s.coverTiles(scene, 5, true, packTiles([{ ...CUT, body: pic(7) }])).ok).toBe(false);
    expect(gets(CUT)).toBeNull();
    // One given up on: its tiles never turn up in the next.
    value(s.coverTiles(scene, 2, true, packTiles([{ ...CUT, body: pic(66) }])));
    value(s.coverTiles(scene, 2, true, packTiles([{ ...TOP, body: pic(9) }])));
    expect(s.changeCover(scene, { ...c, states: states([[CUT, cutState(2)], [TOP, cutState(2)]]) })).toEqual({ ok: false, error: "incomplete" });
    value(s.changeCover(scene, { ...c, states: states([[TOP, cutState(2)]]) }));
    expect([gets(CUT), gets(TOP)]).toEqual([null, [9, true]]);
  });
  it("tokens under the cover aren't told, but for a player's own; a drag into the dark isn't followed", () => {
    const { s, scene, states } = table();
    value(s.changeScene(scene, { grid: { type: "square", size: 100, x: 0, y: 0, color: "#ffffff", opacity: 0.3, line: 1 } }));
    const add = (x: number, more: object) => value(s.addToken(scene, { x, y: 50, ...more })).id;
    const [near, far, mine] = [add(50, { label: "Guard" }), add(550, { label: "Lich" }), add(450, { character: "lyra" })];
    value(s.changeCover(scene, { on: true, edition: 0, shapes: [box(0, 0, 256, 256)], states: states([[WHOLE, OPEN]]), drew: 0 }));
    expect(s.table(["lyra"]).tokens.map((t) => t.id)).toEqual([near, mine]);
    expect(s.table(["borin"]).tokens.map((t) => t.id)).toEqual([near]);
    const p = { dm: false, characters: ["lyra"], look: null };
    expect([s.sees(p, near), s.sees(p, near, { x: 60, y: 60 }), s.sees(p, near, { x: 550, y: 50 }), s.sees(p, far), s.mayMove(p, mine)]).toEqual([true, true, false, false, true]);
    // Nor its shapes and areas' number, only what's open of each tile.
    expect(Object.keys(s.table([]).scene!).sort()).toEqual(["cover", "grid", "id", "map", "memory", "sight"]);
    value(s.changeCover(scene, { on: false, edition: 1, shapes: [], states: states([]), drew: 0 }));
    expect(s.table([]).tokens.length).toBe(3);
  });
  it("bytes that aren't this map's say nothing", () => {
    expect([fromText(SIZE, "!!"), fromText(SIZE, "AAAA")]).toEqual([undefined, undefined]);
  });
});

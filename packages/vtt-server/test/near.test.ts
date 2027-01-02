import { describe, expect, it } from "vitest";
import { packTiles, type NewToken } from "../../vtt/src/shared/table.js";
import { castKey } from "../../vtt/src/shared/casts.js";
import { RoomStore } from "../src/room.js";
import { sql } from "./fakes.js";

const pic = new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 0, 0, 0, 1]);
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const M = (n: number) => `m:00000000-0000-4000-8000-00000000000${n}`;
const room = () => {
  const s = new RoomStore(sql());
  const scene = () => {
    const { map } = s.startMap({ name: "Hall", width: 512, height: 512 });
    value(s.addTiles(map, packTiles([[0, 0, 0], [0, 1, 0], [0, 0, 1], [0, 1, 1], [1, 0, 0]].map(([z, x, y]) => ({ z: z!, x: x!, y: y!, body: pic })))));
    const id = value(s.finishMap(map)).id;
    value(s.changeScene(id, { grid: { type: "square", size: 64, x: 0, y: 0, color: "#ffffff", opacity: 0.3, line: 1 } }));
    return id;
  };
  const add = (on: string, c: number, r: number, more: Partial<NewToken>) => value(s.addToken(on, { x: c * 64 + 32, y: r * 64 + 32, ...more })).id;
  return { s, scene, add };
};

describe("E6: how far everyone is, for the companion", () => {
  it("by the campaign's own counting, with the height; the nearest of two tokens of one", () => {
    const { s, scene, add } = room();
    const hall = scene();
    s.show(hall);
    add(hall, 0, 0, { character: "lyra" });
    add(hall, 3, 3, { character: "borin" });
    add(hall, 6, 0, { character: "borin" });
    add(hall, 4, 0, { monster: M(1), height: 15 });
    add(hall, 1, 1, {});
    expect(s.near("lyra", null)).toEqual({ borin: { feet: 15 }, [M(1)]: { feet: 25, up: 15 } });
    expect(s.near(M(1), null)).toMatchObject({ lyra: { feet: 25, up: -15 } });
    s.setDiagonals("alternate");
    expect(s.near("lyra", null)!.borin).toEqual({ feet: 20 });
    expect(s.near("nobody", null)).toBeNull();
  });
  it("a player is told only of those they see, and nothing from one they don't", () => {
    const { s, scene, add } = room();
    const hall = scene();
    s.show(hall);
    add(hall, 0, 0, { character: "lyra" });
    add(hall, 2, 0, { monster: M(1) });
    add(hall, 3, 0, { monster: M(2), hidden: true });
    expect(s.near("lyra", ["lyra"])).toEqual({ [M(1)]: { feet: 10 } });
    expect(s.near(M(2), ["lyra"])).toBeNull();
    expect(Object.keys(s.near("lyra", null)!)).toHaveLength(2);
  });
  it("where the players aren't shown is the DM's alone", () => {
    const { s, scene, add } = room();
    const [hall, crypt] = [scene(), scene()];
    add(crypt, 0, 0, { character: "lyra" });
    add(crypt, 1, 0, { monster: M(1) });
    for (const shown of [null, hall]) {
      if (shown) s.show(shown);
      expect(s.near("lyra", ["lyra"])).toBeNull();
      expect(s.near(M(1), null)).toEqual({ lyra: { feet: 5 } });
    }
  });
});

describe("who stands in a spell, for the companion's list of who must save", () => {
  it("those in it, nobody hidden; for a player, of those they see", () => {
    const { s, scene, add } = room();
    const hall = scene();
    s.show(hall);
    add(hall, 0, 0, { character: "deos" });
    add(hall, 4, 4, { monster: M(1) });
    add(hall, 5, 4, { monster: M(2), hidden: true });
    add(hall, 4, 5, { character: "borin" });
    add(hall, 1, 0, { monster: M(3) });
    // Not set down yet: who's there at all, so that a hidden one isn't listed either.
    expect(s.caught("deos", "Web", null)).toEqual({ seen: ["deos", M(1), "borin", M(3)] });
    value(s.changeAreas(hall, { remove: [], put: [{ id: "11111111-1111-4111-8111-111111111111", shape: "sphere", size: 10, x: 4 * 64 + 32, y: 5 * 64, color: "#ffffff", label: "Web - Deos", by: castKey("deos", "Web") } as never] }));
    const got = s.caught("deos", "Web", null)!;
    expect([...got.inside!].sort()).toEqual([M(1), "borin"].sort());
    expect(got.seen).not.toContain(M(2));
    expect(JSON.stringify(s.caught("deos", "Web", ["deos"]))).not.toContain(M(2));
    expect(s.caught("deos", "Moonbeam", null)).not.toHaveProperty("inside");
    expect(s.caught("nobody", "Web", null)).toBeNull();
    // A monster's, still being aimed: nobody but the DM learns of it.
    value(s.changeAreas(hall, { remove: [], put: [{ id: "22222222-2222-4222-8222-222222222222", shape: "sphere", size: 10, x: 4 * 64 + 32, y: 5 * 64, color: "#ffffff", label: "Fire Breath", aim: true, by: castKey(M(1), "Fire Breath") } as never] }));
    expect(s.caught(M(1), "Fire Breath", null)!.inside).toContain("borin");
    expect(s.caught(M(1), "Fire Breath", ["deos", "borin"])).not.toHaveProperty("inside");
  });
});

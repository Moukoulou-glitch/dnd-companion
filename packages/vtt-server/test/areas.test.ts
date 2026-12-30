import { beforeEach, describe, expect, it } from "vitest";
import type { Bridge } from "@dnd/vtt-contract";
import { AREAS_MAX, covers, lying, placeFor, spellArea, touched, type Area, type AreaKind, type Shape } from "../../vtt/src/shared/areas.js";
import { Eyes } from "../../vtt/src/shared/eyes.js";
import { inside } from "../../vtt/src/shared/blocks.js";
import { MINI_Z } from "../../vtt/src/shared/blocks.js";
import { NO_GRID, packTiles, type Grid, type NewToken } from "../../vtt/src/shared/table.js";
import type { Wall } from "../../vtt/src/shared/walls.js";
import { AreaTool } from "../../vtt/src/AreaTool.js";
import { handle, type Env } from "../src/index.js";
import { RoomStore } from "../src/room.js";
import { rooms, sql } from "./fakes.js";

const GRID: Grid = { ...NO_GRID, type: "square", size: 100 };
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** A creature by its top left square. */
const who = (id: string, c: number, r: number, size = 1) => ({ id, x: (c + size / 2) * 100, y: (r + size / 2) * 100, size });
const area = (shape: Shape, size: number, x: number, y: number, more: Partial<Area> = {}) => ({ shape, size, x, y, ...more });
/** Which squares of a patch are counted in, a row each. */
function squares(a: ReturnType<typeof area>, n = 10, more: ReturnType<typeof who>[] = []) {
  const all = Array.from({ length: n * n }, (_, i) => who(`${i % n} ${Math.floor(i / n)}`, i % n, Math.floor(i / n)));
  const on = new Set(touched(a, [...all, ...more], 100).filter((t) => t.how === "in").map((t) => t.id));
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (on.has(`${c} ${r}`) ? "#" : ".")).join(""));
}

describe("D3: shapes and squares", () => {
  it("a 20-foot sphere on a corner: the DMG's circle", () => {
    expect(squares(area("sphere", 20, 500, 500))).toEqual(["..........", "...####...", "..######..", ".########.", ".########.", ".########.", ".########.", "..######..", "...####...", ".........."]);
    expect(squares(area("cylinder", 20, 500, 500))).toEqual(squares(area("sphere", 20, 500, 500)));
  });
  it("a cone: as wide as it's far", () => {
    // 15 feet to the right, from the middle of a square's side.
    expect(squares(area("cone", 15, 200, 350, { direction: 90 }), 7)).toEqual([".......", ".......", "....#..", "..###..", "....#..", ".......", "......."]);
    const c = lying(area("cone", 30, 0, 0, { direction: 180 }), 100);
    expect([covers(c, { x: 0, y: 300 }), covers(c, { x: 145, y: 300 }), covers(c, { x: 155, y: 300 }), covers(c, { x: 0, y: 601 }), covers(c, { x: 0, y: -1 })]).toEqual([true, true, false, false, false]);
  });
  it("a line, a cube, turned any way", () => {
    expect(squares(area("line", 20, 100, 250, { width: 5, direction: 90 }), 6)).toEqual(["......", "......", ".####.", "......", "......", "......"]);
    expect(squares(area("line", 20, 250, 500, { width: 10, direction: 0 }), 6).slice(1, 5)).toEqual([".###..", ".###..", ".###..", ".###.."]);
    expect(squares(area("cube", 15, 250, 250), 6)).toEqual(["......", ".###..", ".###..", ".###..", "......", "......"]);
    // By 45 degrees: the same reach across its corners.
    const d = lying(area("cube", 10, 0, 0, { direction: 45 }), 100);
    expect([covers(d, { x: 135, y: 0 }), covers(d, { x: 95, y: 95 }), covers(d, { x: 0, y: 145 })]).toEqual([true, false, false]);
  });
  it("carried: from the side of who has it, whatever their size; a circle, so far from them", () => {
    const dragon = who("dragon", 0, 2, 3);
    const breath = area("cone", 15, 0, 0, { on: "dragon", direction: 90 });
    expect(lying(breath, 100, dragon).from).toEqual({ x: 300, y: 350 });
    const hit = touched(breath, [dragon, who("near", 3, 3), who("far", 6, 3), who("behind", 0, 0)], 100);
    expect(hit).toEqual([{ id: "near", how: "in", covered: false, own: false }]);
    // Spirit Guardians, 15 feet: three squares from each side of a Medium one.
    const cleric = who("c", 5, 5);
    const seen = touched(area("sphere", 15, 0, 0, { on: "c" }), [cleric, who("three", 8, 5), who("four", 9, 5)], 100);
    expect(seen.map((t) => [t.id, t.how, t.own])).toEqual([["c", "in", true], ["three", "in", false]]);
    // Gone from the map: it touches nobody.
    expect(touched(breath, [who("near", 3, 3)], 100)).toEqual([]);
  });
  it("a big one by any of its squares; hardly touched: at its edge", () => {
    const fireball = area("sphere", 20, 500, 500);
    expect(touched(fireball, [who("huge", 8, 4, 3), who("corner", 2, 1), who("tiny", 5, 5, 0.5), who("off", 9, 9)], 100).map((t) => [t.id, t.how])).toEqual([["huge", "in"], ["corner", "edge"], ["tiny", "in"]]);
  });
  it("behind a wall from where it starts: said, and still there", () => {
    const wall: Wall = { id: uid(1), kind: "wall", points: [[600, 0], [600, 1000]] };
    const eyes = new Eyes().at("s", 1, { width: 1000, height: 1000 }, () => [wall]);
    const sees = (from: { x: number; y: number }) => (p: { x: number; y: number }) => inside(eyes.from(from), p);
    expect(touched(area("sphere", 20, 500, 500), [who("here", 4, 4), who("there", 7, 4)], 100, sees)).toEqual([{ id: "here", how: "in", covered: false, own: false }, { id: "there", how: "in", covered: true, own: false }]);
  });
  it("set down: circles on corners, cubes along the squares, Alt aside", () => {
    const at = (shape: Shape, size: number, x: number, y: number) => placeFor(GRID, { shape, size, color: "#ffffff" }, x, y);
    expect(at("sphere", 20, 460, 530)).toEqual({ x: 500, y: 500 });
    expect([at("cube", 15, 460, 530), at("cube", 20, 460, 530)]).toEqual([{ x: 450, y: 550 }, { x: 500, y: 500 }]);
    expect(at("cone", 15, 460, 530)).toEqual({ x: 450, y: 550 });
    expect(placeFor(NO_GRID, { shape: "sphere", size: 20, color: "#ffffff" }, 12, 34)).toEqual({ x: 12, y: 34 });
  });
  it("a spell's, where only its range or its words say it", () => {
    const of = (range: string, text = "", area?: string) => {
      const a = spellArea({ name: "x", range, text: [text], area });
      return a && [a.shape, a.size, a.self];
    };
    // Spirit Guardians, as the content has it: no area of its own.
    expect(of("Self", "They flit around you to a distance of 15 feet for the duration.")).toEqual(["sphere", 15, true]);
    expect(of("Self", "each creature you choose within 30 feet of you (including you) has a +10 bonus")).toEqual(["sphere", 30, true]);
    expect(of("Self (30-foot radius)")).toEqual(["sphere", 30, true]);
    expect(of("Self", "Energy radiates from you in an aura with a 30-foot radius.", "30-foot radius")).toEqual(["sphere", 30, true]);
    expect(of("120 feet", "a twisting pattern inside a 30-foot cube within range")).toEqual(["cube", 30, false]);
    expect(of("60 feet", "slick grease covers", "10-foot square")).toEqual(["cube", 10, false]);
    // Flame Strike: the content's 40 is its height.
    expect(of("60 feet", "Each creature in a 10-foot-radius, 40-foot-high cylinder centered on a point", "40-foot cylinder")).toEqual(["cylinder", 10, false]);
    // Light, and pictures "no larger than", aren't.
    expect(of("Self", "The blade sheds bright light in a 10-foot radius", "10-foot radius")).toBeUndefined();
    expect(of("30 feet", "it must be no larger than a 5-foot cube.")).toBeUndefined();
    expect(of("60 feet", "each creature within 30 feet of you")).toBeUndefined();
  });
  it("a spell's, from the content; nothing where it isn't clear", () => {
    expect(spellArea({ name: "Fireball", area: "20-foot sphere", range: "150 feet" })).toEqual({ name: "Fireball", shape: "sphere", size: 20, self: false });
    expect(spellArea({ name: "Lightning Bolt", area: "100-foot line", range: "Self", text: ["A stroke of lightning forming a line 100 feet long and 5 feet wide blasts out"] })).toEqual({ name: "Lightning Bolt", shape: "line", size: 100, width: 5, self: true });
    expect(spellArea({ name: "Gust of Wind", area: "60-foot line", range: "Self", text: ["A line of strong wind 60 feet long and 10 feet wide"] })?.width).toBe(10);
    for (const area of [undefined, "a big one", "5280-foot cube"]) expect(spellArea({ name: "x", area })).toBeUndefined();
  });
});

describe("D3: the tool", () => {
  const FREE = { free: false, straight: false };
  function hand(next: AreaKind & { self?: boolean }) {
    const mage = who("mage", 2, 2);
    let picked: string | undefined;
    const t: AreaTool = new AreaTool({ feet: () => 0, token: (x, y) => (Math.hypot(x - mage.x, y - mage.y) < 50 ? mage : undefined), bearer: () => mage, change: (c) => (t.areas = [...t.areas.filter((a) => !c.remove.includes(a.id) && !c.put.some((p) => p.id === a.id)), ...c.put]), pick: (id) => (t.picked = picked = id), redraw: () => undefined });
    Object.assign(t, { grid: GRID, next });
    const go = (...ps: [number, number][]) => {
      t.down(ps[0]!, FREE, true);
      for (const p of ps.slice(1)) t.move(p, FREE);
      t.up(ps.at(-1)!, FREE);
    };
    return { t, go, picked: () => picked };
  }
  it("a click sets a circle down; pressed on a creature only a spell of its own goes with it", () => {
    const h = hand({ shape: "sphere", size: 20, color: "#ffffff" });
    h.go([720, 690]);
    expect(h.t.areas).toMatchObject([{ x: 700, y: 700 }]);
    expect(h.picked()).toBe(h.t.areas[0]!.id);
    // Beside the one picked: it's let go, and nothing's set down.
    h.go([400, 900]);
    expect([h.t.areas.length, h.picked()]).toEqual([1, undefined]);
    h.go([250, 250]);
    expect(h.t.areas[1]).not.toHaveProperty("on");
    const g = hand({ shape: "sphere", size: 15, color: "#ffffff", self: true });
    g.go([250, 250]);
    expect(g.t.areas).toMatchObject([{ on: "mage" }]);
  });
  it("a cone: pressed where it starts, dragged where it points; aimed again by its dot, moved by its start", () => {
    const h = hand({ shape: "cone", size: 15, color: "#ffffff" });
    h.go([260, 240], [250, 100]);
    expect(h.t.areas).toMatchObject([{ on: "mage", direction: 0 }]);
    // Its handle: 300 pixels at most 220 up from the mage's side.
    h.go([250, 200 - 220], [900, 250]);
    expect(h.t.areas).toMatchObject([{ on: "mage", direction: 90 }]);
    const free = hand({ shape: "line", size: 30, width: 5, color: "#ffffff" });
    free.go([600, 600], [600, 900]);
    expect(free.t.areas).toMatchObject([{ x: 600, y: 600, direction: 180, width: 5 }]);
    free.go([600, 600], [812, 640]);
    expect(free.t.areas).toMatchObject([{ x: 800, y: 650, direction: 180 }]);
    expect([free.t.key("Delete"), free.t.areas.length]).toEqual([true, 0]);
  });
});

const pic = (n: number) => new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 0, 0, 0, n]);
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
describe("D3: what the room keeps, and tells", () => {
  function table() {
    const s = new RoomStore(sql());
    const make = () => {
      const { map } = s.startMap({ name: "Hall", width: 256, height: 256 });
      value(s.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: pic(1) }])));
      const scene = value(s.finishMap(map)).id;
      value(s.addMinis(map, packTiles([{ z: MINI_Z, x: 0, y: 0, body: pic(2) }])));
      return scene;
    };
    const [scene, other] = [make(), make()];
    s.show(scene);
    const add = (more: Partial<NewToken>) => value(s.addToken(scene, { x: 50, y: 50, ...more })).id;
    const put = (...put: Area[]) => s.changeAreas(scene, { remove: [], put });
    return { s, scene, other, add, put };
  }
  const A = (n: number, more: Partial<Area> = {}): Area => ({ id: uid(n), shape: "sphere", size: 20, x: 9, y: 9, color: "#ff0000", ...more });
  it("players get only those shown, and none that goes with a token they aren't told of", () => {
    const t = table();
    const [open, hidden] = [t.add({}), t.add({ hidden: true })];
    value(t.put(A(1), A(2, { shown: true, label: "Fireball" }), A(3, { shown: true, on: open }), A(4, { shown: true, on: hidden, label: "Aura of the lurker" })));
    for (const whose of [["lyra"], "screen"] as const) {
      const seen = t.s.table(whose as string[] | "screen");
      expect(seen.areas.map((a) => a.id)).toEqual([uid(2), uid(3)]);
      expect(JSON.stringify(seen)).not.toMatch(/lurker|shown/);
    }
    expect(value(t.s.areas(t.scene)).areas).toHaveLength(4);
    t.s.show(null);
    expect(t.s.table([]).areas).toEqual([]);
  });
  it("E7: a trap is told only to those who've noticed it, and to the screen they share; never what it does", () => {
    const t = table();
    const rule = { enter: true, ability: "dex" as const, dc: 13, dice: "2d10", type: "piercing", text: "spikes below", trap: { dc: 15, feet: 10, found: ["lyra"] } };
    value(t.put(A(1, { label: "Pit", rule }), A(2, { label: "Unseen pit", rule: { ...rule, trap: { dc: 20, feet: 5 } } }), A(3, { label: "Cloud", shown: true, rule: { start: true, ability: "con", dc: 14 } })));
    expect(t.s.table(["lyra"]).areas.map((a) => [a.label, a.trap])).toEqual([["Pit", true], ["Cloud", undefined]]);
    expect(t.s.table(["bo"]).areas.map((a) => a.label)).toEqual(["Cloud"]);
    expect(t.s.table("screen").areas.map((a) => a.label)).toEqual(["Pit", "Cloud"]);
    for (const w of [["lyra"], ["bo"], "screen"] as const) expect(JSON.stringify(t.s.table(w as string[]))).not.toMatch(/Unseen|spikes|2d10|rule|found/);
    expect(value(t.s.areas(t.scene)).areas[0]!.rule).toEqual(rule);
  });
  it("one goes with its token, and with its scene; never with another scene's", () => {
    const t = table();
    const id = t.add({});
    value(t.put(A(1, { on: id }), A(2)));
    const was = t.s.areasEdition(t.scene);
    expect(t.s.changeAreas(t.other, { remove: [], put: [A(5, { on: id })] })).toEqual({ ok: false, error: "not-found" });
    t.s.deleteToken(id);
    expect(value(t.s.areas(t.scene)).areas.map((a) => a.id)).toEqual([uid(2)]);
    expect(t.s.areasEdition(t.scene)).toBe(was + 1);
    expect(t.put(...Array.from({ length: AREAS_MAX }, (_, i) => A(100 + i)))).toEqual({ ok: false, error: "too-many" });
  });

  const RED = "11111111-1111-4111-8111-111111111111";
  let env: Env;
  beforeEach(() => {
    const red = { id: RED, name: "Red", active: true, characters: 1 };
    env = { COMPANION: { contract: async () => 2, me: async (e: string) => ({ allowed: true, admin: e === "dm@x.gr" }), campaigns: async () => ({ ok: true, value: [red] }), characters: async () => ({ ok: true, value: { campaign: red, characters: [] } }) } as unknown as Bridge, ROOMS: rooms(), TEAM_DOMAIN: "t", ACCESS_AUD: "vtt", COMPANION_URL: "" } as Env;
  });
  it("is the DM's alone to read and change", async () => {
    const ask = async (as: string, method: string, body?: unknown) => (await handle(new Request(`https://vtt.example/api/campaigns/${RED}/scenes/${uid(9)}/areas`, { method, headers: { origin: "https://vtt.example" }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, { access: { aud: "vtt", getIdentity: async () => ({ email: as }) } })).status;
    expect([await ask("p@x.gr", "GET"), await ask("p@x.gr", "PATCH", { remove: [], put: [A(1)] })]).toEqual([404, 404]);
    expect(await ask("dm@x.gr", "PATCH", { remove: [], put: [{ ...A(1), size: 1 }] })).toBe(400);
  });
});

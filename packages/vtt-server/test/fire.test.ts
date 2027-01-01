import type { Fight } from "@dnd/vtt-contract";
import { describe, expect, it } from "vitest";
import { cellMiddle, cellsOf, covers, lying, touched, type Area, type Cell } from "../../vtt/src/shared/areas.js";
import { clingOf, clingSigns, clingsIn } from "../../vtt/src/shared/clings.js";
import { ROUND_MS, alight, burnOn, burningPart, burnsFor, burntOut, isFire, isGas, isWind, momentOf, overlapped, under, unburnt } from "../../vtt/src/shared/fire.js";
import { FromRoom } from "../../vtt/src/shared/live.js";
import { signOf } from "../../vtt/src/shared/signs.js";
import { Live, type Seat, type Viewer } from "../src/live.js";
import { RoomStore } from "../src/room.js";
import { packTiles } from "../../vtt/src/shared/table.js";
import { sql } from "./fakes.js";

const C = 100;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** Twenty feet across: sixteen squares, from 0 to 400. */
const web = (over: Partial<Area> = {}): Area => ({ id: id(1), shape: "cube", size: 20, color: "#ffffff", label: "Web", x: 200, y: 200, ...over });
const middles = (a: Area) => cellsOf(lying(a, C), C).map((c) => cellMiddle(lying(a, C), c, C));
const fight = (round: number, turn: string, order = ["a", "b", "c"]) => ({ id: "f", round, turn, order: order.map((key) => ({ key })) as never[] });

describe("E8e: what burns is gone", () => {
  const all = cellsOf(lying(web(), C), C);
  it("a web burns by what its spell says, or by its name; fire and smoke don't", () => {
    expect(burnsFor({ label: "Web" })).toBe("2d4");
    expect(burnsFor({ label: "Cobwebs", rule: { burns: "1d4", magical: true, auto: true } as never })).toBe("1d4");
    for (const label of ["Fog Cloud", "Wall of Fire", "", undefined]) expect(burnsFor({ label })).toBeUndefined();
    expect(isFire({ label: "Wall of Fire" })).toEqual({ lasting: true });
    expect(isFire({ label: "Flaming Sphere" })).toEqual({ lasting: true });
    expect(isFire({ label: "Fireball" })).toEqual({ lasting: false });
    for (const label of ["Web", "Moonbeam", "Fog Cloud", undefined]) expect(isFire({ label }), label).toBeUndefined();
  });
  it("only the squares one stands on, and whoever's outside sets nothing alight", () => {
    expect(all).toHaveLength(16);
    const [x, y] = [middles(web())[5]!.x, middles(web())[5]!.y];
    expect(under(web(), { x, y, size: 1 }, C)).toEqual([all[5]]);
    expect(under(web(), { x: x + 50, y: y + 50, size: 2 }, C)).toHaveLength(4);
    expect(under(web(), { x: 5000, y, size: 1 }, C)).toEqual([]);
  });
  it("those that fire lies over, by halves", () => {
    const m = middles(web())[0]!;
    const fire: Area = { id: id(2), shape: "cube", size: 10, color: "#ff0000", label: "Fire", x: m.x + 50, y: m.y + 50 };
    expect(overlapped(web(), fire, C).length).toBe(4);
    expect(overlapped(web(), { ...fire, x: 5000 }, C)).toEqual([]);
  });
  it("a wind over gas, and nothing else", () => {
    const fog: Area = { id: id(3), shape: "sphere", size: 20, color: "#999999", label: "Fog Cloud", x: 750, y: 0 };
    const gust: Area = { id: id(4), shape: "line", size: 60, width: 10, direction: 90, color: "#99ccff", label: "Gust of Wind", x: 0, y: 0 };
    expect([isGas(fog), isWind(gust), isGas(web()), isWind(fog), isGas({}), isWind({})]).toEqual([true, true, false, false, false, false]);
    expect(overlapped({ ...fog, y: 1000 }, { ...gust, y: 1000 }, C).length).toBeGreaterThan(8);
  });
  it("each catches once; burns till the same turn comes again; then it's gone, and doesn't catch any more", () => {
    const a = alight(web(), [all[0]!, all[1]!], momentOf(fight(1, "b"), 0), C);
    expect(a.fire).toHaveLength(2);
    expect(alight(a, [all[0]!], momentOf(fight(1, "c"), 0), C)).toBe(a);
    for (const f of [fight(1, "b"), fight(1, "c"), fight(2, "a")]) expect(burnOn(a, f, 9e9, C).burnt).toEqual([]);
    const { area, burnt } = burnOn(a, fight(2, "b"), 9e9, C);
    expect(burnt).toHaveLength(2);
    expect(area!.fire).toEqual([]);
    expect(unburnt(area!, C)).toHaveLength(14);
    expect(alight(area!, [all[0]!], { at: 0 }, C)).toBe(area);
    expect(covers(lying(area!, C), middles(web())[0]!)).toBe(false);
    expect(covers(lying(area!, C), middles(web())[2]!)).toBe(true);
  });
  it("whoever's turn it was may be gone, or the combat over: it still burns out", () => {
    const l = { at: 1000, fight: "f", turn: "b", round: 1 };
    expect(burntOut(l, fight(2, "c"), 0)).toBe(true);
    expect(burntOut(l, fight(3, "a"), 0)).toBe(true);
    expect(burntOut(l, fight(2, "a", ["a", "c"]), 0)).toBe(true);
    expect(burntOut(l, null, 1000 + ROUND_MS - 1)).toBe(false);
    expect(burntOut(l, null, 1000 + ROUND_MS)).toBe(true);
    // A turn back is no turn on.
    expect(burntOut({ ...l, round: 3 }, fight(2, "c"), 9e9)).toBe(false);
  });
  it("it goes on to those beside it only when the DM says; and all burnt is none left", () => {
    const now = momentOf(fight(1, "a"), 0);
    const corner = alight(web(), [all[0]!], now, C);
    expect(burnOn(corner, fight(2, "a"), 0, C).area!.fire).toEqual([]);
    expect(burnOn({ ...corner, spreads: true }, fight(2, "a"), 0, C).area!.fire).toHaveLength(2);
    let a: Area | undefined = { ...corner, spreads: true };
    for (let r = 2; a && r < 20; r++) a = burnOn<Area>(a, fight(r, "a"), 0, C).area;
    expect(a).toBeUndefined();
    expect(burnOn(alight(web(), all, now, C), fight(2, "a"), 0, C).area).toBeUndefined();
  });
  it("only what burns hurts; the rest of it holds as before; one in the hole is in neither", () => {
    const [m0, m1, m9] = [middles(web())[0]!, middles(web())[1]!, middles(web())[9]!];
    const a: Area = { ...web(), fire: [all[0]!], lit: [{ at: 0 }], gone: [all[1]!] };
    const who = [{ id: "burns", ...m0, size: 1 }, { id: "hole", ...m1, size: 1 }, { id: "held", ...m9, size: 1 }];
    expect(touched(a, who, C).filter((t) => t.how === "in").map((t) => t.id)).toEqual(["burns", "held"]);
    expect(touched(burningPart(a, C), who, C).filter((t) => t.how === "in").map((t) => t.id)).toEqual(["burns"]);
  });
});

describe("E8e: what a spell leaves on somebody", () => {
  it("has a sign and a way to move; what nobody would see is the DM's", () => {
    expect(clingOf("Guiding Bolt")).toEqual({ way: "glitter", look: "radiant" });
    expect(clingOf("Longsword")).toBeUndefined();
    expect(clingSigns(["Guiding Bolt", "Hex", "Web"], true)).toEqual(["has: Guiding Bolt", "has: Hex"]);
    expect(clingSigns(["Guiding Bolt", "Hex", "Web"], false)).toEqual(["has: Guiding Bolt"]);
    expect(clingsIn(["restrained", "has: Guiding Bolt", "has: Faerie Fire", "has: Chill Touch"]).map((c) => c.way)).toEqual(["glitter", "hand"]);
    expect(signOf("has: Guiding Bolt").d).not.toBe(signOf("has: Ray of Frost").d);
  });
  it("players get only that of those they see; who was burnt is told to the DM alone; nor when a fire began", () => {
    const store = new RoomStore(sql());
    const { map } = store.startMap({ name: "Mill", width: 9, height: 9 });
    store.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3, 4]) }]));
    const scene = store.finishMap(map);
    if (!scene.ok) throw new Error(scene.error);
    store.show(scene.value.id);
    for (const t of [{ character: "lyra", x: 100, y: 100 }, { monster: "m:1", x: 500, y: 100 }, { monster: "m:2", x: 700, y: 100, hidden: true }]) store.addToken(scene.value.id, t as never);
    const m = (key: string, name: string) => ({ key, kind: "monster" as const, name, init: 8, ac: 13, hp: 7, maxHp: 7, health: "unhurt" as const });
    const order = [m("m:1", "Goblin"), m("m:2", "Ghost")];
    const F = { id: "f", round: 1, turn: "m:1", seq: 9, order } as Fight;
    store.setFight(F);
    expect(store.setFight({ ...F, order: order.map((o) => ({ ...o, effects: ["Guiding Bolt", "Hex"] })) })).toBeTruthy();
    const a: Area = { ...web(), shown: true, fire: [[0, 0] as Cell], lit: [{ at: 123456, turn: "m:2", fight: "f", round: 1 }], spreads: true };
    store.changeAreas(scene.value.id, { remove: [], put: [a] });
    const seen = store.table(["lyra"]);
    expect(seen.areas[0]).toMatchObject({ fire: [[0, 0]] });
    expect(JSON.stringify(seen)).not.toMatch(/123456|"lit"|spreads|Hex|m:2/);
    expect(seen.tokens.flatMap((t) => t.clings ?? [])).toEqual(["has: Guiding Bolt"]);
    const seats: (Seat & { got: string[] })[] = [];
    const live = new Live(store, () => seats, async (v) => ({ characters: v.characters, names: {} }), () => 1_000_000);
    const sit = (v: Partial<Viewer>) => {
      const s: (typeof seats)[number] = { viewer: { email: "p@x.gr", campaign: "c", dm: false, characters: [], checked: 1_000_000, look: null, ...v }, got: [], keep: (n) => void (s.viewer = n), send: (t) => void s.got.push(t), close: () => undefined };
      seats.push(s);
      live.joined(s);
      return s;
    };
    const [dm, p, screen] = [sit({ dm: true, look: scene.value.id }), sit({ characters: ["lyra"] }), sit({ screen: true })];
    live.struck({ id: "a1", from: "lyra", to: "m:1", kind: "attack", well: true, what: "Fire Bolt", spell: "spell:fire-bolt", ranged: true, fire: true });
    const burnt = (s: { got: string[] }) => s.got.map((g) => FromRoom.parse(JSON.parse(g))).filter((x) => x.type === "burnt");
    expect(burnt(dm)).toEqual([{ type: "burnt", to: "m:1", what: "Fire Bolt", spell: "spell:fire-bolt" }]);
    expect([...burnt(p), ...burnt(screen)]).toEqual([]);
  });
});

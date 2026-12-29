import { beforeEach, describe, expect, it } from "vitest";
import type { Bridge, Fight } from "@dnd/vtt-contract";
import { tableRegistry } from "../../engine/test/helpers.js";
import { covers, lying, onGround, spellArea, tidy, touched, type Area, type AreaKind } from "../../vtt/src/shared/areas.js";
import { STOPS_MAX, sharingBy, helplessBy, warnings, type Body, budget, count, heldBy, inFeet, roughOf, type Rough, type Stop, type Way } from "../../vtt/src/shared/movement.js";
import { landOf, type Zone } from "../../vtt/src/shared/ground.js";
import { ToRoom, FromRoom } from "../../vtt/src/shared/live.js";
import { NO_GRID, packTiles, type Grid, type NewToken } from "../../vtt/src/shared/table.js";
import { AreaTool } from "../../vtt/src/AreaTool.js";
import { handle, type Env } from "../src/index.js";
import { Live, type Seat, type Viewer } from "../src/live.js";
import { RoomStore } from "../src/room.js";
import { rooms, sql } from "./fakes.js";

const GRID: Grid = { ...NO_GRID, type: "square", size: 100 };
/** The middle of a square. */
const at = (c: number, r: number, more: Partial<Stop> = {}): Stop => ({ x: c * 100 + 50, y: r * 100 + 50, ...more });
const even: Rough = () => false;
const WALK = { walk: 30 };
const cost = (stops: Stop[], { how = "five" as const, speeds = WALK as Record<string, number>, rough = even, size = 1, grid = GRID }: { how?: "five" | "alternate" | "true"; speeds?: Record<string, number>; rough?: Rough; size?: number; grid?: Grid } = {}) => count(grid, how, { stops }, size, speeds, rough);
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("D4: what a way costs", () => {
  it("each stretch adds up, there and back too; slanting as the campaign counts it, on over corners", () => {
    expect(cost([at(0, 0), at(3, 0), at(3, 2)]).spent).toBe(25);
    expect(cost([at(0, 0), at(3, 0), at(0, 0)]).spent).toBe(30);
    expect(cost([at(0, 0), at(3, 3)]).spent).toBe(15);
    expect(cost([at(0, 0), at(3, 3)], { how: "alternate" }).spent).toBe(20);
    // One at a time: 5, 10, 5, not 5, 5, 5.
    expect(cost([at(0, 0), at(1, 1), at(2, 2), at(3, 3)], { how: "alternate" }).legs.map((l) => l.feet)).toEqual([5, 10, 5]);
    expect(cost([at(0, 0), at(3, 4)], { how: "true" }).spent).toBe(25);
    expect(cost([at(0, 0)]).spent).toBe(0);
    // A big one, by its middle: a square is a square.
    expect(cost([{ x: 100, y: 100 }, { x: 200, y: 100 }], { size: 2 }).spent).toBe(5);
    expect(cost([{ x: 50, y: 50 }, { x: 350, y: 50 }], { grid: { ...NO_GRID, size: 100 } }).spent).toBe(15);
  });
  it("what was free costs nothing, and what comes after it starts from there", () => {
    const c = cost([at(0, 0), at(2, 0), at(8, 0, { free: true }), at(9, 0)]);
    expect([c.spent, c.legs.map((l) => l.feet)]).toEqual([15, [10, 0, 5]]);
  });
  it("up and across, in either order, is one slanting line; up and then two ways, once", () => {
    const fly = { walk: 30, fly: 60 };
    expect(cost([at(0, 0), at(0, 0, { height: 40 }), at(6, 0, { height: 40 })], { speeds: fly }).spent).toBe(50);
    expect(cost([at(0, 0), at(6, 0), at(6, 0, { height: 40 })], { speeds: fly }).spent).toBe(50);
    expect(cost([at(0, 0), at(6, 0), at(6, 0, { height: 40 }), at(7, 0, { height: 40 })], { speeds: fly }).legs.map((l) => l.feet)).toEqual([50, 5]);
    expect(cost([at(0, 0, { height: 30 }), at(0, 0)], { speeds: fly }).spent).toBe(30);
  });
  it("difficult ground: one more for each foot of it, once; not for one who flies, nor pushed over it", () => {
    // The third and fourth squares across.
    const rough: Rough = (x) => x >= 200 && x < 400;
    expect(cost([at(0, 0), at(5, 0)], { rough })).toMatchObject({ spent: 35, rough: 10 });
    // Coming out of it costs nothing more; going in does.
    expect(cost([at(3, 0), at(4, 0)], { rough }).spent).toBe(5);
    expect(cost([at(1, 0), at(2, 0)], { rough }).spent).toBe(10);
    expect(cost([at(0, 0, { height: 10 }), at(5, 0, { height: 10 })], { rough, speeds: { walk: 30, fly: 30 } })).toMatchObject({ spent: 25, rough: 0 });
    expect(cost([at(0, 0), at(5, 0, { free: true })], { rough }).spent).toBe(0);
    // A Large one: any of its squares.
    expect(cost([{ x: 100, y: 100 }, { x: 200, y: 100 }], { rough, size: 2 }).spent).toBe(10);
  });
  it("climbing and swimming without a speed for it, and crawling: one more a foot; both in rough ground, two", () => {
    expect(cost([at(0, 0), at(2, 0, { how: "climb" })])).toMatchObject({ spent: 20, slow: 10 });
    expect(cost([at(0, 0), at(2, 0, { how: "climb" })], { speeds: { walk: 30, climb: 30 } }).spent).toBe(10);
    expect(cost([at(0, 0), at(2, 0, { how: "swim" })], { rough: () => true }).spent).toBe(30);
    expect(cost([at(0, 0), at(2, 0, { how: "crawl" })], { speeds: { walk: 30, crawl: 99 } }).spent).toBe(20);
  });
  it("what's left: a Dash adds the speed; another way of moving, less what's spent", () => {
    expect(budget(undefined, 25, WALK, false)).toMatchObject({ all: 30, left: 5, dash: false });
    expect(budget(undefined, 45, WALK, false)).toMatchObject({ left: -15, dash: true });
    expect(budget(undefined, 65, WALK, false)).toMatchObject({ left: -35, dash: false });
    expect(budget({ dash: 1 }, 45, WALK, false)).toMatchObject({ all: 60, left: 15 });
    // PHB p. 190: 30 on foot, then flying at 60: 30 more.
    expect(budget(undefined, 30, { walk: 30, fly: 60 }, true)).toMatchObject({ mode: "fly", all: 60, left: 30 });
    expect(budget({ dash: 0, how: "walk" }, 30, { walk: 30, fly: 60 }, true).left).toBe(0);
    expect(budget(undefined, 5, { walk: 0 }, false).left).toBe(-5);
    expect([inFeet(25, budget(undefined, 25, undefined, false)), inFeet(25, budget(undefined, 25, WALK, false)), inFeet(40, budget(undefined, 40, WALK, false))]).toEqual(["25 ft", "25 of 30 ft · 5 left", "40 of 30 ft · 10 over"]);
    expect(heldBy(["Prone", "Grappled", "stunned"])).toEqual(["Grappled", "stunned"]);
  });
});

describe("E1: creatures in the way", () => {
  const who = (id: string, c: number, r: number, more: Partial<Body> = {}): Body => ({ id, name: id, x: c * 100 + 50, y: r * 100 + 50, size: 1, side: "foe", ...more });
  const go = (stops: Stop[], others: Body[], size = 1) => count(GRID, "five", { stops }, size, WALK, even, others, "hero");
  it("one with Incorporeal Movement, or in a swarm's space, may end there; it still costs as difficult ground", () => {
    const over = [at(0, 0), at(2, 0)];
    const goblin = who("goblin", 2, 0, { side: "foe" });
    const plain = count(GRID, "five", { stops: over }, 1, undefined, () => false, [goblin], "hero");
    const ghost = count(GRID, "five", { stops: over }, 1, undefined, () => false, [goblin], "hero", true);
    expect([plain.ends.length, plain.through[0]!.foe, plain.spent]).toEqual([1, true, 15]);
    expect([ghost.ends.length, ghost.through[0]!.foe, ghost.spent]).toEqual([0, false, 15]);
    expect(count(GRID, "five", { stops: over }, 1, undefined, () => false, [{ ...goblin, shares: true }], "hero").ends).toEqual([]);
    const reg = tableRegistry();
    const by = (id: string) => sharingBy(reg.find(id, "creature")?.traits);
    expect([by("creature:specter"), by("creature:air-elemental"), by("creature:fire-elemental"), by("creature:swarm-of-insects")]).toEqual(["Incorporeal Movement", "Air Form", "Fire Form", "Swarm"]);
    expect([by("creature:ogre"), by("creature:black-pudding"), by("creature:gelatinous-cube")]).toEqual([undefined, undefined, undefined]);
  });
  it("an ally's space costs as difficult ground, once with it; an enemy's too, and it's said", () => {
    const across = [at(0, 0), at(4, 0)];
    expect(go(across, [who("friend", 2, 0, { side: "hero" })])).toMatchObject({ spent: 25, rough: 5, through: [{ name: "friend", foe: false }], ends: [] });
    expect(go(across, [who("goblin", 2, 0)])).toMatchObject({ spent: 25, through: [{ name: "goblin", foe: true }] });
    expect(count(GRID, "five", { stops: across }, 1, WALK, () => true, [who("friend", 2, 0, { side: "hero" })], "hero").spent).toBe(40);
    // Beside it, over it, or it's dead: nothing.
    for (const more of [{ y: 150 }, { height: 10 }, { down: true }]) expect(go(across, [who("goblin", 2, 0, more)])).toMatchObject({ spent: 20, through: [] });
  });
  it("two sizes apart, or helpless, an enemy may be passed; still slowly", () => {
    const across = [at(0, 1), at(8, 1)];
    const foe = (more: Partial<Body>) => go(across, [who("x", 4, 1, more)]).through[0]?.foe;
    expect([foe({ size: 3 }), foe({ size: 2, x: 400, y: 200 }), foe({ size: 0.5 }), foe({ helpless: true }), foe({ side: undefined })]).toEqual([false, true, false, false, false]);
    expect([helplessBy(["Stunned"]), helplessBy(["Prone"]), helplessBy(undefined)]).toEqual([true, false, false]);
  });
  it("where it may not end; whoever it began with isn't in its way", () => {
    expect(go([at(0, 0), at(2, 0)], [who("friend", 2, 0, { side: "hero" })]).ends.map((e) => e.name)).toEqual(["friend"]);
    expect(go([at(0, 0), at(2, 0), at(3, 0)], [who("friend", 2, 0, { side: "hero" })]).ends).toEqual([]);
    const horse = who("horse", 0, 0, { size: 2, x: 100, y: 100, side: "hero" });
    expect(go([at(0, 0), at(1, 0)], [horse])).toMatchObject({ spent: 5, ends: [] });
  });
  it("leaving an enemy's reach: walking round it isn't, going off is, by any way there; pushed, never", () => {
    const g = [who("goblin", 1, 1)];
    expect(go([at(0, 0), at(2, 0)], g).leaves).toEqual([]);
    expect(go([at(0, 0), at(4, 0)], g).leaves).toEqual(["goblin"]);
    expect(go([at(0, 0), at(0, 0, { height: 20 })], g).leaves).toEqual(["goblin"]);
    expect(go([at(0, 0), at(4, 0, { free: true })], g).leaves).toEqual([]);
    expect(go([at(0, 0), at(4, 0)], [who("goblin", 1, 1, { helpless: true }), who("friend", 1, 1, { side: "hero" })]).leaves).toEqual([]);
    // Past one, from out of its reach and out again.
    expect(go([at(0, 0), at(9, 0)], [who("ogre", 4, 1)]).leaves).toEqual(["ogre"]);
    // One the players don't know of: no word of whose space it is; that it may strike, to the DM's page alone.
    expect(go([at(0, 0), at(4, 0)], [who("lurker", 1, 0, { hidden: true })])).toMatchObject({ spent: 20, through: [], leaves: ["lurker"] });
  });
  it("in words; a Disengage quiets the last", () => {
    const c = { through: [{ name: "A", foe: true }, { name: "B", foe: false }], ends: [{ id: "b", name: "B" }], leaves: ["A"] };
    expect(warnings(c).map((w) => w.short)).toEqual(["Through A", "Can't stop on B", "Opportunity attack: A"]);
    expect(warnings(c, true)).toHaveLength(2);
    expect(cost([at(0, 0), at(2, 0, { how: "squeeze" })]).spent).toBe(20);
  });
});

const L: [number, number][] = [[-100, -100], [100, -100], [100, 0], [0, 0], [0, 100], [-100, 100]];
describe("D4: difficult ground", () => {
  const patch = (more: Partial<Area> = {}): Area => ({ id: uid(1), shape: "patch", size: 5, color: "#aa8844", x: 200, y: 200, points: L, rough: true, ...more });
  it("a drawn one, with a corner in it", () => {
    const l = lying(patch(), 100);
    expect([covers(l, { x: 150, y: 150 }), covers(l, { x: 250, y: 150 }), covers(l, { x: 150, y: 250 }), covers(l, { x: 250, y: 250 })]).toEqual([true, true, true, false]);
    expect(onGround(patch(), 100)).toBe("all");
    const who = (id: string, x: number, y: number, height = 0) => ({ id, x, y, size: 1, height });
    expect(touched(patch(), [who("in", 150, 150), who("out", 250, 250), who("over", 150, 150, 10)], 100).map((t) => [t.id, t.how])).toEqual([["in", "in"], ["over", "past"]]);
  });
  it("any area may be; one up in the air isn't, nor one whose bearer isn't here", () => {
    const of = (...areas: Area[]) => roughOf(areas, 100, () => undefined);
    expect(of(patch())(150, 150)).toBe(true);
    expect(of(patch({ rough: false }))(150, 150)).toBe(false);
    expect(of(patch({ height: 20 }))(150, 150)).toBe(false);
    expect(of(patch({ on: "gone" }))(150, 150)).toBe(false);
    expect(of({ id: uid(2), shape: "sphere", size: 10, color: "#aa8844", x: 500, y: 500, rough: true })(600, 500)).toBe(true);
  });
  it("said by a spell; and forgotten with its shape", () => {
    const of = (text: string) => spellArea({ name: "x", area: "20-foot sphere", range: "150 feet", text: [text] });
    expect(of("The area becomes difficult terrain for the duration.")).toMatchObject({ rough: true });
    expect(of("The webs are difficult terrain and lightly obscure their area.")).toMatchObject({ rough: true });
    expect(of("You ignore difficult terrain.")).not.toHaveProperty("rough");
    expect(tidy({ shape: "cube", size: 5, points: L, rough: false })).toEqual({ shape: "cube", size: 5 });
  });
  it("drawn round by hand, moved by its middle; a slip is nothing", () => {
    const t: AreaTool = new AreaTool({ feet: () => 0, token: () => undefined, bearer: () => undefined, change: (c) => (t.areas = [...t.areas.filter((a) => !c.remove.includes(a.id) && !c.put.some((p) => p.id === a.id)), ...c.put]), pick: (id) => (t.picked = id), redraw: () => undefined });
    const next: AreaKind = { shape: "patch", size: 5, color: "#aa8844", rough: true };
    Object.assign(t, { grid: GRID, next });
    const HOW = { free: true, straight: false };
    const go = (...ps: [number, number][]) => {
      t.down(ps[0]!, HOW, true);
      ps.slice(1).forEach((p) => t.move(p, HOW));
      t.up(ps.at(-1)!, HOW);
    };
    const round = Array.from({ length: 200 }, (_, i): [number, number] => [500 + 200 * Math.cos((i * Math.PI) / 100), 500 + 200 * Math.sin((i * Math.PI) / 100)]);
    go(...round);
    expect(t.areas).toMatchObject([{ shape: "patch", x: 500, y: 500, rough: true }]);
    const l = lying(t.areas[0]!, 100);
    expect([covers(l, { x: 500, y: 500 }), covers(l, { x: 690, y: 500 }), covers(l, { x: 660, y: 660 })]).toEqual([true, true, false]);
    go([100, 100], [103, 101], [100, 104]);
    expect(t.areas).toHaveLength(1);
    go([500, 500], [900, 500]);
    expect(t.areas).toMatchObject([{ x: 900, y: 500 }]);
  });
});

const pic = (n: number) => new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 0, 0, 0, n]);
const fight = (turn: string | null, round = 1): Fight => ({ id: "f", round, turn, seq: 1, order: [{ key: "p:1", kind: "pc", characterId: "lyra", name: "Lyra", init: 15 }, { key: "m:1", kind: "monster", name: "Goblin", init: 10, hp: 7, maxHp: 7 }] });
describe("D4: what the room keeps of it, and tells", () => {
  function table() {
    const s = new RoomStore(sql());
    const { map } = s.startMap({ name: "Hall", width: 256, height: 256 });
    s.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: pic(1) }]));
    const done = s.finishMap(map);
    if (!done.ok) throw new Error(done.error);
    s.show(done.value.id);
    const add = (t: Partial<NewToken>) => {
      const r = s.addToken(done.value.id, { x: 50, y: 50, ...t });
      if (!r.ok) throw new Error(r.error);
      return r.value.id;
    };
    const lyra = add({ character: "lyra" });
    const goblin = add({ monster: "m:1", x: 550, hidden: true });
    s.setFight(fight("p:1"));
    const where = (id: string) => {
      const all = s.tokens(done.value.id);
      const t = all.ok ? all.value.tokens.find((x) => x.id === id) : undefined;
      return t && [t.x, t.y, t.height ?? 0];
    };
    const move = (id: string, x: number, y = 50) => s.changeToken(id, { x, y });
    return { s, scene: done.value.id, add, lyra, goblin, where, move };
  }
  const xs = (w: Way | undefined) => w?.stops.map((s) => [s.x, s.height ?? 0, !!s.free]);

  it("each move of the one whose turn it is; nobody else's; from nothing at the next turn", () => {
    const t = table();
    t.move(t.lyra, 250);
    t.move(t.goblin, 650);
    t.move(t.lyra, 350);
    expect(Object.keys(t.s.ways())).toEqual([t.lyra]);
    expect(xs(t.s.ways()[t.lyra])).toEqual([[50, 0, false], [250, 0, false], [350, 0, false]]);
    // The combat changed, but not the turn: a goblin was hurt.
    t.s.setFight({ ...fight("p:1"), seq: 2 });
    expect(xs(t.s.ways()[t.lyra])).toHaveLength(3);
    t.s.setFight(fight("m:1"));
    expect(t.s.ways()).toEqual({});
    t.move(t.goblin, 750);
    expect(xs(t.s.ways()[t.goblin])).toEqual([[650, 0, false], [750, 0, false]]);
    t.s.setFight(fight("p:1", 2));
    expect(t.s.ways()).toEqual({});
    // Not begun, or no combat: nothing.
    for (const f of [fight(null), null]) {
      t.s.setFight(f);
      t.move(t.lyra, 450);
      expect(t.s.ways()).toEqual({});
    }
  });
  it("rising five feet at a time is one step; another size, or another place by no hand, is free", () => {
    const t = table();
    for (const height of [5, 10, 15]) t.s.changeToken(t.lyra, { height });
    expect(xs(t.s.ways()[t.lyra])).toEqual([[50, 0, false], [50, 15, false]]);
    t.s.changeToken(t.lyra, { size: 2, fixed: true, x: 100, y: 100 });
    expect(xs(t.s.ways()[t.lyra])).toEqual([[50, 0, false], [50, 15, false], [100, 15, true]]);
    t.move(t.lyra, 200, 100);
    expect(xs(t.s.ways()[t.lyra])).toEqual([[50, 0, false], [50, 15, false], [100, 15, true], [200, 15, false]]);
    // Its looks alone are no move.
    t.s.changeToken(t.lyra, { color: "#112233" });
    expect(xs(t.s.ways()[t.lyra])).toHaveLength(4);
  });
  it("taken back, step by step: the token too; free, and counted again; from here; by a Dash; another way", () => {
    const t = table();
    expect(t.s.way(t.lyra, { do: "back" })).toBe(false);
    t.move(t.lyra, 250);
    t.s.changeToken(t.lyra, { height: 20 });
    t.move(t.lyra, 450);
    expect(t.s.way(t.lyra, { do: "back" })).toBe(true);
    expect(t.where(t.lyra)).toEqual([250, 50, 20]);
    t.s.way(t.lyra, { do: "back" });
    expect([t.where(t.lyra), xs(t.s.ways()[t.lyra])]).toEqual([[250, 50, 0], [[50, 0, false], [250, 0, false]]]);
    t.s.way(t.lyra, { do: "free" });
    expect(xs(t.s.ways()[t.lyra])?.[1]).toEqual([250, 0, true]);
    t.s.way(t.lyra, { do: "free" });
    expect(xs(t.s.ways()[t.lyra])?.[1]).toEqual([250, 0, false]);
    t.s.way(t.lyra, { do: "how", how: "climb" });
    t.s.way(t.lyra, { do: "dash", dash: 1 });
    t.move(t.lyra, 350);
    expect(t.s.ways()[t.lyra]).toMatchObject({ dash: 1, how: "climb", stops: [{}, {}, { x: 350, how: "climb" }] });
    t.s.way(t.lyra, { do: "again" });
    expect(t.s.ways()[t.lyra]).toMatchObject({ dash: 0, stops: [{ x: 350 }] });
    // Not its turn: nothing to do.
    expect(t.s.way(t.goblin, { do: "dash", dash: 1 })).toBe(false);
  });
  it("a hill drawn after they walked there isn't climbed in hindsight; one made a slope is put right", () => {
    const t = table();
    const hill = { id: "00000000-0000-4000-8000-000000000001", feet: 70, points: [[100, -50], [300, -50], [300, 300], [100, 300]] as [number, number][] };
    const spent = (zones: Zone[]) => count(GRID, "five", t.s.ways()[t.lyra]!, 1, { walk: 30 }, () => false, [], undefined, false, { land: landOf(zones) }).spent;
    t.move(t.lyra, 450);
    t.s.changeGround(t.scene, { remove: [], put: [hill] });
    expect(spent([hill])).toBe(20);
    // Back over it, now that it's there; and then it turns out to be a slope.
    t.move(t.lyra, 50);
    expect(spent([hill])).toBe(40 + 280);
    t.s.changeGround(t.scene, { remove: [], put: [{ ...hill, slope: true }] });
    expect(spent([{ ...hill, slope: true }])).toBe(40);
    t.move(t.lyra, 450);
    t.s.changeGround(t.scene, { remove: [hill.id], put: [] });
    expect(spent([])).toBe(60);
  });
  it("E6b: pushed in its own turn, it costs nothing and isn't its step; the mark itself isn't kept", () => {
    const t = table();
    t.move(t.lyra, 250);
    t.s.way(t.lyra, { do: "how", how: "climb" });
    expect(t.s.changeToken(t.lyra, { x: 450, pushed: true })).toMatchObject({ ok: true });
    expect(t.s.ways()[t.lyra]!.stops.map((s) => [s.x, s.free, s.how])).toEqual([[50, undefined, undefined], [250, undefined, undefined], [450, true, undefined]]);
    const r = t.s.changeToken(t.goblin, { x: 650, pushed: true });
    expect(r.ok && "pushed" in r.value).toBe(false);
    expect(t.s.ways()[t.goblin]).toBeUndefined();
  });
  it("turned off, nothing's kept or told; a turn of a great many steps still can be read", () => {
    const t = table();
    t.s.setCounting(false);
    t.move(t.lyra, 250);
    expect([t.s.counting(), t.s.ways(), t.s.way(t.lyra, { do: "dash", dash: 1 })]).toEqual([false, {}, false]);
    t.s.setCounting(true);
    for (let i = 0; i < STOPS_MAX + 20; i++) t.move(t.lyra, i % 2 ? 250 : 350);
    expect(t.s.ways()[t.lyra]!.stops).toHaveLength(STOPS_MAX);
  });

  function sit(t: ReturnType<typeof table>, viewer: Partial<Viewer>) {
    const got: string[] = [];
    const seat: Seat = { viewer: { email: "p@x.gr", campaign: "c", dm: false, characters: ["lyra"], checked: 0, look: null, ...viewer }, keep: (n) => (seat.viewer = n), send: (x) => void got.push(x), close: () => undefined };
    return { seat, got, last: () => FromRoom.parse(JSON.parse(got.filter((x) => /^\{"type":"(table|dm)"/.test(x)).at(-1)!)) };
  }
  it("a player is told of their own way alone; never where a monster came from, nor another's speeds", async () => {
    const t = table();
    const bren = t.add({ character: "bren", x: 850 });
    const vitals = (walk: number) => ({ hp: 9, max: 9, temp: 0, ac: 12, conditions: [], speeds: { walk } });
    t.s.setVitals({ lyra: vitals(35), bren: vitals(25) });
    const [mine, theirs, screen, dm] = [sit(t, {}), sit(t, { email: "b@x.gr", characters: ["bren"] }), sit(t, { screen: true, characters: [] }), sit(t, { dm: true, characters: [], look: t.scene })];
    const live = new Live(t.s, () => [mine, theirs, screen, dm].map((x) => x.seat), async () => ({ characters: ["lyra"], names: {} }), () => 0);
    const say = (x: ReturnType<typeof sit>, m: ToRoom) => live.said(x.seat, x.seat, JSON.stringify(m));
    await say(mine, { type: "move", token: t.lyra, x: 250, y: 50 });
    expect(mine.last()).toMatchObject({ counting: true, ways: { [t.lyra]: { stops: [{ x: 50 }, { x: 250 }] } } });
    expect([theirs.last(), screen.last()].map((v) => "ways" in v && Object.keys(v.ways))).toEqual([[], [t.lyra]]);
    expect(dm.last()).toMatchObject({ ways: { [t.lyra]: {} } });
    const of = (x: ReturnType<typeof sit>, id: string) => {
      const v = x.last();
      return v.type === "table" ? v.tokens.find((k) => k.id === id)?.vitals?.speeds : undefined;
    };
    expect([of(mine, t.lyra), of(mine, bren), of(theirs, bren)]).toEqual([{ walk: 35 }, undefined, { walk: 25 }]);
    // Not theirs to change.
    await say(theirs, { type: "way", token: t.lyra, act: { do: "back" } });
    expect(t.where(t.lyra)?.[0]).toBe(250);
    await say(mine, { type: "way", token: t.lyra, act: { do: "back" } });
    expect(t.where(t.lyra)?.[0]).toBe(50);
    // The goblin's turn: the DM's alone, revealed or not.
    t.s.setFight(fight("m:1"));
    live.fought();
    expect(dm.last()).toMatchObject({ ways: {} });
    expect("ways" in dm.last() && Object.keys((dm.last() as { ways: object }).ways)).toEqual([]);
    await say(dm, { type: "move", token: t.goblin, x: 650, y: 50 });
    t.s.changeToken(t.goblin, { hidden: false });
    live.changed();
    expect(dm.last()).toMatchObject({ ways: { [t.goblin]: { stops: [{ x: 550 }, { x: 650 }] } } });
    for (const x of [mine, screen]) expect((x.last() as { ways: object }).ways).toEqual({});
  });
  it("E10: a player marks their own turn; one page of the DM's writes it, nobody else's word counts", async () => {
    const t = table();
    const bren = t.add({ character: "bren", x: 850 });
    const all = [sit(t, {}), sit(t, { screen: true, characters: [] }), sit(t, { dm: true, characters: [], look: null }), sit(t, { dm: true, characters: [], look: t.scene }), sit(t, { dm: true, characters: [], look: t.scene })];
    const [mine, screen, away, dm, dm2] = all as [ReturnType<typeof sit>, ReturnType<typeof sit>, ReturnType<typeof sit>, ReturnType<typeof sit>, ReturnType<typeof sit>];
    let seats = all;
    const live = new Live(t.s, () => seats.map((x) => x.seat), async () => ({ characters: ["lyra"], names: {} }), () => 0);
    const say = (x: ReturnType<typeof sit>, token: string) => live.said(x.seat, x.seat, JSON.stringify({ type: "use", token, kind: "bonus", used: true } satisfies ToRoom));
    await say(mine, t.lyra);
    expect(all.map((x) => x.got)).toEqual([[], [], [], [JSON.stringify({ type: "use", character: "lyra", kind: "bonus", used: true })], []]);
    // Another's, a monster's; the screen's.
    await say(mine, bren);
    await say(mine, t.goblin);
    await say(screen, t.lyra);
    expect([dm.got.length, dm2.got.length, mine.got.length]).toEqual([1, 0, 0]);
    // No scene open at the DM's: said to the one who asked.
    seats = [mine, screen, away];
    await say(mine, t.lyra);
    expect([mine.got, away.got]).toEqual([[JSON.stringify({ type: "alone" })], []]);
  });
  it("a character that may share a space is told to players as such; a monster that may, isn't", () => {
    const t = table();
    for (const id of [t.lyra, t.goblin]) t.s.changeToken(id, { shares: true, hidden: false });
    expect(t.s.table(["lyra"]).tokens.map((x) => [x.id, x.shares])).toEqual([[t.lyra, true], [t.goblin, undefined]]);
    t.s.changeToken(t.lyra, { shares: false });
    expect(t.s.table(["lyra"]).tokens[0]).not.toHaveProperty("shares");
  });
  it("difficult ground the DM doesn't show isn't said", () => {
    const t = table();
    const put: Area[] = [1, 2].map((n) => ({ id: uid(n), shape: "patch", size: 5, color: "#aa8844", x: 200, y: 200, points: L, rough: true, ...(n === 2 ? { shown: true } : {}) }));
    expect(t.s.changeAreas(t.scene, { remove: [], put }).ok).toBe(true);
    expect(t.s.table(["lyra"]).areas).toMatchObject([{ id: uid(2), rough: true, points: L }]);
  });

  let env: Env;
  const RED = "11111111-1111-4111-8111-111111111111";
  beforeEach(() => {
    const red = { id: RED, name: "Red", active: true, characters: 1 };
    env = { COMPANION: { contract: async () => 2, me: async (e: string) => ({ allowed: true, admin: e === "dm@x.gr" }), campaigns: async () => ({ ok: true, value: [red] }), characters: async () => ({ ok: true, value: { campaign: red, characters: [] } }) } as unknown as Bridge, ROOMS: rooms(), TEAM_DOMAIN: "t", ACCESS_AUD: "vtt", COMPANION_URL: "" } as Env;
  });
  it("whether it's counted is the DM's to say", async () => {
    const put = async (as: string, body: unknown) => (await handle(new Request(`https://vtt.example/api/campaigns/${RED}/measure`, { method: "PUT", headers: { origin: "https://vtt.example" }, body: JSON.stringify(body) }), env, { access: { aud: "vtt", getIdentity: async () => ({ email: as }) } })).status;
    expect([await put("dm@x.gr", { counting: false }), await put("p@x.gr", { counting: false }), await put("dm@x.gr", { diagonals: "alternate" }), await put("dm@x.gr", { counting: "no" })]).toEqual([200, 404, 200, 400]);
  });
});

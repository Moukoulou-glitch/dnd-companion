import type { Struck } from "@dnd/vtt-contract";
import { isThing, besideId, WEAPON } from "@dnd/vtt-contract";
import { describe, expect, it } from "vitest";
import { Fx, GATHER_MS, PLAYING_MAX, deeds, gather, lookOf, spanOf, staysAs, type Playing } from "../../vtt/src/shared/fx.js";
import { FromRoom } from "../../vtt/src/shared/live.js";
import { packTiles, type NewToken, type Token } from "../../vtt/src/shared/table.js";
import { Live, type Seat, type Viewer } from "../src/live.js";
import { RoomStore } from "../src/room.js";
import { sql } from "./fakes.js";

const PICTURE = new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3, 4]);
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
function table() {
  const store = new RoomStore(sql());
  const { map } = store.startMap({ name: "Mill", width: 9, height: 9 });
  store.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: PICTURE }]));
  const scene = value(store.finishMap(map));
  store.show(scene.id);
  const seats: (Seat & { got: string[] })[] = [];
  const live = new Live(store, () => seats, async (v) => ({ characters: v.characters, names: {} }), () => 1_000_000);
  const sit = (v: Partial<Viewer>) => {
    const s: (typeof seats)[number] = { viewer: { email: "p@x.gr", campaign: "c", dm: false, characters: [], checked: 1_000_000, look: null, ...v }, got: [], keep: (n) => void (s.viewer = n), send: (t) => void s.got.push(t), close: () => undefined };
    seats.push(s);
    live.joined(s);
    return s;
  };
  const fxs = (s: { got: string[] }) => s.got.map((g) => FromRoom.parse(JSON.parse(g))).flatMap((m) => (m.type === "fx" ? [m.fx] : []));
  return { store, scene, live, sit, fxs, add: (t: Partial<NewToken>): Token => value(store.addToken(scene.id, { x: 0, y: 0, ...t })) };
}
const hit = (over: Partial<Struck> = {}): Struck => ({ id: "a1", from: "lyra", to: "m:1", kind: "attack", well: true, what: "Longbow", ranged: true, ...over });

describe("E8: what each happening looks like", () => {
  it("by its spell, its damage, or how it's made", () => {
    expect(lookOf({ what: "Longbow", ranged: true }).look).toBe("arrow");
    expect(lookOf({ what: "Longsword", melee: true }).look).toBe("blade");
    expect(lookOf({ what: "Fireball", spell: "spell:fireball", types: ["fire"] })).toEqual({ look: "fire", shape: "sphere", feet: 20 });
    expect(lookOf({ what: "Lightning Bolt", spell: "spell:lightning-bolt" })).toMatchObject({ look: "lightning", shape: "line" });
    expect(lookOf({ what: "Sacred Flame", spell: "spell:sacred-flame", types: ["radiant"] }).look).toBe("radiant");
    expect(lookOf({ what: "Fire Bolt", spell: "spell:fire-bolt" }).look).toBe("fire");
    // What its damage says comes before what its name does.
    expect(lookOf({ what: "Chromatic Orb", spell: "spell:chromatic-orb", types: ["acid"] }).look).toBe("acid");
    expect(lookOf({ what: "Cold Breath (Recharge 5–6)" })).toEqual({ look: "cold", shape: "cone" });
    expect(lookOf({ what: "Cure Wounds", spell: "spell:cure-wounds" }).look).toBe("heal");
    expect(lookOf({ what: "Something of the table's own", spell: "spell:own" }).look).toBe("magic");
    expect(lookOf({ what: "Longsword", melee: true, types: ["slashing"] }).look).toBe("blade");
  });
  it("what stays moves by its name; any other area lies still", () => {
    expect(staysAs("Stinking Cloud")?.as).toBe("cloud");
    expect(staysAs("Evard's Black Tentacles")?.as).toBe("tentacles");
    expect(staysAs("Wall of Fire")?.as).toBe("fire");
    expect(staysAs("Spirit Guardians")?.as).toBe("spirits");
    expect(staysAs("Cloud of Daggers")?.as).toBe("blades");
    expect(staysAs("Moonbeam")?.look).toBe("moon");
    for (const none of [undefined, "", "Aura of Protection", "Pit"]) expect(staysAs(none)).toBeUndefined();
  });
  it("those of one spell are one burst; stragglers don't set it off again; not too many at once", () => {
    const fx = (x: number, group = "g"): Fx => ({ group, act: "burst", look: "fire", to: { x, y: 0, size: 1 }, shape: "sphere", reach: 400 });
    let all: Playing[] = gather([], fx(0), 1000);
    expect(all[0]!.at).toBe(1000 + GATHER_MS);
    all = gather(all, fx(200), 1100);
    expect(all).toHaveLength(1);
    expect(all[0]!.over.map((o) => o.x)).toEqual([0, 200]);
    expect(spanOf(all[0]!, 100)).toMatchObject({ x: 100, y: 0, r: 190 });
    expect(spanOf({ ...all[0]!, place: { x: 5, y: 6 } }, 100)).toEqual({ x: 5, y: 6, r: 400 });
    all = gather(all, fx(900), 2000);
    expect(all).toHaveLength(1);
    expect(all[0]!.over).toHaveLength(2);
    expect(gather(all, fx(0), 9000)).toHaveLength(2);
    for (let i = 0; i < 40; i++) all = gather(all, { group: `b${i}`, act: "bolt", look: "arrow", to: { x: 0, y: 0, size: 1 } }, 3000);
    expect(all).toHaveLength(PLAYING_MAX);
  });
  it("a sheet's log: what's new and just now, a spell cast or hit points back", () => {
    const now = 1_700_000_000_000;
    const op = (id: string, type: string, payload: object, ago = 1000) => ({ id, type, payload, at: `${now - ago}-0000-x` });
    const was = [op("1", "castSpell", { spell: "spell:bless" })];
    expect(deeds(was, [...was, op("2", "castSpell", { spell: "spell:web" }), op("3", "heal", { amount: 7 }), op("4", "heal", { amount: 7, companion: "c" }), op("5", "castSpell", { spell: "spell:web", failed: true }), op("6", "damage", { amount: 3 }), op("7", "castSpell", { spell: "spell:web" }, 600_000)], now)).toEqual([{ id: "2", spell: "spell:web" }, { id: "3" }]);
  });
});

describe("E8: each sees what happens between those they see", () => {
  it("a sneak attack and a smite, as grand as they were; a natural 20; a feature used", () => {
    const r = table();
    r.add({ character: "lyra", x: 100, y: 100 });
    r.add({ monster: "m:1", x: 500, y: 100 });
    r.add({ monster: "m:2", x: 300, y: 100, hidden: true });
    const p = r.sit({ characters: ["lyra"] });
    r.live.struck(hit({ kind: "flair", flair: "sneak", tier: 4, what: "Shortsword" }));
    r.live.struck(hit({ id: "a2", kind: "flair", flair: "smite", tier: 2, what: "Longsword", types: ["slashing", "radiant"] }));
    r.live.struck(hit({ id: "a3", crit: true }));
    r.live.struck({ id: "a4", from: "lyra", kind: "power", what: "boots-of-speed" });
    // Of one they don't see: nothing.
    r.live.struck({ id: "a5", from: "m:2", kind: "power", what: "raging" });
    expect(r.fxs(p)).toMatchObject([{ act: "sneak", look: "dark", tier: 4 }, { act: "smite", look: "radiant", tier: 2 }, { act: "bolt", crit: true }, { act: "power", style: "speed", from: { x: 100 } }]);
    expect(r.fxs(p)).toHaveLength(4);
  });
  it("an arrow, to all who see both; nothing of its numbers", () => {
    const r = table();
    r.add({ character: "lyra", x: 100, y: 100 });
    r.add({ monster: "m:1", x: 500, y: 100, size: 2 });
    const [dm, p, screen] = [r.sit({ dm: true, look: r.scene.id }), r.sit({ characters: ["lyra"] }), r.sit({ screen: true })];
    r.live.struck(hit());
    for (const s of [dm, p, screen]) expect(r.fxs(s)).toEqual([{ group: "a1", act: "bolt", look: "arrow", from: { x: 100, y: 100, size: 1 }, to: { x: 500, y: 100, size: 2 } }]);
    r.live.struck(hit({ id: "a2", ranged: undefined, melee: true, what: "Longsword", well: false }));
    expect(r.fxs(p)[1]).toMatchObject({ act: "strike", look: "blade", to: { off: true } });
  });
  it("one hidden from them: its arrow comes from nowhere, one at it isn't told, nor whose it is", () => {
    const r = table();
    r.add({ character: "lyra", x: 100, y: 100 });
    r.add({ monster: "m:1", x: 500, y: 100, hidden: true });
    const [dm, p] = [r.sit({ dm: true, look: r.scene.id }), r.sit({ characters: ["lyra"] })];
    r.live.struck(hit({ from: "m:1", to: "lyra" }));
    expect(r.fxs(dm)[0]!.from).toBeDefined();
    expect(r.fxs(p)).toEqual([{ group: "a1", act: "bolt", look: "arrow", to: { x: 100, y: 100, size: 1 } }]);
    r.live.struck(hit({ id: "a2" }));
    expect(r.fxs(p)).toHaveLength(1);
    expect(r.fxs(dm)).toHaveLength(2);
    r.live.struck({ id: "a3", from: "m:1", to: "lyra", kind: "save", made: true, what: "Fireball", spell: "spell:fireball" });
    expect(r.fxs(p)[1]).toMatchObject({ act: "burst", look: "fire", shape: "sphere" });
    expect(JSON.stringify(r.fxs(p)[1])).not.toMatch(/m:1|500|Fireball/);
    // A hidden one that casts, or heals: the DM's alone.
    r.live.struck({ id: "c1", from: "m:1", kind: "cast", what: "spell:web", spell: "spell:web" });
    expect(r.fxs(p)).toHaveLength(2);
  });
  it("a scene that isn't shown: only the DM who has it open", () => {
    const r = table();
    r.add({ character: "lyra", x: 100, y: 100 });
    r.add({ monster: "m:1", x: 500, y: 100 });
    const [dm, away, p] = [r.sit({ dm: true, look: r.scene.id }), r.sit({ dm: true, look: null }), r.sit({ characters: ["lyra"] })];
    r.store.show(null);
    r.live.struck(hit());
    expect([dm, away, p].map((s) => r.fxs(s).length)).toEqual([1, 0, 0]);
  });
  it("a spell with an area on the map goes off there; one round its caster, round them", () => {
    const r = table();
    r.add({ character: "lyra", x: 100, y: 100 });
    r.add({ monster: "m:1", x: 500, y: 100 });
    const dm = r.sit({ dm: true, look: r.scene.id });
    value(r.store.changeAreas(r.scene.id, { remove: [], put: [{ id: crypto.randomUUID(), shape: "sphere", x: 450, y: 200, size: 20, color: "#ff6a1f", label: "Fireball", shown: true }] } as never));
    const save = { id: "s1", from: "lyra", to: "m:1", kind: "save" as const, made: true };
    r.live.struck({ ...save, what: "Fireball", spell: "spell:fireball" });
    expect(r.fxs(dm)[0]).toMatchObject({ place: { x: 450, y: 200 }, shape: "sphere" });
    r.live.struck({ ...save, what: "Thunderwave", spell: "spell:thunderwave" });
    expect(r.fxs(dm)[1]).toMatchObject({ place: { x: 100, y: 100 }, look: "thunder" });
    r.live.struck({ ...save, made: undefined, well: false, what: "Fireball", spell: "spell:fireball" });
    expect(r.fxs(dm)[2]).toMatchObject({ act: "land", to: { off: true } });
  });
  it("a spell cast is told by the DM's page alone, and once; healing too", async () => {
    const r = table();
    r.add({ character: "lyra", x: 100, y: 100 });
    const [dm, two, p] = [r.sit({ dm: true, look: r.scene.id }), r.sit({ dm: true, look: r.scene.id }), r.sit({ characters: ["lyra"] })];
    const m = { type: "cast" as const, id: "o1", character: "lyra", spell: "spell:bless" };
    await r.live.said(p, p, JSON.stringify(m));
    expect(r.fxs(p)).toEqual([]);
    await r.live.said(dm, dm, JSON.stringify(m));
    await r.live.said(two, two, JSON.stringify(m));
    await r.live.said(dm, dm, JSON.stringify({ type: "cast", id: "o2", character: "lyra" }));
    expect(r.fxs(p).map((f) => [f.act, f.look])).toEqual([["cast", "ward"], ["land", "heal"]]);
  });
  it("a Spiritual Weapon strikes from where it floats; nobody sees through it", () => {
    const r = table();
    const its = besideId("lyra", WEAPON);
    expect([isThing(its), isThing("lyra"), isThing("lyra~s.1"), isThing(null)]).toEqual([true, false, false, false]);
    r.add({ character: "lyra", x: 100, y: 100 });
    r.add({ character: its, label: "Spiritual Weapon", x: 400, y: 100 });
    r.add({ monster: "m:1", x: 500, y: 100 });
    const p = r.sit({ characters: ["lyra"] });
    r.live.struck(hit({ what: "Spiritual Weapon", spell: "spell:spiritual-weapon", melee: undefined, ranged: undefined }));
    expect(r.fxs(p)[0]).toMatchObject({ act: "strike", look: "force", from: { x: 400 } });
  });
});

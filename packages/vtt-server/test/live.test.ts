import { beforeEach, describe, expect, it } from "vitest";
import type { Bridge } from "@dnd/vtt-contract";
import { CLOSED, FromRoom, LIVE_VERSION, type ToRoom } from "../../vtt/src/shared/live.js";
import { packTiles, type NewToken, type Token } from "../../vtt/src/shared/table.js";
import { handle, type Env } from "../src/index.js";
import { Live, type Check, type Seat, type Viewer } from "../src/live.js";
import { RoomStore } from "../src/room.js";
import { rooms, sql } from "./fakes.js";

const PICTURE = new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3, 4]);
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const VITALS = { hp: 20, max: 36, temp: 0, ac: 14, conditions: [] };

/** A room with two scenes; the mill is the one shown. */
function room(check: Check = async (v) => ({ characters: v.characters, names: {} })) {
  const store = new RoomStore(sql());
  const scene = (name: string) => {
    const { map } = store.startMap({ name, width: 9, height: 9 });
    store.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: PICTURE }]));
    return value(store.finishMap(map));
  };
  const mill = scene("Ambush at the mill");
  const crypt = scene("Crypt of the lich");
  store.show(mill.id);
  store.setNames({ lyra: "Lyra", borin: "Borin", spy: "Vex" });
  let time = 1_000_000;
  const seats: (Seat & { got: string[]; closed?: number })[] = [];
  const live = new Live(store, () => seats.filter((s) => !s.closed), check, () => time);
  const sit = (v: Partial<Viewer>) => {
    const s: (typeof seats)[number] = {
      viewer: { email: "p@x.gr", campaign: "c", dm: false, characters: [], checked: time, look: null, ...v },
      got: [],
      keep: (n) => void (s.viewer = n),
      send: (t) => void s.got.push(t),
      close: (code) => void (s.closed = code),
    };
    seats.push(s);
    live.joined(s);
    return s;
  };
  const last = (s: { got: string[] }) => FromRoom.parse(JSON.parse(s.got.at(-1)!));
  return { store, mill, crypt, live, sit, last, add: (sc: { id: string }, t: Partial<NewToken>): Token => value(store.addToken(sc.id, { x: 0, y: 0, ...t })), say: (s: Seat, m: ToRoom) => live.said(s, s, JSON.stringify(m)), pass: (ms: number) => void (time += ms) };
}

describe("3a: what each one at the table gets", () => {
  it("E6b: what landed in the companion is for the DM's page alone", () => {
    const r = room();
    const [dm, p, screen] = [r.sit({ dm: true, look: r.mill.id }), r.sit({ characters: ["lyra"] }), r.sit({ screen: true })];
    const landed = { id: "a1", from: "lyra", to: "m:1", kind: "save" as const, what: "Thunderwave", spell: "spell:thunderwave", ability: "con" };
    const had = [p.got.length, screen.got.length];
    r.live.asked(landed);
    expect(r.last(dm)).toEqual({ type: "asked", landed });
    r.live.asked();
    expect(r.last(dm)).toEqual({ type: "asked" });
    expect([p.got.length, screen.got.length]).toEqual(had);
    // Of their own they hear that there's something, and not what; of anyone else's, nothing.
    const [lyra, bo] = [r.sit({ characters: ["lyra"] }), r.sit({ characters: ["bo"] })];
    const before = bo.got.length;
    r.live.asked(landed, ["lyra~c.wolf"]);
    expect(r.last(lyra)).toEqual({ type: "asked" });
    expect(bo.got.length).toBe(before);
  });
  it("a spell that wants a place: told to its caster's player alone, set down by them alone, through one page of the DM's", () => {
    const r = room();
    const [dm, lyra, bo, screen] = [r.sit({ dm: true, look: r.mill.id }), r.sit({ characters: ["lyra"] }), r.sit({ characters: ["bo"] }), r.sit({ screen: true })];
    const offers = [{ key: "op1", name: "Fireball", reach: 150, area: { shape: "sphere" as const, size: 20, color: "#ff0000", label: "Fireball - Lyra" } }];
    const had = [bo.got.length, screen.got.length];
    r.say(dm, { type: "offer", to: "lyra", offers });
    expect(r.last(lyra)).toEqual({ type: "offers", of: "lyra", offers });
    // A player offers nothing, and sets down nothing of someone else's.
    r.say(bo, { type: "offer", to: "lyra", offers });
    const before = dm.got.length;
    r.say(bo, { type: "put", of: "lyra", key: "op1", at: { x: 1, y: 2 } });
    r.say(screen, { type: "put", of: "lyra", key: "op1", at: { x: 1, y: 2 } });
    expect(dm.got.length).toBe(before);
    r.say(lyra, { type: "put", of: "lyra", key: "op1", at: { x: 1, y: 2 } });
    expect(r.last(dm)).toEqual({ type: "put", of: "lyra", key: "op1", at: { x: 1, y: 2 } });
    expect([bo.got.length, screen.got.length]).toEqual(had);
    // A monster's breath wants its place: the DM's map alone hears.
    const quiet = [lyra, bo, screen].map((x) => x.got.length);
    r.live.aimed({ from: "m:1", name: "Fire Breath", text: "a 60-foot cone" });
    expect(r.last(dm)).toEqual({ type: "aim", from: "m:1", name: "Fire Breath", text: "a 60-foot cone" });
    expect([lyra, bo, screen].map((x) => x.got.length)).toEqual(quiet);
    // Went off: for the DM's page, and it's no word of a hit.
    r.live.struck({ id: "a", from: "lyra", to: "m:1", kind: "save", made: true, what: "Fireball" });
    expect(dm.got.map((g) => FromRoom.parse(JSON.parse(g))).some((m) => m.type === "went" && m.from === "lyra" && m.what === "Fireball")).toBe(true);
    expect([...lyra.got, ...bo.got].join("")).not.toContain('"went"');
  });
  it("a player: the scene shown, without what the DM keeps", () => {
    const r = room();
    const lyra = r.add(r.mill, { character: "lyra", x: 5 });
    const hidden = r.add(r.mill, { label: "Assassin", hidden: true });
    const far = r.add(r.crypt, { label: "The lich" });
    const p = r.sit({ characters: ["lyra"] });
    const m = r.last(p);
    if (m.type !== "table") throw new Error(m.type);
    expect(m.tokens.map((t) => [t.name, t.mine, t.x])).toEqual([["Lyra", true, 5]]);
    r.store.changeToken(hidden.id, { x: 3 });
    r.live.changed();
    const all = p.got.join("\n");
    for (const secret of ["Assassin", hidden.id, "lich", far.id, r.crypt.id, "Ambush", "p@x.gr", '"character"', "hidden"]) expect(all, secret).not.toContain(secret);
    expect(all).toContain(lyra.id);
  });
  it("nothing shown: nothing told, not even that there are scenes", () => {
    const r = room();
    r.add(r.mill, { label: "Goblin" });
    r.store.show(null);
    expect(r.last(r.sit({}))).toEqual({ type: "table", scene: null, tokens: [], doors: [], diagonals: "five", areas: [], counting: true, ways: {} });
  });
  it("another scene shown: they all go there; one deleted: they wait", () => {
    const r = room();
    const p = r.sit({});
    r.store.show(r.crypt.id);
    r.live.changed();
    expect(r.last(p)).toMatchObject({ scene: { id: r.crypt.id } });
    r.store.deleteScene(r.crypt.id);
    r.live.changed();
    expect(r.last(p)).toMatchObject({ scene: null });
  });
  it("the DM: the scene on their screen, all of it, and who's here", async () => {
    const r = room();
    r.add(r.crypt, { label: "The lich", hidden: true });
    const dm = r.sit({ dm: true, email: "dm@x.gr" });
    await r.say(dm, { type: "look", scene: r.crypt.id });
    r.sit({ characters: ["lyra"] });
    r.sit({ characters: ["lyra"] });
    expect(r.last(dm)).toMatchObject({ scene: r.crypt.id, shown: r.mill.id, tokens: [{ label: "The lich" }], here: ["Lyra"] });
  });
});

describe("3a: who moves what", () => {
  it("a player moves their own, and everyone sees it (one that hides, only they do); nobody else's, nor one elsewhere", async () => {
    const r = room();
    const [mine, his, gone, away] = [r.add(r.mill, { character: "lyra" }), r.add(r.mill, { character: "borin" }), r.add(r.mill, { character: "lyra", hidden: true }), r.add(r.crypt, { character: "lyra" })];
    const [p, q] = [r.sit({ characters: ["lyra"] }), r.sit({ email: "q@x.gr", characters: ["borin"] })];
    for (const t of [mine, his, gone, away]) await r.say(p, { type: "move", token: t.id, x: 7, y: 8 });
    expect([mine, his, gone, away].map((t) => r.store.token(t.id)!.x)).toEqual([7, 0, 7, 0]);
    expect(JSON.stringify(r.last(q))).not.toContain(gone.id);
    expect((r.last(p) as { tokens: { id: string; faint?: string }[] }).tokens.find((t) => t.id === gone.id)!.faint).toBe("hidden");
    expect((r.last(q) as { tokens: { id: string; x: number }[] }).tokens.find((t) => t.id === mine.id)!.x).toBe(7);
    // Refused: shown where it is.
    expect((r.last(p) as { tokens: { id: string; x: number }[] }).tokens.find((t) => t.id === his.id)!.x).toBe(0);
  });
  it("a drag is told to those who see the token, and kept nowhere", async () => {
    const r = room();
    const [open, hidden] = [r.add(r.mill, { label: "Goblin" }), r.add(r.mill, { label: "Spy", hidden: true })];
    const dm = r.sit({ dm: true });
    const p = r.sit({ characters: ["lyra"] });
    const n = p.got.length;
    await r.say(dm, { type: "drag", token: hidden.id, x: 4, y: 4 });
    expect(p.got.length).toBe(n);
    await r.say(dm, { type: "drag", token: open.id, x: 4, y: 4 });
    expect(r.last(p)).toEqual({ type: "drag", token: open.id, x: 4, y: 4 });
    expect(r.store.token(open.id)!.x).toBe(0);
    const d = dm.got.length;
    await r.say(p, { type: "drag", token: open.id, x: 9, y: 9 });
    expect(dm.got.length).toBe(d);
  });
  it("numbers come from the DM alone", async () => {
    const r = room();
    r.add(r.mill, { character: "lyra" });
    const [dm, p] = [r.sit({ dm: true }), r.sit({ characters: ["lyra"] })];
    await r.say(p, { type: "numbers", of: { lyra: { ...VITALS, hp: 999 } } });
    expect((r.last(p) as { tokens: { vitals?: unknown }[] }).tokens.map((t) => t.vitals)).toEqual([undefined]);
    await r.say(dm, { type: "numbers", of: { lyra: VITALS } });
    expect(r.last(p)).toMatchObject({ tokens: [{ vitals: VITALS }] });
    // The same again is no news.
    const n = p.got.length;
    await r.say(dm, { type: "numbers", of: { lyra: VITALS } });
    expect(p.got.length).toBe(n);
  });
  it("a player's look and the like change nothing; nonsense and floods are shown out", async () => {
    const r = room();
    const p = r.sit({});
    await r.say(p, { type: "look", scene: r.crypt.id });
    expect(p.viewer.look).toBeNull();
    await r.live.said(p, p, '{"type":"move","token":"a","x":1,"y":2,"hidden":false}');
    expect(p.closed).toBe(CLOSED.reload);
    const q = r.sit({});
    for (let i = 0; i < 95 && !q.closed; i++) await r.say(q, { type: "here" });
    expect(q.closed).toBe(CLOSED.tooMany);
  });
});

describe("3a: whether they still may", () => {
  it("asked again after five minutes: out when they're off the list, their characters as they are now", async () => {
    let answer: Awaited<ReturnType<Check>> = { characters: ["borin"], names: {} };
    const r = room(async () => answer);
    const his = r.add(r.mill, { character: "borin" });
    const p = r.sit({ characters: ["lyra"] });
    r.pass(6 * 60_000);
    await r.say(p, { type: "move", token: his.id, x: 5, y: 5 });
    expect(r.store.token(his.id)!.x).toBe(5);
    answer = undefined;
    r.pass(6 * 60_000);
    await r.say(p, { type: "move", token: his.id, x: 9, y: 9 });
    expect([p.closed, r.store.token(his.id)!.x]).toEqual([CLOSED.noAccess, 5]);
  });
  it("the companion doesn't answer: nobody's thrown out at once, nor kept without end", async () => {
    const r = room(async () => {
      throw new Error("down");
    });
    const p = r.sit({});
    r.pass(6 * 60_000);
    await r.say(p, { type: "here" });
    expect(p.closed).toBeUndefined();
    r.pass(7 * 60_000);
    const n = p.got.length;
    r.live.changed();
    expect([p.closed, p.got.length]).toEqual([CLOSED.checkAgain, n]);
  });
});

describe("3a: at the Worker's door", () => {
  const RED = "11111111-1111-4111-8111-111111111111";
  let env: Env;
  const ask = (as: string, method: string, path: string, body?: unknown, headers: Record<string, string> = { origin: "https://vtt.example" }) =>
    handle(new Request(`https://vtt.example/api/campaigns/${RED}/${path}`, { method, headers, ...(body === undefined ? {} : { body: body instanceof Uint8Array ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) }) }), env, { access: { aud: "vtt", getIdentity: async () => ({ email: as }) } });
  beforeEach(() => {
    const red = { id: RED, name: "Red", active: true, characters: 1 };
    const mine = (e: string) => e !== "stranger@x.gr";
    const bridge: Bridge = { contract: async () => 2, saved: async () => ({ ok: false, error: "not-found" }), me: async (e) => ({ allowed: true, admin: e === "dm@x.gr" }), campaigns: async (e) => ({ ok: true, value: mine(e) ? [red] : [] }), characters: async (e) => (mine(e) ? { ok: true, value: { campaign: red, characters: [{ id: "lyra", name: "Λύρα", mine: e === "p@x.gr", version: 1 }] } } : { ok: false, error: "not-found" }) };
    env = { COMPANION: bridge, ROOMS: rooms(), TEAM_DOMAIN: "t", ACCESS_AUD: "vtt", COMPANION_URL: "" };
  });
  const LIVE = `live?v=${LIVE_VERSION}`;
  const up = { upgrade: "websocket", origin: "https://vtt.example" };
  it("a socket: who it is comes from the sign-in, whatever the browser says", async () => {
    const got = JSON.parse(await (await ask("p@x.gr", "GET", LIVE, undefined, { ...up, "x-viewer": "%7B%22viewer%22%3A%7B%22dm%22%3Atrue%7D%7D" })).text());
    expect(got).toMatchObject({ viewer: { email: "p@x.gr", dm: false, characters: ["lyra"], campaign: RED }, names: { lyra: "Λύρα" } });
  });
  it("not from another site, not to a stranger, not from an old page", async () => {
    const status = async (as: string, path: string, h: Record<string, string>) => (await ask(as, "GET", path, undefined, h)).status;
    expect(await status("p@x.gr", LIVE, { ...up, origin: "https://evil.example" })).toBe(403);
    expect(await status("p@x.gr", LIVE, { upgrade: "websocket" })).toBe(403);
    expect(await status("stranger@x.gr", LIVE, up)).toBe(404);
    expect(await status("p@x.gr", "live?v=0", up)).toBe(409);
    expect(await status("p@x.gr", LIVE, {})).toBe(200);
  });
  it("tiles and pictures: a player's only while they're on their table; showing is the DM's", async () => {
    const make = async (name: string) => {
      const { map } = (await (await ask("dm@x.gr", "POST", "maps", { name, width: 9, height: 9 })).json()) as { map: string };
      await ask("dm@x.gr", "POST", `maps/${map}/tiles`, packTiles([{ z: 0, x: 0, y: 0, body: PICTURE }]));
      const { id } = (await (await ask("dm@x.gr", "POST", `maps/${map}/done`)).json()) as { id: string };
      return { id, tile: `maps/${map}/0/0/0` };
    };
    const [a, b] = [await make("A"), await make("B")];
    const { image } = (await (await ask("dm@x.gr", "POST", "images", PICTURE)).json()) as { image: string };
    const { id } = (await (await ask("dm@x.gr", "POST", `scenes/${a.id}/tokens`, { x: 1, y: 1, image, hidden: true })).json()) as { id: string };
    const sees = async () => Promise.all([a.tile, b.tile, `images/${image}`].map(async (p) => (await ask("p@x.gr", "GET", p)).status));
    expect(await sees()).toEqual([404, 404, 404]);
    expect((await ask("p@x.gr", "PUT", "shown", { scene: a.id })).status).toBe(404);
    expect((await ask("dm@x.gr", "PUT", "shown", { scene: a.id })).status).toBe(200);
    expect(await sees()).toEqual([200, 404, 404]);
    await ask("dm@x.gr", "PATCH", `tokens/${id}`, { hidden: false });
    expect(await sees()).toEqual([200, 404, 200]);
    await ask("dm@x.gr", "PUT", "shown", { scene: null });
    expect(await sees()).toEqual([404, 404, 404]);
    expect((await ask("stranger@x.gr", "GET", a.tile)).status).toBe(404);
  });
});

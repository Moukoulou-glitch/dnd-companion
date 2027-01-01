import { beforeEach, describe, expect, it } from "vitest";
import type { Bell, Bridge, Fight, FightDo } from "@dnd/vtt-contract";
import { handle as companion, type Env as CompanionEnv } from "../../server/src/index.js";
import { bridge, rung } from "../../server/src/vtt.js";
import { d1 } from "../../server/test/d1.js";
import { FromRoom, type SeenFight } from "../../vtt/src/shared/live.js";
import { packTiles, type NewToken, type Token } from "../../vtt/src/shared/table.js";
import { behind } from "../../vtt/src/shared/besides.js";
import { handle, type Env } from "../src/index.js";
import { Live, type Seat, type Viewer } from "../src/live.js";
import { RoomStore } from "../src/room.js";
import { rooms, sql } from "./fakes.js";

const DM = "dm@example.com";
const ELENI = "eleni@example.com";
const signedAs = (email: string, aud: string) => ({ access: { aud, getIdentity: async () => ({ email }) } });
let home: CompanionEnv;
let bells: string[];
let tabletop: Bridge;
let red: string;

/** The companion's own API, as its Worker answers it: with the bell after. */
async function phone(as: string, method: string, path: string, body?: unknown) {
  const req = new Request(`https://app.example${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
  const res = await companion(req, home, undefined, Date.now(), signedAs(as, "home"));
  await rung(home, req, res);
  return { status: res.status, data: (await res.json()) as any };
}
const fight = async () => {
  const r = await tabletop.fight(red);
  if (!r.ok) throw new Error(r.error);
  return r.value!;
};
const act = async (what: FightDo, as = DM, id?: string) => tabletop.fightDo(as, red, id ?? (await fight()).id, what);
const monster = async (name: string) => (await fight()).order.find((e) => e.name === name)!;

beforeEach(async () => {
  bells = [];
  home = { DB: d1(), ADMIN_EMAIL: DM, TEAM_DOMAIN: "t.example", ACCESS_AUD: "home", DEFAULT_LIMIT: "6", VTT: { saved: async () => undefined, fight: async (c: string) => void bells.push(c) } as Bell } as CompanionEnv;
  tabletop = bridge(home);
  await phone(DM, "PUT", `/api/admin/players/${ELENI}`, {});
  await phone(ELENI, "PUT", "/api/characters/lyra", { data: { id: "lyra", snapshot: { id: "lyra", name: "Lyra" }, ops: [] }, name: "Lyra" });
  await phone(DM, "PUT", "/api/admin/characters/lyra/tags", { campaign: "Red" });
  await phone(DM, "PUT", "/api/admin/campaigns/Red/active", { active: true });
  const all = await tabletop.campaigns(DM);
  red = all.ok ? all.value.find((c) => c.name === "Red")!.id : "";
});
/** A combat begun on the DM's phone: Lyra 15, an ogre 12, a goblin 8. */
async function begun() {
  const id = (await phone(DM, "POST", "/api/admin/combat", { campaign: "Red" })).data.id as string;
  await phone(DM, "POST", `/api/admin/combat/${id}`, { action: "add", monsters: [{ name: "Ogre", hp: 59, ac: 11, init: 12, custom: { text: "Secret notes" } }, { name: "Goblin", hp: 7, ac: 15, init: 8 }] });
  await phone(ELENI, "POST", `/api/combat/${id}`, { action: "init", characterId: "lyra", init: 15, dex: 2 });
  await phone(DM, "POST", `/api/admin/combat/${id}`, { action: "begin" });
  return id;
}

describe("5a: the companion's combat, at the tabletop", () => {
  it("is told as it is; nobody's address, no notes; none: none", async () => {
    expect(await tabletop.fight(red)).toEqual({ ok: true, value: null });
    expect(await tabletop.fight("00000000-0000-4000-8000-000000000000")).toEqual({ ok: false, error: "not-found" });
    await begun();
    const f = await fight();
    expect(f.order.map((e) => [e.name, e.init, e.hp, e.health])).toEqual([["Lyra", 15, undefined, undefined], ["Ogre", 12, 59, "unhurt"], ["Goblin", 8, 7, "unhurt"]]);
    expect(f.turn).toBe("pc:lyra");
    for (const w of ["@", "Secret"]) expect(JSON.stringify(f)).not.toContain(w);
  });
  it("the bell rings for what changes a combat, the player's own and its end too; not for looking at it", async () => {
    const id = await begun();
    expect(bells).toEqual(Array(4).fill(red));
    await phone(DM, "GET", "/api/admin/combat");
    await phone(ELENI, "GET", "/api/combat");
    await phone(DM, "POST", `/api/admin/combat/${id}`, { action: "log", text: "A line" });
    await phone(ELENI, "POST", `/api/admin/combat/${id}`, { action: "next" });
    expect(bells).toHaveLength(4);
    await phone(ELENI, "POST", `/api/combat/${id}`, { action: "end-turn", characterId: "lyra" });
    await phone(DM, "POST", `/api/admin/combat/${id}`, { action: "end" });
    expect(bells).toHaveLength(6);
    expect(await tabletop.fight(red)).toEqual({ ok: true, value: null });
  });
  it("damage, healing and temporary hit points come to what the phone's buttons do; its log says who falls", async () => {
    const id = await begun();
    const { key } = await monster("Goblin");
    const hp = async () => { const g = await monster("Goblin"); return [g.hp, g.temp]; };
    await act({ do: "temp", key, amount: 4 });
    await act({ do: "temp", key, amount: 2 });
    expect(await hp()).toEqual([7, 4]);
    await act({ do: "hurt", key, amount: 6 });
    expect(await hp()).toEqual([5, 0]);
    await act({ do: "heal", key, amount: 50 });
    expect(await hp()).toEqual([7, 0]);
    await act({ do: "conditions", key, conditions: ["prone"] });
    await act({ do: "hurt", key, amount: 99 });
    expect(await monster("Goblin")).toMatchObject({ hp: 0, conditions: ["prone", "unconscious"], health: "down" });
    // Healed, it wakes, and has still to stand up.
    await act({ do: "heal", key, amount: 3 });
    expect(await monster("Goblin")).toMatchObject({ hp: 3, conditions: ["prone"] });
    expect((await phone(DM, "GET", `/api/combat/${id}/log`)).data.log.map((l: { text: string }) => l.text)).toContain("Goblin is down: prone, unconscious, and it drops what it's holding.");
  });
  it("several monsters at once, each its own; undone only where nothing has changed since; one that's gone is passed over", async () => {
    const id = await begun();
    const [ogre, goblin] = [(await monster("Ogre")).key, (await monster("Goblin")).key];
    const hps = async () => [(await monster("Ogre")).hp, (await monster("Goblin")).hp];
    expect(await act({ do: "many", changes: [{ do: "hurt", key: ogre, amount: 20 }, { do: "hurt", key: goblin, amount: 3 }] })).toEqual({ ok: true, value: {} });
    expect(await hps()).toEqual([39, 4]);
    await phone(DM, "POST", `/api/admin/combat/${id}`, { action: "monster", key: goblin, hp: 1 });
    const back = (key: string, now: number, to: number) => ({ do: "set" as const, key, now: { hp: now, temp: 0 }, to: { hp: to, temp: 0 } });
    expect(await act({ do: "many", changes: [back(ogre, 39, 59), back(goblin, 4, 7), { do: "hurt", key: "m:gone", amount: 1 }] })).toEqual({ ok: true, value: { missed: 2 } });
    expect(await hps()).toEqual([59, 1]);
    expect(await act({ do: "many", changes: [{ do: "hurt", key: "m:gone", amount: 1 }] })).toEqual({ ok: false, error: "refused" });
  });
  it("P2: one under another name comes with its real one, for the DM's screen; revealed, there's one name again", async () => {
    const id = await begun();
    const { key } = await monster("Ogre");
    await phone(DM, "POST", `/api/admin/combat/${id}`, { action: "monster", key, alias: "Γριά Μάρθα" });
    expect(await monster("Γριά Μάρθα")).toMatchObject({ key, trueName: "Ogre" });
    await phone(DM, "POST", `/api/admin/combat/${id}`, { action: "monster", key, alias: null, reveal: true });
    expect(await monster("Ogre")).not.toHaveProperty("trueName");
  });
  it("says what the DM's own creatures resist: the tabletop has the others' stat blocks", async () => {
    const id = await begun();
    await phone(DM, "POST", `/api/admin/combat/${id}`, { action: "add", monsters: [{ name: "Wisp", hp: 5, custom: { immune: ["fire"], text: "Secret notes" } }] });
    expect((await monster("Wisp")).defenses).toEqual({ resist: [], immune: ["fire"], vulnerable: [] });
  });
  it("the turn moves once however many press it; those at 0 are passed over", async () => {
    await begun();
    await act({ do: "hurt", key: (await monster("Ogre")).key, amount: 99 });
    await Promise.all([act({ do: "next", from: "pc:lyra", round: 1 }), act({ do: "next", from: "pc:lyra", round: 1 })]);
    let f = await fight();
    expect(f.turn).toBe((await monster("Goblin")).key);
    await act({ do: "next", from: f.turn!, round: 1 });
    f = await fight();
    expect([f.turn, f.round]).toEqual(["pc:lyra", 2]);
    await act({ do: "begin" });
    expect((await fight()).round).toBe(2);
  });
  it("a used recharge is rolled when its turn comes", async () => {
    const id = await begun();
    const ogre = await monster("Ogre");
    await phone(DM, "POST", `/api/admin/combat/${id}`, { action: "monster", key: ogre.key, recharge: ["Fire Breath (Recharge 1–6)"] });
    expect(await act({ do: "next", from: "pc:lyra", round: 1 })).toMatchObject({ ok: true, value: { said: expect.stringMatching(/^Ogre's recharge: Fire Breath: \d, ready\.$/) } });
    expect((await phone(DM, "GET", "/api/admin/combat")).data.encounters[0].order[1].recharge).toEqual([]);
  });
  it("S1: those beside a character: as its player's app tells them, or the DM's map when it sleeps", async () => {
    const id = await begun();
    const line = { group: "g.1", name: "Undead Spirit", init: null, after: true, members: [{ ref: "s.1-1", name: "Undead Spirit" }] };
    await phone(ELENI, "POST", `/api/combat/${id}`, { action: "summons", characterId: "lyra", lines: [line] });
    expect((await fight()).order[1]).toEqual({ key: "s:lyra:g.1", kind: "summon", name: "Undead Spirit", init: null, summoner: "lyra", members: ["lyra~s.1-1"], after: true });
    expect(behind(await fight(), "lyra", [line])).toBe(false);
    expect(behind(await fight(), "lyra", [])).toBe(true);
    await act({ do: "next", from: "pc:lyra", round: 1 });
    expect((await fight()).turn).toBe("s:lyra:g.1");
    expect(await act({ do: "beside", character: "lyra", lines: [] })).toEqual({ ok: true, value: {} });
    expect((await fight()).order.map((e) => e.name)).toEqual(["Lyra", "Ogre", "Goblin"]);
    expect((await fight()).turn).toBe((await monster("Ogre")).key);
    expect(await act({ do: "beside", character: "lyra", lines: [line] }, ELENI)).toEqual({ ok: false, error: "denied" });
    expect(await act({ do: "beside", character: "nobody", lines: [line] })).toEqual({ ok: false, error: "refused" });
  });
  it("only the DM, only this campaign's combat, only its monsters, only what a combat does", async () => {
    await begun();
    const { key } = await monster("Ogre");
    expect(await act({ do: "hurt", key, amount: 5 }, ELENI)).toEqual({ ok: false, error: "denied" });
    for (const bad of [act({ do: "hurt", key, amount: 5 }, DM, "another"), act({ do: "hurt", key: "pc:lyra", amount: 5 }), act({ do: "hurt", key, amount: -5 }), act({ do: "end" } as never)]) expect(await bad).toEqual({ ok: false, error: "refused" });
    expect((await monster("Ogre")).hp).toBe(59);
    const env = { COMPANION: tabletop, ROOMS: rooms(), TEAM_DOMAIN: "t.example", ACCESS_AUD: "vtt", COMPANION_URL: "https://app.example/" } as Env;
    const id = (await fight()).id;
    const post = async (as: string, body: unknown, origin = "https://vtt.example") => (await handle(new Request(`https://vtt.example/api/campaigns/${red}/fight/${id}`, { method: "POST", headers: { origin }, body: JSON.stringify(body) }), env, signedAs(as, "vtt"))).status;
    expect(await post(ELENI, { do: "hurt", key, amount: 5 })).toBe(404);
    expect(await post(DM, { do: "hurt", key, amount: 5 }, "https://evil.example")).toBe(403);
    expect(await post(DM, { do: "end" })).toBe(400);
    expect(await post(DM, { do: "hurt", key, amount: 5 })).toBe(200);
    expect((await monster("Ogre")).hp).toBe(54);
  });
});

describe("5a: what each one at the table is told of it", () => {
  const PICTURE = new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3, 4]);
  const M = (n: number) => `m:00000000-0000-4000-8000-00000000000${n}`;
  const F: Fight = { id: "f", round: 2, turn: M(1), seq: 9, order: [{ key: "pc:lyra", kind: "pc", characterId: "lyra", name: "Lyra", init: 15 }, { key: M(1), kind: "monster", name: "Assassin", init: 12, ac: 15, hp: 41, maxHp: 78, health: "hurt" }, { key: M(2), kind: "monster", name: "Goblin", init: 8, ac: 13, hp: 3, maxHp: 7, health: "bloodied" }] };
  function table() {
    const store = new RoomStore(sql());
    const { map } = store.startMap({ name: "Mill", width: 9, height: 9 });
    store.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: PICTURE }]));
    const made = store.finishMap(map);
    if (!made.ok) throw new Error();
    store.show(made.value.id);
    const seats: (Seat & { got: string[] })[] = [];
    const live = new Live(store, () => seats, async (v) => ({ characters: v.characters, names: {} }), () => 1);
    const sit = (v: Partial<Viewer>) => {
      const s: (typeof seats)[number] = { viewer: { email: "p", campaign: "c", dm: false, characters: [], checked: 1, look: null, ...v }, got: [], keep: () => undefined, send: (t) => void s.got.push(t), close: () => undefined };
      seats.push(s);
      live.joined(s);
      return s;
    };
    const add = (t: Partial<NewToken>): Token => {
      const r = store.addToken(made.value.id, { x: 0, y: 0, ...t });
      if (!r.ok) throw new Error(r.error);
      return r.value;
    };
    const order = (s: { got: string[] }) => s.got.flatMap((g) => { const m = FromRoom.parse(JSON.parse(g)); return m.type === "order" ? [m.fight] : []; }).at(-1) as SeenFight | null;
    const now = (f: Fight | null) => {
      const news = store.setFight(f);
      if (news) news.tokens ? live.changed() : live.fought();
    };
    return { store, live, sit, add, order, now };
  }
  it("a player: names, turns and how hurt, never a monster's numbers or key", () => {
    const t = table();
    const goblin = t.add({ label: "Goblin", monster: M(2) });
    const p = t.sit({ characters: ["lyra"] });
    expect(t.order(p)).toBeNull();
    t.now(F);
    expect(t.order(p)).toEqual({ round: 2, begun: true, turn: 1, order: [{ name: "Lyra", monster: false, mine: true, init: 15, token: null }, { name: "Assassin", monster: true, mine: false, init: 12, health: "hurt", token: null }, { name: "Goblin", monster: true, mine: false, init: 8, health: "bloodied", token: goblin.id }] });
    for (const w of ['"hp"', "maxHp", '"ac"', "m:0"]) expect(p.got.join(""), w).not.toContain(w);
    t.now(null);
    expect(t.order(p)).toBeNull();
  });
  it("one whose token is hidden isn't in it, nor its turn, till the DM shows it", () => {
    const t = table();
    const a = t.add({ label: "Assassin", monster: M(1), hidden: true });
    t.now(F);
    const p = t.sit({ characters: ["lyra"] });
    expect(t.order(p)).toMatchObject({ begun: true, turn: null, order: [{ name: "Lyra" }, { name: "Goblin" }] });
    expect(p.got.join("")).not.toContain("Assassin");
    t.store.changeToken(a.id, { hidden: false });
    t.live.changed();
    expect(t.order(p)).toMatchObject({ turn: 1, order: [{}, { name: "Assassin", token: a.id }, {}] });
  });
  it("S1: one beside a character is its player's: seen, moved and told of as theirs, never with an id; its size and numbers come with it", () => {
    const t = table();
    const order = [F.order[0]!, { key: "s:lyra:g", kind: "summon" as const, name: "Wolf ×2", init: null, summoner: "lyra", members: ["lyra~s.g-1", "lyra~s.g-2"], after: true }, ...F.order.slice(1)];
    const [a, b] = [1, 2].map((n) => t.add({ character: `lyra~s.g-${n}`, label: `Wolf ${n}`, fixed: false }));
    const [eleni, kostas] = [t.sit({ characters: ["lyra"] }), t.sit({ characters: ["k"] })];
    t.now({ ...F, turn: "s:lyra:g", order });
    expect(t.order(eleni)).toMatchObject({ turn: 1, order: [{}, { name: "Wolf ×2", mine: true, beside: true, after: true, monster: false, token: a!.id, pack: [a!.id, b!.id] }, {}, {}] });
    expect(t.order(kostas)!.order[1]).toMatchObject({ mine: false, beside: true });
    // Its own player's page knows whose sheet to open; nobody else's does.
    expect(kostas.got.join("")).not.toContain("lyra~");
    expect(kostas.got.join("")).not.toContain('"sheet"');
    expect(t.store.mayMove(eleni.viewer, a!.id)).toBe(true);
    expect(t.store.mayMove(kostas.viewer, a!.id)).toBe(false);
    t.store.setVitals({ "lyra~s.g-1": { hp: 5, max: 37, temp: 0, ac: 14, conditions: [], size: 2 } });
    t.live.changed();
    const seen = t.store.table(["lyra"]).tokens.find((x) => x.id === a!.id)!;
    expect(seen).toMatchObject({ mine: true, size: 2, name: "Wolf 1", vitals: { hp: 5, max: 37 } });
    expect(t.store.table(["k"]).tokens.find((x) => x.id === a!.id)).toMatchObject({ mine: false });
    // Off the map, its numbers aren't kept.
    t.store.deleteToken(a!.id);
    expect(t.add({ character: "lyra~s.g-1", fixed: false }).size).toBe(1);
  });
  it("the DM gets it whole; told again only when it's news", () => {
    const t = table();
    const dm = t.sit({ dm: true });
    t.now(F);
    const said = () => dm.got.filter((g) => g.startsWith('{"type":"fight"')).length;
    // (After it, the view it comes with: a new turn's movement.)
    expect(JSON.parse(dm.got.filter((g) => g.startsWith('{"type":"fight"')).at(-1)!)).toEqual({ type: "fight", fight: F });
    const n = said();
    expect(t.store.setFight({ ...F })).toBe(false);
    t.live.changed();
    expect(said()).toBe(n);
  });

  const under = (f: Fight, name: string, trueName?: string): Fight => ({ ...f, seq: f.seq + 1, order: f.order.map((e) => (e.key === M(1) ? { ...e, name, ...(trueName ? { trueName } : { trueName: undefined }) } : e)) });
  const label = (t: ReturnType<typeof table>, id: string) => { const r = t.store.tokens(t.store.shown()!); return r.ok && r.value.tokens.find((x) => x.id === id)?.label; };
  const names = (s: { got: string[] }) => s.got.flatMap((g) => { const m = FromRoom.parse(JSON.parse(g)); return m.type === "table" ? [m.tokens.map((x) => x.name)] : []; }).at(-1);
  it("P2: a monster under another name: its token follows, there and back; its real name reaches no player", () => {
    const t = table();
    t.now(F);
    const p = t.sit({ characters: ["lyra"] });
    const dm = t.sit({ dm: true });
    t.now(under(F, "Γριά Μάρθα", "Doppelganger"));
    // Placed while it's under another name: with no label, with its real name (an older page), or linked afterwards.
    const ids = [t.add({ monster: M(1) }).id, t.add({ monster: M(1), label: "Doppelganger" }).id];
    const linked = t.add({ label: "Doppelganger", hidden: true });
    expect(t.store.changeToken(linked.id, { monster: M(1) })).toMatchObject({ ok: true, value: { label: "Γριά Μάρθα" } });
    t.store.changeToken(linked.id, { hidden: false });
    t.live.changed();
    expect(names(p)).toEqual(["Γριά Μάρθα", "Γριά Μάρθα", "Γριά Μάρθα"]);
    expect(t.order(p)!.order[1]).toMatchObject({ name: "Γριά Μάρθα" });
    t.now(under(F, "Μάρθα η μάγισσα", "Doppelganger"));
    expect(names(p)).toEqual(Array(3).fill("Μάρθα η μάγισσα"));
    for (const w of ["Doppelganger", "trueName"]) expect(p.got.join(""), w).not.toContain(w);
    expect(dm.got.join("")).toContain('"trueName":"Doppelganger"');
    // Revealed: now, and only now, it's theirs to know.
    t.now(under(F, "Doppelganger"));
    expect(names(p)).toEqual(Array(3).fill("Doppelganger"));
    // The combat over, it keeps the last name everyone knew.
    t.now(null);
    expect(ids.map((id) => label(t, id))).toEqual(["Doppelganger", "Doppelganger"]);
  });
  it("P2: given another name after it was placed; one the DM named by hand keeps that, till it's emptied", () => {
    const t = table();
    t.now(under(F, "Doppelganger"));
    const auto = t.add({ monster: M(1) });
    const byHand = t.add({ monster: M(1) });
    t.store.changeToken(byHand.id, { label: "The stranger" });
    const p = t.sit({ characters: ["lyra"] });
    const from = p.got.length;
    t.now(under(F, "Γριά Μάρθα", "Doppelganger"));
    expect([label(t, auto.id), label(t, byHand.id)]).toEqual(["Γριά Μάρθα", "The stranger"]);
    expect(p.got.slice(from).join("")).not.toContain("Doppelganger");
    expect(t.store.changeToken(byHand.id, { label: null })).toMatchObject({ value: { label: "Γριά Μάρθα" } });
    // Moving one says nothing of its name.
    expect(t.store.changeToken(auto.id, { x: 5 })).toMatchObject({ value: { label: "Γριά Μάρθα" } });
  });
});

describe("what a spell holds on a monster ends with it", () => {
  const web = (more = {}) => ({ id: "named:web", name: "Web", from: "Lyra's Web", by: "lyra", concentration: true, condition: "restrained", ...more });
  const put = async (effects: object[], conditions: string[]) => phone(DM, "POST", `/api/admin/combat/${(await fight()).id}`, { action: "monster", key: (await monster("Goblin")).key, conditions, effects });
  it("as its caster's app says, or the DM's map: its condition goes, others stay", async () => {
    const id = await begun();
    await put([web(), { id: "named:bane", name: "Bane", by: "zoe", concentration: true }], ["restrained", "prone"]);
    expect((await monster("Goblin")).held).toEqual([{ by: "lyra", name: "Web", from: "Lyra's Web" }, { by: "zoe", name: "Bane" }]);
    // Still kept up: nothing happens.
    await phone(ELENI, "POST", `/api/combat/${id}`, { action: "release", characterId: "lyra", keep: "Web" });
    expect((await monster("Goblin")).conditions).toEqual(["restrained", "prone"]);
    expect((await phone(ELENI, "POST", `/api/combat/${id}`, { action: "release", characterId: "lyra" })).status).toBe(200);
    expect(await monster("Goblin")).toMatchObject({ conditions: ["prone"], effects: ["Bane"] });
    expect(JSON.stringify((await phone(DM, "GET", `/api/combat/${id}/log`)).data)).toContain("Goblin: Web ends with Lyra's concentration.");
    await put([web()], ["restrained"]);
    expect(await act({ do: "release", character: "lyra", keep: "Moonbeam" })).toEqual({ ok: true, value: {} });
    expect((await monster("Goblin")).conditions).toEqual([]);
  });
  it("a condition another effect gives too stays; nobody else may let go for them", async () => {
    const id = await begun();
    await put([web(), web({ id: "named:entangle", name: "Entangle", by: "zoe" })], ["restrained"]);
    await phone(DM, "PUT", "/api/admin/players/other@gmail.com", {});
    expect((await phone("other@gmail.com", "POST", `/api/combat/${id}`, { action: "release", characterId: "lyra" })).status).toBeGreaterThanOrEqual(400);
    expect((await monster("Goblin")).effects).toHaveLength(2);
    await act({ do: "release", character: "lyra" });
    expect(await monster("Goblin")).toMatchObject({ conditions: ["restrained"], effects: ["Entangle"] });
  });
  it("one an area on the map gave is kept with its spell", async () => {
    await begun();
    const key = (await monster("Goblin")).key;
    await act({ do: "many", changes: [{ do: "conditions", key, conditions: ["restrained"], held: { by: "lyra", name: "Web", gives: "restrained" } }] });
    expect(await monster("Goblin")).toMatchObject({ conditions: ["restrained"], effects: ["Web"], held: [{ by: "lyra", name: "Web" }] });
    await act({ do: "release", character: "lyra" });
    expect(await monster("Goblin")).toMatchObject({ conditions: [], effects: [] });
  });
});

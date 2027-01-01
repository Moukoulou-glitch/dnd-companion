import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { ContentRegistry } from "@dnd/engine";
import type { Bridge, CharacterOp } from "@dnd/vtt-contract";
import { tableRegistry } from "../../engine/test/helpers.js";
import { handle as companion, type Env as CompanionEnv } from "../../server/src/index.js";
import { bridge } from "../../server/src/vtt.js";
import { d1 } from "../../server/test/d1.js";
import { mergeCopies, type CloudData } from "../../app/src/cloud.js";
import { Character } from "@dnd/schema";
import { CharacterLog, HybridClock, parseOps, type Undone } from "@dnd/store";
import { Opened } from "../../vtt/src/shared/change.js";
import type { Change, SavedCharacter } from "../../vtt/src/shared/numbers.js";
import { handle, type Env } from "../src/index.js";
import { rooms } from "./fakes.js";

const DM = "dm@example.com";
const ELENI = "eleni@example.com";
const signedAs = (email: string, aud: string) => ({ access: { aud, getIdentity: async () => ({ email }) } });
let content: ContentRegistry;
/** The companion's own way to open one: the whole log, from the start. */
const open = (c: SavedCharacter, reg: ContentRegistry) => ({ log: new CharacterLog(Character.parse(c.data.snapshot), reg, new HybridClock("tabletop"), "dm", parseOps(c.data.ops), c.data.undone as Undone | undefined) });
const work = (c: SavedCharacter, what: Change, reg: ContentRegistry) => new Opened(reg).work(c, what);
let home: CompanionEnv;
let tabletop: Bridge;
let red: string;
const phone = async (as: string, method: string, path: string, body?: unknown) => {
  const res = await companion(new Request(`https://app.example${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }), home, undefined, Date.now(), signedAs(as, "home"));
  return { status: res.status, data: (await res.json()) as any };
};
const sheet = (n: string) => ({ ...JSON.parse(readFileSync(new URL(`../../../content/fixtures/${n}.json`, import.meta.url), "utf8")), id: "beren" });
const now = async (): Promise<SavedCharacter & { data: CloudData }> => { const r = (await phone(DM, "GET", "/api/characters/beren")).data; return { id: r.id, version: r.version, data: r.data }; };
const hp = async () => open(await now(), content).log.character.hp;
/** From the map: worked out on the copy here, then sent. */
const act = async (what: Change, on?: SavedCharacter) => {
  const w = work(on ?? (await now()), what, content);
  return { ...w, sent: await tabletop.append(DM, red, "beren", w.ops) };
};

beforeAll(() => void (content = tableRegistry()));
beforeEach(async () => {
  home = { DB: d1(), ADMIN_EMAIL: DM, TEAM_DOMAIN: "t.example", ACCESS_AUD: "home", DEFAULT_LIMIT: "6" };
  tabletop = bridge(home);
  await phone(DM, "PUT", `/api/admin/players/${ELENI}`, {});
  await phone(ELENI, "PUT", "/api/characters/beren", { data: { id: "beren", snapshot: sheet("beren"), ops: [] }, name: "Beren" });
  await phone(DM, "PUT", "/api/admin/characters/beren/tags", { campaign: "Red" });
  const all = await tabletop.campaigns(DM);
  red = all.ok ? all.value.find((c) => c.name === "Red")!.id : "";
});

describe("5b: what the DM does to a character from the map", () => {
  it("lands in the character's own log, as the DM's; the numbers are the companion's", async () => {
    const was = await hp();
    const r = await act({ do: "damage", amount: 5, type: "fire" });
    expect(r.sent).toEqual({ ok: true, value: { version: 2 } });
    expect(r.before.hp - r.after.hp).toBe(5);
    expect((await hp()).current).toBe(was.current - 5);
    const { ops } = (await now()).data;
    expect(ops).toMatchObject([{ type: "damage", characterId: "beren", author: "dm", payload: { amount: 5, damageType: "fire" } }]);
    await act({ do: "temp", amount: 7 });
    await act({ do: "heal", amount: 2 });
    expect(await hp()).toMatchObject({ current: was.current - 3, temp: 7 });
  });
  it("conditions go on and off", async () => {
    await act({ do: "condition", name: "prone", on: true });
    expect(work(await now(), { do: "heal", amount: 1 }, content).before.conditions).toEqual(["prone"]);
    await act({ do: "condition", name: "prone", on: false });
    expect(work(await now(), { do: "heal", amount: 1 }, content).before.conditions).toEqual([]);
    // Off already: nothing to send.
    expect(work(await now(), { do: "condition", name: "prone", on: false }, content).ops).toEqual([]);
  });
  it("nothing the player did meanwhile is lost, and theirs doesn't lose the DM's", async () => {
    const seen = await now();
    const start = (await hp()).current;
    // The player heals... then the DM's damage comes, worked out on what the map had before that.
    const mine = open(seen, content).log;
    mine.record("setTempHp", { amount: 3 });
    expect((await phone(ELENI, "PUT", "/api/characters/beren", { data: { id: "beren", snapshot: mine.base, ops: mine.operations }, name: "Beren", baseVersion: 1 })).status).toBe(200);
    await act({ do: "damage", amount: 8 }, seen);
    expect(await hp()).toMatchObject({ current: start - 5, temp: 0 });
    // And a phone that saves from an older copy joins the two, as the app does.
    mine.record("heal", { amount: 1 });
    const theirs = { id: "beren", snapshot: mine.base, ops: [...mine.operations] } as unknown as CloudData;
    const refused = await phone(ELENI, "PUT", "/api/characters/beren", { data: theirs, name: "Beren", baseVersion: 2 });
    expect(refused.status).toBe(409);
    expect(mergeCopies(theirs, refused.data.current.data).ops.map((o) => o.type).sort()).toEqual(["damage", "heal", "setTempHp"]);
  });
  it("sent twice, it counts once; taken back, it's gone on every device, and doesn't come again", async () => {
    const start = (await hp()).current;
    const phoneCopy = await (async () => { const { ops } = await act({ do: "damage", amount: 5 }); return { ops, copy: await now() }; })();
    const { ops, copy } = phoneCopy;
    expect(await tabletop.append(DM, red, "beren", ops)).toEqual({ ok: true, value: { version: 2 } });
    expect((await hp()).current).toBe(start - 5);
    expect(await tabletop.takeBack(DM, red, "beren", [ops[0]!.id])).toEqual({ ok: true, value: { version: 3 } });
    expect((await hp()).current).toBe(start);
    expect(mergeCopies(copy.data, (await now()).data).ops).toEqual([]);
    await tabletop.append(DM, red, "beren", ops);
    await tabletop.takeBack(DM, red, "beren", [ops[0]!.id]);
    expect((await hp()).current).toBe(start);
  });
  it("only the DM, only characters of this campaign, only these changes; only the map's own are taken back", async () => {
    const [good] = work(await now(), { do: "damage", amount: 5 }, content).ops as [CharacterOp];
    expect(await tabletop.append(ELENI, red, "beren", [good])).toEqual({ ok: false, error: "denied" });
    expect(await tabletop.append(DM, red, "nobody", [good])).toEqual({ ok: false, error: "not-found" });
    expect(await tabletop.append(DM, "00000000-0000-4000-8000-000000000000", "beren", [good])).toEqual({ ok: false, error: "not-found" });
    for (const bad of [{ ...good, type: "levelUp", payload: {} }, { ...good, payload: { amount: -5 } }, { ...good, payload: { amount: 5, maxHpCut: {} } }, { ...good, at: "9" }, { ...good, author: "eleni" }, { ...good, type: "addEffect", payload: { instanceId: good.id, effect: "custom", from: "x" } }]) expect(await tabletop.append(DM, red, "beren", [bad as never]), JSON.stringify(bad)).toEqual({ ok: false, error: "refused" });
    const l = open(await now(), content).log;
    l.record("heal", { amount: 1 });
    const own = { ...l.operations[0]!, author: "player", at: l.operations[0]!.at.replace("tabletop", "phone") };
    await phone(ELENI, "PUT", "/api/characters/beren", { data: { id: "beren", snapshot: l.base, ops: [own] }, name: "Beren", baseVersion: 1 });
    await tabletop.takeBack(DM, red, "beren", [own.id]);
    expect((await now()).data.ops).toHaveLength(1);
  });
  it("over the tabletop's address: a player can't, another site can't", async () => {
    const env = { COMPANION: tabletop, ROOMS: rooms(), TEAM_DOMAIN: "t.example", ACCESS_AUD: "vtt", COMPANION_URL: "https://app.example/" } as Env;
    const { ops } = work(await now(), { do: "damage", amount: 5 }, content);
    const send = async (as: string, method: string, body: unknown, origin = "https://vtt.example") => (await handle(new Request(`https://vtt.example/api/campaigns/${red}/characters/beren/changes`, { method, headers: { origin }, body: JSON.stringify(body) }), env, signedAs(as, "vtt"))).status;
    expect(await send(ELENI, "POST", { ops })).toBe(404);
    expect(await send(DM, "POST", { ops }, "https://evil.example")).toBe(403);
    expect(await send(DM, "POST", { ops: [] })).toBe(400);
    expect((await now()).version).toBe(1);
    expect(await send(DM, "POST", { ops })).toBe(200);
    expect(await send(DM, "DELETE", [ops[0]!.id])).toBe(200);
    expect((await now()).data.ops).toEqual([]);
  });
  it("S1: to one beside them: on their sheet, by the companion's own rules, and taken back like the rest", async () => {
    const l = open(await now(), content).log;
    l.record("summon", { spell: "spell:conjure-animals", group: "g", creatures: [{ creature: "creature:wolf", count: 2 }] });
    l.record("setCustomCompanion", { companion: { id: "w1", name: "Grey", kind: "Pet", size: "Medium", type: "beast", ac: 13, hpMax: 11, speed: "40 ft.", abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 }, traits: [], attacks: [], notes: "" } });
    await phone(ELENI, "PUT", "/api/characters/beren", { data: { id: "beren", snapshot: l.base, ops: l.operations }, name: "Beren", baseVersion: 1 });
    const wolf = l.character.summons[0]!.id;
    const does = async (ref: string, what: Change) => {
      const w = new Opened(content).work(await now(), what, ref);
      return { ...w, sent: await tabletop.append(DM, red, "beren", w.ops) };
    };
    const sheet = async () => open(await now(), content).log.character;
    const own = (await hp()).current;
    const r = await does(`s.${wolf}`, { do: "damage", amount: 5, type: "fire" });
    expect(r).toMatchObject({ before: { hp: 11 }, after: { hp: 6 }, sent: { ok: true } });
    expect((await sheet()).summons.map((m) => m.hp)).toEqual([6, 11]);
    await does(`s.${wolf}`, { do: "heal", amount: 50 });
    await does(`s.${wolf}`, { do: "temp", amount: 4 });
    expect((await sheet()).summons[0]).toMatchObject({ hp: 11, temp: 4 });
    await does(`s.${wolf}`, { do: "condition", name: "prone", on: true });
    expect((await sheet()).summons[0]!.effects).toMatchObject([{ effect: "condition:prone" }]);
    await does(`s.${wolf}`, { do: "condition", name: "prone", on: false });
    expect((await sheet()).summons[0]!.effects ?? []).toEqual([]);
    const grey = await does("c.custom-w1", { do: "damage", amount: 3 });
    expect(grey).toMatchObject({ before: { hp: 11 }, after: { hp: 8 }, sent: { ok: true } });
    expect((await does("c.custom-w1", { do: "condition", name: "prone", on: true })).sent.ok).toBe(true);
    await tabletop.takeBack(DM, red, "beren", grey.ops.map((o) => o.id));
    expect(new Opened(content).work(await now(), { do: "heal", amount: 1 }, "c.custom-w1").before.hp).toBe(11);
    // Never on the character itself; one that's gone: nothing to send.
    expect((await hp()).current).toBe(own);
    expect(new Opened(content).work(await now(), { do: "damage", amount: 5 }, "s.gone").ops).toEqual([]);
  });
  it("one kept open comes to what the companion's log does, whatever is added, undone or slipped in between; and quickly", () => {
    const l = open({ id: "beren", version: 1, data: { snapshot: sheet("beren"), ops: [] } }, content).log;
    for (let i = 0; i < 450; i++) l.record(i % 3 ? "damage" : "heal", { amount: 1 + (i % 4) });
    let ops = [...l.operations];
    const undone: Record<string, number> = {};
    const c = (): SavedCharacter => ({ id: "beren", version: 1, data: { snapshot: sheet("beren"), ops: JSON.parse(JSON.stringify(ops)), undone: { ...undone } } });
    const kept = new Opened(content);
    const same = () => expect(kept.open(c()).character).toEqual(open(c(), content).log.character);
    same();
    const t = performance.now();
    for (let i = 0; i < 5; i++) {
      const w = kept.work(c(), { do: "damage", amount: 2 });
      ops = [...ops, { ...w.ops[0]!, characterId: "beren", author: "dm" } as (typeof ops)[number]];
      kept.open(c());
    }
    expect(performance.now() - t).toBeLessThan(400);
    same();
    // The last one undone; then one in the middle; then the first back.
    undone[ops.at(-1)!.id] = 1;
    same();
    undone[ops[230]!.id] = 1;
    same();
    undone[ops.at(-1)!.id] = 2;
    same();
    // A phone that was offline: its change belongs earlier.
    ops = [...ops, { ...ops[100]!, id: "late", at: `${ops[100]!.at}x` }];
    same();
  }, 30_000);
});

describe("E7: an area on the map asks a player for a save", () => {
  const area = "11111111-1111-4111-8111-111111111111";
  const cloud = { do: "ask" as const, area, name: "Stinking Cloud", character: "beren", ability: "con" as const, dc: 15, damage: { amount: 9, type: "poison" }, half: true, magical: true, condition: "poisoned" };
  const on = () => phone(DM, "PUT", "/api/admin/campaigns/Red/active", { active: true });
  const ask = async (more: object = {}, as = DM) => tabletop.hazard!(as, red, { ...cloud, ...more } as never);
  const answered = async (id: string, success: boolean) => phone(ELENI, "POST", `/api/asks/${id}/move`, { side: "target", seq: 0, move: { kind: "save" }, next: "done", answer: { used: [], success } });
  it("their phone gets it as a save to make, and the map hears how it went", async () => {
    await on();
    const r = await ask();
    if (!r.ok) throw new Error(r.error);
    expect(r.value.asks).toMatchObject([{ over: false }]);
    const id = r.value.asks[0]!.id;
    const theirs = (await phone(ELENI, "GET", "/api/asks")).data.asks;
    expect(theirs).toMatchObject([{ id, fromId: `m:hz-${area}`, fromName: "Stinking Cloud", targetId: "beren", kind: "save", body: { what: "Stinking Cloud", ability: "con", dc: 15, damage: [{ amount: 9, type: "poison" }], onSuccess: "half", magical: true, effect: { effect: "condition:poisoned", name: "Poisoned" } } }]);
    expect((await answered(id, false)).data.accepted).toBe(true);
    expect(await tabletop.hazard!(DM, red, { do: "look", ids: [id] })).toMatchObject({ ok: true, value: { asks: [{ id, over: true, success: false }] } });
    // Their answer stands, though the DM would have closed it.
    expect(await tabletop.hazard!(DM, red, { do: "stop", id })).toMatchObject({ value: { asks: [{ over: true, success: false }] } });
  });
  it("closed by the DM, it isn't theirs to answer any more", async () => {
    await on();
    const r = await ask();
    const id = r.ok ? r.value.asks[0]!.id : "";
    const shut = await tabletop.hazard!(DM, red, { do: "stop", id });
    expect(shut).toMatchObject({ value: { asks: [{ id, over: true }] } });
    expect(shut.ok && shut.value.asks[0]).not.toHaveProperty("success");
    expect((await answered(id, false)).data.accepted).toBe(false);
    expect((await phone(ELENI, "GET", "/api/asks")).data.asks).toEqual([]);
  });
  it("only the DM's, only in session, only of this campaign's; no other ask is touched", async () => {
    expect(await ask()).toMatchObject({ ok: true, value: { asks: [], why: expect.stringMatching(/session/i) } });
    await on();
    expect(await ask({}, ELENI)).toEqual({ ok: false, error: "denied" });
    expect(await ask({ character: "nobody" })).toMatchObject({ ok: true, value: { asks: [] } });
    for (const bad of [{ dc: 99 }, { damage: { amount: -1 } }, { ability: "luck" }, { condition: "effect:x" }]) expect(await ask(bad)).toEqual({ ok: false, error: "refused" });
    const direct = (as: string, body: object) => phone(as, "POST", "/api/asks", { from: `m:hz-${area}`, target: "beren", campaign: "Red", name: "x", kind: "save", body: { kind: "save" }, ...body });
    expect((await direct(ELENI, {})).status).toBe(403);
    expect((await direct(DM, { campaign: "Blue" })).status).toBe(403);
    expect((await direct(DM, { kind: "attack" })).status).toBe(400);
  });
});

describe("Twilight Sanctuary: whose sphere it is picks", () => {
  const grant = { do: "grant" as const, area: "22222222-2222-4222-8222-222222222222", name: "Twilight Sanctuary", character: "beren", who: "Goblin friend", dice: "1d6 + 7", ends: ["Frightened"] };
  it("on their phone, and the map hears what", async () => {
    await phone(DM, "PUT", "/api/admin/campaigns/Red/active", { active: true });
    const r = await tabletop.hazard!(DM, red, grant);
    const id = r.ok ? r.value.asks[0]!.id : "";
    expect((await phone(ELENI, "GET", "/api/asks")).data.asks).toMatchObject([{ id, kind: "boon", body: { forName: "Goblin friend", dice: "1d6 + 7", ends: ["Frightened"] } }]);
    expect((await phone(ELENI, "POST", `/api/asks/${id}/answer`, { side: "target", answer: { used: [], boon: { end: "Frightened" } } })).data.accepted).toBe(true);
    expect(await tabletop.hazard!(DM, red, { do: "look", ids: [id] })).toMatchObject({ value: { asks: [{ over: true, boon: { end: "Frightened" } }] } });
  });
  it("settled by the DM first, nothing more is taken; nobody else may ask for it", async () => {
    await phone(DM, "PUT", "/api/admin/campaigns/Red/active", { active: true });
    const r = await tabletop.hazard!(DM, red, grant);
    const id = r.ok ? r.value.asks[0]!.id : "";
    const shut = await tabletop.hazard!(DM, red, { do: "stop", id });
    expect(shut.ok && shut.value.asks[0]).not.toHaveProperty("boon");
    expect((await phone(ELENI, "POST", `/api/asks/${id}/answer`, { side: "target", answer: { used: [], boon: { temp: 9 } } })).data.accepted).toBe(false);
    expect((await tabletop.hazard!(ELENI, red, grant)).ok).toBe(false);
  });
  it("the one who stood in it may roll too: not twice to one person, and not the DM's", async () => {
    await phone(DM, "PUT", "/api/admin/campaigns/Red/active", { active: true });
    const asks = async (bearer: string) => ((r) => (r.ok ? r.value.asks.length : -1))(await tabletop.hazard!(DM, red, { ...grant, by: "Reborn", bearer }));
    expect(await asks("beren")).toBe(0);
    expect(await asks("nobody")).toBe(1);
    expect((await phone(ELENI, "GET", "/api/asks")).data.asks).toMatchObject([{ kind: "boon", body: { by: "Reborn" } }]);
  });
  it("a save for a creature of theirs is theirs to roll", async () => {
    await phone(DM, "PUT", "/api/admin/campaigns/Red/active", { active: true });
    const r = await tabletop.hazard!(DM, red, { do: "roll", area: grant.area, name: "Web", character: "beren", who: "Wolf", ability: "dex", dc: 13, bonus: 2, mode: "disadvantage", why: "restrained" });
    const id = r.ok ? r.value.asks[0]!.id : "";
    expect((await phone(ELENI, "GET", "/api/asks")).data.asks).toMatchObject([{ id, kind: "boon", body: { forName: "Wolf", save: { ability: "dex", dc: 13, bonus: 2, mode: "disadvantage" } } }]);
    await phone(ELENI, "POST", `/api/asks/${id}/answer`, { side: "target", answer: { used: [], boon: { saved: true, text: "12 + 2 = 14" } } });
    expect(await tabletop.hazard!(DM, red, { do: "look", ids: [id] })).toMatchObject({ value: { asks: [{ over: true, boon: { saved: true, text: "12 + 2 = 14" } }] } });
  });
});

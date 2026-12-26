import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { ContentRegistry } from "@dnd/engine";
import type { Bridge, CharacterOp } from "@dnd/vtt-contract";
import { tableRegistry } from "../../engine/test/helpers.js";
import { handle as companion, type Env as CompanionEnv } from "../../server/src/index.js";
import { bridge } from "../../server/src/vtt.js";
import { d1 } from "../../server/test/d1.js";
import { mergeCopies, type CloudData } from "../../app/src/cloud.js";
import { open, work } from "../../vtt/src/shared/change.js";
import type { Change, SavedCharacter } from "../../vtt/src/shared/numbers.js";
import { handle, type Env } from "../src/index.js";
import { rooms } from "./fakes.js";

const DM = "dm@example.com";
const ELENI = "eleni@example.com";
const signedAs = (email: string, aud: string) => ({ access: { aud, getIdentity: async () => ({ email }) } });
let content: ContentRegistry;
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
});

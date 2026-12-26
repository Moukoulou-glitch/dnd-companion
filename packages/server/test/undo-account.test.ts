import { describe, expect, it } from "vitest";
import { CharacterLog, HybridClock } from "@dnd/store";
import type { Character } from "@dnd/schema";
import { Cloud, toCloud, type CloudData } from "../../app/src/cloud.js";
import { handle, type Env } from "../src/index.js";
import { d1 } from "./d1.js";
import { loadCharacter, tableRegistry } from "../../engine/test/helpers.js";

const reg = tableRegistry();
const base = loadCharacter("beren");
let t = 1_700_000_000_000;
const logOf = (d: string, data?: CloudData) => new CharacterLog(data?.snapshot ?? base, reg, new HybridClock(d, () => (t += 1000)), d, data?.ops ?? [], data?.undone);
const dataOf = (l: CharacterLog): CloudData => toCloud({ id: base.id, snapshot: l.base, ops: [...l.operations], undone: l.undone });
const hurt = (l: CharacterLog, amount: number) => l.record("damage", { amount });
const hp = (l: CharacterLog) => l.character.hp.current;
const full = hp(logOf("x"));

describe("0.5b: through the real server", () => {
  const ADMIN = "dm@example.com";
  const cloudOf = (env: Env, email: string) =>
    new Cloud((path, init) => handle(new Request(`https://app.example${path}`, { method: init?.method ?? "GET", ...(init?.body ? { body: init.body as string } : {}) }), env, async () => new Response("", { status: 404 }), Date.now(), { access: { aud: "aud", getIdentity: async () => ({ email }) } }));
  it("the player undoes while a party member's damage lands: only the damage stays, on the account and after reopening", async () => {
    const env: Env = { DB: d1({ ms: 0 }), ADMIN_EMAIL: ADMIN, TEAM_DOMAIN: "t.example", ACCESS_AUD: "aud", DEFAULT_LIMIT: "6" };
    await env.DB.prepare("INSERT INTO players (email, char_limit, added_at) VALUES ('p@example.com', 6, 0), ('q@example.com', 6, 0)").run();
    const [player, mate, dm] = [cloudOf(env, "p@example.com"), cloudOf(env, "q@example.com"), cloudOf(env, ADMIN)];
    const phone = logOf("phone");
    hurt(phone, 5);
    expect(await player.save(dataOf(phone), "Beren")).toMatchObject({ kind: "saved", version: 1 });
    const other = { ...base, id: "mate" } as Character;
    await mate.save({ id: "mate", snapshot: other, ops: [] }, "Mate");
    const admin = (path: string, body: unknown) => handle(new Request(`https://app.example${path}`, { method: "PUT", body: JSON.stringify(body) }), env, undefined, Date.now(), { access: { aud: "aud", getIdentity: async () => ({ email: ADMIN }) } });
    for (const id of [base.id, "mate"]) await admin(`/api/admin/characters/${id}/tags`, { campaign: "K" });
    await admin("/api/admin/campaigns/K/active", { active: true });
    const theirs = logOf("mate");
    hurt(theirs, 2);
    expect(await mate.partySend(base.id, "mate", [...theirs.operations])).toEqual({ version: 2 });
    phone.undo();
    const saved = await player.save(dataOf(phone), "Beren", 1);
    expect(saved).toMatchObject({ kind: "saved", version: 3 });
    const now = await dm.get(base.id);
    if (typeof now !== "object" || "error" in now) throw new Error("not read");
    expect(hp(logOf("again", now.data))).toBe(full - 2);
    // Later damage appended by the server keeps what was undone.
    hurt(theirs, 1);
    await mate.partySend(base.id, "mate", [theirs.operations[1]!]);
    const later = await dm.get(base.id);
    if (typeof later !== "object" || "error" in later) throw new Error("not read");
    expect(later.data.undone).toEqual(phone.undone);
    expect(hp(logOf("again", later.data))).toBe(full - 3);
  });
});

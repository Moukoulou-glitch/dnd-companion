import { describe, expect, it } from "vitest";
import type { Env } from "../src/index.js";
import { landedBy, ring, rung as rings, savedBy } from "../src/vtt.js";

const db = (rows: Record<string, unknown>) => ({ prepare: (q: string) => ({ bind: () => ({ first: async () => rows[q.includes("character_tags") ? "tags" : "campaign"] ?? null }) }) }) as unknown as D1Database;
const env = (rows: Record<string, unknown>, VTT?: Env["VTT"]) => ({ DB: db(rows), ...(VTT ? { VTT } : {}) }) as unknown as Env;

describe("the tabletop's bell", () => {
  it("only a character that was saved rings it", () => {
    const by = (method: string, path: string, status = 200) => savedBy(new Request(`https://c.example${path}`, { method }), new Response(null, { status }));
    expect(by("PUT", "/api/characters/lyra")).toBe("lyra");
    expect(by("POST", "/api/party/borin")).toBe("borin");
    for (const [m, p, s] of [["GET", "/api/characters/lyra", 200], ["PUT", "/api/characters/lyra", 409], ["PUT", "/api/characters", 200], ["POST", "/api/asks", 200]] as const) expect(by(m, p, s), `${m} ${p}`).toBeUndefined();
  });
  it("tells which campaign and nothing more; a tabletop that's down, missing or unopened is no trouble", async () => {
    const rung: unknown[][] = [];
    const VTT = { saved: async (...a: unknown[]) => void rung.push(a) };
    const rows = { tags: { tags: JSON.stringify({ campaign: "Red" }) }, campaign: { id: "c1" } };
    await ring(env(rows, VTT), "lyra");
    await ring(env({ tags: rows.tags }, VTT), "lyra");
    await ring(env({}, VTT), "lyra");
    await ring(env(rows), "lyra");
    await ring(env(rows, { saved: async () => { throw new Error("down"); } }), "lyra");
    expect(rung).toEqual([["c1"]]);
  });
  it("an ask made, answered or moved on is told too, by the campaign of the character in it; one only seen isn't", async () => {
    const heard: unknown[][] = [];
    const rows = { tags: { tags: JSON.stringify({ campaign: "Red" }) }, campaign: { id: "c1" } };
    const VTT = { saved: async () => void heard.push(["saved"]), asked: async (...a: unknown[]) => void heard.push(a) };
    const go = (path: string, ask: object | undefined, status = 200, bells: object = VTT) => rings(env(rows, bells as Env["VTT"]), new Request(`https://c.example${path}`, { method: "POST" }), new Response(JSON.stringify({ ask }), { status }));
    for (const p of ["/api/asks", "/api/asks/a1/answer", "/api/asks/a1/move", "/api/asks/a1/start"]) await go(p, { fromId: "m:1", targetId: "lyra" });
    expect(heard).toEqual(Array(4).fill(["c1"]));
    await go("/api/asks/a1/seen", undefined);
    await go("/api/asks", { fromId: "lyra", targetId: "m:1" }, 403);
    await go("/api/asks", { fromId: "m:1", targetId: "m:2" });
    // A tabletop from before this.
    await go("/api/asks", { fromId: "m:1", targetId: "lyra" }, 200, { saved: VTT.saved });
    expect(heard).toHaveLength(4);
  });
  it("E6b: with an answer that lands (a failed save, a hit), what it was; once, and nothing of its numbers", async () => {
    const heard: unknown[][] = [];
    const rows = { tags: { tags: JSON.stringify({ campaign: "Red" }) }, campaign: { id: "c1" } };
    const VTT = { saved: async () => undefined, asked: async (...a: unknown[]) => void heard.push(a) };
    const ask = { id: "a1", kind: "save", fromId: "lyra", targetId: "m:1", body: { kind: "save", what: "Thunderwave", ability: "con", dc: 15, spell: { id: "spell:thunderwave", name: "Thunderwave", level: 1 }, damage: [{ amount: 9 }] }, answer: { success: false } };
    await rings(env(rows, VTT as unknown as Env["VTT"]), new Request("https://c.example/api/asks/a1/move", { method: "POST" }), new Response(JSON.stringify({ ask, accepted: true })));
    expect(heard).toEqual([["c1", { id: "a1", from: "lyra", to: "m:1", kind: "save", what: "Thunderwave", spell: "spell:thunderwave", ability: "con" }]]);
    const by = (over: object, accepted = true) => landedBy({ ask: { ...ask, ...over }, accepted });
    expect(by({ kind: "attack", body: { what: "Thorn Whip" }, answer: { hit: true } })).toEqual({ id: "a1", from: "lyra", to: "m:1", kind: "attack", what: "Thorn Whip" });
    for (const no of [by({}, false), by({ answer: undefined }), by({ answer: { success: true } }), by({ answer: {} }), by({ answer: { success: false, countered: true } }), by({ answer: { success: false, skipped: true } }), by({ kind: "attack", answer: { hit: false } }), by({ kind: "damage", answer: { hit: true } }), by({ body: {} }), landedBy({})]) expect(no).toBeUndefined();
  });
});

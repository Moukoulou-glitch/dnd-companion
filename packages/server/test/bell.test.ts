import { describe, expect, it } from "vitest";
import type { Env } from "../src/index.js";
import { ring, savedBy } from "../src/vtt.js";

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
});

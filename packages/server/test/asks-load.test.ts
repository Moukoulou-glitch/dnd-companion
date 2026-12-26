import { describe, expect, it } from "vitest";
import { handle, type Env } from "../src/index.js";
import { d1 } from "./d1.js";

const ADMIN = "dm@example.com";
const DAY = 86400_000;
const NOW = Date.UTC(2026, 11, 25);
const envOf = (DB: Env["DB"]): Env => ({ DB, ADMIN_EMAIL: ADMIN, TEAM_DOMAIN: "t.example", ACCESS_AUD: "aud", DEFAULT_LIMIT: "6" });
/** A new Worker on the same database: its "table is ready" memory is empty. */
const restarted = (db: Env["DB"]) => new Proxy(db, { get: (t, k) => { const v = Reflect.get(t, k); return typeof v === "function" ? v.bind(t) : v; } });
const asks = async (env: Env) => {
  const ctx = { access: { aud: "aud", getIdentity: async () => ({ email: ADMIN }) } };
  const res = await handle(new Request("https://app.example/api/asks"), env, async () => new Response("", { status: 404 }), NOW, ctx);
  expect(res.status).toBe(200);
  return ((await res.json()) as { asks: { id: string }[] }).asks.map((a) => a.id);
};
const add = (db: Env["DB"], id: string, at: number) =>
  db.prepare("INSERT INTO party_asks (id, from_id, from_name, from_owner, target_id, target_name, target_owner, kind, body, created_at, deadline, target_seen, from_seen) VALUES (?, 'a', 'A', 'x', 'b', 'B', 'y', 'save', '{}', ?, ?, 0, 0)").bind(id, at, at).run();

describe("0.5a: asks don't pile up", () => {
  it("a database from before gets the index; old asks go, recent ones stay", async () => {
    const db = d1({ ms: 0 });
    // The table as an earlier version left it: no index, asks from weeks ago.
    await db.prepare("CREATE TABLE party_asks (id TEXT PRIMARY KEY, from_id TEXT NOT NULL, from_name TEXT NOT NULL, from_owner TEXT NOT NULL, target_id TEXT NOT NULL, target_name TEXT NOT NULL, target_owner TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL, deadline INTEGER NOT NULL, answer TEXT, answered_at INTEGER, answered_by TEXT, target_seen INTEGER NOT NULL, from_seen INTEGER NOT NULL)").run();
    await add(db, "weeks", NOW - 21 * DAY);
    await add(db, "days", NOW - 5 * DAY);
    await add(db, "today", NOW - 1000);
    // What the apps are given is what they were given before.
    expect(await asks(envOf(db))).toEqual(["today"]);
    const left = (await db.prepare("SELECT id FROM party_asks ORDER BY created_at").all<{ id: string }>()).results.map((r) => r.id);
    expect(left).toEqual(["days", "today"]);
    // A restart on a database that has it all already.
    expect(await asks(envOf(restarted(db)))).toEqual(["today"]);
  });
  it("the question every app asks every 3 seconds is answered by the index, not a full read", async () => {
    const db = d1({ ms: 0 });
    await asks(envOf(db));
    for (const who of ["(target_seen = 0 OR from_seen = 0)", "(target_seen = 0 OR from_seen = 0) AND ((target_owner = 'x' AND target_seen = 0) OR (from_owner = 'x' AND from_seen = 0))"]) {
      const plan = (await db.prepare(`EXPLAIN QUERY PLAN SELECT * FROM party_asks WHERE created_at > 1 AND ${who} ORDER BY created_at`).all<{ detail: string }>()).results.map((r) => r.detail).join(" ");
      expect(plan).toContain("party_asks_open");
      expect(plan).not.toContain("SCAN");
    }
  });
});

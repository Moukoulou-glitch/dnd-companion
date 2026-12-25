import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

// node:sqlite is loaded at run time (the bundler doesn't know it yet).
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

/** A small stand-in for Cloudflare D1 over an in-memory SQLite. */
export function d1(lag?: { ms: number }): D1Database {
  // As the real one is: each query takes a moment, and others' run in between.
  const wait = () => (lag?.ms ? new Promise((r) => setTimeout(r, Math.random() * lag.ms)) : undefined);
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => (await wait(), db.prepare(sql).get(...(args as never[])) as unknown) ?? null,
    all: async () => (await wait(), { results: db.prepare(sql).all(...(args as never[])) }),
    run: async () => {
      await wait();
      const r = db.prepare(sql).run(...(args as never[]));
      return { meta: { changes: Number(r.changes) } };
    },
  });
  return { prepare: (sql: string) => stmt(sql) } as unknown as D1Database;
}


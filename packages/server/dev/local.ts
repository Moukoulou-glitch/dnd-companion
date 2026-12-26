/**
 * The local table's Worker: the real one (src/index.ts) with sign-in replaced by a pick from a list of made-up
 * people. Only for `wrangler dev` with wrangler.local.toml: it answers on localhost alone.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { handle, type Env } from "../src/index";
import { ring, savedBy } from "../src/vtt";
import { VttBridge as RealBridge } from "../src/worker";

// For the local tabletop (packages/vtt-server), as on Cloudflare.
const bridgeCost = { read: 0, written: 0 };
export class VttBridge extends RealBridge {
  constructor(ctx: ExecutionContext, env: Env) {
    super(ctx, { ...env, DB: counted(env.DB, bridgeCost) });
  }
}

const PEOPLE = ["dm", "p1", "p2", "p3", "p4", "p5", "p6", "stranger"];
const LOCAL = new Set(["localhost", "127.0.0.1"]);

/** What the request being answered has cost the database so far. */
const costs = new AsyncLocalStorage<{ read: number; written: number }>();
/** One wrapper for the Worker's life: the server remembers by it which tables it has made ready. */
let counting: D1Database | undefined;
/** Counts what each request costs the database, as Cloudflare would (rows read and written). */
function counted(db: D1Database, into?: { read: number; written: number }): D1Database {
  const add = (m: unknown) => {
    const x = (m ?? {}) as { rows_read?: number; rows_written?: number };
    const cost = into ?? costs.getStore();
    if (!cost) return;
    cost.read += x.rows_read ?? 0;
    cost.written += x.rows_written ?? 0;
  };
  const wrap = (s: D1PreparedStatement): D1PreparedStatement =>
    ({
      bind: (...v: unknown[]) => wrap(s.bind(...v)),
      all: async () => {
        const r = await s.all();
        add(r.meta);
        return r;
      },
      run: async () => {
        const r = await s.run();
        add(r.meta);
        return r;
      },
      // first() doesn't say what it cost: asked as all().
      first: async () => {
        const r = await s.all();
        add(r.meta);
        return r.results[0] ?? null;
      },
    }) as unknown as D1PreparedStatement;
  return { prepare: (q: string) => wrap(db.prepare(q)) } as unknown as D1Database;
}

export default {
  async fetch(req: Request, env: Env, run: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (!LOCAL.has(url.hostname)) return new Response("The local table answers on localhost only.", { status: 403 });
    if (url.pathname === "/bridge-cost") return Response.json(bridgeCost);
    const as = /^\/as\/([a-z0-9]+)$/.exec(url.pathname);
    if (as && PEOPLE.includes(as[1]!)) return new Response(null, { status: 302, headers: { location: "/", "set-cookie": `who=${as[1]}; Path=/; SameSite=Lax` } });
    const who = req.headers.get("x-table-who") ?? /(?:^|;\s*)who=([a-z0-9]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
    if (!who || !PEOPLE.includes(who))
      return new Response(`<!doctype html><meta charset="utf-8"><title>Local table</title><body style="font-family:system-ui;padding:24px"><h1>Local table</h1><p>Made-up players, on this computer only. Who are you?</p>${PEOPLE.map((p) => `<p><a href="/as/${p}">${p}</a></p>`).join("")}`, { headers: { "content-type": "text/html; charset=utf-8" } });
    const cost = { read: 0, written: 0 };
    counting ??= counted(env.DB);
    const DB = counting;
    const ctx = { access: { aud: env.ACCESS_AUD, getIdentity: async () => ({ email: `${who}@table.test` }) } };
    const res = await costs.run(cost, () => handle(req, { ...env, DB }, undefined, Date.now(), ctx));
    const id = savedBy(req, res);
    if (id) run.waitUntil(ring(env, id));
    const out = new Response(res.body, res);
    out.headers.set("x-rows-read", String(cost.read));
    out.headers.set("x-rows-written", String(cost.written));
    return out;
  },
};

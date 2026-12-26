/** The local tabletop: the real Worker, signed in as whoever was picked at the local table (the same cookie). */
import { handle, type Env } from "../src/index";
import type { Sql } from "../src/room";
import { Room as RealRoom } from "../src/worker";

export { Bell } from "../src/worker";

/** What the rooms have cost their databases since it started, as Cloudflare would count it (npm run table:load). */
const cost = { read: 0, written: 0 };
export class Room extends RealRoom {
  protected override sqlOf(ctx: DurableObjectState): Sql {
    return {
      exec(query, ...values) {
        const c = ctx.storage.sql.exec(query, ...values);
        const rows = c.toArray();
        cost.read += c.rowsRead;
        cost.written += c.rowsWritten;
        return { toArray: () => rows };
      },
    };
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return new Response("The local tabletop answers on localhost only.", { status: 403 });
    if (url.pathname === "/cost") return Response.json(cost);
    const who = req.headers.get("x-table-who") ?? /(?:^|;\s*)who=([a-z0-9]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
    if (!who) return Response.redirect(env.COMPANION_URL, 302);
    return handle(req, env, { access: { aud: env.ACCESS_AUD, getIdentity: async () => ({ email: `${who}@table.test` }) } });
  },
};

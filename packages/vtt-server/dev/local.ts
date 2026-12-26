/** The local tabletop: the real Worker, signed in as whoever was picked at the local table (the same cookie). */
import { handle, type Env } from "../src/index";

export { Bell, Room } from "../src/worker";

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return new Response("The local tabletop answers on localhost only.", { status: 403 });
    const who = req.headers.get("x-table-who") ?? /(?:^|;\s*)who=([a-z0-9]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
    if (!who) return Response.redirect(env.COMPANION_URL, 302);
    return handle(req, env, { access: { aud: env.ACCESS_AUD, getIdentity: async () => ({ email: `${who}@table.test` }) } });
  },
};

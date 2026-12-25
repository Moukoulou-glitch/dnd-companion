/**
 * The tabletop's Worker. Who's signed in comes from Cloudflare Access, as in the companion; whether they may come
 * in, and what they see, the companion says (its private entry point, env.COMPANION). It has no way to the
 * companion's database.
 */
import { CONTRACT_VERSION, type Bridge } from "@dnd/vtt-contract";
import { signedIn, type AccessContext, type AuthEnv } from "../../server/src/auth";

export interface Env extends AuthEnv {
  COMPANION: Bridge;
  ASSETS?: Fetcher;
  /** The companion's address, for the page's link to it. */
  COMPANION_URL: string;
}

const GUARD = { "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "same-origin" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...GUARD, "content-type": "application/json", "cache-control": "no-store" } });
const fail = (status: number, error: string, code: string) => json({ error, code }, status);
const page = (status: number, title: string, text: string) =>
  new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font-family:system-ui;padding:24px;max-width:520px;margin:auto;background:#141a26;color:#e8e1cf"><h1>${title}</h1><p>${text}</p>`, {
    status,
    headers: { ...GUARD, "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });

export async function handle(req: Request, env: Env, ctx?: AccessContext, fetcher?: (u: string) => Promise<Response>): Promise<Response> {
  const path = new URL(req.url).pathname.replace(/\/+$/, "") || "/";
  const api = path.startsWith("/api/");
  const email = await signedIn(req, env, ctx, fetcher);
  if (!email) return api ? fail(401, "Not signed in.", "signed-out") : page(401, "Not signed in", "Reload this page to sign in.");
  try {
    const me = await env.COMPANION.me(email);
    if (!me.allowed) return api ? fail(403, "This account isn't on the list.", "no-access") : page(403, "No access yet", "You're signed in, but this account isn't on the list. Ask your DM to add it, then reload this page.");
    if (!api) {
      if (!env.ASSETS) return new Response("Not found", { status: 404 });
      const res = await env.ASSETS.fetch(req);
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(GUARD)) out.headers.set(k, v);
      return out;
    }
    if (req.method !== "GET") return fail(405, "Not allowed.", "bad-request");
    // An older companion than this tabletop needs: said, never guessed around.
    if ((await env.COMPANION.contract()) < CONTRACT_VERSION) return fail(503, "The companion is being updated. Try again in a few minutes.", "version-mismatch");
    if (path === "/api/me") return json({ email, dm: me.admin, companion: env.COMPANION_URL });
    if (path === "/api/campaigns") {
      const r = await env.COMPANION.campaigns(email);
      return r.ok ? json({ campaigns: r.value }) : fail(403, "This account isn't on the list.", "no-access");
    }
    const one = /^\/api\/campaigns\/([0-9a-f-]{36})$/.exec(path);
    if (one) {
      const r = await env.COMPANION.characters(email, one[1]!);
      return r.ok ? json(r.value) : r.error === "denied" ? fail(403, "This account isn't on the list.", "no-access") : fail(404, "That campaign isn't one of yours.", "not-found");
    }
    return fail(404, "Unknown address.", "not-found");
  } catch (e) {
    console.error("companion", e);
    return api ? fail(503, "The companion can't be reached right now.", "companion-down") : page(503, "One moment", "The companion can't be reached right now. Reload this page in a minute.");
  }
}

export default {
  fetch: (req: Request, env: Env, ctx: ExecutionContext) => handle(req, env, ctx as unknown as AccessContext),
} satisfies ExportedHandler<Env>;

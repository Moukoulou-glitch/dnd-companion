/** What Cloudflare runs: the companion itself, and the tabletop's private way in. */
import { WorkerEntrypoint } from "cloudflare:workers";
import type { Bridge } from "@dnd/vtt-contract";
import app, { type Env } from "./index";
import { bridge, ring, savedBy } from "./vtt";

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const res = await app.fetch(req, env, ctx);
    const id = savedBy(req, res);
    if (id) ctx.waitUntil(ring(env, id));
    return res;
  },
} satisfies ExportedHandler<Env>;

/** Reached only through another Worker's service binding on this account: it has no address on the internet. */
export class VttBridge extends WorkerEntrypoint<Env> implements Bridge {
  contract() {
    return bridge(this.env).contract();
  }
  me(email: string) {
    return bridge(this.env).me(email);
  }
  campaigns(email: string) {
    return bridge(this.env).campaigns(email);
  }
  characters(email: string, campaignId: string) {
    return bridge(this.env).characters(email, campaignId);
  }
  saved(email: string, campaignId: string, known: Record<string, number>) {
    return bridge(this.env).saved(email, campaignId, known);
  }
}

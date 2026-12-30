/** What Cloudflare runs: the companion itself, and the tabletop's private way in. */
import { WorkerEntrypoint } from "cloudflare:workers";
import type { Bridge, CharacterOp, FightDo, HazardAsk } from "@dnd/vtt-contract";
import app, { type Env } from "./index";
import { bridge, rung } from "./vtt";

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const res = await app.fetch(req, env, ctx);
    const bell = rung(env, req, res);
    if (bell) ctx.waitUntil(bell);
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
  hazard(email: string, campaignId: string, what: HazardAsk) {
    return bridge(this.env).hazard!(email, campaignId, what);
  }
  looks(email: string) {
    return bridge(this.env).looks(email);
  }
  fight(campaignId: string) {
    return bridge(this.env).fight(campaignId);
  }
  fightDo(email: string, campaignId: string, fight: string, what: FightDo) {
    return bridge(this.env).fightDo(email, campaignId, fight, what);
  }
  append(email: string, campaignId: string, character: string, ops: CharacterOp[]) {
    return bridge(this.env).append(email, campaignId, character, ops);
  }
  takeBack(email: string, campaignId: string, character: string, ops: string[]) {
    return bridge(this.env).takeBack(email, campaignId, character, ops);
  }
}

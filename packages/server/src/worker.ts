/** What Cloudflare runs: the companion itself, and the tabletop's private way in. */
import { WorkerEntrypoint } from "cloudflare:workers";
import type { Bridge } from "@dnd/vtt-contract";
import type { Env } from "./index";
import { bridge } from "./vtt";

export { default } from "./index";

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

import { z } from "zod";

/**
 * The companion's private entry point for the tabletop (VttBridge). Adding a field keeps the version; taking one
 * away or changing it makes a new one, and the companion answers both until the tabletop has moved.
 */
export const CONTRACT_VERSION = 1;

/** Who someone is: decided by the companion's list of players, as in its own app. */
export const BridgeMe = z.object({ allowed: z.boolean(), admin: z.boolean() });
export type BridgeMe = z.infer<typeof BridgeMe>;

/** A campaign, by an id that stays the same. `characters`: how many are in it (0: its name isn't used any more). */
export const BridgeCampaign = z.object({ id: z.string(), name: z.string(), active: z.boolean(), characters: z.number().int() });
export type BridgeCampaign = z.infer<typeof BridgeCampaign>;

/** A character of a campaign, as every member may see it. */
export const BridgeCharacter = z.object({ id: z.string(), name: z.string(), mine: z.boolean(), version: z.number().int() });
export type BridgeCharacter = z.infer<typeof BridgeCharacter>;

export type BridgeError = "denied" | "not-found";
export type BridgeResult<T> = { ok: true; value: T } | { ok: false; error: BridgeError };

/** What the tabletop's Worker calls. `email`: the address Cloudflare Access verified, never one a browser sent. */
export interface Bridge {
  contract(): Promise<number>;
  me(email: string): Promise<BridgeMe>;
  campaigns(email: string): Promise<BridgeResult<BridgeCampaign[]>>;
  characters(email: string, campaignId: string): Promise<BridgeResult<{ campaign: BridgeCampaign; characters: BridgeCharacter[] }>>;
}

/** The tabletop's own answers to its page. */
export const VttMe = z.object({ email: z.string(), dm: z.boolean(), companion: z.string() });
export type VttMe = z.infer<typeof VttMe>;
export const VttCampaigns = z.object({ campaigns: z.array(BridgeCampaign) });
export const VttCampaign = z.object({ campaign: BridgeCampaign, characters: z.array(BridgeCharacter) });
export type VttCampaign = z.infer<typeof VttCampaign>;

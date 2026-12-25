/**
 * What the companion tells the tabletop (a separate Worker), and nothing else: it has no other way in. Each call
 * says who is asking, and is checked here again. Read only for now.
 */
import { CONTRACT_VERSION, type Bridge, type BridgeCampaign, type BridgeMe } from "@dnd/vtt-contract";
import { activeCampaigns, campaignOf, isAdmin, tagsTable, type Env } from "./index";

/** Campaigns are names typed as tags; the tabletop's maps need an id that stays. Made when a name is first seen. */
async function campaignIds(env: Env, names: Iterable<string>): Promise<Map<string, string>> {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS campaigns (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL)").run();
  const read = async () => new Map(((await env.DB.prepare("SELECT id, name FROM campaigns").all<{ id: string; name: string }>()).results ?? []).map((r) => [r.name, r.id]));
  let ids = await read();
  const fresh = [...new Set(names)].filter((n) => !ids.has(n));
  // Two people opening the tabletop at once: the first one's id stays.
  for (const n of fresh) await env.DB.prepare("INSERT OR IGNORE INTO campaigns (id, name, created_at) VALUES (?, ?, ?)").bind(crypto.randomUUID(), n, Date.now()).run();
  if (fresh.length) ids = await read();
  return ids;
}

export function bridge(env: Env): Bridge {
  const whoIs = async (raw: string): Promise<BridgeMe & { email: string }> => {
    const email = String(raw).trim().toLowerCase();
    if (!email) return { email, allowed: false, admin: false };
    if (isAdmin(env, email)) return { email, allowed: true, admin: true };
    const p = await env.DB.prepare("SELECT email FROM players WHERE email = ?").bind(email).first();
    return { email, allowed: !!p, admin: false };
  };
  const tagged = async () => {
    await tagsTable(env);
    const rows = (await env.DB.prepare("SELECT c.id, c.owner, c.name, c.version, t.tags FROM characters c JOIN character_tags t ON t.id = c.id ORDER BY c.name").all<{ id: string; owner: string; name: string; version: number; tags: string }>()).results ?? [];
    return rows.flatMap((r) => {
      const campaign = campaignOf(r.tags);
      return campaign ? [{ id: r.id, owner: r.owner, name: r.name, version: r.version, campaign }] : [];
    });
  };
  /** The campaigns someone may open: a player, those with a character of theirs; the DM, every one. */
  const mayOpen = async (u: BridgeMe & { email: string }) => {
    const chars = await tagged();
    const active = await activeCampaigns(env);
    const ids = await campaignIds(env, [...chars.map((c) => c.campaign), ...active]);
    const mine = new Set(chars.filter((c) => c.owner === u.email).map((c) => c.campaign));
    const campaigns: BridgeCampaign[] = [...ids]
      .filter(([name]) => u.admin || mine.has(name))
      .map(([name, id]) => ({ id, name, active: active.has(name), characters: chars.filter((c) => c.campaign === name).length }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { chars, campaigns };
  };
  return {
    contract: async () => CONTRACT_VERSION,
    me: async (email) => {
      const { allowed, admin } = await whoIs(email);
      return { allowed, admin };
    },
    campaigns: async (email) => {
      const u = await whoIs(email);
      if (!u.allowed) return { ok: false, error: "denied" };
      return { ok: true, value: (await mayOpen(u)).campaigns };
    },
    characters: async (email, campaignId) => {
      const u = await whoIs(email);
      if (!u.allowed) return { ok: false, error: "denied" };
      const { chars, campaigns } = await mayOpen(u);
      // One of someone else's campaigns is answered like one that doesn't exist.
      const campaign = campaigns.find((c) => c.id === campaignId);
      if (!campaign) return { ok: false, error: "not-found" };
      const characters = chars.filter((c) => c.campaign === campaign.name).map((c) => ({ id: c.id, name: c.name, mine: c.owner === u.email, version: c.version }));
      return { ok: true, value: { campaign, characters } };
    },
  };
}

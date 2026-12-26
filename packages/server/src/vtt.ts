/**
 * What the companion tells the tabletop (a separate Worker), and nothing else: it has no other way in. Each call
 * says who is asking, and is checked here again. Read only for now.
 */
import { CONTRACT_VERSION, SAVED_BYTES, type Bridge, type BridgeCampaign, type BridgeMe } from "@dnd/vtt-contract";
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

/** The character a request saved, when it did. */
export function savedBy(req: Request, res: Response): string | undefined {
  if (!res.ok || !["PUT", "POST"].includes(req.method)) return undefined;
  return /^\/api\/(?:characters|party)\/([A-Za-z0-9_-]{1,100})$/.exec(new URL(req.url).pathname)?.[1];
}
/**
 * Tells the tabletop that a character of a campaign was saved, so its token shows it now and not at the next round.
 * After the answer has gone; whatever happens here, the save stands.
 */
export async function ring(env: Env, character: string): Promise<void> {
  if (!env.VTT) return;
  try {
    const tags = await env.DB.prepare("SELECT tags FROM character_tags WHERE id = ?").bind(character).first<{ tags: string }>();
    const name = campaignOf(tags?.tags ?? null);
    // A campaign the tabletop has never opened has no id yet, and nobody to tell.
    const c = name ? await env.DB.prepare("SELECT id FROM campaigns WHERE name = ?").bind(name).first<{ id: string }>() : undefined;
    if (c) await env.VTT.saved(c.id);
  } catch (e) {
    console.warn("tabletop's bell", e);
  }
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
    saved: async (email, campaignId, known) => {
      const u = await whoIs(email);
      // Whole characters, notes and all: the DM's, who can open every one of them in the companion too.
      if (!u.admin) return { ok: false, error: "denied" };
      const { chars, campaigns } = await mayOpen(u);
      const campaign = campaigns.find((c) => c.id === campaignId);
      if (!campaign) return { ok: false, error: "not-found" };
      const all = chars.filter((c) => c.campaign === campaign.name);
      const changed: { id: string; name: string; version: number; data: string }[] = [];
      let bytes = 0;
      let more = false;
      for (const c of all) {
        if (known[c.id] === c.version) continue;
        const row = bytes < SAVED_BYTES ? await env.DB.prepare("SELECT name, version, data FROM characters WHERE id = ?").bind(c.id).first<{ name: string; version: number; data: string }>() : undefined;
        if (row === null) continue;
        if (!row || (changed.length && bytes + row.data.length > SAVED_BYTES)) {
          more = true;
          break;
        }
        bytes += row.data.length;
        changed.push({ id: c.id, name: row.name, version: row.version, data: row.data });
      }
      return { ok: true, value: { active: campaign.active, versions: Object.fromEntries(all.map((c) => [c.id, c.version])), changed, more } };
    },
  };
}

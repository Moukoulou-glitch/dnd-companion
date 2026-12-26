/**
 * What the companion tells the tabletop (a separate Worker), and nothing else: it has no other way in. Each call
 * says who is asking, and is checked here again. It reads; what it does to a combat goes through the companion's own
 * API, like the DM's phone (fightDo); what it does to a character is added to its log, never written over it (append).
 */
import { CONTRACT_VERSION, CharacterOps, FightDo, type BridgeResult, SAVED_BYTES, type Fight, type Fighter, type Bridge, type BridgeCampaign, type BridgeMe } from "@dnd/vtt-contract";
import { activeCampaigns, answer, campaignOf, encounterOut, encountersTable, healthState, isAdmin, tagsTable, type CombatEntry, type EncounterRow, type Env } from "./index";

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

/** The campaign whose combat a request changed, when it did. The answer names it, but for a player's own (their initiative, the end of their turn). */
async function fightBy(env: Env, path: string, res: Response): Promise<string | undefined> {
  const said = (await res.json()) as { campaign?: string; ok?: boolean };
  if (said.campaign) return said.campaign;
  const id = said.ok && /^\/api\/combat\/([A-Za-z0-9_-]{1,100})$/.exec(path)?.[1];
  return id ? (await env.DB.prepare("SELECT campaign FROM encounters WHERE id = ?").bind(id).first<{ campaign: string }>())?.campaign : undefined;
}
/** Rings for what a request changed, if the tabletop shows it: a character saved, a combat moved on. Nothing it does can touch the answer. */
export function rung(env: Env, req: Request, res: Response): Promise<void> | undefined {
  const id = savedBy(req, res);
  if (id) return ring(env, id);
  const path = new URL(req.url).pathname;
  if (!env.VTT || !res.ok || req.method !== "POST" || !/^\/api\/(admin\/)?combat(\/|$)/.test(path)) return undefined;
  const copy = res.clone();
  return (async () => {
    try {
      const name = await fightBy(env, path, copy);
      const c = name ? await env.DB.prepare("SELECT id FROM campaigns WHERE name = ?").bind(name).first<{ id: string }>() : undefined;
      if (c) await env.VTT!.fight(c.id);
    } catch (e) {
      console.warn("tabletop's bell", e);
    }
  })();
}

/** "Fire Breath (Recharge 5–6)" → 5, as in the app (rechargeAt). */
const rechargeAt = (name: string) => Number(/\(recharge (\d)(?:\s*[–-]\s*\d)?\)/i.exec(name)?.[1] ?? 6);
const d6 = () => (crypto.getRandomValues(new Uint32Array(1))[0]! % 6) + 1;

export function bridge(env: Env): Bridge {
  /** A campaign's combat as kept. */
  const fightRow = async (campaignId: string) => {
    const name = [...(await campaignIds(env, []))].find(([, id]) => id === campaignId)?.[0];
    if (!name) return undefined;
    await encountersTable(env);
    return { row: await env.DB.prepare("SELECT * FROM encounters WHERE campaign = ?").bind(name).first<EncounterRow>() };
  };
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
  /** The device in the clock of what the map sends: only those are taken back from it. */
  const FROM_MAP = /-tabletop$/;
  /** A character of a campaign, changed on its newest copy: another save in between, and it's read and changed again. `change` says none: nothing to do. */
  const rewrite = async (email: string, campaignId: string, character: string, change: (data: { ops: { id: string; at?: string; author?: string }[]; undone?: Record<string, number> }) => object | undefined): Promise<BridgeResult<{ version: number }>> => {
    const u = await whoIs(email);
    if (!u.admin) return { ok: false, error: "denied" };
    const name = [...(await campaignIds(env, []))].find(([, id]) => id === campaignId)?.[0];
    await tagsTable(env);
    const tags = await env.DB.prepare("SELECT tags FROM character_tags WHERE id = ?").bind(character).first<{ tags: string }>();
    if (!name || campaignOf(tags?.tags) !== name) return { ok: false, error: "not-found" };
    for (let tries = 0; tries < 5; tries++) {
      const row = await env.DB.prepare("SELECT data, version FROM characters WHERE id = ?").bind(character).first<{ data: string; version: number }>();
      if (!row) return { ok: false, error: "not-found" };
      const data = JSON.parse(row.data) as { ops?: { id: string }[] };
      const next = change({ ...data, ops: data.ops ?? [] });
      if (!next) return { ok: true, value: { version: row.version } };
      const res = await env.DB.prepare("UPDATE characters SET data = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?").bind(JSON.stringify({ ...data, ...next }), Date.now(), character, row.version).run();
      if (res.meta.changes) return { ok: true, value: { version: row.version + 1 } };
    }
    return { ok: false, error: "refused" };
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
    append: async (email, campaignId, character, sent) => {
      const ops = CharacterOps.safeParse({ ops: sent });
      if (!ops.success || ops.data.ops.some((o) => !FROM_MAP.test(o.at))) return { ok: false, error: "refused" };
      return rewrite(email, campaignId, character, ({ ops: had, undone }) => {
        // Sent twice (an answer that got lost), or undone since: not again.
        const known = new Set([...had.map((o) => o.id), ...Object.keys(undone ?? {})]);
        const fresh = ops.data.ops.filter((o) => !known.has(o.id));
        // Whose character and who sent it: said here, not by the browser.
        return fresh.length ? { ops: [...had, ...fresh.map((o) => ({ ...o, characterId: character, author: "dm" }))] } : undefined;
      });
    },
    takeBack: async (email, campaignId, character, ids) =>
      rewrite(email, campaignId, character, ({ ops: had, undone }) => {
        const gone = had.filter((o) => ids.includes(o.id) && o.author === "dm" && FROM_MAP.test(o.at ?? ""));
        if (!gone.length) return undefined;
        const out = { ...undone };
        // Odd: undone (CharacterLog.undone), on every device that has it too.
        for (const o of gone) out[o.id] = ((out[o.id] ?? 0) + 1) | 1;
        return { ops: had.filter((o) => !gone.includes(o)), undone: out };
      }),
    fight: async (campaignId) => {
      const found = await fightRow(campaignId);
      if (!found) return { ok: false, error: "not-found" };
      if (!found.row) return { ok: true, value: null };
      const f = encounterOut(found.row);
      const order = f.order as CombatEntry[];
      // The size of the DM's own stat blocks: the tabletop has the others.
      const own = [...new Set(order.flatMap((e) => (e.creature?.startsWith("creature:dm-") ? [e.creature] : [])))];
      const sizes = new Map<string, string>();
      for (const id of own) {
        const r = await env.DB.prepare("SELECT data FROM dm_creatures WHERE id = ?").bind(id).first<{ data: string }>().catch(() => null);
        const size = r ? (JSON.parse(r.data) as { size?: unknown }).size : undefined;
        if (typeof size === "string") sizes.set(id, size);
      }
      const out = order.map((e): Fighter => {
        const who = { key: e.key, kind: e.kind, name: e.name, init: e.init, ...(e.out ? { out: true } : {}) };
        if (e.kind === "pc") return { ...who, ...(e.characterId ? { characterId: e.characterId } : {}) };
        const size = e.creature ? sizes.get(e.creature) : undefined;
        return { ...who, ac: e.ac ?? 10, hp: e.hp ?? 0, maxHp: e.maxHp ?? 1, temp: e.temp ?? 0, conditions: e.conditions ?? [], effects: (e.effects ?? []).map((x) => x.name), health: healthState(e), ...(e.creature ? { creature: e.creature } : {}), ...(size ? { size } : {}), ...(e.concentration ? { concentration: e.concentration } : {}) };
      });
      return { ok: true, value: { id: f.id, round: f.round, turn: f.turn, seq: f.seq, order: out } satisfies Fight };
    },
    fightDo: async (email, campaignId, fight, asked) => {
      const u = await whoIs(email);
      if (!u.admin) return { ok: false, error: "denied" };
      const parsed = FightDo.safeParse(asked);
      const row = (await fightRow(campaignId))?.row;
      if (!parsed.success || !row || row.id !== fight) return { ok: false, error: "refused" };
      const what = parsed.data;
      // As the DM's phone would ask it: every rule of a combat stays in one place.
      const ask = (body: unknown) => answer(new Request(`https://companion/api/admin/combat/${row.id}`, { method: "POST", body: JSON.stringify(body) }), env, { email: u.email, admin: true });
      const monster = (key: string) => (JSON.parse(row.entries) as CombatEntry[]).find((e) => e.key === key && e.kind === "monster");
      let body: Record<string, unknown>;
      if (what.do === "begin") {
        // Begun already, by the phone: not started over.
        if (row.turn) return { ok: true, value: {} };
        body = { action: "begin" };
      } else if (what.do === "next" || what.do === "prev") body = { action: what.do, from: what.from, round: what.round };
      else {
        const e = monster(what.key);
        if (!e) return { ok: false, error: "refused" };
        const [hp, temp, max] = [e.hp ?? 0, e.temp ?? 0, e.maxHp ?? 1];
        body = { action: "monster", key: e.key };
        // Damage takes the temporary ones first; those don't add up (as on the phone).
        if (what.do === "hurt") Object.assign(body, { temp: temp - Math.min(temp, what.amount), hp: Math.max(0, hp - Math.max(0, what.amount - temp)) });
        else if (what.do === "heal") body.hp = Math.min(max, hp + what.amount);
        else if (what.do === "temp") body.temp = Math.max(temp, what.amount);
        else body.conditions = what.conditions;
      }
      // A turn that has passed already: nothing to do, and nothing to roll for.
      if ((what.do === "next" || what.do === "prev") && (what.from !== row.turn || what.round !== row.round)) return { ok: true, value: {} };
      const res = await ask(body);
      if (!res.ok) return { ok: false, error: "refused" };
      if (what.do !== "begin" && what.do !== "next") return { ok: true, value: {} };
      // A monster whose turn it now is rolls what it has used, as when the phone passes the turn.
      const now = (await res.json()) as { seq: number; turn: string | null; order: CombatEntry[] };
      const up = now.seq > row.seq ? now.order.find((e) => e.key === now.turn && e.kind === "monster") : undefined;
      if (!up?.recharge?.length) return { ok: true, value: {} };
      const back: string[] = [];
      const lines = up.recharge.map((name) => {
        const n = d6();
        if (n >= rechargeAt(name)) back.push(name);
        return `${name.replace(/\s*\(recharge[^)]*\)/i, "")}: ${n}, ${n >= rechargeAt(name) ? "ready" : "not yet"}`;
      });
      if (back.length) await ask({ action: "monster", key: up.key, recharge: up.recharge.filter((x) => !back.includes(x)) });
      return { ok: true, value: { said: `${up.name}'s recharge: ${lines.join("; ")}.` } };
    },
  };
}

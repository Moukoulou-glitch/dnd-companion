/**
 * What the companion tells the tabletop (a separate Worker), and nothing else: it has no other way in. Each call
 * says who is asking, and is checked here again. It reads; what it does to a combat goes through the companion's own
 * API, like the DM's phone (fightDo); what it does to a character is added to its log, never written over it (append).
 */
import { besideId, Boon, HazardAsk, type HazardAsked, CONTRACT_VERSION, CharacterOps, FightDo, Landed, Struck, tierOf, settled, type BridgeResult, type MonsterChange, SAVED_BYTES, type Fight, type Fighter, type Bridge, type BridgeCampaign, type BridgeMe } from "@dnd/vtt-contract";
import { activeCampaigns, answer, looksOf, campaignOf, encounterOut, encountersTable, healthState, isAdmin, tagsTable, type CombatEntry, type EncounterRow, type Env } from "./index";

/** Campaigns are names typed as tags; the tabletop's maps need an id that stays. Made when a name is first seen. */
const campaignsReady = new WeakSet<object>();
async function campaignIds(env: Env, names: Iterable<string>): Promise<Map<string, string>> {
  if (!campaignsReady.has(env.DB)) {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS campaigns (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL)").run();
    campaignsReady.add(env.DB);
  }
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
export async function ring(env: Env, character: string, bell: "saved" | "asked" = "saved", landed?: Landed, struck?: Struck, to?: string[]): Promise<void> {
  if (!env.VTT) return;
  try {
    const tags = await env.DB.prepare("SELECT tags FROM character_tags WHERE id = ?").bind(character).first<{ tags: string }>();
    const name = campaignOf(tags?.tags ?? null);
    // A campaign the tabletop has never opened has no id yet, and nobody to tell.
    const c = name ? await env.DB.prepare("SELECT id FROM campaigns WHERE name = ?").bind(name).first<{ id: string }>() : undefined;
    if (c) await (bell === "asked" ? env.VTT.asked?.(c.id, landed, struck, to) : env.VTT[bell]?.(c.id));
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
interface Asked {
  id?: string;
  kind?: string;
  fromId?: string;
  targetId?: string;
  body?: { what?: string; ability?: string; spell?: { id?: string }; damage?: { amount?: number; type?: string }[]; ranged?: boolean; melee?: boolean; missile?: boolean; darts?: number; flair?: "sneak" | "smite"; parts?: { amount?: number; type?: string }[] };
  moves?: { roll?: { crit?: boolean; natural?: number } }[];
  answer?: { success?: boolean; hit?: boolean; skipped?: boolean; countered?: boolean };
}
/** What an answer just given comes to, when it landed (a hit, a failed save): the first answer alone, so it's told once. */
export function landedBy(said: { ask?: Asked; accepted?: boolean }): Landed | undefined {
  const { ask: a, accepted } = said;
  const [b, r] = [a?.body, a?.answer];
  if (!accepted || !a || !r || r.skipped || r.countered || !(a.kind === "save" ? r.success === false : a.kind === "attack" && r.hit)) return undefined;
  const l = Landed.safeParse({ id: a.id, from: a.fromId, to: a.targetId, kind: a.kind, what: b?.what, ...(b?.spell?.id ? { spell: b.spell.id } : {}), ...(b?.ability ? { ability: b.ability } : {}) });
  return l.success ? l.data : undefined;
}
/** E8: what's to be seen of an ask: a save as it's asked for (its spell went off), then how it went; an attack once it's settled. Nothing of its numbers. */
export function struckBy(said: { ask?: Asked; accepted?: boolean }, made: boolean): Struck | undefined {
  const { ask: a, accepted } = said;
  const [b, r] = [a?.body, a?.answer];
  if (!a || !b) return undefined;
  const darts = a.kind === "attack" ? !!b.missile : a.kind === "damage" && b.spell?.id === "spell:magic-missile";
  // The damage of a hit with Sneak Attack or a smite in it: seen as it's dealt.
  const flair = made && a.kind === "damage" && (b.flair === "sneak" || b.flair === "smite") ? b.flair : undefined;
  // Magic Missile has no roll: its darts fly as they're cast, or once the target had its say (Shield).
  const burns = [...(b.damage ?? []), ...(b.parts ?? [])].some((d) => d?.type === "fire" && (d.amount ?? 0) > 0);
  const now = flair || made ? flair || a.kind === "save" || (burns && a.kind === "damage") || (darts && a.kind === "damage") : !!accepted && !!r && !r.skipped && !r.countered && (a.kind === "save" ? r.success !== undefined : a.kind === "attack" && r.hit !== undefined);
  if (!now) return undefined;
  const roll = [...(a.moves ?? [])].reverse().find((m) => m.roll)?.roll;
  const types = [...new Set((b.damage ?? []).flatMap((d) => (d?.type ? [d.type] : [])))].slice(0, 6);
  const s = Struck.safeParse({
    id: a.id,
    from: a.fromId,
    to: a.targetId,
    kind: flair ? "flair" : darts ? "darts" : a.kind === "damage" ? "burn" : a.kind,
    ...(made ? (a.kind === "damage" || darts || flair ? { well: true } : { made: true }) : { well: a.kind === "save" ? !r!.success : !!r!.hit }),
    what: b.what,
    ...(b.spell?.id ? { spell: b.spell.id } : {}),
    ...(types.length ? { types } : {}),
    ...(b.ranged ? { ranged: true } : {}),
    ...(b.melee ? { melee: true } : {}),
    ...(flair ? { flair, tier: tierOf((b.parts ?? []).reduce((n, p) => n + (p.amount ?? 0), 0)) } : {}),
    ...(!made && roll?.crit ? { crit: true } : !made && roll?.natural === 1 ? { fumble: true } : {}),
    ...(darts && b.darts ? { many: Math.min(12, b.darts) } : {}),
    ...(made && burns ? { fire: true } : {}),
  });
  return s.success ? s.data : undefined;
}
/** Rings for what a request changed, if the tabletop shows it: a character saved, a combat moved on. Nothing it does can touch the answer. */
export function rung(env: Env, req: Request, res: Response): Promise<void> | undefined {
  const id = savedBy(req, res);
  if (id) return ring(env, id);
  const path = new URL(req.url).pathname;
  // An ask made, answered or moved on: whoever waits for it at the tabletop hears of it now.
  if (env.VTT && res.ok && req.method === "POST" && /^\/api\/asks(\/[^/]+\/(answer|move|start))?$/.test(path)) {
    const copy = res.clone();
    return (async () => {
      const said = (await copy.json().catch(() => ({}))) as { ask?: Asked; accepted?: boolean };
      const a = said.ask;
      const all = [a?.targetId, a?.fromId].flatMap((x) => (x && !x.startsWith("m:") ? [x] : []));
      if (all[0]) await ring(env, all[0], "asked", landedBy(said), struckBy(said, path === "/api/asks"), all);
    })();
  }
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
  /** A campaign's combat as kept (none: `row` is null), in one question: each is a trip to the database. */
  const fightRow = async (campaignId: string) => {
    if (!campaignsReady.has(env.DB)) await campaignIds(env, []);
    await encountersTable(env);
    const r = await env.DB.prepare("SELECT c.name AS known, e.* FROM campaigns c LEFT JOIN encounters e ON e.campaign = c.name WHERE c.id = ?").bind(campaignId).first<EncounterRow & { known: string }>();
    return r ? { row: r.id ? (r as EncounterRow) : null } : undefined;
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
    const [chars, active, had] = await Promise.all([tagged(), activeCampaigns(env), campaignIds(env, [])]);
    const names = [...chars.map((c) => c.campaign), ...active];
    const ids = names.every((n) => had.has(n)) ? had : await campaignIds(env, names);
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
    const read = () => env.DB.prepare("SELECT data, version FROM characters WHERE id = ?").bind(character).first<{ data: string; version: number }>();
    await tagsTable(env);
    const [ids, tags, first] = await Promise.all([campaignIds(env, []), env.DB.prepare("SELECT tags FROM character_tags WHERE id = ?").bind(character).first<{ tags: string }>(), read()]);
    const name = [...ids].find(([, id]) => id === campaignId)?.[0];
    if (!name || campaignOf(tags?.tags) !== name) return { ok: false, error: "not-found" };
    for (let tries = 0; tries < 5; tries++) {
      const row = tries ? await read() : first;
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
    hazard: async (email, campaignId, what) => {
      const u = await whoIs(email);
      if (!u.admin) return { ok: false, error: "denied" };
      const q = HazardAsk.safeParse(what);
      if (!q.success) return { ok: false, error: "refused" };
      const name = [...(await campaignIds(env, []))].find(([, id]) => id === campaignId)?.[0];
      if (!name) return { ok: false, error: "not-found" };
      const now = Date.now();
      const stands = (a: { id: string; deadline: number; answer?: unknown }): HazardAsked => {
        const r = (typeof a.answer === "string" ? JSON.parse(a.answer) : a.answer) as { success?: boolean; skipped?: boolean; countered?: boolean; boon?: unknown } | null | undefined;
        const boon = Boon.safeParse(r?.boon);
        return { id: a.id, left: Math.max(0, a.deadline - now), over: !!r, ...(r && !r.skipped && typeof r.success === "boolean" ? { success: r.success } : {}), ...(r && !r.skipped && boon.success ? { boon: boon.data } : {}) };
      };
      if (q.data.do === "ask") {
        const a = q.data;
        const body = {
          kind: "save",
          what: a.name,
          ability: a.ability,
          dc: a.dc,
          ...(a.damage ? { damage: [a.damage] } : {}),
          onSuccess: a.damage && a.half ? "half" : "none",
          ...(a.magical ? { magical: true } : {}),
          ...(a.condition ? { effect: { instanceId: crypto.randomUUID(), effect: `condition:${a.condition}`, name: a.condition[0]!.toUpperCase() + a.condition.slice(1), from: a.name } } : {}),
        };
        const res = await answer(new Request("https://companion/api/asks", { method: "POST", body: JSON.stringify({ from: `m:hz-${a.area}`, target: a.character, campaign: name, name: a.name, kind: "save", body }) }), env, { email: u.email, admin: true });
        const said = (await res.json()) as { ask?: { id: string; deadline: number }; error?: string };
        return { ok: true, value: said.ask ? { asks: [stands(said.ask)] } : { asks: [], why: said.error ?? "The Companion didn't ask." } };
      }
      if (q.data.do === "grant" || q.data.do === "roll") {
        const a = q.data;
        if (a.do === "grant" && a.bearer) {
          const own = (await env.DB.prepare("SELECT id, owner FROM characters WHERE id IN (?, ?)").bind(a.character, a.bearer).all<{ id: string; owner: string }>()).results ?? [];
          const who = own.find((x) => x.id === a.character)?.owner;
          // The DM has it on the map already.
          if (!who || who === u.email || own.some((x) => x.id === a.bearer && x.owner === who)) return { ok: true, value: { asks: [], why: "" } };
        }
        const body = a.do === "grant" ? { kind: "boon", what: a.name, forName: a.who, dice: a.dice, ends: a.ends, ...(a.by ? { by: a.by } : {}) } : { kind: "boon", what: a.name, forName: a.who, dice: "1d20", ends: [], save: { ability: a.ability, dc: a.dc, bonus: a.bonus, ...(a.mode ? { mode: a.mode } : {}), ...(a.why ? { why: a.why } : {}), ...(a.dice?.length ? { dice: a.dice } : {}), ...(a.note ? { note: a.note } : {}) } };
        const res = await answer(new Request("https://companion/api/asks", { method: "POST", body: JSON.stringify({ from: `m:hz-${a.area}`, target: a.character, campaign: name, name: a.name, kind: "boon", body }) }), env, { email: u.email, admin: true });
        const said = (await res.json()) as { ask?: { id: string; deadline: number }; error?: string };
        return { ok: true, value: said.ask ? { asks: [stands(said.ask)] } : { asks: [], why: said.error ?? "The Companion didn't ask." } };
      }
      const ids = q.data.do === "look" ? q.data.ids : [q.data.id];
      const read = () => env.DB.prepare(`SELECT id, deadline, answer FROM party_asks WHERE from_id LIKE 'm:hz-%' AND id IN (${ids.map(() => "?").join(", ")})`).bind(...ids).all<{ id: string; deadline: number; answer: string | null }>();
      // Only if nobody has answered: then it's their answer that counts.
      if (q.data.do === "stop") await env.DB.prepare("UPDATE party_asks SET turn = 'done', answer = ?, answered_at = ?, answered_by = 'from', from_seen = 1, target_seen = 1, seq = seq + 1 WHERE id = ? AND from_id LIKE 'm:hz-%' AND answer IS NULL").bind(JSON.stringify({ used: [], skipped: true }), now, q.data.id).run();
      return { ok: true, value: { asks: ((await read()).results ?? []).map(stands) } };
    },
    looks: async (email) => ((await whoIs(email)).admin ? { ok: true, value: await looksOf(env) } : { ok: false, error: "denied" }),
    fight: async (campaignId) => {
      const found = await fightRow(campaignId);
      if (!found) return { ok: false, error: "not-found" };
      if (!found.row) return { ok: true, value: null };
      const f = encounterOut(found.row);
      const order = f.order as CombatEntry[];
      // The size of the DM's own stat blocks: the tabletop has the others.
      const own = [...new Set(order.flatMap((e) => (e.creature?.startsWith("creature:dm-") ? [e.creature] : [])))];
      const sizes = new Map<string, string>();
      const words = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
      const defensesOf = (o: { resist?: unknown; immune?: unknown; vulnerable?: unknown } | undefined) => ({ resist: words(o?.resist), immune: words(o?.immune), vulnerable: words(o?.vulnerable) });
      const defenses = new Map<string, NonNullable<Fighter["defenses"]>>();
      for (const id of own) {
        const r = await env.DB.prepare("SELECT data FROM dm_creatures WHERE id = ?").bind(id).first<{ data: string }>().catch(() => null);
        const block = r ? (JSON.parse(r.data) as { size?: unknown; resist?: unknown }) : undefined;
        const size = block?.size;
        if (block) defenses.set(id, defensesOf(block));
        if (typeof size === "string") sizes.set(id, size);
      }
      const out = order.map((e): Fighter => {
        const who = { key: e.key, kind: e.kind, name: e.name, init: e.init, ...(e.out ? { out: true } : {}), ...(e.trueName ? { trueName: e.trueName } : {}) };
        if (e.kind === "summon") return { ...who, summoner: e.summoner!, members: (e.members ?? []).map((m) => besideId(e.summoner!, m.ref)), ...(e.after ? { after: true } : {}), ...(order.some((x) => x.characterId === e.summoner && x.out) ? { out: true } : {}) };
        if (e.kind === "pc") return { ...who, ...(e.characterId ? { characterId: e.characterId } : {}) };
        const size = e.creature ? sizes.get(e.creature) : undefined;
        const own = e.creature ? defenses.get(e.creature) : e.custom ? defensesOf(e.custom) : undefined;
        return { ...who, ac: e.ac ?? 10, hp: e.hp ?? 0, maxHp: e.maxHp ?? 1, temp: e.temp ?? 0, conditions: e.conditions ?? [], effects: (e.effects ?? []).map((x) => x.name), ...((held) => (held.length ? { held } : {}))((e.effects ?? []).flatMap((x) => (x.by && x.concentration ? [{ by: x.by, name: x.name, ...(x.from ? { from: x.from } : {}) }] : []))), health: healthState(e), ...(e.creature ? { creature: e.creature } : {}), ...(size ? { size } : {}), ...(own ? { defenses: own } : {}), ...(e.concentration ? { concentration: e.concentration } : {}), ...((ft) => (ft ? { speed: ft } : {}))((e.effects ?? []).reduce((n, x) => n + (Number(x.mods?.speed) || 0), 0)), ...(e.used || e.reactionUsed ? { used: { ...e.used, ...(e.reactionUsed ? { reaction: true } : {}) } } : {}) };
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
      if (what.do === "beside") {
        const res = await answer(new Request(`https://companion/api/combat/${row.id}`, { method: "POST", body: JSON.stringify({ action: "summons", characterId: what.character, lines: what.lines }) }), env, { email: u.email, admin: true });
        return res.ok ? { ok: true, value: {} } : { ok: false, error: "refused" };
      }
      if (what.do === "release") {
        const res = await answer(new Request(`https://companion/api/combat/${row.id}`, { method: "POST", body: JSON.stringify({ action: "release", characterId: what.character, ...(what.keep ? { keep: what.keep } : {}) }) }), env, { email: u.email, admin: true });
        return res.ok ? { ok: true, value: {} } : { ok: false, error: "refused" };
      }
      if (what.do !== "begin" && what.do !== "next" && what.do !== "prev") {
        // One after the other: each on the combat as the one before it left it.
        const changes: MonsterChange[] = what.do === "many" ? what.changes : [what];
        let order = JSON.parse(row.entries) as CombatEntry[];
        let missed = 0;
        for (const c of changes) {
          const e = order.find((x) => x.key === c.key && x.kind === "monster");
          const to = e && settled(e, c);
          const spell = c.do === "conditions" ? c.held : undefined;
          const kept = spell && { effects: [...(e?.effects ?? []).filter((x) => x.name !== spell.name), { id: `named:${spell.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`.slice(0, 60), name: spell.name, from: spell.name, by: spell.by, concentration: true, condition: spell.gives }] };
          const freed = c.do === "conditions" && c.freed ? { effects: (e?.effects ?? []).filter((x) => x.name.toLowerCase() !== c.freed!.toLowerCase()) } : {};
          const res = to ? await ask({ action: "monster", key: c.key, ...to, ...kept, ...freed, ...(c.do === "hurt" && e?.form ? { over: Math.max(0, c.amount - (e.temp ?? 0) - (e.hp ?? 0)) } : {}) }) : undefined;
          if (res?.ok) order = ((await res.json()) as { order: CombatEntry[] }).order;
          else missed++;
        }
        return missed === changes.length ? { ok: false, error: "refused" } : { ok: true, value: missed ? { missed } : {} };
      }
      let body: Record<string, unknown>;
      if (what.do === "begin") {
        // Begun already, by the phone: not started over.
        if (row.turn) return { ok: true, value: {} };
        body = { action: "begin" };
      } else body = { action: what.do, from: what.from, round: what.round };
      // A turn that has passed already: nothing to do, and nothing to roll for.
      if (what.do !== "begin" && (what.from !== row.turn || what.round !== row.round)) return { ok: true, value: {} };
      const res = await ask(body);
      if (!res.ok) return { ok: false, error: "refused" };
      if (what.do === "prev") return { ok: true, value: {} };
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
      return { ok: true, value: { said: `${up.trueName ?? up.name}'s recharge: ${lines.join("; ")}.` } };
    },
  };
}

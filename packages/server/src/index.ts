/**
 * The companion's Worker. Every request comes through here first:
 * - who's signed in comes from Cloudflare Access's signed token (auth.ts), never from the browser;
 * - only the admin (ADMIN_EMAIL) and the players on the admin's list get the app or the API;
 * - each player's characters are kept here, at most their limit (6 unless the admin changes it);
 *   the admin has no limit;
 * - /api/admin/* is for the admin only: the list of players, their limits, everyone's characters.
 */
import { against, heldBy, BESIDE_ID, HAZARD_ID, Looks, LooksOf, pinPicture, ownerOf, type Bell } from "@dnd/vtt-contract";
import { signedIn, type AccessContext, type AuthEnv } from "./auth";

export type { AccessContext } from "./auth";

export interface Env extends AuthEnv {
  DB: D1Database;
  ASSETS?: Fetcher;
  ADMIN_EMAIL: string;
  DEFAULT_LIMIT?: string;
  /** The tabletop's address: the one page that may show this app in a window of its own. */
  TABLETOP_URL?: string;
  /** The tabletop's bell (vtt.ts, ring). Without it nothing here changes. */
  VTT?: Bell;
}

/** A saved character is at most this big (D1 keeps up to 2 MB in one value). */
export const MAX_BYTES = 1_500_000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Who = { email: string; admin: boolean };
type Row = { id: string; owner: string; name: string; data: string; version: number; updated_at: number };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const fail = (status: number, error: string, more: Record<string, unknown> = {}) => json({ error, ...more }, status);

const defaultLimit = (env: Env) => Math.max(0, Number(env.DEFAULT_LIMIT ?? 6) || 6);
export const isAdmin = (env: Env, email: string) => email === env.ADMIN_EMAIL.trim().toLowerCase();

/** Signed in and allowed: the admin, or a player on the list. */
async function who(req: Request, env: Env, fetcher?: (u: string) => Promise<Response>, ctx?: AccessContext): Promise<Who | Response> {
  const email = await signedIn(req, env, ctx, fetcher);
  if (!email) return fail(401, "Not signed in.");
  if (isAdmin(env, email)) return { email, admin: true };
  const p = await env.DB.prepare("SELECT email FROM players WHERE email = ?").bind(email).first();
  if (!p) return fail(403, "This Google account isn't on the list. Ask your DM to add it.", { email });
  return { email, admin: false };
}

async function limitOf(env: Env, u: Who): Promise<number | null> {
  if (u.admin) return null;
  const p = await env.DB.prepare("SELECT char_limit FROM players WHERE email = ?").bind(u.email).first<{ char_limit: number }>();
  return p?.char_limit ?? defaultLimit(env);
}

async function countOf(env: Env, email: string): Promise<number> {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM characters WHERE owner = ?").bind(email).first<{ n: number }>();
  return r?.n ?? 0;
}

async function readBody(req: Request): Promise<{ ok: true; value: Record<string, unknown>; bytes: number } | { ok: false; res: Response }> {
  const text = await req.text();
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > MAX_BYTES) return { ok: false, res: fail(413, `Too big to save (${Math.round(bytes / 1000)} KB; at most ${MAX_BYTES / 1000} KB).`) };
  try {
    const value = JSON.parse(text) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return { ok: true, value: value as Record<string, unknown>, bytes };
  } catch {
    return { ok: false, res: fail(400, "Not valid JSON.") };
  }
}

const summary = (r: Omit<Row, "data">) => ({ id: r.id, owner: r.owner, name: r.name, version: r.version, updatedAt: r.updated_at });

/** The admin's own tags on a character (Player, Character, Level, Campaign, General): only on the admin page. */
const TAG_KINDS = ["player", "character", "level", "campaign", "general"] as const;
type Tags = Partial<Record<(typeof TAG_KINDS)[number], string>>;
/** The tags' table, made the first time it's needed (no step in Cloudflare's console). */
const tagsReady = new WeakSet<object>();
export async function tagsTable(env: Env): Promise<void> {
  if (tagsReady.has(env.DB)) return;
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS character_tags (id TEXT PRIMARY KEY, tags TEXT NOT NULL)").run();
  tagsReady.add(env.DB);
}
/** The DM's campaign clocks, one per Campaign tag, made the first time they're needed. */
async function clocksTable(env: Env): Promise<void> {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS campaign_clocks (name TEXT PRIMARY KEY, clock TEXT NOT NULL, updated_at INTEGER NOT NULL)").run();
}
/**
 * L5: a campaign's sessions: their number (editable), a title, the real date played, the in-game date, and notes in
 * markdown: public ones (its players read them) and the DM's own (never sent to a player).
 */
async function sessionsTable(env: Env): Promise<void> {
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS campaign_sessions (id TEXT PRIMARY KEY, campaign TEXT NOT NULL, number INTEGER NOT NULL, title TEXT NOT NULL DEFAULT '', played_on TEXT NOT NULL DEFAULT '', in_game TEXT NOT NULL DEFAULT '', public_notes TEXT NOT NULL DEFAULT '', gm_notes TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)",
  ).run();
  // L7: a recap still being written (draft: its players don't get it), and when it was sent to them.
  const cols = new Set(((await env.DB.prepare("PRAGMA table_info(campaign_sessions)").all<{ name: string }>()).results ?? []).map((c) => c.name));
  if (!cols.has("draft")) await env.DB.prepare("ALTER TABLE campaign_sessions ADD COLUMN draft INTEGER NOT NULL DEFAULT 0").run();
  if (!cols.has("sent_at")) await env.DB.prepare("ALTER TABLE campaign_sessions ADD COLUMN sent_at INTEGER").run();
}
interface SessionRow {
  id: string;
  campaign: string;
  number: number;
  title: string;
  played_on: string;
  in_game: string;
  public_notes: string;
  gm_notes: string;
  created_at: number;
  updated_at: number;
  draft: number;
  sent_at: number | null;
}
/** A session as sent: the DM's notes only to the DM. */
function sessionOut(r: SessionRow, dm: boolean) {
  return { id: r.id, campaign: r.campaign, number: r.number, title: r.title, playedOn: r.played_on, inGame: r.in_game, publicNotes: r.public_notes, ...(dm ? { gmNotes: r.gm_notes, draft: !!r.draft } : {}), sentAt: r.sent_at ?? r.created_at, createdAt: r.created_at, updatedAt: r.updated_at };
}
/** The DM's notes up to 100,000 characters, a recap up to 35,000; the short fields up to 200. */
const NOTES_MAX = 100_000;
const RECAP_MAX = 35_000;
function sessionFields(v: Record<string, unknown>): Partial<{ number: number; title: string; played_on: string; in_game: string; public_notes: string; gm_notes: string }> | string {
  const out: Partial<{ number: number; title: string; played_on: string; in_game: string; public_notes: string; gm_notes: string }> = {};
  if (v.number !== undefined) {
    if (typeof v.number !== "number" || !Number.isInteger(v.number) || v.number < 0 || v.number > 100000) return "A session number is a whole number.";
    out.number = v.number;
  }
  const short: [string, "title" | "played_on" | "in_game"][] = [["title", "title"], ["playedOn", "played_on"], ["inGame", "in_game"]];
  for (const [k, col] of short) {
    if (v[k] === undefined) continue;
    if (typeof v[k] !== "string") return `${k}: text.`;
    out[col] = (v[k] as string).slice(0, 200);
  }
  for (const [k, col] of [["publicNotes", "public_notes"], ["gmNotes", "gm_notes"]] as const) {
    if (v[k] === undefined) continue;
    if (typeof v[k] !== "string") return `${k}: text.`;
    const max = col === "public_notes" ? RECAP_MAX : NOTES_MAX;
    if ((v[k] as string).length > max) return `${col === "public_notes" ? "The recap is" : "Those notes are"} too long (${max.toLocaleString("en")} characters at most).`;
    out[col] = v[k] as string;
  }
  return out;
}

/** Campaigns the DM has put in session: only then can its characters target each other. */
/** Campaigns with friendly fire off: their players can't attack each other or force saves on each other. */
async function peacefulTable(env: Env): Promise<void> {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS campaign_peaceful (name TEXT PRIMARY KEY, since INTEGER NOT NULL)").run();
}
async function peacefulCampaigns(env: Env): Promise<Set<string>> {
  await peacefulTable(env);
  return new Set(((await env.DB.prepare("SELECT name FROM campaign_peaceful").all<{ name: string }>()).results ?? []).map((r) => r.name));
}
const NO_FRIENDLY_FIRE = "Friendly fire is off in this campaign: no attacks or harmful spells on another player's character. Your DM can turn it on.";
const activeReady = new WeakSet<object>();
async function activeTable(env: Env): Promise<void> {
  if (activeReady.has(env.DB)) return;
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS campaign_active (name TEXT PRIMARY KEY, since INTEGER NOT NULL)").run();
  activeReady.add(env.DB);
}
export async function activeCampaigns(env: Env): Promise<Set<string>> {
  await activeTable(env);
  return new Set(((await env.DB.prepare("SELECT name FROM campaign_active").all<{ name: string }>()).results ?? []).map((r) => r.name));
}
const NOT_IN_SESSION = "Your campaign isn't in session: your DM starts it.";
/** Asks between party members (a save to make, an attack to answer), made the first time they're needed. */
const asksReady = new WeakSet<object>();
const DAY_MS = 86400_000;
/** The apps are given asks of the last 2 days; those older than this are cleared away. */
const ASKS_KEPT_MS = 7 * DAY_MS;
async function asksTable(env: Env, now: number): Promise<void> {
  if (asksReady.has(env.DB)) return;
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS party_asks (id TEXT PRIMARY KEY, from_id TEXT NOT NULL, from_name TEXT NOT NULL, from_owner TEXT NOT NULL, target_id TEXT NOT NULL, target_name TEXT NOT NULL, target_owner TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL, deadline INTEGER NOT NULL, answer TEXT, answered_at INTEGER, answered_by TEXT, target_seen INTEGER NOT NULL, from_seen INTEGER NOT NULL)",
  ).run();
  // 29e: whose turn it is in the exchange, its moves so far, and a counter so two moves can't cross.
  const cols = new Set(((await env.DB.prepare("PRAGMA table_info(party_asks)").all<{ name: string }>()).results ?? []).map((c) => c.name));
  if (!cols.has("turn")) await env.DB.prepare("ALTER TABLE party_asks ADD COLUMN turn TEXT").run();
  if (!cols.has("moves")) await env.DB.prepare("ALTER TABLE party_asks ADD COLUMN moves TEXT").run();
  if (!cols.has("seq")) await env.DB.prepare("ALTER TABLE party_asks ADD COLUMN seq INTEGER NOT NULL DEFAULT 0").run();
  // 0.5a: every open app asks every few seconds: found by time, not by reading every ask ever made. Old ones go
  // each time a Worker starts.
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS party_asks_created ON party_asks (created_at)").run();
  // 0.5c: and only those a side hasn't dealt with yet: a long fight's finished ones aren't read again at every question.
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS party_asks_open ON party_asks (created_at) WHERE target_seen = 0 OR from_seen = 0").run();
  await env.DB.prepare("DELETE FROM party_asks WHERE created_at < ?").bind(now - ASKS_KEPT_MS).run();
  asksReady.add(env.DB);
}
const MAX_MOVES = 30;
const ASK_SECONDS = 20;
const HELP_SECONDS = 12;
// How long a helper's app has to show the prompt (it fetches every 3 seconds, and a phone may be slow: 5 were often
// too few); their 12 seconds start once it's shown.
const HELP_REACH_SECONDS = 9;
// A helper's answer this late after their time is still taken (it was on its way); later, it's too late.
const HELP_GRACE_MS = 2000;
const MAX_ASK = 8000;
interface AskRow {
  id: string;
  from_id: string;
  from_name: string;
  from_owner: string;
  target_id: string;
  target_name: string;
  target_owner: string;
  kind: string;
  body: string;
  created_at: number;
  deadline: number;
  answer: string | null;
  answered_at: number | null;
  answered_by: string | null;
  target_seen: number;
  from_seen: number;
  turn?: string | null;
  moves?: string | null;
  seq?: number;
}
const askOut = (r: AskRow) => ({
  id: r.id,
  fromId: r.from_id,
  fromName: r.from_name,
  targetId: r.target_id,
  targetName: r.target_name,
  kind: r.kind,
  body: JSON.parse(r.body) as unknown,
  at: r.created_at,
  deadline: r.deadline,
  ...(r.answer ? { answer: JSON.parse(r.answer) as unknown, answeredAt: r.answered_at, answeredBy: r.answered_by } : {}),
  targetSeen: !!r.target_seen,
  fromSeen: !!r.from_seen,
  // Rows from before the exchange (29c): the target's turn until answered.
  turn: r.answer ? "done" : (r.turn ?? "target"),
  moves: r.moves ? (JSON.parse(r.moves) as unknown[]) : [],
  seq: r.seq ?? 0,
});
/** A character's campaign: its Campaign tag (the first, when several are typed). */
export const campaignOf = (tags: string | null | undefined): string | undefined => {
  if (!tags) return undefined;
  try {
    const c = ((JSON.parse(tags) as Tags).campaign ?? "").split(",")[0]!.trim();
    return c || undefined;
  } catch {
    return undefined;
  }
};
/**
 * C1: the DM's combats, one per campaign in session. Each entry is a character of the campaign (monsters come in C2):
 * its initiative (rolled on the player's phone, or set by the DM), its Dexterity modifier for ties. The turn is the
 * key of the entry acting, none before the DM begins; `seq` grows with every change, for the apps polling it.
 */
const encountersReady = new WeakSet<object>();
export async function encountersTable(env: Env): Promise<void> {
  if (encountersReady.has(env.DB)) return;
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS encounters (id TEXT PRIMARY KEY, campaign TEXT NOT NULL UNIQUE, round INTEGER NOT NULL, turn TEXT, entries TEXT NOT NULL, started_at INTEGER NOT NULL, seq INTEGER NOT NULL)",
  ).run();
  // C5b: the combat log (public text for players, the DM's with the numbers) and the summaries of combats ended.
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS combat_log (id TEXT PRIMARY KEY, encounter_id TEXT NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, dm_text TEXT, data TEXT)").run();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS combat_summaries (id TEXT PRIMARY KEY, campaign TEXT NOT NULL, characters TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL, data TEXT NOT NULL)").run();
  encountersReady.add(env.DB);
}
/** E3: made when first needed, like the DM's stat blocks'. */
const looksReady = new WeakSet<object>();
async function looksTable(env: Env): Promise<void> {
  if (looksReady.has(env.DB)) return;
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS looks (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL)").run();
  looksReady.add(env.DB);
}
export async function looksOf(env: Env): Promise<Record<string, Looks>> {
  await looksTable(env);
  const rows = (await env.DB.prepare("SELECT id, data FROM looks").all<{ id: string; data: string }>()).results ?? [];
  return Object.fromEntries(rows.flatMap((r) => { const l = Looks.safeParse(JSON.parse(r.data)); return l.success ? [[r.id, l.data]] : []; }));
}
export interface CombatEntry {
  key: string;
  /** S1: `summon`: those a character summoned, or a companion of theirs: their hit points are on its sheet, not here. */
  kind: "pc" | "monster" | "summon";
  /** S1 (kind summon): whose they are (a character's id), who they are there, and whether they act right after them. */
  summoner?: string;
  members?: { ref: string; name: string }[];
  after?: boolean;
  /** The initiative as their player's app last told it: the DM's correction stands till it's another. */
  rolled?: number | null;
  /** A character (kind pc) and its player. */
  characterId?: string;
  owner?: string;
  name: string;
  init: number | null;
  dex: number | null;
  /** L1: a character sitting out (for now): kept in the order with its initiative, its turns skipped. */
  out?: boolean;
  /**
   * P2: a monster under another name (a doppelganger as someone else). `name` is then what everyone is told, in the
   * order, the log, the asks, the summary and on the tabletop; this is what it really is, for the DM alone.
   */
  trueName?: string;
  // C2: a monster: its creature (the DM's bestiary id, when from one), AC, hit points, conditions, used recharge
  // actions, the group it was added with, how its initiative was rolled; or the DM's own creature's text.
  creature?: string;
  ac?: number;
  hp?: number;
  maxHp?: number;
  /** At full hit points, but its temporary ones took a blow: until it has more of them, or is healed. */
  grazed?: boolean;
  temp?: number;
  conditions?: string[];
  /** M2: effects on it (Bless, Bane, Slow, the DM's own): what they change on its rolls and AC, and rounds left. */
  effects?: MonsterEffect[];
  recharge?: string[];
  group?: string;
  initNote?: string;
  custom?: { text?: string; cr?: number; saves?: Record<string, number>; resist?: string[]; immune?: string[]; vulnerable?: string[]; conditionImmune?: string[]; magicResistance?: boolean };
  // C5: its reaction used this round (back at the start of its turn), Legendary Resistance used (of `lrMax`),
  // legendary actions (`laMax` a round, `laLeft` until its turn), and the spell it concentrates on.
  reactionUsed?: boolean;
  /** E2: its action and bonus action used this turn (back at the start of its next). */
  used?: { action?: boolean; bonus?: boolean };
  lrUsed?: number;
  lrMax?: number;
  laMax?: number;
  laLeft?: number;
  concentration?: string;
  /** Its spells: slots used by level ("slot:3"), and uses of those it has so many times a day ("day:darkness"). */
  spent?: Record<string, number>;
  /** R1: in another creature's form (Polymorph): `creature` and the numbers above are the form's, `was` its own. */
  form?: MonsterForm;
}
interface MonsterForm {
  name: string;
  /** The effect (its id in `effects`) that holds it: either gone, the other is too. */
  effect?: string;
  was: Pick<CombatEntry, "creature" | "custom" | "ac" | "hp" | "maxHp" | "recharge" | "lrMax" | "lrUsed" | "laMax" | "laLeft" | "spent">;
}
const FORM_KEPT = ["creature", "custom", "ac", "hp", "maxHp", "recharge", "lrMax", "lrUsed", "laMax", "laLeft", "spent"] as const;
/** R1: it takes a form: its own numbers are kept (once: a form changed for another keeps the first ones), the form's stand. */
function takeForm(e: CombatEntry, v: Record<string, unknown>): boolean {
  const name = short(v.name, 60);
  const hp = int(v.hp, 1, 5000);
  const ac = int(v.ac, 0, 40);
  if (!name || hp === undefined || ac === undefined || typeof v.creature !== "string" || !CREATURE_ID.test(v.creature)) return false;
  const was = e.form?.was ?? (Object.fromEntries(FORM_KEPT.flatMap((k) => (e[k] === undefined ? [] : [[k, e[k]]]))) as MonsterForm["was"]);
  for (const k of FORM_KEPT) delete e[k];
  Object.assign(e, { creature: v.creature, ac, hp, maxHp: hp, recharge: [] });
  e.form = { name, was, ...(short(v.effect, 60) ? { effect: short(v.effect, 60)! } : {}) };
  return true;
}
/** Back in its own form, with the hit points it had less what the form couldn't take; the effect that held it ends. */
function endForm(e: CombatEntry, over = 0): void {
  if (!e.form) return;
  const { was, effect } = e.form;
  for (const k of FORM_KEPT) delete e[k];
  Object.assign(e, was);
  e.hp = Math.max(0, (was.hp ?? 0) - over);
  if (effect) e.effects = (e.effects ?? []).filter((x) => x.id !== effect);
  delete e.form;
}
/** M2: an effect on a monster: rounds left (counted down at the start of its turn), and its changes. */
interface MonsterEffect {
  id: string;
  name: string;
  rounds?: number;
  from?: string;
  mods?: Record<string, unknown>;
  /** The condition it gives (Hold Person: paralyzed): the chip goes when it ends. */
  condition?: string;
  /** More that go with it as well. */
  also?: string[];
  /** R1: the character who cast it, and whether it lasts only while they concentrate (the DM is told when they stop). */
  by?: string;
  concentration?: boolean;
  /** It ends as this line of the combat starts or ends a turn, for the `n`th time from now (Guiding Bolt: its caster's next turn). */
  until?: { key: string; when: "start" | "end"; n?: number };
  /** Spent by the next attack against it, the next it makes, or its next save: the DM's app takes it off. */
  next?: "against" | "by" | "save";
}
const CREATURE_ID = /^creature:[A-Za-z0-9:_-]{1,100}$/;
const MOD_ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
const MOD_DICE = /^[+−-]?\s*(\d+d\d+|\d+)(\s*[+−-]\s*(\d+d\d+|\d+))*$/;
const MOD_MODES = new Set(["advantage", "disadvantage"]);
/** An effect as the DM's phone sent it, each part checked. */
function effectIn(v: unknown): MonsterEffect | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const name = short(o.name, 60);
  if (!name) return undefined;
  const mods: Record<string, unknown> = {};
  if (o.mods && typeof o.mods === "object" && !Array.isArray(o.mods)) {
    for (const [k, x] of Object.entries(o.mods as Record<string, unknown>)) {
      if (!/^(ac|attack|damage|save|check|dexSave|attackMode|saveMode|checkMode|dexSaveMode|saveModes|checkModes|attackers|resist|immune|vulnerable|speed|note)$/.test(k)) continue;
      // R1: a mode for some abilities' saves or checks (Enlarge: Strength), and damage it resists, is immune or vulnerable to.
      if (k === "saveModes" || k === "checkModes") {
        const by = x && typeof x === "object" && !Array.isArray(x) ? Object.entries(x as Record<string, unknown>).filter(([a, v2]) => MOD_ABILITIES.includes(a) && typeof v2 === "string" && MOD_MODES.has(v2)) : [];
        if (by.length) mods[k] = Object.fromEntries(by);
      } else if (k === "resist" || k === "immune" || k === "vulnerable") {
        const words = Array.isArray(x) ? x.flatMap((w) => (short(w, 80) ? [short(w, 80)!] : [])).slice(0, 14) : [];
        if (words.length) mods[k] = words;
      } else if (k === "ac") {
        const n = int(x, -10, 10);
        if (n !== undefined) mods.ac = n;
      } else if (k === "speed") {
        const n = int(x, -120, 120);
        if (n) mods.speed = n;
      } else if (k.endsWith("Mode") || k === "attackers") {
        if (typeof x === "string" && MOD_MODES.has(x)) mods[k] = x;
      } else if (k === "note") {
        if (short(x, 300)) mods.note = short(x, 300)!;
      } else if (typeof x === "string" && x.length <= 20 && MOD_DICE.test(x.trim())) mods[k] = x.trim();
    }
  }
  const rounds = int(o.rounds, 0, 1000);
  const u = o.until && typeof o.until === "object" ? (o.until as Record<string, unknown>) : undefined;
  const key = short(u?.key, 120);
  const times = int(u?.n, 1, 10);
  const until = key && (u!.when === "start" || u!.when === "end") ? { key, when: u!.when as "start" | "end", ...(times ? { n: times } : {}) } : undefined;
  return { ...(until ? { until } : {}), ...(o.next === "against" || o.next === "by" || o.next === "save" ? { next: o.next } : {}), id: short(o.id, 60) ?? crypto.randomUUID(), name, ...(rounds !== undefined ? { rounds } : {}), ...(short(o.from, 60) ? { from: short(o.from, 60)! } : {}), ...(Object.keys(mods).length ? { mods } : {}), ...(short(o.condition, 40) ? { condition: short(o.condition, 40)! } : {}), ...((also) => (also.length ? { also } : {}))(Array.isArray(o.also) ? o.also.slice(0, 5).flatMap((c) => (short(c, 40) ? [short(c, 40)!] : [])) : []), ...(short(o.by, 100) ? { by: short(o.by, 100)! } : {}), ...(o.concentration === true ? { concentration: true } : {}) };
}
/** The conditions these ended effects leave behind: theirs, unless another still gives one. */
function endedConditions(ended: readonly MonsterEffect[], left: readonly MonsterEffect[]): string[] {
  const all = (x: MonsterEffect) => [...(x.condition ? [x.condition] : []), ...(x.also ?? [])].map((c) => c.toLowerCase());
  const still = new Set(left.flatMap(all));
  return [...new Set(ended.flatMap(all))].filter((c) => !still.has(c));
}
/** A character stopped keeping a spell up: its effects on monsters end, with the conditions and forms they gave. Whose, of what. */
export function letGo(entries: CombatEntry[], character: string, keep: string | undefined): { name: string; what: string[] }[] {
  return entries.flatMap((e) => {
    const over = e.kind === "monster" ? (e.effects ?? []).filter((x) => x.by === character && x.concentration && !heldBy(x, keep)) : [];
    if (!over.length) return [];
    e.effects = e.effects!.filter((x) => !over.includes(x));
    const gone = endedConditions(over, e.effects);
    if (gone.length) e.conditions = (e.conditions ?? []).filter((c) => !gone.includes(c.toLowerCase()));
    if (e.form?.effect && over.some((x) => x.id === e.form!.effect)) endForm(e);
    return [{ name: e.name, what: over.map((x) => x.name) }];
  });
}
/** C5b: a line in a combat's log. */
async function logLine(env: Env, encounter: string, at: number, kind: string, text: string, dmText?: string, data?: unknown): Promise<void> {
  await env.DB.prepare("INSERT INTO combat_log (id, encounter_id, at, kind, text, dm_text, data) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), encounter, at, kind, text.slice(0, 400), dmText ? dmText.slice(0, 800) : null, data ? JSON.stringify(data).slice(0, 2000) : null)
    .run();
}
interface LogRow {
  id: string;
  at: number;
  kind: string;
  text: string;
  dm_text: string | null;
  data: string | null;
}
const logOut = (r: LogRow, dm: boolean) => ({ id: r.id, at: r.at, kind: r.kind, text: r.text, ...(dm && r.dm_text ? { dmText: r.dm_text } : {}), ...(dm && r.data ? { data: JSON.parse(r.data) as unknown } : {}) });
/** One just put on: how many of those turns from now it ends. One whose turn it is now ends this one first. None of that line here: a round. */
function dated(x: MonsterEffect, entries: CombatEntry[], turn: string | null): MonsterEffect {
  if (!x.until || x.until.n) return x;
  if (entries.some((e) => e.key === x.until!.key)) return { ...x, until: { ...x.until, n: x.until.when === "end" && turn === x.until.key ? 2 : 1 } };
  const { until: _, ...rest } = x;
  return { rounds: 1, ...rest };
}
/** The turn has passed from one to another: what lasted till then ends, and the next one's turn starts. */
function turnPassed(entriesJson: string, from: string | null, to: string | null): string {
  const entries = JSON.parse(entriesJson) as CombatEntry[];
  for (const e of entries) {
    if (!e.effects?.some((x) => x.until)) continue;
    const had = e.effects;
    e.effects = had.flatMap((x) => {
      if (!x.until || x.until.key !== (x.until.when === "end" ? from : to)) return [x];
      const n = (x.until.n ?? 1) - 1;
      return n > 0 ? [{ ...x, until: { ...x.until, n } }] : [];
    });
    const gone = endedConditions(had, e.effects);
    if (gone.length) e.conditions = (e.conditions ?? []).filter((c) => !gone.includes(c.toLowerCase()));
  }
  return startTurnOf(JSON.stringify(entries), to);
}
/** C5: a monster's turn starts: its reaction and its legendary actions come back. */
function startTurnOf(entriesJson: string, key: string | null): string {
  const entries = JSON.parse(entriesJson) as CombatEntry[];
  const e = entries.find((x) => x.key === key && x.kind === "monster");
  if (!e) return entriesJson;
  e.reactionUsed = false;
  delete e.used;
  if (e.laMax) e.laLeft = e.laMax;
  // M2: its effects count down; those that run out end.
  if (e.effects?.length) {
    const ended = e.effects.filter((x) => x.rounds !== undefined && x.rounds <= 1);
    e.effects = e.effects.flatMap((x) => (x.rounds === undefined ? [x] : x.rounds > 1 ? [{ ...x, rounds: x.rounds - 1 }] : []));
    // The condition an ended one gave goes too (unless another still gives it).
    const gone = endedConditions(ended, e.effects);
    if (gone.length) e.conditions = (e.conditions ?? []).filter((c) => !gone.includes(c.toLowerCase()));
    // The form it held ends with it.
    if (e.form?.effect && ended.some((x) => x.id === e.form!.effect)) endForm(e);
  }
  return JSON.stringify(entries);
}
/** A monster as players see it: how hurt, never its numbers. */
export function healthState(e: CombatEntry): string {
  const hp = e.hp ?? 0;
  const max = Math.max(1, e.maxHp ?? 1);
  if (hp <= 0) return "down";
  // Only its temporary hit points took it: something got through, and it isn't hurt yet.
  if (hp >= max) return e.grazed ? "grazed" : "unhurt";
  if (hp <= max / 4) return "near death";
  if (hp <= max / 2) return "bloodied";
  return "hurt";
}
const short = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : undefined);
const int = (v: unknown, lo: number, hi: number) => (Number.isInteger(Number(v)) && v !== null && v !== "" && Number(v) >= lo && Number(v) <= hi ? Number(v) : undefined);
/** A monster the DM adds, checked: its name, numbers within reason, the text of their own creature. */
function monsterIn(v: Record<string, unknown>, group: string): CombatEntry | undefined {
  const name = short(v.name, 60);
  const maxHp = int(v.hp, 1, 5000);
  if (!name || maxHp === undefined) return undefined;
  const init = int(v.init, -20, 99);
  const custom = v.custom && typeof v.custom === "object" ? (v.custom as Record<string, unknown>) : undefined;
  const alias = short(v.alias, 60);
  return {
    key: `m:${crypto.randomUUID()}`,
    kind: "monster",
    name: alias || name,
    ...(alias && alias !== name ? { trueName: name } : {}),
    init: init ?? null,
    dex: int(v.dex, -10, 20) ?? null,
    ...(short(v.creature, 120) ? { creature: short(v.creature, 120)! } : {}),
    ac: int(v.ac, 0, 50) ?? 10,
    hp: maxHp,
    maxHp,
    conditions: [],
    recharge: [],
    group,
    ...(short(v.initNote, 60) ? { initNote: short(v.initNote, 60)! } : {}),
    ...(custom ? { custom: customIn(custom) } : {}),
    // C5: Legendary Resistance from its stat block; legendary actions a round, as the DM gives them.
    ...(int(v.lrMax, 1, 10) !== undefined ? { lrMax: int(v.lrMax, 1, 10)!, lrUsed: 0 } : {}),
    ...(int(v.laMax, 1, 10) !== undefined ? { laMax: int(v.laMax, 1, 10)!, laLeft: int(v.laMax, 1, 10)! } : {}),
  };
}
/** A monster in a combat, with that combat's campaign (C3, C4). */
async function monsterInCombat(env: Env, key: string): Promise<{ entry: CombatEntry; campaign: string; id: string } | undefined> {
  await encountersTable(env);
  const rows = (await env.DB.prepare("SELECT * FROM encounters").all<EncounterRow>()).results ?? [];
  for (const r of rows) {
    const entry = (JSON.parse(r.entries) as CombatEntry[]).find((x) => x.key === key);
    if (entry) return { entry, campaign: r.campaign, id: r.id };
  }
  return undefined;
}
/** The DM's own creature's text and what settles players' rolls on it (C4), each part checked. */
function customIn(c: Record<string, unknown>): NonNullable<CombatEntry["custom"]> {
  const words = (v: unknown) => (Array.isArray(v) ? v.flatMap((x) => (short(x, 80) ? [short(x, 80)!] : [])).slice(0, 20) : []);
  const saves = c.saves && typeof c.saves === "object" ? Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].flatMap((a) => { const n = int((c.saves as Record<string, unknown>)[a], -10, 30); return n === undefined ? [] : [[a, n]]; })) : {};
  const out: NonNullable<CombatEntry["custom"]> = {};
  if (short(c.text, 4000)) out.text = short(c.text, 4000)!;
  if (int(Number(c.cr) * 8, 0, 240) !== undefined) out.cr = Number(c.cr);
  if (Object.keys(saves).length) out.saves = saves;
  for (const k of ["resist", "immune", "vulnerable", "conditionImmune"] as const) if (words(c[k]).length) out[k] = words(c[k]);
  if (c.magicResistance === true) out.magicResistance = true;
  return out;
}
export interface EncounterRow {
  id: string;
  campaign: string;
  round: number;
  turn: string | null;
  entries: string;
  started_at: number;
  seq: number;
}
/**
 * The turn order: highest initiative first, then the higher Dexterity, then by name; those not rolled yet last.
 * S1: those that act right after the one who summoned them stand behind them, whatever they rolled.
 */
function combatOrder(entries: CombatEntry[]): CombatEntry[] {
  const follow = (e: CombatEntry) => e.kind === "summon" && !!e.after && entries.some((x) => x.kind === "pc" && x.characterId === e.summoner);
  return byInitiative(entries.filter((e) => !follow(e))).flatMap((e) => [e, ...(e.kind === "pc" ? entries.filter((x) => follow(x) && x.summoner === e.characterId) : [])]);
}
function byInitiative(entries: CombatEntry[]): CombatEntry[] {
  return [...entries].sort((a, b) => (b.init ?? -999) - (a.init ?? -999) || (b.dex ?? -99) - (a.dex ?? -99) || (a.trueName ?? a.name).localeCompare(b.trueName ?? b.name));
}
/**
 * N1: a change to a combat written only if nobody changed it meanwhile (five players rolling initiative together):
 * false, and the caller works it out again on the combat as it is now.
 */
async function writeCombat(env: Env, row: EncounterRow, to: { turn?: string | null; round?: number; entries?: string }): Promise<boolean> {
  const res = await env.DB.prepare("UPDATE encounters SET turn = ?, round = ?, entries = ?, seq = seq + 1 WHERE id = ? AND seq = ?")
    .bind(to.turn === undefined ? row.turn : to.turn, to.round ?? row.round, to.entries ?? row.entries, row.id, row.seq)
    .run();
  return res.meta.changes > 0;
}
/** Tried this many times before giving up (the app says so, and the button can be pressed again). */
const COMBAT_TRIES = 25;
const COMBAT_BUSY = "The combat is changing too fast. Try again.";

/** The next (or previous) turn: past the last one, a new round (before the first, the round before). */
function stepTurn(row: EncounterRow, dir: 1 | -1, skip: (e: CombatEntry) => boolean = () => false): { turn: string | null; round: number } {
  // A monster at 0 hit points has no turn; nor a character sitting out (L1), nor those they summoned.
  const all = JSON.parse(row.entries) as CombatEntry[];
  const order = combatOrder(all).filter((e) => e.key === row.turn || (!skip(e) && (e.kind === "monster" ? (e.hp ?? 0) > 0 : e.kind === "summon" ? !all.some((x) => x.characterId === e.summoner && x.out) : !e.out)));
  if (!order.length) return { turn: null, round: row.round };
  const i = row.turn ? order.findIndex((e) => e.key === row.turn) : -1;
  if (i < 0) return { turn: order[0]!.key, round: row.round };
  const j = i + dir;
  if (j >= order.length) return { turn: order[0]!.key, round: row.round + 1 };
  if (j < 0) return row.round > 1 ? { turn: order[order.length - 1]!.key, round: row.round - 1 } : { turn: order[0]!.key, round: 1 };
  return { turn: order[j]!.key, round: row.round };
}
/** S1: these are out of a combat; the turn of one of them moves on first. */
function without(row: EncounterRow, entries: CombatEntry[], gone: (e: CombatEntry) => boolean): { entries: CombatEntry[]; turn: string | null; round: number } {
  const left = entries.filter((e) => !gone(e));
  const up = entries.find((e) => e.key === row.turn);
  if (!up || !gone(up)) return { entries: left, turn: row.turn, round: row.round };
  const next = stepTurn({ ...row, entries: JSON.stringify(entries) }, 1, (e) => gone(entries.find((x) => x.key === e.key)!));
  return { entries: left, turn: next.turn === up.key ? null : next.turn, round: next.turn === up.key ? row.round : next.round };
}
const BESIDE = /^[A-Za-z0-9_.:/-]{1,100}$/;
/** S1: those beside a character, as its player's app tells them: lines of the turn order (none: it can't be read). */
function summonsIn(v: unknown, pc: CombatEntry, had: CombatEntry[]): CombatEntry[] | undefined {
  if (!Array.isArray(v) || v.length > 20) return undefined;
  const out: CombatEntry[] = [];
  for (const x of v as Record<string, unknown>[]) {
    if (!x || typeof x !== "object" || typeof x.group !== "string" || !BESIDE.test(x.group) || !Array.isArray(x.members)) return undefined;
    const name = short(x.name, 60);
    const members = (x.members as Record<string, unknown>[]).slice(0, 40).flatMap((m) => (m && typeof m.ref === "string" && BESIDE.test(m.ref) && short(m.name, 60) ? [{ ref: m.ref, name: short(m.name, 60)! }] : []));
    const key = `s:${pc.characterId}:${x.group}`;
    if (!name || !members.length || out.some((e) => e.key === key)) return undefined;
    const was = had.find((e) => e.key === key);
    const rolled = int(x.init, -20, 99) ?? null;
    out.push({ key, kind: "summon", summoner: pc.characterId!, ...(pc.owner ? { owner: pc.owner } : {}), name, init: was && was.rolled === rolled ? was.init : rolled, rolled, dex: null, ...(x.after === true ? { after: true } : {}), members });
  }
  return out;
}
/** A combat for the DM: everything; for a player: names, initiatives and whose turn (owners only as "mine"). */
export function encounterOut(row: EncounterRow, viewer?: string) {
  const order = combatOrder(JSON.parse(row.entries) as CombatEntry[]);
  return {
    id: row.id,
    campaign: row.campaign,
    round: row.round,
    turn: row.turn,
    startedAt: row.started_at,
    seq: row.seq,
    order: order.map((e) =>
      viewer === undefined
        ? e
        : e.kind === "monster"
          ? { key: e.key, kind: e.kind, name: e.name, init: e.init, health: healthState(e), ...(against(e) ? { against: against(e) } : {}), ...(e.form ? { formName: e.form.name } : {}) }
          : e.kind === "summon"
            ? { key: e.key, kind: e.kind, summoner: e.summoner, name: e.name, init: e.init, mine: e.owner === viewer, ...(e.after ? { after: true } : {}) }
          : { key: e.key, kind: e.kind, characterId: e.characterId, name: e.name, init: e.init, mine: e.owner === viewer, ...(e.out ? { out: true } : {}) },
    ),
  };
}
interface Clock {
  kind: "normal" | "mithiologio" | "custom";
  custom?: unknown;
  minutes: number;
}
/** A clock as sent by the admin page: a known calendar, whole minutes, a custom calendar of sane size. */
function readClock(v: Record<string, unknown>): Clock | string {
  const kind = v.kind;
  if (kind !== "normal" && kind !== "mithiologio" && kind !== "custom") return "Unknown calendar.";
  const minutes = Number(v.minutes);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1e12) return "The date isn't valid.";
  if (kind === "custom") {
    const c = v.custom as { months?: unknown; weekdays?: unknown } | undefined;
    if (!c || typeof c !== "object" || !Array.isArray(c.months) || !Array.isArray(c.weekdays) || JSON.stringify(c).length > 20000) return "A custom calendar needs its months and weekdays.";
    return { kind, custom: c, minutes };
  }
  return { kind, minutes };
}
/**
 * Messages between the DM and each player: one thread per player's account. A message to several players
 * (or a whole campaign) is one copy in each thread; `about` names that player's own characters it's for.
 */
const messagesReady = new WeakSet<object>();
async function messagesTable(env: Env): Promise<void> {
  if (messagesReady.has(env.DB)) return;
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, player TEXT NOT NULL, from_dm INTEGER NOT NULL, about TEXT, body TEXT NOT NULL, created_at INTEGER NOT NULL, read_at INTEGER)",
  ).run();
  // 29aj: the language it's written in (none: anyone reads it).
  const cols = new Set(((await env.DB.prepare("PRAGMA table_info(messages)").all<{ name: string }>()).results ?? []).map((c) => c.name));
  if (!cols.has("language")) await env.DB.prepare("ALTER TABLE messages ADD COLUMN language TEXT").run();
  messagesReady.add(env.DB);
}
/** A message's language, as sent: a name of at most 40 characters, or none. */
const languageOf = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 40) : null);
interface MessageRow {
  id: string;
  player: string;
  from_dm: number;
  about: string | null;
  body: string;
  created_at: number;
  read_at: number | null;
  language?: string | null;
}
const messageOut = (r: MessageRow) => ({ id: r.id, player: r.player, fromDm: !!r.from_dm, ...(r.about ? { about: r.about } : {}), body: r.body, at: r.created_at, ...(r.read_at ? { readAt: r.read_at } : {}), ...(r.language ? { language: r.language } : {}) });
const MAX_MESSAGE = 4000;
/**
 * The DM's Sending spells to characters: who it seems to come from (the player can't change it), the words,
 * and the player's answer. Each also goes into the player's message thread, so the DM sees the answer there.
 */
async function sendingsTable(env: Env): Promise<void> {
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS sendings (id TEXT PRIMARY KEY, player TEXT NOT NULL, character_id TEXT NOT NULL, character_name TEXT NOT NULL, from_name TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL, reply TEXT, replied_at INTEGER, dm_seen_at INTEGER)",
  ).run();
}
interface SendingRow {
  id: string;
  player: string;
  character_id: string;
  character_name: string;
  from_name: string;
  body: string;
  created_at: number;
  reply: string | null;
  replied_at: number | null;
}
const sendingOut = (r: SendingRow) => ({ id: r.id, character: r.character_id, characterName: r.character_name, from: r.from_name, body: r.body, at: r.created_at, ...(r.replied_at ? { reply: r.reply ?? "", repliedAt: r.replied_at } : {}) });
const MAX_SENDING = 1000;

/** What one party member may do to another's character (spells' effects, damage, healing, a given item, a form). */
const PARTY_OPS = new Set(["addEffect", "removeEffect", "updateEffect", "damage", "heal", "setTempHp", "addItem", "transform", "stabilize", "revive"]);
/**
 * A warlock's talisman uses, spent by whoever wears the talisman (Pact of the Talisman, Protection and Bond of the
 * Talisman): the only resources another party member may spend on a character.
 */
const PARTY_SPENDS = new Set(["pact-of-the-talisman", "protection-of-the-talisman", "bond-of-the-talisman"]);
/** Allowed only on an item the same send gives (its charges used, its state, a player's own item's definition). */
const GIFT_OPS = new Set(["setItem", "useCharge", "setCustomItem"]);
/** Operations that carry a player's private writing: left out of what the rest of the party gets. */
const PRIVATE_OPS = new Set(["addNote", "updateNote", "removeNote", "setStory"]);
/** A party member's character as the others get it: no notes, no story, no roll history. */
function forParty(text: string): unknown {
  const d = JSON.parse(text) as { snapshot?: Record<string, unknown>; ops?: { type?: string }[]; rolls?: unknown };
  const snapshot = { ...(d.snapshot ?? {}) };
  snapshot.notes = [];
  const story = (snapshot.story ?? {}) as Record<string, unknown>;
  snapshot.story = story.calendar ? { calendar: story.calendar } : {};
  return { ...d, snapshot, ops: (d.ops ?? []).filter((o) => !PRIVATE_OPS.has(String(o.type))), rolls: [] };
}
const THREAD_LIMIT = 200;
/** A character's level from its saved data: the starting classes plus levels gained, less levels taken back. */
function levelOf(data: string): number | undefined {
  try {
    const d = JSON.parse(data) as { snapshot?: { classes?: { level?: number }[] }; ops?: { type?: string }[] };
    const base = (d.snapshot?.classes ?? []).reduce((t, c) => t + (c.level ?? 0), 0);
    const ups = (d.ops ?? []).filter((o) => o.type === "levelUp").length - (d.ops ?? []).filter((o) => o.type === "levelDown").length;
    return base + ups || undefined;
  } catch {
    return undefined;
  }
}

export async function handle(req: Request, env: Env, fetcher?: (u: string) => Promise<Response>, now = Date.now(), ctx?: AccessContext): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  // Signing in again: the app's offline copy can't reach Cloudflare's sign-in page, so it sends the browser
  // here (never answered from the offline copy). Access signs the person in first; then back to the app.
  if (path === "/api/signin") return new Response(null, { status: 302, headers: { location: "/", "cache-control": "no-store" } });
  const u = await who(req, env, fetcher, ctx);

  // The app itself (static files): only for allowed accounts.
  if (!path.startsWith("/api/")) {
    if (u instanceof Response) {
      if (u.status === 401) return u;
      return new Response(
        `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>No access</title><body style="font-family:system-ui;padding:24px;max-width:520px;margin:auto;background:#111;color:#eee"><h1>No access yet</h1><p>You're signed in, but this Google account isn't on the list. Ask your DM to add it, then reload this page.</p>`,
        { status: 403, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
      );
    }
    if (!env.ASSETS) return new Response("Not found", { status: 404 });
    const page = await env.ASSETS.fetch(req);
    if (!page.headers.get("content-type")?.includes("text/html")) return page;
    // Inside another page only on the tabletop: nobody else's can put it under someone's clicks.
    const out = new Response(page.body, page);
    // Its own thread beside the tabletop's map, where the browser gives one: neither holds the other up.
    out.headers.set("origin-agent-cluster", "?1");
    out.headers.set("content-security-policy", `frame-ancestors 'self'${env.TABLETOP_URL ? ` ${new URL(env.TABLETOP_URL).origin}` : ""}`);
    return out;
  }
  if (u instanceof Response) return u;
  return answer(req, env, u, now);
}

/** What someone signed in and allowed asks of the API. The tabletop's bridge comes in here too (vtt.ts): the same checks, the same code. */
export async function answer(req: Request, env: Env, u: Who, now = Date.now()): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  // Who am I, and how many characters can I keep?
  if (path === "/api/me" && req.method === "GET") {
    return json({ email: u.email, admin: u.admin, limit: await limitOf(env, u), count: await countOf(env, u.email) });
  }

  // The DM's campaign clocks for my characters (for the admin: every tagged character's), by character id.
  if (path === "/api/clocks" && req.method === "GET") {
    await tagsTable(env);
    await clocksTable(env);
    const rows = u.admin
      ? await env.DB.prepare("SELECT c.id, t.tags FROM characters c JOIN character_tags t ON t.id = c.id").all<{ id: string; tags: string }>()
      : await env.DB.prepare("SELECT c.id, t.tags FROM characters c JOIN character_tags t ON t.id = c.id WHERE c.owner = ?").bind(u.email).all<{ id: string; tags: string }>();
    const clocks = new Map(((await env.DB.prepare("SELECT name, clock FROM campaign_clocks").all<{ name: string; clock: string }>()).results ?? []).map((r) => [r.name, JSON.parse(r.clock) as Clock]));
    const out: Record<string, Clock> = {};
    for (const r of rows.results ?? []) {
      const clock = clocks.get(campaignOf(r.tags) ?? "");
      if (clock) out[r.id] = clock;
    }
    return json({ clocks: out });
  }

  // My messages with the DM (a player's thread): the latest ones, oldest first.
  if (path === "/api/messages" && !u.admin) {
    await messagesTable(env);
    if (req.method === "GET") {
      const rows = await env.DB.prepare("SELECT * FROM (SELECT *, rowid AS seq FROM messages WHERE player = ? ORDER BY created_at DESC, rowid DESC LIMIT ?) ORDER BY created_at, seq").bind(u.email, THREAD_LIMIT).all<MessageRow>();
      return json({ messages: (rows.results ?? []).map(messageOut) });
    }
    if (req.method === "POST") {
      const body = await readBody(req);
      if (!body.ok) return body.res;
      // Read up to here: the DM's messages are marked read.
      if (body.value.read === true) {
        await env.DB.prepare("UPDATE messages SET read_at = ? WHERE player = ? AND from_dm = 1 AND read_at IS NULL").bind(now, u.email).run();
        return json({ read: true });
      }
      const text = typeof body.value.body === "string" ? body.value.body.trim() : "";
      if (!text) return fail(400, "The message is empty.");
      if (text.length > MAX_MESSAGE) return fail(400, `At most ${MAX_MESSAGE} characters.`);
      const id = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO messages (id, player, from_dm, about, body, created_at, language) VALUES (?, ?, 0, NULL, ?, ?, ?)").bind(id, u.email, text, now, languageOf(body.value.language)).run();
      return json({ id, at: now }, 201);
    }
    return fail(405, "Not allowed.");
  }

  // Sendings from the DM to my characters, not answered yet.
  if (path === "/api/sendings" && req.method === "GET") {
    await sendingsTable(env);
    const rows = await env.DB.prepare("SELECT * FROM sendings WHERE player = ? AND replied_at IS NULL ORDER BY created_at, rowid").bind(u.email).all<SendingRow>();
    return json({ sendings: (rows.results ?? []).map(sendingOut) });
  }
  const sd = /^\/api\/sendings\/([A-Za-z0-9_-]{1,100})$/.exec(path);
  if (sd && req.method === "POST") {
    await sendingsTable(env);
    const row = await env.DB.prepare("SELECT * FROM sendings WHERE id = ?").bind(sd[1]!).first<SendingRow>();
    if (!row || row.player !== u.email) return fail(404, "No such Sending.");
    if (row.replied_at) return json({ id: row.id, already: true });
    const body = await readBody(req);
    if (!body.ok) return body.res;
    const reply = typeof body.value.reply === "string" ? body.value.reply.trim().slice(0, MAX_SENDING) : "";
    await env.DB.prepare("UPDATE sendings SET reply = ?, replied_at = ? WHERE id = ?").bind(reply, now, row.id).run();
    if (reply) {
      await messagesTable(env);
      await env.DB.prepare("INSERT INTO messages (id, player, from_dm, about, body, created_at) VALUES (?, ?, 0, ?, ?, ?)").bind(crypto.randomUUID(), u.email, row.character_name, `✦ Answer to the Sending from ${row.from_name}: ${reply}`, now).run();
    }
    return json({ id: row.id, replied: true });
  }

  // My campaigns' other characters (each with which of mine shares its campaign), for targeting them.
  if (path === "/api/party" && req.method === "GET") {
    await tagsTable(env);
    const rows = (await env.DB.prepare("SELECT c.id, c.owner, c.name, c.version, t.tags FROM characters c JOIN character_tags t ON t.id = c.id").all<{ id: string; owner: string; name: string; version: number; tags: string }>()).results ?? [];
    // N1: `?known=<id>:<version>,…`: what the app has; those still at that version come without their data (it asks often).
    const known = new Map((url.searchParams.get("known") ?? "").split(",").flatMap((x) => (/^[A-Za-z0-9_-]+:\d+$/.test(x) ? [[x.slice(0, x.lastIndexOf(":")), Number(x.slice(x.lastIndexOf(":") + 1))] as [string, number]] : [])));
    // The DM sees every campaign: any character they open has its party.
    const mine = u.admin ? rows : rows.filter((r) => r.owner === u.email);
    const active = await activeCampaigns(env);
    const peaceful = await peacefulCampaigns(env);
    const party = [];
    for (const r of rows) {
      if (!u.admin && r.owner === u.email) continue;
      const camp = campaignOf(r.tags);
      const with_ = mine.filter((m) => m.id !== r.id && camp && campaignOf(m.tags) === camp).map((m) => m.id);
      // (The DM has each of them, one alone in its campaign too.)
      if (!with_.length && !(u.admin && camp)) continue;
      const full = known.get(r.id) === r.version ? undefined : await env.DB.prepare("SELECT data, version FROM characters WHERE id = ?").bind(r.id).first<{ data: string; version: number }>();
      if (full === null) continue;
      party.push({ id: r.id, name: r.name, version: full?.version ?? r.version, with: with_, ...(full ? { data: forParty(full.data) } : {}), ...(u.admin ? { campaign: camp, owner: r.owner } : {}), active: !!camp && active.has(camp), friendlyFire: !camp || !peaceful.has(camp) });
    }
    return json({ party });
  }
  // A change to a party member's character from one of mine in the same campaign: added to its log.
  const pt = /^\/api\/party\/([A-Za-z0-9_-]{1,100})$/.exec(path);
  if (pt && req.method === "POST") {
    const body = await readBody(req);
    if (!body.ok) return body.res;
    await tagsTable(env);
    const fromId = String(body.value.from ?? "");
    const from = await env.DB.prepare("SELECT c.id, c.owner, c.name, t.tags FROM characters c LEFT JOIN character_tags t ON t.id = c.id WHERE c.id = ?").bind(fromId).first<{ id: string; owner: string; name: string; tags: string | null }>();
    if (!from || (from.owner !== u.email && !u.admin)) return fail(403, "That isn't your character.");
    const target = await env.DB.prepare("SELECT c.id, c.owner, c.name, c.data, c.version, t.tags FROM characters c LEFT JOIN character_tags t ON t.id = c.id WHERE c.id = ?").bind(pt[1]!).first<Row & { tags: string | null }>();
    const camp = campaignOf(from.tags);
    if (!target || !camp || campaignOf(target.tags) !== camp) return fail(403, "That character isn't in your campaign.");
    const raw = Array.isArray(body.value.ops) ? (body.value.ops as unknown[]) : [];
    // Out of session only an ending goes through (a concentration spell's effect ending on them).
    if (!(await activeCampaigns(env)).has(camp) && !raw.every((o) => (o as { type?: unknown })?.type === "removeEffect")) return fail(403, NOT_IN_SESSION, { code: "not-in-session" });
    if (!raw.length || raw.length > 10) return fail(400, "Nothing to send.");
    // Items this send gives: only they can be set up further (their charges, their state).
    const given = new Set(
      raw.flatMap((o) => {
        const op = o as { type?: unknown; payload?: { instanceId?: unknown } };
        return (op.type === "addItem" || op.type === "setCustomItem") && typeof op.payload?.instanceId === "string" ? [op.payload.instanceId] : [];
      }),
    );
    // A player's own item given: a new one to them, never a change to an item of theirs.
    for (const o of raw) {
      const op = o as { type?: unknown; payload?: { item?: { id?: unknown } } };
      if (op.type === "setCustomItem" && (typeof op.payload?.item?.id !== "string" || target.data.includes(JSON.stringify(op.payload.item.id)))) return fail(400, "That item is already theirs.");
    }
    const ops = [];
    for (const o of raw) {
      const op = o as { id?: unknown; at?: unknown; type?: unknown; payload?: unknown };
      if (typeof op.id !== "string" || op.id.length > 100 || typeof op.at !== "string" || op.at.length > 60 || !(PARTY_OPS.has(String(op.type)) || (GIFT_OPS.has(String(op.type)) && given.has(String((op.payload as { instanceId?: unknown } | undefined)?.instanceId))) || (op.type === "spendResource" && PARTY_SPENDS.has(String((op.payload as { resource?: unknown } | undefined)?.resource)))) || !op.payload || typeof op.payload !== "object" || Array.isArray(op.payload))
        return fail(400, "That change can't be sent to another character.");
      // Who it came from is the server's to say.
      ops.push({ id: op.id, characterId: target.id, at: op.at, author: `party:${from.name}`, type: op.type, payload: op.payload });
    }
    // Added to the newest copy; another save in between: read again and add again.
    let row: (Row & { tags: string | null }) | null = target;
    for (let tries = 0; tries < 3 && row; tries++) {
      const data = JSON.parse(row.data) as { ops?: { id: string }[] };
      const known = new Set((data.ops ?? []).map((o) => o.id));
      const next = { ...data, ops: [...(data.ops ?? []), ...ops.filter((o) => !known.has(o.id))] };
      const res = await env.DB.prepare("UPDATE characters SET data = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?").bind(JSON.stringify(next), now, row.id, row.version).run();
      if (res.meta.changes) return json({ id: row.id, version: row.version + 1 });
      row = await env.DB.prepare("SELECT c.id, c.owner, c.name, c.data, c.version, t.tags FROM characters c LEFT JOIN character_tags t ON t.id = c.id WHERE c.id = ?").bind(row.id).first<Row & { tags: string | null }>();
    }
    return fail(409, "It kept changing; try again.");
  }

  // Asks between party members: a save to make (Sacred Flame) or an attack to answer with a reaction (Shield),
  // with 20 seconds to answer. The target's player answers; past the time, the caster's app rolls for them.
  if (path === "/api/asks" && req.method === "POST") {
    const body = await readBody(req);
    if (!body.ok) return body.res;
    await tagsTable(env);
    await asksTable(env, now);
    const fromId = String(body.value.from ?? "");
    const targetId = String(body.value.target ?? "");
    // C3: the DM's monster in a combat ("m:<id>"): asked by the DM, of a character in that combat's campaign.
    let from: { id: string; owner: string; name: string; tags: string | null } | null = null;
    if (HAZARD_ID.test(fromId)) {
      // E7: an area on the tabletop's map (a cloud, a trap): the DM's, for the campaign it says.
      if (!u.admin) return fail(403, "Only the DM's areas ask for a save.");
      from = { id: fromId, owner: u.email, name: short(body.value.name, 60) ?? "The map", tags: JSON.stringify({ campaign: String(body.value.campaign ?? "") }) };
    } else if (fromId.startsWith("m:")) {
      if (!u.admin) return fail(403, "Only the DM's monsters attack from a combat.");
      const mon = await monsterInCombat(env, fromId);
      if (!mon || mon.entry.kind !== "monster") return fail(404, "That monster isn't in a combat.");
      // Its campaign stands for its tags (it fights for that campaign).
      from = { id: fromId, owner: u.email, name: mon.entry.name, tags: JSON.stringify({ campaign: mon.campaign }) };
    } else from = await env.DB.prepare("SELECT c.id, c.owner, c.name, t.tags FROM characters c LEFT JOIN character_tags t ON t.id = c.id WHERE c.id = ?").bind(fromId).first<{ id: string; owner: string; name: string; tags: string | null }>();
    if (!from || (from.owner !== u.email && !u.admin)) return fail(403, "That isn't your character.");
    // C4: a character's attack, spell or damage on a monster in their campaign's combat: the DM settles it.
    let target: { id: string; owner: string; name: string; tags: string | null } | null = null;
    if (targetId.startsWith("m:")) {
      // One monster's breath catches another: a save, which the DM settles as any other on it.
      if (HAZARD_ID.test(from.id) || (from.id.startsWith("m:") && body.value.kind !== "save")) return fail(400, "A monster asks another for a save, nothing else.");
      const mon = await monsterInCombat(env, targetId);
      if (!mon || mon.entry.kind !== "monster") return fail(404, "That monster isn't in a combat.");
      if ((mon.entry.hp ?? 0) <= 0) return fail(409, `${mon.entry.name} is down.`);
      target = { id: targetId, owner: "dm", name: mon.entry.name, tags: JSON.stringify({ campaign: mon.campaign }) };
    } else target = await env.DB.prepare("SELECT c.id, c.owner, c.name, t.tags FROM characters c LEFT JOIN character_tags t ON t.id = c.id WHERE c.id = ?").bind(targetId).first<{ id: string; owner: string; name: string; tags: string | null }>();
    const camp = campaignOf(from.tags);
    if (!target || target.id === from.id || !camp || campaignOf(target.tags) !== camp) return fail(403, "That character isn't in your campaign.");
    if (!(await activeCampaigns(env)).has(camp)) return fail(403, NOT_IN_SESSION, { code: "not-in-session" });
    const kind = body.value.kind;
    const ask = body.value.body;
    // A monster asks for an attack's answer, a save, damage's answer, or a party member's help for the one it attacks.
    if (HAZARD_ID.test(from.id) && ((kind !== "save" && kind !== "boon") || target.id.startsWith("m:"))) return fail(400, "An area asks a character for a save, nothing else.");
    // A monster asks for a summoned creature's save too: of its player, who rolls for it.
    if (kind === "boon" && !HAZARD_ID.test(from.id) && !(from.id.startsWith("m:") && !target.id.startsWith("m:") && ask && typeof ask === "object" && (ask as { save?: unknown }).save)) return fail(400, "Only the map asks for that.");
    if (from.id.startsWith("m:") && kind !== "attack" && kind !== "save" && kind !== "damage" && kind !== "help" && kind !== "boon") return fail(400, "Only an attack, a save, damage or a helper's reaction goes from a monster.");
    if (target.id.startsWith("m:") && kind !== "attack" && kind !== "save" && kind !== "damage") return fail(400, "Only an attack, a save or damage goes between a character and a monster.");
    // Friendly fire off: an attack or forced save from one character on another is refused, the DM's own characters'
    // too (L2); a monster's isn't, nor one on a monster.
    if ((kind === "attack" || kind === "save") && !from.id.startsWith("m:") && !target.id.startsWith("m:") && (await peacefulCampaigns(env)).has(camp)) return fail(403, NO_FRIENDLY_FIRE, { code: "no-friendly-fire" });
    if ((kind !== "save" && kind !== "attack" && kind !== "damage" && kind !== "notice" && kind !== "help" && kind !== "boon") || !ask || typeof ask !== "object" || Array.isArray(ask) || JSON.stringify(ask).length > MAX_ASK) return fail(400, "That can't be asked.");
    const id = crypto.randomUUID();
    // A helper's moment to step in is short (12 seconds from when their prompt appears), so the attack isn't held up;
    // until it appears, only long enough for their app to fetch it.
    // A summoned creature's save waits behind its player's own, asked at the same time: longer.
    const deadline = now + (kind === "help" ? HELP_REACH_SECONDS : kind === "boon" && !HAZARD_ID.test(from.id) ? 60 : ASK_SECONDS) * 1000;
    // Moves made already (the attack roll, when there was nothing to ask before it), stamped here.
    const first = Array.isArray(body.value.moves) ? (body.value.moves as unknown[]).slice(0, 3).map((m) => ({ ...(m as object), side: "from", at: now })) : [];
    const moves = JSON.stringify(first);
    if (moves.length > MAX_ASK) return fail(400, "That can't be asked.");
    // Whose turn it starts on: the target's, or the asker's own (it rolls next: a window that had nothing for the target).
    const firstTurn = body.value.turn === "from" ? "from" : "target";
    await env.DB.prepare(
      "INSERT INTO party_asks (id, from_id, from_name, from_owner, target_id, target_name, target_owner, kind, body, created_at, deadline, target_seen, from_seen, turn, moves, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, 0)",
    )
      .bind(id, from.id, from.name, from.owner, target.id, target.name, target.owner, kind, JSON.stringify(ask), now, deadline, firstTurn, moves)
      .run();
    // A notice (a repeat save made against the caster's spell): nothing to answer, only to see.
    if (kind === "notice") {
      await env.DB.prepare("UPDATE party_asks SET turn = 'done', answer = ?, answered_at = ?, answered_by = 'from', from_seen = 1 WHERE id = ?").bind(JSON.stringify({ used: [] }), now, id).run();
      const row = await env.DB.prepare("SELECT * FROM party_asks WHERE id = ?").bind(id).first<AskRow>();
      return json({ ask: askOut(row!) }, 201);
    }
    return json({ ask: askOut({ id, from_id: from.id, from_name: from.name, from_owner: from.owner, target_id: target.id, target_name: target.name, target_owner: target.owner, kind, body: JSON.stringify(ask), created_at: now, deadline, answer: null, answered_at: null, answered_by: null, target_seen: 0, from_seen: 0, turn: firstTurn, moves, seq: 0 }) }, 201);
  }
  // Asks to my characters and from them that their side hasn't dealt with yet (the DM: every campaign's).
  if (path === "/api/asks" && req.method === "GET") {
    await asksTable(env, now);
    const since = now - 2 * DAY_MS;
    await tagsTable(env);
    // Both asked at once: an open app asks this every few seconds, and waits for it.
    const theirs = env.DB.prepare("SELECT c.id, c.owner, c.version, t.tags FROM characters c LEFT JOIN character_tags t ON t.id = c.id").all<{ id: string; owner: string; version: number; tags: string | null }>();
    const rows = u.admin
      ? await env.DB.prepare("SELECT * FROM party_asks WHERE created_at > ? AND (target_seen = 0 OR from_seen = 0) ORDER BY created_at").bind(since).all<AskRow>()
      : await env.DB.prepare("SELECT * FROM party_asks WHERE created_at > ? AND (target_seen = 0 OR from_seen = 0) AND ((target_owner = ? AND target_seen = 0) OR (from_owner = ? AND from_seen = 0)) ORDER BY created_at").bind(since, u.email, u.email).all<AskRow>();
    // The versions of my characters and my party's (the admin: every one): a device that is behind syncs at once,
    // so a change a party member sent shows on all my devices within seconds, not at the next sync.
    const all = (await theirs).results ?? [];
    const mine = new Set(all.filter((r) => r.owner === u.email).map((r) => campaignOf(r.tags)).filter((c): c is string => !!c));
    const versions: Record<string, number> = {};
    for (const r of all) if (u.admin || r.owner === u.email || mine.has(campaignOf(r.tags) ?? "")) versions[r.id] = r.version;
    return json({ asks: (rows.results ?? []).map(askOut), now, versions });
  }
  const ak = /^\/api\/asks\/([A-Za-z0-9_-]{1,100})\/(answer|seen|move|start)$/.exec(path);
  if (ak && req.method === "POST") {
    const body = await readBody(req);
    if (!body.ok) return body.res;
    await asksTable(env, now);
    const row = await env.DB.prepare("SELECT * FROM party_asks WHERE id = ?").bind(ak[1]!).first<AskRow>();
    if (!row) return fail(404, "No such ask.");
    const isTarget = row.target_owner === u.email || u.admin;
    const isFrom = row.from_owner === u.email || u.admin;
    const side = body.value.side === "from" ? "from" : "target";
    if (side === "target" ? !isTarget : !isFrom) return fail(403, "That isn't yours to answer.");
    // A helper's prompt has appeared: their 12 seconds start now (once; not after the time to show it is up).
    if (ak[2] === "start") {
      if (row.kind !== "help" || side !== "target") return fail(400, "Only a helper's prompt starts its time.");
      if (!row.answer && (row.seq ?? 0) === 0 && now < row.deadline) {
        await env.DB.prepare("UPDATE party_asks SET deadline = ?, seq = 1 WHERE id = ? AND seq = 0 AND answer IS NULL").bind(now + HELP_SECONDS * 1000, row.id).run();
      }
      const after = await env.DB.prepare("SELECT * FROM party_asks WHERE id = ?").bind(row.id).first<AskRow>();
      return json({ ask: askOut(after!) });
    }
    if (ak[2] === "seen") {
      await env.DB.prepare(`UPDATE party_asks SET ${side === "target" ? "target_seen" : "from_seen"} = 1 WHERE id = ?`).bind(row.id).run();
      return json({ id: row.id, seen: side });
    }
    // A move in the exchange: by the side whose turn it is (or, once its time is up, by the other side's app for it,
    // while the campaign is in session). `next`: whose turn follows, or "done" with the final answer.
    if (ak[2] === "move") {
      const turn = row.answer ? "done" : (row.turn ?? "target");
      if (turn === "done") return json({ ask: askOut(row), accepted: false });
      const seq = Number(body.value.seq);
      if (seq !== (row.seq ?? 0)) return json({ ask: askOut(row), accepted: false });
      const forOther = turn !== side;
      // C4: a monster's side is the DM's to settle (hit or miss, its save), however long it takes.
      if (forOther && turn === "target" && row.target_id.startsWith("m:") && !u.admin) return fail(409, "The DM settles it.");
      if (forOther) {
        if (now < row.deadline) return fail(409, "It's their turn: they still have time.");
        await tagsTable(env);
        const t = await env.DB.prepare("SELECT tags FROM character_tags WHERE id = ?").bind(row.target_id).first<{ tags: string }>();
        const camp = campaignOf(t?.tags);
        if (!camp || !(await activeCampaigns(env)).has(camp)) return fail(403, NOT_IN_SESSION, { code: "not-in-session" });
      }
      const move = body.value.move;
      const next = body.value.next;
      if (!move || typeof move !== "object" || Array.isArray(move) || (next !== "target" && next !== "from" && next !== "done")) return fail(400, "That isn't a move.");
      const list = row.moves ? (JSON.parse(row.moves) as unknown[]) : [];
      if (list.length >= MAX_MOVES) return fail(400, "Too many moves.");
      const moves = JSON.stringify([...list, { ...(move as object), side: turn, at: now, ...(forOther ? { auto: true } : {}) }]);
      const answer = next === "done" ? JSON.stringify(body.value.answer ?? {}) : null;
      if (moves.length > MAX_ASK * 4 || (answer && answer.length > MAX_ASK)) return fail(400, "That move is too long.");
      const res = await env.DB.prepare(
        `UPDATE party_asks SET moves = ?, seq = seq + 1, turn = ?, deadline = ?${answer ? `, answer = ?, answered_at = ?, answered_by = ?, ${side === "target" ? "target_seen" : "from_seen"} = 1` : ""} WHERE id = ? AND seq = ? AND answer IS NULL`,
      )
        .bind(...[moves, next, next === "done" ? row.deadline : now + ASK_SECONDS * 1000, ...(answer ? [answer, now, side] : []), row.id, seq])
        .run();
      const after = await env.DB.prepare("SELECT * FROM party_asks WHERE id = ?").bind(row.id).first<AskRow>();
      return json({ ask: askOut(after!), accepted: !!res.meta.changes });
    }
    if (side === "from" && row.target_id.startsWith("m:") && !u.admin) return fail(409, "The DM settles it.");
    // The caster's app answers only once the time is up (it rolls for a player who didn't).
    if (side === "from" && now < row.deadline) return fail(409, "There's still time for them to answer.");
    // The caster's app rolls for them only while the campaign is in session.
    if (side === "from") {
      await tagsTable(env);
      const t = await env.DB.prepare("SELECT tags FROM character_tags WHERE id = ?").bind(row.target_id).first<{ tags: string }>();
      const camp = campaignOf(t?.tags);
      if (!camp || !(await activeCampaigns(env)).has(camp)) return fail(403, NOT_IN_SESSION, { code: "not-in-session" });
    }
    const answer = body.value.answer;
    if (!answer || typeof answer !== "object" || Array.isArray(answer) || JSON.stringify(answer).length > MAX_ASK) return fail(400, "That isn't an answer.");
    // A helper's reaction (Interception, Protection): the first one used in its group counts; another is too late.
    // So is one sent after its time (a little leeway for the network): the attack has moved on.
    if (row.kind === "help" && side === "target" && (answer as { use?: unknown }).use && now > row.deadline + HELP_GRACE_MS) {
      await env.DB.prepare("UPDATE party_asks SET answer = ?, answered_at = ?, answered_by = 'target', turn = 'done', target_seen = 1 WHERE id = ? AND answer IS NULL").bind(JSON.stringify({ used: [], late: true }), now, row.id).run();
      const after = await env.DB.prepare("SELECT * FROM party_asks WHERE id = ?").bind(row.id).first<AskRow>();
      return json({ ask: askOut(after!), accepted: false, late: true });
    }
    if (row.kind === "help" && (answer as { use?: unknown }).use) {
      const group = (JSON.parse(row.body) as { group?: unknown }).group;
      const won = (await env.DB.prepare("SELECT id, body, answer FROM party_asks WHERE kind = 'help' AND answer IS NOT NULL AND created_at > ?").bind(now - 3600_000).all<{ id: string; body: string; answer: string }>()).results ?? [];
      if (typeof group === "string" && won.some((w) => w.id !== row.id && (JSON.parse(w.body) as { group?: unknown }).group === group && (JSON.parse(w.answer) as { use?: unknown }).use)) {
        await env.DB.prepare("UPDATE party_asks SET answer = ?, answered_at = ?, answered_by = 'target', turn = 'done', target_seen = 1 WHERE id = ? AND answer IS NULL").bind(JSON.stringify({ used: [], late: true }), now, row.id).run();
        const after = await env.DB.prepare("SELECT * FROM party_asks WHERE id = ?").bind(row.id).first<AskRow>();
        return json({ ask: askOut(after!), accepted: false, late: true });
      }
    }
    // The first answer counts: the player's or the caster's app, whichever comes first.
    const res = await env.DB.prepare(`UPDATE party_asks SET answer = ?, answered_at = ?, answered_by = ?, turn = 'done', seq = seq + 1, ${side === "target" ? "target_seen" : "from_seen"} = 1 WHERE id = ? AND answer IS NULL`)
      .bind(JSON.stringify(answer), now, side, row.id)
      .run();
    const after = await env.DB.prepare("SELECT * FROM party_asks WHERE id = ?").bind(row.id).first<AskRow>();
    return json({ ask: askOut(after!), accepted: !!res.meta.changes });
  }

  // My characters (the admin's own too).
  if (path === "/api/characters" && req.method === "GET") {
    const rows = await env.DB.prepare("SELECT id, owner, name, data, version, updated_at FROM characters WHERE owner = ? ORDER BY updated_at DESC").bind(u.email).all<Row>();
    return json({ characters: (rows.results ?? []).map((r) => ({ ...summary(r), data: JSON.parse(r.data) as unknown })) });
  }

  const one = /^\/api\/characters\/([A-Za-z0-9_-]{1,100})$/.exec(path);
  if (one) {
    const id = one[1]!;
    const row = await env.DB.prepare("SELECT id, owner, name, version, updated_at FROM characters WHERE id = ?").bind(id).first<Omit<Row, "data">>();
    // Someone else's character: not yours to read, change or delete. The DM (the admin) may open and change
    // a player's character in place (it stays the player's); deleting stays with the owner or the admin page.
    if (row && row.owner !== u.email && !(u.admin && (req.method === "GET" || req.method === "PUT"))) return fail(403, "That character belongs to another account.");

    if (req.method === "GET") {
      if (!row) return fail(404, "No such character.");
      const full = await env.DB.prepare("SELECT data FROM characters WHERE id = ?").bind(id).first<{ data: string }>();
      return json({ ...summary(row), data: JSON.parse(full!.data) as unknown });
    }

    if (req.method === "PUT") {
      const body = await readBody(req);
      if (!body.ok) return body.res;
      const { data, name, baseVersion } = body.value as { data?: unknown; name?: unknown; baseVersion?: unknown };
      if (!data || typeof data !== "object") return fail(400, "Missing the character's data.");
      if ((data as { id?: unknown }).id !== id) return fail(400, "The character's id doesn't match the address.");
      const label = typeof name === "string" ? name.slice(0, 120) : "";
      const text = JSON.stringify(data);
      if (!row) {
        // A new character (created or imported): blocked past the limit; the admin has none.
        const limit = await limitOf(env, u);
        const atLimit = async () => {
          const count = await countOf(env, u.email);
          return fail(403, `You've reached your limit of ${limit} characters. Ask your DM for more.`, { limit, count, code: "limit" });
        };
        if (limit !== null && (await countOf(env, u.email)) >= limit) return atLimit();
        // The count is checked again in the same statement, so two devices saving at once can't pass it together.
        const res =
          limit === null
            ? await env.DB.prepare("INSERT INTO characters (id, owner, name, data, version, updated_at) VALUES (?, ?, ?, ?, 1, ?)").bind(id, u.email, label, text, now).run()
            : await env.DB.prepare("INSERT INTO characters (id, owner, name, data, version, updated_at) SELECT ?, ?, ?, ?, 1, ? WHERE (SELECT COUNT(*) FROM characters WHERE owner = ?) < ?")
                .bind(id, u.email, label, text, now, u.email, limit)
                .run();
        if (!res.meta.changes) return atLimit();
        return json({ id, version: 1, updatedAt: now }, 201);
      }
      // Campaign gifts and background extras are the DM's to give: a player's save can't add one (only the admin's
      // changes may; the ones already saved come back unchanged with every save).
      if (!u.admin) {
        const was = await env.DB.prepare("SELECT data FROM characters WHERE id = ?").bind(id).first<{ data: string }>();
        const had = new Set(((JSON.parse(was?.data ?? "{}") as { ops?: { id?: string }[] }).ops ?? []).map((o) => o.id));
        const gift = ((data as { ops?: { id?: string; type?: string; payload?: { on?: boolean } }[] }).ops ?? []).find((o) => o.type === "setExtraFeature" && o.payload?.on && !had.has(o.id));
        if (gift) return fail(403, "Only your DM can give a campaign gift or a background extra.");
      }
      // Saved from an older copy than the one here (another device saved in between): the newer one is sent back.
      if (typeof baseVersion !== "number" || baseVersion !== row.version) {
        const full = await env.DB.prepare("SELECT data FROM characters WHERE id = ?").bind(id).first<{ data: string }>();
        return fail(409, "Changed on another device since.", { current: { ...summary(row), data: JSON.parse(full!.data) as unknown } });
      }
      const res = await env.DB.prepare("UPDATE characters SET name = ?, data = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?").bind(label, text, now, id, row.version).run();
      if (!res.meta.changes) return fail(409, "Changed on another device since.");
      return json({ id, version: row.version + 1, updatedAt: now });
    }

    if (req.method === "DELETE") {
      // Deleted for good (the app downloads its file first).
      if (!row) return json({ id, deleted: false });
      await env.DB.prepare("DELETE FROM characters WHERE id = ?").bind(id).run();
      return json({ id, deleted: true });
    }
    return fail(405, "Not allowed.");
  }

  // L5: the sessions of my characters' campaigns, newest first: public notes only (the DM's notes stay the DM's).
  // L7: the DM gets every campaign (its members, drafts and the DM's notes too). `?v=` is what the app has: the
  // same still, and only that is said (the app asks often, and recaps are long).
  if (path === "/api/sessions" && req.method === "GET") {
    await tagsTable(env);
    await sessionsTable(env);
    const all = u.admin
      ? await env.DB.prepare("SELECT c.id, c.name, t.tags FROM characters c JOIN character_tags t ON t.id = c.id ORDER BY c.name").all<{ id: string; name: string; tags: string }>()
      : await env.DB.prepare("SELECT c.id, c.name, t.tags FROM characters c JOIN character_tags t ON t.id = c.id WHERE c.owner = ? ORDER BY c.name").bind(u.email).all<{ id: string; name: string; tags: string }>();
    const members = (all.results ?? []).flatMap((r) => {
      const camp = campaignOf(r.tags);
      return camp ? [{ id: r.id, name: r.name, camp }] : [];
    });
    const light = (await env.DB.prepare(`SELECT id, campaign, updated_at FROM campaign_sessions${u.admin ? "" : " WHERE draft = 0"} ORDER BY id`).all<{ id: string; campaign: string; updated_at: number }>()).results ?? [];
    const camps = [...new Set([...members.map((m) => m.camp), ...(u.admin ? light.map((r) => r.campaign) : [])])].sort((a, b) => a.localeCompare(b));
    const about = JSON.stringify([u.admin, members, light.filter((r) => camps.includes(r.campaign))]);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(about)));
    const v = [...digest.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (url.searchParams.get("v") === v) return json({ v, same: true });
    const out: { campaign: string; characters: string[]; members?: { id: string; name: string }[]; sessions: ReturnType<typeof sessionOut>[] }[] = [];
    for (const camp of camps) {
      const rows = (await env.DB.prepare(`SELECT * FROM campaign_sessions WHERE campaign = ?${u.admin ? "" : " AND draft = 0"} ORDER BY number DESC, created_at DESC`).bind(camp).all<SessionRow>()).results ?? [];
      const of = members.filter((m) => m.camp === camp);
      out.push({ campaign: camp, characters: of.map((m) => m.id), ...(u.admin ? { members: of.map((m) => ({ id: m.id, name: m.name })) } : {}), sessions: rows.map((r) => sessionOut(r, u.admin)) });
    }
    return json({ v, campaigns: out });
  }

  // C1: the combats my characters are in, and which of my characters are in a campaign in session (their own
  // Start combat gives way to the DM's there).
  if (path === "/api/combat" && req.method === "GET") {
    await tagsTable(env);
    await encountersTable(env);
    const mine = ((await env.DB.prepare("SELECT c.id, t.tags FROM characters c JOIN character_tags t ON t.id = c.id WHERE c.owner = ?").bind(u.email).all<{ id: string; tags: string }>()).results ?? []).map((r) => ({ id: r.id, camp: campaignOf(r.tags) }));
    const active = await activeCampaigns(env);
    const camps = new Set(mine.flatMap((m) => (m.camp && active.has(m.camp) ? [m.camp] : [])));
    // V1: the DM sees every combat (a player's character opened on their phone shows its fight; the combat bubble).
    const rows = ((await env.DB.prepare("SELECT * FROM encounters").all<EncounterRow>()).results ?? []).filter((r) => u.admin || camps.has(r.campaign));
    return json({ encounters: rows.map((r) => encounterOut(r, u.email)), session: mine.filter((m) => m.camp && active.has(m.camp)).map((m) => m.id) });
  }
  // A monster's breath or spell is about to go off: the DM's map asks where.
  if (path === "/api/combat/aim" && req.method === "POST") {
    if (!u.admin) return fail(403, "Only the DM can do this.");
    const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const from = short(b?.from, 110);
    const name = short(b?.name, 80);
    if (!from || !/^m:[A-Za-z0-9_-]{1,100}$/.test(from) || !name) return fail(400, "Whose, and what?");
    const camp = (await monsterInCombat(env, from))?.campaign;
    const c = camp ? await env.DB.prepare("SELECT id FROM campaigns WHERE name = ?").bind(camp).first<{ id: string }>().catch(() => null) : null;
    const text = typeof b!.text === "string" ? b!.text.slice(0, 2000) : undefined;
    if (c && env.VTT?.aimed) await env.VTT.aimed(c.id, { from, name, ...(text ? { text } : {}), ...(b!.off === true ? { off: true } : {}) }).catch(() => undefined);
    return json({ ok: !!c });
  }
  // E6: how far everyone is from someone, as the tabletop's map has it. A player is told only of those they see there.
  // With `spell`: who stands in the area of that spell of theirs on the map instead.
  if ((path === "/api/combat/near" || path === "/api/combat/caught") && req.method === "GET") {
    const spell = path.endsWith("caught") ? short(url.searchParams.get("spell"), 80) : undefined;
    if (path.endsWith("caught") && !spell) return fail(400, "Which spell?");
    const from = url.searchParams.get("from") ?? "";
    if (!/^m:[A-Za-z0-9_-]{1,100}$/.test(from) && !BESIDE_ID.test(from)) return fail(400, "From whom?");
    if (spell ? !env.VTT?.caught : !env.VTT?.near) return json(spell ? { caught: null } : { near: null });
    await tagsTable(env);
    const mine = u.admin ? [] : ((await env.DB.prepare("SELECT c.id, t.tags FROM characters c JOIN character_tags t ON t.id = c.id WHERE c.owner = ?").bind(u.email).all<{ id: string; tags: string }>()).results ?? []);
    const camp = from.startsWith("m:") ? (await monsterInCombat(env, from))?.campaign : campaignOf((await env.DB.prepare("SELECT tags FROM character_tags WHERE id = ?").bind(ownerOf(from)).first<{ tags: string }>())?.tags ?? null);
    const theirs = mine.filter((c) => campaignOf(c.tags) === camp).map((c) => c.id);
    if (!camp || (!u.admin && !theirs.length)) return fail(403, "Not in your campaign.");
    const c = await env.DB.prepare("SELECT id FROM campaigns WHERE name = ?").bind(camp).first<{ id: string }>().catch(() => null);
    if (spell) return json({ caught: c ? await env.VTT!.caught!(c.id, from, spell, u.admin ? null : theirs).catch(() => null) : null });
    const near = c ? await env.VTT!.near!(c.id, from, u.admin ? null : theirs).catch(() => null) : null;
    return json({ near });
  }
  // C5b: a combat's log: players in it see the public lines; the DM sees theirs too.
  const cl = /^\/api\/combat\/([A-Za-z0-9_-]{1,100})\/log$/.exec(path);
  if (cl && req.method === "GET") {
    await encountersTable(env);
    const row = await env.DB.prepare("SELECT * FROM encounters WHERE id = ?").bind(cl[1]!).first<EncounterRow>();
    if (!row) return fail(404, "That combat is over.");
    if (!u.admin && !(JSON.parse(row.entries) as CombatEntry[]).some((x) => x.kind === "pc" && x.owner === u.email)) return fail(403, "None of your characters is in that combat.");
    const rows = (await env.DB.prepare("SELECT * FROM combat_log WHERE encounter_id = ? ORDER BY at DESC, rowid DESC LIMIT 300").bind(row.id).all<LogRow>()).results ?? [];
    return json({ log: rows.reverse().map((r) => logOut(r, u.admin)) });
  }
  // C5b: summaries of ended combats: for a player, those their characters were in; for the DM, all (newest first).
  if (path === "/api/combat/history" && req.method === "GET") {
    await encountersTable(env);
    const rows = (await env.DB.prepare("SELECT * FROM combat_summaries ORDER BY ended_at DESC LIMIT 200").all<{ id: string; campaign: string; characters: string; started_at: number; ended_at: number; data: string }>()).results ?? [];
    let mine: Set<string> | undefined;
    if (!u.admin) mine = new Set(((await env.DB.prepare("SELECT id FROM characters WHERE owner = ?").bind(u.email).all<{ id: string }>()).results ?? []).map((r) => r.id));
    const one = url.searchParams.get("id");
    const out = rows
      .filter((r) => (!one || r.id === one) && (!mine || (JSON.parse(r.characters) as string[]).some((c) => mine!.has(c))))
      .slice(0, 50)
      .map((r) => ({ id: r.id, campaign: r.campaign, characters: JSON.parse(r.characters) as string[], startedAt: r.started_at, endedAt: r.ended_at, summary: JSON.parse(r.data) as unknown }));
    return json({ summaries: out });
  }
  const cb = /^\/api\/combat\/([A-Za-z0-9_-]{1,100})$/.exec(path);
  if (cb && req.method === "POST") {
    const body = await readBody(req);
    if (!body.ok) return body.res;
    await encountersTable(env);
    for (let n = 0; n < COMBAT_TRIES; n++) {
      const row = await env.DB.prepare("SELECT * FROM encounters WHERE id = ?").bind(cb[1]!).first<EncounterRow>();
      if (!row) return fail(404, "That combat is over.");
      const entries = JSON.parse(row.entries) as CombatEntry[];
      const cid = String(body.value.characterId ?? "");
      const e = entries.find((x) => x.kind === "pc" && x.characterId === cid);
      if (!e || (e.owner !== u.email && !u.admin)) return fail(403, "That character isn't yours, or isn't in this combat.");
      if (body.value.action === "init") {
        const init = Number(body.value.init);
        if (!Number.isInteger(init) || init < -20 || init > 99) return fail(400, "That initiative isn't a whole number.");
        e.init = init;
        const dex = Number(body.value.dex);
        if (Number.isInteger(dex) && dex >= -10 && dex <= 20) e.dex = dex;
        if (await writeCombat(env, row, { entries: JSON.stringify(entries) })) return json({ ok: true });
      } else if (body.value.action === "end-turn") {
        // Ending my turn moves the combat on (only while it is my turn), or that of those I summoned.
        const key = body.value.key;
        if (row.turn !== (typeof key === "string" && entries.some((x) => x.key === key && x.kind === "summon" && x.summoner === cid) ? key : e.key)) return json({ ok: false });
        const next = stepTurn(row, 1);
        if (await writeCombat(env, row, { ...next, entries: turnPassed(row.entries, row.turn, next.turn) })) {
          if (next.round !== row.round) await logLine(env, row.id, now, "round", `Round ${next.round}.`);
          return json({ ok: true });
        }
      } else if (body.value.action === "release") {
        const let1 = letGo(entries, cid, short(body.value.keep, 120));
        if (!let1.length) return json({ ok: true });
        if (await writeCombat(env, row, { entries: JSON.stringify(entries) })) {
          for (const x of let1) await logLine(env, row.id, now, "note", `${x.name}: ${x.what.join(", ")} ends with ${e.name}'s concentration.`);
          return json({ ok: true });
        }
      } else if (body.value.action === "summons") {
        // S1: who fights beside this character now: new ones join the order, those gone (or at 0 hit points) leave it.
        const its = (x: CombatEntry) => x.kind === "summon" && x.summoner === cid;
        const had = entries.filter(its);
        const now2 = summonsIn(body.value.lines, e, had);
        if (!now2) return fail(400, "That can't be read.");
        if (JSON.stringify(now2) === JSON.stringify(had)) return json({ ok: true });
        if (entries.length - had.length + now2.length > 120) return fail(400, "Too many in one combat.");
        const next = without(row, entries.map((x) => now2.find((y) => y.key === x.key) ?? x), (x) => its(x) && !now2.includes(x));
        const all = [...next.entries.filter((x) => !its(x)), ...now2];
        const moved = next.turn !== row.turn;
        if (await writeCombat(env, row, { turn: next.turn, round: next.round, entries: moved ? turnPassed(JSON.stringify(all), row.turn, next.turn) : JSON.stringify(all) })) {
          for (const x of now2) if (!had.some((y) => y.key === x.key)) await logLine(env, row.id, now, "note", `${x.name} joins the combat beside ${e.name}.`);
          for (const x of had) if (!now2.some((y) => y.key === x.key)) await logLine(env, row.id, now, "note", `${x.name} is out of the combat.`);
          if (next.round !== row.round) await logLine(env, row.id, now, "round", `Round ${next.round}.`);
          return json({ ok: true });
        }
      } else return fail(400, "Not something a combat does.");
    }
    return fail(409, COMBAT_BUSY);
  }

  // The admin's page.
  if (path.startsWith("/api/admin/")) {
    if (!u.admin) return fail(403, "Only the admin can do that.");
    // M3: the DM's own stat blocks (edited from the SRD's, or new), kept in the account: never for players.
    if (path === "/api/admin/creatures" && req.method === "GET") {
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS dm_creatures (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL)").run();
      const rows = (await env.DB.prepare("SELECT data FROM dm_creatures ORDER BY updated_at DESC").all<{ data: string }>()).results ?? [];
      return json({ creatures: rows.map((r) => JSON.parse(r.data) as unknown) });
    }
    const cr = /^\/api\/admin\/creatures\/(creature:dm-[A-Za-z0-9_-]{1,80})$/.exec(path);
    if (cr && (req.method === "PUT" || req.method === "DELETE")) {
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS dm_creatures (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL)").run();
      if (req.method === "DELETE") {
        await env.DB.prepare("DELETE FROM dm_creatures WHERE id = ?").bind(cr[1]!).run();
        return json({ ok: true });
      }
      const body = await readBody(req);
      if (!body.ok) return body.res;
      const c = body.value.creature as Record<string, unknown> | undefined;
      // The app checks it against the stat block's schema; here: its shape and its id.
      if (!c || typeof c !== "object" || Array.isArray(c) || c.kind !== "creature" || c.id !== cr[1] || !short(c.name, 80)) return fail(400, "That isn't a stat block.");
      const text = JSON.stringify(c);
      if (text.length > 60_000) return fail(400, "That stat block is too long.");
      await env.DB.prepare("INSERT OR REPLACE INTO dm_creatures (id, data, updated_at) VALUES (?, ?, ?)").bind(cr[1]!, text, now).run();
      return json({ ok: true });
    }
    // E3: the pictures tokens wear on the tabletop, by link: the DM's, never in what a player gets of their character.
    if (path === "/api/admin/looks" && req.method === "GET") return json({ looks: await looksOf(env) });
    // A Pinterest pin: its page says which picture it is.
    if (path === "/api/admin/looks/find" && req.method === "POST") {
      const body = await readBody(req);
      if (!body.ok) return body.res;
      const link = typeof body.value.link === "string" ? await pinPicture(body.value.link) : undefined;
      return link ? json({ link }) : fail(502, "Pinterest didn't say which picture that is. Right-click the picture and choose \"Copy image address\".");
    }
    const look = /^\/api\/admin\/looks\/([^/]{1,120})$/.exec(path);
    if (look && req.method === "PUT") {
      const id = LooksOf.safeParse(decodeURIComponent(look[1]!));
      const body = await readBody(req);
      if (!body.ok) return body.res;
      const l = Looks.safeParse(body.value.looks);
      if (!id.success || !l.success) return fail(400, "Those aren't pictures the tabletop can use: each has to be one picture's own link.");
      await looksTable(env);
      if (!l.data.main && !l.data.slots.length) await env.DB.prepare("DELETE FROM looks WHERE id = ?").bind(id.data).run();
      else await env.DB.prepare("INSERT OR REPLACE INTO looks (id, data, updated_at) VALUES (?, ?, ?)").bind(id.data, JSON.stringify(l.data), now).run();
      return json({ ok: true });
    }
    // C1: the DM's combats: every one, and the campaigns in session with their characters (to start one).
    if (path === "/api/admin/combat" && req.method === "GET") {
      await tagsTable(env);
      await encountersTable(env);
      const active = await activeCampaigns(env);
      const chars = (await env.DB.prepare("SELECT c.id, c.name, c.owner, t.tags FROM characters c JOIN character_tags t ON t.id = c.id").all<{ id: string; name: string; owner: string; tags: string }>()).results ?? [];
      const campaigns = [...active].sort().map((name) => ({ name, characters: chars.filter((c) => campaignOf(c.tags) === name).map((c) => ({ id: c.id, name: c.name, owner: c.owner })) }));
      const rows = (await env.DB.prepare("SELECT * FROM encounters ORDER BY started_at").all<EncounterRow>()).results ?? [];
      return json({ encounters: rows.map((r) => encounterOut(r)), campaigns });
    }
    if (path === "/api/admin/combat" && req.method === "POST") {
      const body = await readBody(req);
      if (!body.ok) return body.res;
      await tagsTable(env);
      await encountersTable(env);
      const campaign = typeof body.value.campaign === "string" ? body.value.campaign.trim() : "";
      if (!campaign || !(await activeCampaigns(env)).has(campaign)) return fail(403, "Start the campaign's session first.", { code: "not-in-session" });
      if (await env.DB.prepare("SELECT id FROM encounters WHERE campaign = ?").bind(campaign).first()) return fail(409, "That campaign is already in combat.");
      // L1: the characters the DM left out of it (not in the fight at all; added later if they join).
      const leftOut = new Set(Array.isArray(body.value.exclude) ? (body.value.exclude as unknown[]).filter((x): x is string => typeof x === "string") : []);
      const chars = ((await env.DB.prepare("SELECT c.id, c.name, c.owner, t.tags FROM characters c JOIN character_tags t ON t.id = c.id").all<{ id: string; name: string; owner: string; tags: string }>()).results ?? []).filter((c) => campaignOf(c.tags) === campaign && !leftOut.has(c.id));
      if (!chars.length && leftOut.size) return fail(400, "Pick at least one character for the combat.");
      const entries: CombatEntry[] = chars.map((c) => ({ key: `pc:${c.id}`, kind: "pc", characterId: c.id, name: c.name, owner: c.owner, init: null, dex: null }));
      const id = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO encounters (id, campaign, round, turn, entries, started_at, seq) VALUES (?, ?, 1, NULL, ?, ?, 1)").bind(id, campaign, JSON.stringify(entries), now).run();
      const row = await env.DB.prepare("SELECT * FROM encounters WHERE id = ?").bind(id).first<EncounterRow>();
      return json(encounterOut(row!), 201);
    }
    const ac = /^\/api\/admin\/combat\/([A-Za-z0-9_-]{1,100})$/.exec(path);
    if (ac && req.method === "POST") {
      const body = await readBody(req);
      if (!body.ok) return body.res;
      await encountersTable(env);
      for (let tries = 0; tries < COMBAT_TRIES; tries++) {
      const row = await env.DB.prepare("SELECT * FROM encounters WHERE id = ?").bind(ac[1]!).first<EncounterRow>();
      if (!row) return fail(404, "That combat is over.");
      // What the log says of a change is written once the change is.
      const lines: [kind: string, text: string][] = [];
      let wrote: boolean;
      const action = body.value.action;
      if (action === "end") {
        // C5b: its summary (worked out on the DM's phone) kept for the characters in it; its log goes with it.
        const summary = body.value.summary;
        if (summary && typeof summary === "object" && !Array.isArray(summary)) {
          const text = JSON.stringify(summary);
          if (text.length > 200_000) return fail(400, "That summary is too long.");
          const ids = (JSON.parse(row.entries) as CombatEntry[]).flatMap((x) => (x.kind === "pc" && x.characterId ? [x.characterId] : []));
          await env.DB.prepare("INSERT OR REPLACE INTO combat_summaries (id, campaign, characters, started_at, ended_at, data) VALUES (?, ?, ?, ?, ?, ?)").bind(row.id, row.campaign, JSON.stringify(ids), row.started_at, now, text).run();
        }
        await env.DB.prepare("DELETE FROM encounters WHERE id = ?").bind(row.id).run();
        await env.DB.prepare("DELETE FROM combat_log WHERE encounter_id = ?").bind(row.id).run();
        return json({ ended: true, campaign: row.campaign });
      }
      // C5b: a line the DM's phone writes (a settle, a monster's attack): what players see, and the DM's own.
      if (action === "log") {
        const text = short(body.value.text, 400);
        if (!text) return fail(400, "A log line needs its text.");
        const kind = short(body.value.kind, 20) ?? "note";
        await logLine(env, row.id, now, kind, text, short(body.value.dmText, 800), body.value.data && typeof body.value.data === "object" ? body.value.data : undefined);
        return json({ ok: true });
      }
      if (action === "next" || action === "prev" || action === "begin") {
        // The turn the DM saw has ended already (its player ended it, or Next was pressed twice): it moves on once.
        if (action !== "begin" && ((typeof body.value.from === "string" && body.value.from !== row.turn) || (typeof body.value.round === "number" && body.value.round !== row.round))) return json(encounterOut(row));
        const next = action === "begin" ? stepTurn({ ...row, turn: null }, 1) : stepTurn(row, action === "next" ? 1 : -1);
        wrote = await writeCombat(env, row, { turn: next.turn, round: action === "begin" ? 1 : next.round, entries: action === "prev" ? row.entries : action === "begin" ? startTurnOf(row.entries, next.turn) : turnPassed(row.entries, row.turn, next.turn) });
        if (action === "begin") lines.push(["round", "Round 1: the fight begins."]);
        else if (action === "next" && next.round !== row.round) lines.push(["round", `Round ${next.round}.`]);
      } else if (action === "init") {
        const entries = JSON.parse(row.entries) as CombatEntry[];
        const e = entries.find((x) => x.key === body.value.key);
        if (!e) return fail(404, "Not in this combat.");
        const v = body.value.init;
        if (v === null) e.init = null;
        else if (Number.isInteger(Number(v)) && Number(v) >= -20 && Number(v) <= 99) e.init = Number(v);
        else return fail(400, "That initiative isn't a whole number.");
        wrote = await writeCombat(env, row, { entries: JSON.stringify(entries) });
      } else if (action === "pc") {
        // L1: a character sits out (its turns skipped, its place kept), comes back in, leaves the combat, or joins it.
        let entries = JSON.parse(row.entries) as CombatEntry[];
        let turn = row.turn;
        let round = row.round;
        const op = body.value.op;
        if (op === "join") {
          const id = typeof body.value.characterId === "string" ? body.value.characterId : "";
          await tagsTable(env);
          const c = await env.DB.prepare("SELECT c.id, c.name, c.owner, t.tags FROM characters c JOIN character_tags t ON t.id = c.id WHERE c.id = ?").bind(id).first<{ id: string; name: string; owner: string; tags: string }>();
          if (!c || campaignOf(c.tags) !== row.campaign) return fail(404, "That character isn't in this campaign.");
          if (entries.some((x) => x.characterId === id)) return fail(409, "Already in this combat.");
          entries.push({ key: `pc:${c.id}`, kind: "pc", characterId: c.id, name: c.name, owner: c.owner, init: null, dex: null });
          lines.push(["note", `${c.name} joins the combat.`]);
        } else {
          const e = entries.find((x) => x.key === body.value.key && x.kind === "pc");
          if (!e) return fail(404, "That character isn't in this combat.");
          if (op === "out" || op === "leave") {
            // Their turn moves on first; those they summoned go with them.
            const all = entries;
            ({ entries, turn, round } = without(row, all, (x) => x === e || (x.kind === "summon" && x.summoner === e.characterId)));
            if (op === "out") {
              e.out = true;
              entries = all;
            }
            lines.push(["note", op === "out" ? `${e.name} sits out for now.` : `${e.name} leaves the combat.`]);
          } else if (op === "in") {
            delete e.out;
            lines.push(["note", `${e.name} is back in the fight.`]);
          } else return fail(400, "Not something a character in a combat does.");
        }
        wrote = await writeCombat(env, row, { entries: JSON.stringify(entries), turn, round });
      } else if (action === "add" || action === "monster" || action === "remove") {
        // C2: monsters added (several at once, one group), changed (hit points, conditions, recharges, name,
        // initiative) or taken out.
        const entries = JSON.parse(row.entries) as CombatEntry[];
        if (action === "add") {
          const list = Array.isArray(body.value.monsters) ? (body.value.monsters as unknown[]).slice(0, 40) : [];
          const group = crypto.randomUUID().slice(0, 8);
          const added = list.flatMap((m) => (m && typeof m === "object" ? [monsterIn(m as Record<string, unknown>, group)] : [])).filter((m): m is CombatEntry => !!m);
          if (!added.length) return fail(400, "Each monster needs a name and its hit points.");
          if (entries.length + added.length > 80) return fail(400, "At most 80 in one combat.");
          entries.push(...added);
        } else {
          const e = entries.find((x) => x.key === body.value.key && x.kind === "monster");
          if (!e) return fail(404, "That monster isn't in this combat.");
          if (action === "remove") entries.splice(entries.indexOf(e), 1);
          else {
            const p = body.value;
            // Its maximum (and AC) first: a new stat block's hit points fit under it (M3).
            const maxHp = int(p.maxHp, 1, 5000);
            if (maxHp !== undefined) e.maxHp = maxHp;
            const ac = int(p.ac, 0, 40);
            if (ac !== undefined) e.ac = ac;
            const hp = int(p.hp, 0, 5000);
            const was = e.hp ?? 0;
            if (hp !== undefined) e.hp = Math.min(hp, e.maxHp ?? hp);
            // R1: a form at 0 hit points: its own again, and the damage left over lands on it.
            if (hp !== undefined && was > 0 && e.hp === 0 && e.form) {
              lines.push(["note", `${e.name} is back in its own form.`]);
              endForm(e, int(p.over, 0, 5000) ?? 0);
            }
            // C5b: in the log when it falls (or is back up).
            if (hp !== undefined && was > 0 && e.hp === 0) lines.push(["down", `${e.name} is down: prone, unconscious, and it drops what it's holding.`]);
            if (hp !== undefined && was === 0 && (e.hp ?? 0) > 0) lines.push(["up", `${e.name} is back up.`]);
            const temp = int(p.temp, 0, 5000);
            // Damage is told with its hit points; a number only put right isn't.
            if (temp !== undefined && hp !== undefined && temp < (e.temp ?? 0) && hp >= was) e.grazed = true;
            else if ((temp !== undefined && temp > (e.temp ?? 0)) || (hp !== undefined && hp > was)) delete e.grazed;
            if (temp !== undefined) e.temp = temp;
            if (Array.isArray(p.conditions)) e.conditions = (p.conditions as unknown[]).flatMap((c) => (short(c, 40) ? [short(c, 40)!] : [])).slice(0, 20);
            // At 0 hit points it drops prone, unconscious (PHB p. 197; the DM may take them off). Up again it wakes, still prone.
            if (hp !== undefined && was > 0 && e.hp === 0) e.conditions = [...(e.conditions ?? []), ...["prone", "unconscious"].filter((c) => !e.conditions?.some((x) => x.toLowerCase() === c))].slice(-20);
            if (hp !== undefined && was === 0 && (e.hp ?? 0) > 0) e.conditions = (e.conditions ?? []).filter((c) => c.toLowerCase() !== "unconscious");
            if (Array.isArray(p.effects)) e.effects = (p.effects as unknown[]).flatMap((x) => (effectIn(x) ? [dated(effectIn(x)!, entries, row.turn)] : [])).slice(0, 20);
            // R1: into a form, or out of it; the effect that holds it ended: out of it too.
            if (p.form && typeof p.form === "object" && !Array.isArray(p.form)) {
              if (!takeForm(e, p.form as Record<string, unknown>)) return fail(400, "That form can't be used.");
              lines.push(["note", `${e.name} turns into: ${e.form!.name}.`]);
            } else if (e.form && (p.form === null || (Array.isArray(p.effects) && e.form.effect && !(e.effects ?? []).some((x) => x.id === e.form!.effect)))) {
              lines.push(["note", `${e.name} is back in its own form.`]);
              endForm(e);
            }
            if (Array.isArray(p.recharge)) e.recharge = (p.recharge as unknown[]).flatMap((c) => (short(c, 80) ? [short(c, 80)!] : [])).slice(0, 20);
            if (short(p.name, 60)) e.name = short(p.name, 60)!;
            // P2: the name players are told; none (or its own): its own again, said in the log when the DM reveals it.
            if (p.alias === null || typeof p.alias === "string") {
              const real = e.trueName ?? e.name;
              const alias = short(p.alias, 60) || real;
              if (alias === real && e.trueName && p.reveal === true) lines.push(["note", `${e.name} is really ${real}!`]);
              e.name = alias;
              if (alias === real) delete e.trueName;
              else e.trueName = real;
            }
            // M3: its stat block changed (the DM's edited one).
            if (typeof p.creature === "string" && /^creature:[A-Za-z0-9:_-]{1,100}$/.test(p.creature)) {
              e.creature = p.creature;
              delete e.custom;
            }
            if (p.init === null) e.init = null;
            else if (int(p.init, -20, 99) !== undefined) e.init = int(p.init, -20, 99)!;
            if (short(p.initNote, 60)) e.initNote = short(p.initNote, 60)!;
            // C5: reaction, Legendary Resistance, legendary actions, concentration.
            if (typeof p.reactionUsed === "boolean") e.reactionUsed = p.reactionUsed;
            // E2: what of its turn is used; a word on one leaves the others as they are.
            if (p.used && typeof p.used === "object" && !Array.isArray(p.used)) {
              const u = p.used as Record<string, unknown>;
              for (const k of ["action", "bonus"] as const) if (typeof u[k] === "boolean") e.used = { ...e.used, [k]: u[k] as boolean };
              if (typeof u.reaction === "boolean") e.reactionUsed = u.reaction;
            }
            for (const k of ["lrUsed", "lrMax", "laMax", "laLeft"] as const) {
              const v = int(p[k], 0, 10);
              if (v !== undefined) e[k] = v;
            }
            if (p.concentration === null) delete e.concentration;
            else if (short(p.concentration, 80)) e.concentration = short(p.concentration, 80)!;
            // What it held on other monsters ends with it, as a character's does.
            if (p.concentration === null || short(p.concentration, 80)) for (const x of letGo(entries, e.key, e.concentration)) lines.push(["note", `${x.name}: ${x.what.join(", ")} ends with ${e.name}'s concentration.`]);
            // A count of one of its slots or uses; 0: all there again. `spent: null`: a long rest.
            if (p.spent === null) delete e.spent;
            else if (p.spent && typeof p.spent === "object" && !Array.isArray(p.spent)) {
              const next = { ...e.spent };
              for (const [k, v] of Object.entries(p.spent as Record<string, unknown>).slice(0, 40)) {
                const n = int(v, 0, 20);
                if (n === undefined || !/^(?:slot:[1-9]|day:[^"\\]{1,60})$/.test(k)) continue;
                if (n) next[k] = n;
                else delete next[k];
              }
              if (Object.keys(next).length && Object.keys(next).length <= 60) e.spent = next;
              else if (!Object.keys(next).length) delete e.spent;
            }
          }
        }
        // The turn of one taken out moves on first.
        let turn = row.turn;
        let round = row.round;
        if (action === "remove" && turn === body.value.key) ({ turn, round } = stepTurn(row, 1));
        wrote = await writeCombat(env, row, { entries: JSON.stringify(entries), turn, round });
      } else return fail(400, "Not something a combat does.");
      if (!wrote) continue;
      for (const [kind, text] of lines) await logLine(env, row.id, now, kind, text);
      const after = await env.DB.prepare("SELECT * FROM encounters WHERE id = ?").bind(row.id).first<EncounterRow>();
      return after ? json(encounterOut(after)) : fail(404, "That combat is over.");
      }
      return fail(409, COMBAT_BUSY);
    }

    if (path === "/api/admin/players" && req.method === "GET") {
      const players = await env.DB.prepare("SELECT email, char_limit, added_at FROM players ORDER BY email").all<{ email: string; char_limit: number; added_at: number }>();
      const counts = await env.DB.prepare("SELECT owner, COUNT(*) AS n FROM characters GROUP BY owner").all<{ owner: string; n: number }>();
      const n = new Map((counts.results ?? []).map((c) => [c.owner, c.n]));
      return json({
        defaultLimit: defaultLimit(env),
        admin: { email: u.email, count: n.get(u.email) ?? 0 },
        players: (players.results ?? []).map((p) => ({ email: p.email, limit: p.char_limit, addedAt: p.added_at, count: n.get(p.email) ?? 0 })),
        // Characters whose owner was taken off the list: kept, only the admin sees them.
        removed: [...n.entries()].filter(([e]) => e !== u.email && !(players.results ?? []).some((p) => p.email === e)).map(([email, count]) => ({ email, count })),
      });
    }

    const p = /^\/api\/admin\/players\/([^/]+)$/.exec(path);
    if (p) {
      const email = decodeURIComponent(p[1]!).trim().toLowerCase();
      if (!EMAIL.test(email)) return fail(400, "That isn't an email address.");
      if (isAdmin(env, email)) return fail(400, "That's the admin's account: always allowed, no limit.");
      if (req.method === "PUT") {
        const body = await readBody(req);
        if (!body.ok) return body.res;
        const raw = body.value.limit;
        const limit = raw === undefined ? defaultLimit(env) : Number(raw);
        if (!Number.isInteger(limit) || limit < 0 || limit > 100) return fail(400, "The limit is a whole number from 0 to 100.");
        await env.DB.prepare("INSERT INTO players (email, char_limit, added_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET char_limit = excluded.char_limit").bind(email, limit, now).run();
        const count = await countOf(env, email);
        return json({ email, limit, count, ...(count > limit ? { note: `They already have ${count}: nothing is removed, but they can't add more.` } : {}) });
      }
      if (req.method === "DELETE") {
        // Off the list: they can't get in; their characters stay, for the admin to keep or delete.
        await env.DB.prepare("DELETE FROM players WHERE email = ?").bind(email).run();
        return json({ email, removed: true, characters: await countOf(env, email) });
      }
      return fail(405, "Not allowed.");
    }

    if (path === "/api/admin/characters" && req.method === "GET") {
      await tagsTable(env);
      const rows = await env.DB.prepare("SELECT c.id, c.owner, c.name, c.data, c.version, c.updated_at, t.tags FROM characters c LEFT JOIN character_tags t ON t.id = c.id ORDER BY c.owner, c.updated_at DESC").all<Row & { tags: string | null }>();
      return json({
        characters: (rows.results ?? []).map((r) => {
          const level = levelOf(r.data);
          return { ...summary(r), ...(level ? { level } : {}), tags: r.tags ? (JSON.parse(r.tags) as Tags) : {} };
        }),
      });
    }

    // Messages: every player's thread (the latest of each, and how many of theirs are unread).
    if (path === "/api/admin/messages" && req.method === "GET") {
      await messagesTable(env);
      const rows = await env.DB.prepare(
        "SELECT player, MAX(created_at) AS last, SUM(CASE WHEN from_dm = 0 AND read_at IS NULL THEN 1 ELSE 0 END) AS unread, COUNT(*) AS n FROM messages GROUP BY player ORDER BY last DESC",
      ).all<{ player: string; last: number; unread: number; n: number }>();
      const threads = [];
      for (const r of rows.results ?? []) {
        const latest = await env.DB.prepare("SELECT * FROM messages WHERE player = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(r.player).first<MessageRow>();
        threads.push({ player: r.player, unread: Number(r.unread) || 0, count: Number(r.n), ...(latest ? { latest: messageOut(latest) } : {}) });
      }
      return json({ threads });
    }
    // Sending: to players by email, to characters (their owners), or to a whole campaign (its tagged characters' owners).
    if (path === "/api/admin/messages" && req.method === "POST") {
      const body = await readBody(req);
      if (!body.ok) return body.res;
      const text = typeof body.value.body === "string" ? body.value.body.trim() : "";
      if (!text) return fail(400, "The message is empty.");
      if (text.length > MAX_MESSAGE) return fail(400, `At most ${MAX_MESSAGE} characters.`);
      const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 200) : []);
      await tagsTable(env);
      const chars = (await env.DB.prepare("SELECT c.id, c.owner, c.name, t.tags FROM characters c LEFT JOIN character_tags t ON t.id = c.id").all<{ id: string; owner: string; name: string; tags: string | null }>()).results ?? [];
      // Each player and the characters of theirs it's about.
      const to = new Map<string, Set<string>>();
      const add = (email: string, name?: string) => {
        if (email === u.email) return;
        const s = to.get(email) ?? new Set<string>();
        if (name) s.add(name);
        to.set(email, s);
      };
      for (const e of list(body.value.players)) {
        const email = e.trim().toLowerCase();
        if (EMAIL.test(email)) add(email);
      }
      for (const id of list(body.value.characters)) {
        const c = chars.find((x) => x.id === id);
        if (c) add(c.owner, c.name);
      }
      const campaign = typeof body.value.campaign === "string" ? body.value.campaign.trim() : "";
      if (campaign) for (const c of chars) if (campaignOf(c.tags) === campaign) add(c.owner, c.name);
      if (!to.size) return fail(400, "Nobody to send it to.");
      await messagesTable(env);
      for (const [email, names] of to) {
        await env.DB.prepare("INSERT INTO messages (id, player, from_dm, about, body, created_at, language) VALUES (?, ?, 1, ?, ?, ?, ?)").bind(crypto.randomUUID(), email, names.size ? [...names].join(", ") : null, text, now, languageOf(body.value.language)).run();
      }
      return json({ sent: [...to.keys()] }, 201);
    }
    const mt = /^\/api\/admin\/messages\/([^/]+)$/.exec(path);
    if (mt) {
      const player = decodeURIComponent(mt[1]!).trim().toLowerCase();
      await messagesTable(env);
      if (req.method === "GET") {
        const rows = await env.DB.prepare("SELECT * FROM (SELECT *, rowid AS seq FROM messages WHERE player = ? ORDER BY created_at DESC, rowid DESC LIMIT ?) ORDER BY created_at, seq").bind(player, THREAD_LIMIT).all<MessageRow>();
        return json({ messages: (rows.results ?? []).map(messageOut) });
      }
      if (req.method === "POST") {
        // The player's messages read.
        await env.DB.prepare("UPDATE messages SET read_at = ? WHERE player = ? AND from_dm = 0 AND read_at IS NULL").bind(now, player).run();
        return json({ read: true });
      }
      return fail(405, "Not allowed.");
    }

    // A Sending to characters: one for each, to its player, and a line in their message thread.
    if (path === "/api/admin/sendings" && req.method === "POST") {
      const body = await readBody(req);
      if (!body.ok) return body.res;
      const text = typeof body.value.body === "string" ? body.value.body.trim() : "";
      const from = typeof body.value.from === "string" ? body.value.from.trim().slice(0, 120) : "";
      if (!text) return fail(400, "The message is empty.");
      if (!from) return fail(400, "Who is it from?");
      if (text.length > MAX_SENDING) return fail(400, `At most ${MAX_SENDING} characters.`);
      const ids = Array.isArray(body.value.characters) ? body.value.characters.filter((x): x is string => typeof x === "string").slice(0, 100) : [];
      await sendingsTable(env);
      await messagesTable(env);
      const sent: string[] = [];
      for (const id of ids) {
        const c = await env.DB.prepare("SELECT id, owner, name FROM characters WHERE id = ?").bind(id).first<{ id: string; owner: string; name: string }>();
        if (!c || c.owner === u.email) continue;
        await env.DB.prepare("INSERT INTO sendings (id, player, character_id, character_name, from_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(crypto.randomUUID(), c.owner, c.id, c.name, from, text, now).run();
        await env.DB.prepare("INSERT INTO messages (id, player, from_dm, about, body, created_at, read_at) VALUES (?, ?, 1, ?, ?, ?, ?)").bind(crypto.randomUUID(), c.owner, c.name, `✦ Sending from ${from}: ${text}`, now, now).run();
        sent.push(c.name);
      }
      if (!sent.length) return fail(400, "Nobody to send it to.");
      return json({ sent }, 201);
    }
    // Answers to the DM's Sendings not shown to the DM yet (their arrival plays on the DM's screen once).
    if (path === "/api/admin/sendings" && req.method === "GET") {
      await sendingsTable(env);
      const rows = await env.DB.prepare("SELECT * FROM sendings WHERE replied_at IS NOT NULL AND reply != '' AND dm_seen_at IS NULL ORDER BY replied_at, rowid").all<SendingRow>();
      return json({ answers: (rows.results ?? []).map(sendingOut) });
    }
    const sa = /^\/api\/admin\/sendings\/([A-Za-z0-9_-]{1,100})$/.exec(path);
    if (sa && req.method === "POST") {
      await sendingsTable(env);
      await env.DB.prepare("UPDATE sendings SET dm_seen_at = ? WHERE id = ?").bind(now, sa[1]!).run();
      return json({ id: sa[1], seen: true });
    }

    // The campaigns (from the Campaign tags) and their clocks.
    if (path === "/api/admin/campaigns" && req.method === "GET") {
      await tagsTable(env);
      await clocksTable(env);
      const tagged = await env.DB.prepare("SELECT c.id, c.name, t.tags FROM characters c JOIN character_tags t ON t.id = c.id").all<{ id: string; name: string; tags: string }>();
      const clocks = await env.DB.prepare("SELECT name, clock, updated_at FROM campaign_clocks").all<{ name: string; clock: string; updated_at: number }>();
      const byName = new Map<string, { name: string; characters: { id: string; name: string }[]; clock?: Clock; updatedAt?: number }>();
      for (const r of tagged.results ?? []) {
        const n = campaignOf(r.tags);
        if (!n) continue;
        const e = byName.get(n) ?? { name: n, characters: [] };
        e.characters.push({ id: r.id, name: r.name });
        byName.set(n, e);
      }
      for (const r of clocks.results ?? []) {
        const e = byName.get(r.name) ?? { name: r.name, characters: [] };
        e.clock = JSON.parse(r.clock) as Clock;
        e.updatedAt = r.updated_at;
        byName.set(r.name, e);
      }
      const active = await activeCampaigns(env);
      const peaceful = await peacefulCampaigns(env);
      for (const n of active) if (!byName.has(n)) byName.set(n, { name: n, characters: [] });
      // One with sessions written and no character left in it (its tag changed): its recaps are still there to open.
      await sessionsTable(env);
      for (const r of (await env.DB.prepare("SELECT DISTINCT campaign FROM campaign_sessions").all<{ campaign: string }>()).results ?? []) if (!byName.has(r.campaign)) byName.set(r.campaign, { name: r.campaign, characters: [] });
      return json({ campaigns: [...byName.values()].map((c) => ({ ...c, active: active.has(c.name), friendlyFire: !peaceful.has(c.name) })).sort((a, b) => a.name.localeCompare(b.name)) });
    }
    // A campaign in session (or not): its characters can target each other only while it is.
    const ca = /^\/api\/admin\/campaigns\/([^/]+)\/active$/.exec(path);
    if (ca && req.method === "PUT") {
      const name = decodeURIComponent(ca[1]!).trim().slice(0, 200);
      if (!name) return fail(400, "Which campaign?");
      const body = await readBody(req);
      if (!body.ok) return body.res;
      await activeTable(env);
      if (body.value.active === true) await env.DB.prepare("INSERT OR REPLACE INTO campaign_active (name, since) VALUES (?, ?)").bind(name, now).run();
      else await env.DB.prepare("DELETE FROM campaign_active WHERE name = ?").bind(name).run();
      return json({ name, active: body.value.active === true });
    }
    // Friendly fire on (the default) or off: off, players can only help each other (heal, buff), not harm.
    const ff = /^\/api\/admin\/campaigns\/([^/]+)\/friendly-fire$/.exec(path);
    if (ff && req.method === "PUT") {
      const name = decodeURIComponent(ff[1]!).trim().slice(0, 200);
      if (!name) return fail(400, "Which campaign?");
      const body = await readBody(req);
      if (!body.ok) return body.res;
      await peacefulTable(env);
      if (body.value.on === false) await env.DB.prepare("INSERT OR REPLACE INTO campaign_peaceful (name, since) VALUES (?, ?)").bind(name, now).run();
      else await env.DB.prepare("DELETE FROM campaign_peaceful WHERE name = ?").bind(name).run();
      return json({ name, friendlyFire: body.value.on !== false });
    }
    // L5: a campaign's sessions (the DM's view, with the DM's notes), a new one, one changed or deleted.
    const cs = /^\/api\/admin\/campaigns\/([^/]+)\/sessions$/.exec(path);
    if (cs) {
      const name = decodeURIComponent(cs[1]!).trim().slice(0, 200);
      if (!name) return fail(400, "Which campaign?");
      await sessionsTable(env);
      if (req.method === "GET") {
        const rows = (await env.DB.prepare("SELECT * FROM campaign_sessions WHERE campaign = ? ORDER BY number DESC, created_at DESC").bind(name).all<SessionRow>()).results ?? [];
        return json({ campaign: name, sessions: rows.map((r) => sessionOut(r, true)) });
      }
      if (req.method === "POST") {
        const body = await readBody(req);
        if (!body.ok) return body.res;
        const f = sessionFields(body.value);
        if (typeof f === "string") return fail(400, f);
        // The next number, unless one is given.
        const last = await env.DB.prepare("SELECT MAX(number) AS n FROM campaign_sessions WHERE campaign = ?").bind(name).first<{ n: number | null }>();
        const row: SessionRow = { id: crypto.randomUUID(), campaign: name, number: f.number ?? (last?.n ?? 0) + 1, title: f.title ?? "", played_on: f.played_on ?? "", in_game: f.in_game ?? "", public_notes: f.public_notes ?? "", gm_notes: f.gm_notes ?? "", created_at: now, updated_at: now, draft: body.value.draft === true ? 1 : 0, sent_at: body.value.draft === true ? null : now };
        await env.DB.prepare("INSERT INTO campaign_sessions (id, campaign, number, title, played_on, in_game, public_notes, gm_notes, created_at, updated_at, draft, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .bind(row.id, row.campaign, row.number, row.title, row.played_on, row.in_game, row.public_notes, row.gm_notes, row.created_at, row.updated_at, row.draft, row.sent_at)
          .run();
        return json(sessionOut(row, true), 201);
      }
      return fail(405, "Not allowed.");
    }
    const se = /^\/api\/admin\/sessions\/([A-Za-z0-9-]{1,64})$/.exec(path);
    if (se) {
      await sessionsTable(env);
      const row = await env.DB.prepare("SELECT * FROM campaign_sessions WHERE id = ?").bind(se[1]!).first<SessionRow>();
      if (!row) return fail(404, "No such session.");
      if (req.method === "PUT") {
        const body = await readBody(req);
        if (!body.ok) return body.res;
        const f = sessionFields(body.value);
        if (typeof f === "string") return fail(400, f);
        // Sent now (it was a draft), taken back (a draft again), or as it was.
        const draft = typeof body.value.draft === "boolean" ? (body.value.draft ? 1 : 0) : row.draft;
        // The version the apps compare by always moves on, even twice in the same millisecond.
        const at = Math.max(now, row.updated_at + 1);
        const next: SessionRow = { ...row, ...f, updated_at: at, draft, sent_at: draft ? null : row.draft ? now : row.sent_at };
        await env.DB.prepare("UPDATE campaign_sessions SET number = ?, title = ?, played_on = ?, in_game = ?, public_notes = ?, gm_notes = ?, updated_at = ?, draft = ?, sent_at = ? WHERE id = ?")
          .bind(next.number, next.title, next.played_on, next.in_game, next.public_notes, next.gm_notes, at, next.draft, next.sent_at, row.id)
          .run();
        return json(sessionOut(next, true));
      }
      if (req.method === "DELETE") {
        await env.DB.prepare("DELETE FROM campaign_sessions WHERE id = ?").bind(row.id).run();
        return json({ id: row.id, deleted: true });
      }
      return fail(405, "Not allowed.");
    }
    const cc = /^\/api\/admin\/campaigns\/([^/]+)$/.exec(path);
    if (cc) {
      const name = decodeURIComponent(cc[1]!).trim().slice(0, 200);
      if (!name) return fail(400, "Which campaign?");
      await clocksTable(env);
      if (req.method === "PUT") {
        const body = await readBody(req);
        if (!body.ok) return body.res;
        const clock = readClock(body.value);
        if (typeof clock === "string") return fail(400, clock);
        await env.DB.prepare("INSERT INTO campaign_clocks (name, clock, updated_at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET clock = excluded.clock, updated_at = excluded.updated_at").bind(name, JSON.stringify(clock), now).run();
        return json({ name, clock });
      }
      if (req.method === "DELETE") {
        // No campaign clock: its characters' calendars are theirs again.
        await env.DB.prepare("DELETE FROM campaign_clocks WHERE name = ?").bind(name).run();
        return json({ name, removed: true });
      }
      return fail(405, "Not allowed.");
    }

    // The admin's tags on a character: each a typed text (several values comma-separated); empty: back to the default.
    const tg = /^\/api\/admin\/characters\/([A-Za-z0-9_-]{1,100})\/tags$/.exec(path);
    if (tg && req.method === "PUT") {
      const row = await env.DB.prepare("SELECT id FROM characters WHERE id = ?").bind(tg[1]!).first<{ id: string }>();
      if (!row) return fail(404, "No such character.");
      const body = await readBody(req);
      if (!body.ok) return body.res;
      const tags: Tags = {};
      for (const k of TAG_KINDS) {
        const v = body.value[k];
        if (typeof v === "string" && v.trim()) tags[k] = v.trim().slice(0, 200);
      }
      await tagsTable(env);
      if (Object.keys(tags).length) await env.DB.prepare("INSERT INTO character_tags (id, tags) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET tags = excluded.tags").bind(row.id, JSON.stringify(tags)).run();
      else await env.DB.prepare("DELETE FROM character_tags WHERE id = ?").bind(row.id).run();
      return json({ id: row.id, tags });
    }

    const c = /^\/api\/admin\/characters\/([A-Za-z0-9_-]{1,100})$/.exec(path);
    if (c) {
      const row = await env.DB.prepare("SELECT id, owner, name, data, version, updated_at FROM characters WHERE id = ?").bind(c[1]!).first<Row>();
      if (!row) return fail(404, "No such character.");
      if (req.method === "GET") return json({ ...summary(row), data: JSON.parse(row.data) as unknown });
      if (req.method === "DELETE") {
        await env.DB.prepare("DELETE FROM characters WHERE id = ?").bind(row.id).run();
        await tagsTable(env);
        await env.DB.prepare("DELETE FROM character_tags WHERE id = ?").bind(row.id).run();
        return json({ id: row.id, deleted: true });
      }
      // Moved to another account (the admin's or a player's on the list): it leaves the old owner's devices on their
      // next sync and appears on the new owner's. Not past the new owner's limit (raise it first).
      if (req.method === "POST") {
        const body = await readBody(req);
        if (!body.ok) return body.res;
        const to = String(body.value.to ?? "").trim().toLowerCase();
        if (!EMAIL.test(to)) return fail(400, "That isn't an email address.");
        const copy = body.value.copy === true;
        if (to === row.owner && !copy) return fail(400, "It's already theirs.");
        const target: Who | undefined = isAdmin(env, to) ? { email: to, admin: true } : (await env.DB.prepare("SELECT email FROM players WHERE email = ?").bind(to).first()) ? { email: to, admin: false } : undefined;
        if (!target) return fail(400, `${to} isn't on the list: add them first.`);
        const limit = await limitOf(env, target);
        const count = await countOf(env, to);
        if (limit !== null && count >= limit) return fail(409, `${to} has ${count} of ${limit} characters: raise their limit first.`, { code: "limit" });
        if (copy) {
          // A copy: a new character with its own id (the original stays where it is), and the same tags.
          const id = crypto.randomUUID();
          const data = JSON.parse(row.data) as { id?: string; snapshot?: { id?: string } };
          const copied = { ...data, id, ...(data.snapshot ? { snapshot: { ...data.snapshot, id } } : {}) };
          await env.DB.prepare("INSERT INTO characters (id, owner, name, data, version, updated_at) VALUES (?, ?, ?, ?, 1, ?)").bind(id, to, row.name, JSON.stringify(copied), now).run();
          await tagsTable(env);
          const t = await env.DB.prepare("SELECT tags FROM character_tags WHERE id = ?").bind(row.id).first<{ tags: string }>();
          if (t) await env.DB.prepare("INSERT INTO character_tags (id, tags) VALUES (?, ?)").bind(id, t.tags).run();
          return json({ id, owner: to, from: row.owner, copyOf: row.id, version: 1 });
        }
        await env.DB.prepare("UPDATE characters SET owner = ?, version = version + 1, updated_at = ? WHERE id = ?").bind(to, now, row.id).run();
        return json({ id: row.id, owner: to, from: row.owner, version: row.version + 1 });
      }
      return fail(405, "Not allowed.");
    }
  }

  return fail(404, "Unknown address.");
}

export default {
  fetch: (req: Request, env: Env, ctx: ExecutionContext) => handle(req, env, undefined, Date.now(), ctx as unknown as AccessContext),
} satisfies ExportedHandler<Env>;

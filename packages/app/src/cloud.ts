import { tellNews } from "./frame";
import type { Ability } from "@dnd/schema";
import type { Against, Looks } from "@dnd/vtt-contract";
/**
 * Saving characters to the signed-in account (the Worker in packages/server), when the app is served
 * from there. On GitHub Pages (or in development) there is no /api: the app keeps working on the device
 * only, exactly as before.
 *
 * The device keeps its own copy of every character (offline at the table); changes go up when there's
 * a connection. Who is signed in is only ever decided by the server, from Cloudflare Access's sign-in.
 */
import type { CalendarDef, Operation } from "@dnd/schema";
import { isUndone, mergeUndone } from "@dnd/store";
import type { StoredCharacter } from "./db";
import { MAX_ROLLS } from "./rolls";

export interface Me {
  email: string;
  admin: boolean;
  /** Characters this account may keep; null for the admin (no limit). */
  limit: number | null;
  /** Characters on the account now. */
  count: number;
}

export type MeResult = { kind: "cloud"; me: Me } | { kind: "local" } | { kind: "offline" } | { kind: "signed-out" } | { kind: "no-access"; message: string };

/** What a character is saved as on the server: the device's record without the device's own bookkeeping. */
export type CloudData = Pick<StoredCharacter, "id" | "snapshot" | "ops" | "undone" | "rolls" | "fixtureHash">;

export interface ServerCharacter {
  id: string;
  name: string;
  version: number;
  updatedAt: number;
  data: CloudData;
}

export type PutResult =
  | { kind: "saved"; version: number }
  | { kind: "conflict"; current: ServerCharacter }
  | { kind: "limit"; message: string; limit: number }
  | { kind: "foreign" }
  | { kind: "offline" }
  | { kind: "signed-out" }
  | { kind: "error"; message: string };

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

const ME_KEY = "cloud-me";

/** The last account this device saw (so the app knows it's on the account even offline). */
export function cachedMe(): Me | undefined {
  try {
    const t = localStorage.getItem(ME_KEY);
    return t ? (JSON.parse(t) as Me) : undefined;
  } catch {
    return undefined;
  }
}

function remember(me: Me | undefined) {
  try {
    if (me) localStorage.setItem(ME_KEY, JSON.stringify(me));
    else localStorage.removeItem(ME_KEY);
  } catch {
    /* only the offline start needs it */
  }
}

export const toCloud = (r: StoredCharacter): CloudData => ({
  id: r.id,
  snapshot: r.snapshot,
  ops: r.ops,
  ...(r.undone && Object.keys(r.undone).length ? { undone: r.undone } : {}),
  ...(r.rolls ? { rolls: r.rolls } : {}),
  ...(r.fixtureHash ? { fixtureHash: r.fixtureHash } : {}),
});

/**
 * Two copies of one character changed on two devices: every change from both, in time order.
 * What was undone on either stays undone.
 * Different starting points (one was replaced from a file): the one sent last wins.
 */
export function mergeCopies(mine: CloudData, theirs: CloudData): CloudData {
  if (JSON.stringify(mine.snapshot) !== JSON.stringify(theirs.snapshot)) return mine;
  const seen = new Set(mine.ops.map((o) => o.id));
  const undone = mergeUndone(mine.undone, theirs.undone);
  const ops: Operation[] = [...mine.ops, ...theirs.ops.filter((o) => !seen.has(o.id))].filter((o) => !isUndone(undone, o.id)).sort((a, b) => a.at.localeCompare(b.at));
  const rolls = [...(mine.rolls ?? []), ...(theirs.rolls ?? []).filter((r) => !(mine.rolls ?? []).some((x) => x.id === r.id))].sort((a, b) => b.at - a.at).slice(0, MAX_ROLLS);
  return { ...mine, ops, ...(Object.keys(undone).length ? { undone } : {}), ...(rolls.length ? { rolls } : {}) };
}

/** What to do with each character after reading the account: take the server's, send ours, or drop ours. */
export function reconcile(local: StoredCharacter[], server: ServerCharacter[]): { take: ServerCharacter[]; send: StoredCharacter[]; drop: StoredCharacter[]; merge: { local: StoredCharacter; server: ServerCharacter }[] } {
  const byId = new Map(server.map((s) => [s.id, s]));
  const take: ServerCharacter[] = [];
  const send: StoredCharacter[] = [];
  const drop: StoredCharacter[] = [];
  const merge: { local: StoredCharacter; server: ServerCharacter }[] = [];
  for (const l of local) {
    const s = byId.get(l.id);
    if (!s) {
      // Never sent (made offline): send it. Sent before and gone now: deleted on another device.
      if (l.serverVersion === undefined) send.push(l);
      else drop.push(l);
      continue;
    }
    if (!l.dirty) {
      if (s.version !== l.serverVersion) take.push(s);
    } else if (s.version === l.serverVersion) send.push(l);
    else merge.push({ local: l, server: s });
  }
  for (const s of server) if (!local.some((l) => l.id === s.id)) take.push(s);
  return { take, send, drop, merge };
}

export class Cloud {
  constructor(private readonly fetchFn: FetchFn = (i, init) => fetch(i, init)) {}

  private async call(path: string, init: RequestInit = {}): Promise<Response | "offline" | "signed-out" | "not-cloud"> {
    let res: Response;
    try {
      // A sign-in that ran out sends a redirect to Google: not followed here, it means "sign in again".
      // A slow connection doesn't hold the app up: after 5 seconds it counts as offline.
      const signal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(5000) : undefined;
      res = await this.fetchFn(path, { credentials: "same-origin", redirect: "manual", cache: "no-store", ...(signal ? { signal } : {}), ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) } });
    } catch {
      return "offline";
    }
    if (res.type === "opaqueredirect" || res.status === 401 || (res.status >= 300 && res.status < 400)) return "signed-out";
    if (!(res.headers.get("content-type") ?? "").includes("application/json")) return "not-cloud";
    return res;
  }

  /** Who's signed in; "local" when the app isn't served from the account's server. */
  async me(): Promise<MeResult> {
    // GitHub Pages has no account server: the device only, with nothing to wait for.
    if (typeof location !== "undefined" && location.hostname.endsWith("github.io")) return { kind: "local" };
    const res = await this.call("/api/me");
    if (res === "offline") return { kind: "offline" };
    if (res === "signed-out") return { kind: "signed-out" };
    if (res === "not-cloud") return cachedMe() ? { kind: "offline" } : { kind: "local" };
    const body = (await res.json()) as Me & { error?: string };
    if (res.status === 403) return { kind: "no-access", message: body.error ?? "This account isn't on the list." };
    if (!res.ok) return cachedMe() ? { kind: "offline" } : { kind: "local" };
    const me: Me = { email: body.email, admin: body.admin, limit: body.limit, count: body.count };
    remember(me);
    return { kind: "cloud", me };
  }

  async list(): Promise<ServerCharacter[] | "offline" | "signed-out"> {
    const res = await this.call("/api/characters");
    if (res === "offline" || res === "signed-out") return res;
    if (res === "not-cloud" || !res.ok) return "offline";
    return ((await res.json()) as { characters: ServerCharacter[] }).characters;
  }

  /** The DM's campaign clocks for the characters this account sees, by character id. */
  async clocks(): Promise<Record<string, CampaignClock> | "offline" | "signed-out"> {
    const res = await this.call("/api/clocks");
    if (res === "offline" || res === "signed-out") return res;
    if (res === "not-cloud" || !res.ok) return "offline";
    return ((await res.json()) as { clocks: Record<string, CampaignClock> }).clocks;
  }

  /** My campaigns' other characters (no notes or story), each with which of mine shares its campaign. */
  async party(known: [id: string, version: number][] = []): Promise<PartyMember[] | "offline" | "signed-out"> {
    const res = await this.call(`/api/party${known.length ? `?known=${known.map(([id, v]) => `${encodeURIComponent(id)}:${v}`).join(",")}` : ""}`);
    if (res === "offline" || res === "signed-out") return res;
    if (res === "not-cloud" || !res.ok) return "offline";
    return ((await res.json()) as { party: PartyMember[] }).party;
  }

  /** Changes to a party member's character, from one of mine in the same campaign. */
  async partySend(target: string, from: string, ops: Operation[]): Promise<{ version: number } | { error: string }> {
    const res = await this.call(`/api/party/${encodeURIComponent(target)}`, { method: "POST", body: JSON.stringify({ from, ops }) });
    if (res === "offline" || res === "not-cloud") return { error: "No connection." };
    if (res === "signed-out") return { error: "Sign in again." };
    const body = (await res.json()) as { version?: number; error?: string };
    if (res.ok) tellNews("saved");
    return res.ok ? { version: body.version! } : { error: body.error ?? `HTTP ${res.status}` };
  }

  /** Asks to my characters and from them not dealt with yet on that side (a save to make, an attack to answer). */
  async asks(): Promise<{ asks: PartyAsk[]; now: number; versions?: Record<string, number> } | "offline" | "signed-out"> {
    const res = await this.call("/api/asks");
    if (res === "offline" || res === "signed-out") return res;
    if (res === "not-cloud" || !res.ok) return "offline";
    return (await res.json()) as { asks: PartyAsk[]; now: number; versions?: Record<string, number> };
  }

  /** Asks a party member to roll (a save) or to answer an attack (a reaction): 20 seconds. */
  async ask(from: string, target: string, kind: PartyAsk["kind"], body: unknown, moves?: unknown[], turn?: "from" | "target"): Promise<{ ask: PartyAsk } | { error: string }> {
    const res = await this.call("/api/asks", { method: "POST", body: JSON.stringify({ from, target, kind, body, ...(moves ? { moves } : {}), ...(turn ? { turn } : {}) }) });
    if (res === "offline" || res === "not-cloud") return { error: "No connection." };
    if (res === "signed-out") return { error: "Sign in again." };
    const out = (await res.json()) as { ask?: PartyAsk; error?: string };
    if (res.ok) tellNews("asks");
    return res.ok && out.ask ? { ask: out.ask } : { error: out.error ?? `HTTP ${res.status}` };
  }

  /** The answer to an ask: the target's player, or the caster's app once the time is up. The first one counts. */
  async answerAsk(id: string, side: "target" | "from", answer: unknown): Promise<{ ask: PartyAsk; accepted: boolean } | { error: string }> {
    const res = await this.call(`/api/asks/${encodeURIComponent(id)}/answer`, { method: "POST", body: JSON.stringify({ side, answer }) });
    if (res === "offline" || res === "not-cloud") return { error: "No connection." };
    if (res === "signed-out") return { error: "Sign in again." };
    const out = (await res.json()) as { ask?: PartyAsk; accepted?: boolean; error?: string };
    if (res.ok) tellNews("asks");
    return res.ok && out.ask ? { ask: out.ask, accepted: !!out.accepted } : { error: out.error ?? `HTTP ${res.status}` };
  }

  /** A move in the exchange (a reaction, a roll, a pass); `seq`: the count it was made from; "done" ends it with the answer. */
  async moveAsk(id: string, side: "target" | "from", seq: number, move: unknown, next: "target" | "from" | "done", answer?: unknown): Promise<{ ask: PartyAsk; accepted: boolean } | { error: string }> {
    const res = await this.call(`/api/asks/${encodeURIComponent(id)}/move`, { method: "POST", body: JSON.stringify({ side, seq, move, next, ...(answer !== undefined ? { answer } : {}) }) });
    if (res === "offline" || res === "not-cloud") return { error: "No connection." };
    if (res === "signed-out") return { error: "Sign in again." };
    const out = (await res.json()) as { ask?: PartyAsk; accepted?: boolean; error?: string };
    if (res.ok) tellNews("asks");
    return res.ok && out.ask ? { ask: out.ask, accepted: !!out.accepted } : { error: out.error ?? `HTTP ${res.status}` };
  }

  /** A helper's prompt has appeared: their seconds start now. */
  async startAsk(id: string): Promise<{ ask: PartyAsk } | { error: string }> {
    const res = await this.call(`/api/asks/${encodeURIComponent(id)}/start`, { method: "POST", body: JSON.stringify({ side: "target" }) });
    if (res === "offline" || res === "not-cloud") return { error: "No connection." };
    if (res === "signed-out") return { error: "Sign in again." };
    const out = (await res.json()) as { ask?: PartyAsk; error?: string };
    if (res.ok) tellNews("asks");
    return res.ok && out.ask ? { ask: out.ask } : { error: out.error ?? `HTTP ${res.status}` };
  }

  /** This side has dealt with the answer (applied it, recorded the roll). */
  async askSeen(id: string, side: "target" | "from"): Promise<void> {
    await this.call(`/api/asks/${encodeURIComponent(id)}/seen`, { method: "POST", body: JSON.stringify({ side }) });
  }

  /** One character, with its owner: the DM opens a player's this way. */
  async get(id: string): Promise<(ServerCharacter & { owner: string }) | "offline" | "signed-out" | { error: string }> {
    const res = await this.call(`/api/characters/${encodeURIComponent(id)}`);
    if (res === "offline" || res === "not-cloud") return "offline";
    if (res === "signed-out") return res;
    const body = (await res.json()) as ServerCharacter & { owner: string; error?: string };
    if (!res.ok) return { error: body.error ?? `HTTP ${res.status}` };
    return body;
  }

  async put(data: CloudData, name: string, baseVersion?: number): Promise<PutResult> {
    const res = await this.call(`/api/characters/${encodeURIComponent(data.id)}`, { method: "PUT", body: JSON.stringify({ data, name, ...(baseVersion !== undefined ? { baseVersion } : {}) }) });
    if (res === "offline" || res === "not-cloud") return { kind: "offline" };
    if (res === "signed-out") return { kind: "signed-out" };
    const body = (await res.json()) as { version?: number; error?: string; code?: string; limit?: number; current?: ServerCharacter };
    if (res.ok) {
      tellNews("saved");
      return { kind: "saved", version: body.version! };
    }
    if (res.status === 409 && body.current) return { kind: "conflict", current: body.current };
    if (res.status === 403 && body.code === "limit") return { kind: "limit", message: body.error ?? "Character limit reached.", limit: body.limit ?? 0 };
    if (res.status === 403) return { kind: "foreign" };
    return { kind: "error", message: body.error ?? `HTTP ${res.status}` };
  }

  async remove(id: string): Promise<"deleted" | "offline" | "signed-out" | { error: string }> {
    const res = await this.call(`/api/characters/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res === "offline" || res === "not-cloud") return "offline";
    if (res === "signed-out") return res;
    if (res.ok) return "deleted";
    return { error: ((await res.json()) as { error?: string }).error ?? `HTTP ${res.status}` };
  }

  /**
   * Saves one character: a new one is created (or found already there from another device and merged);
   * a stale copy is merged with the newer one and sent again. Returns the result and the copy that was saved.
   */
  async save(data: CloudData, name: string, baseVersion?: number): Promise<PutResult & { data?: CloudData }> {
    let current = data;
    let base = baseVersion;
    for (let tries = 0; tries < 3; tries++) {
      const r = await this.put(current, name, base);
      if (r.kind !== "conflict") return { ...r, data: current };
      current = mergeCopies(current, r.current.data);
      base = r.current.version;
    }
    return { kind: "error", message: "It kept changing on another device; try again." };
  }
}

/** Another character in one of my campaigns, as the party sees it. */
export interface PartyMember {
  id: string;
  name: string;
  version: number;
  /** My characters in the same campaign. */
  with: string[];
  /** Not sent when this device has this version already. */
  data?: CloudData;
  /** For the DM: its campaign and its player's account. */
  campaign?: string;
  owner?: string;
  /** Their campaign is in session (older servers don't say: taken as yes). */
  active?: boolean;
  /** Friendly fire in their campaign: off, they can be helped but not attacked or made to save (older servers: on). */
  friendlyFire?: boolean;
}

/** A save or an attack one party member's character puts to another's, with its answer once there is one. */
export interface PartyAsk {
  id: string;
  fromId: string;
  fromName: string;
  targetId: string;
  targetName: string;
  kind: "save" | "attack" | "damage" | "notice" | "help" | "boon";
  body: unknown;
  at: number;
  deadline: number;
  answer?: unknown;
  answeredAt?: number;
  answeredBy?: "target" | "from";
  targetSeen: boolean;
  fromSeen: boolean;
  /** 29e: whose turn it is ("done" once answered), the moves so far, and how many there have been. */
  turn?: "target" | "from" | "done";
  moves?: unknown[];
  seq?: number;
}

/** A campaign's in-world date and calendar, set by the DM for every character tagged with it. */
export interface CampaignClock {
  kind: "normal" | "mithiologio" | "custom";
  custom?: CalendarDef;
  minutes: number;
}

/** A message between the DM and a player (one thread per player's account). */
export interface Message {
  id: string;
  player: string;
  fromDm: boolean;
  /** The player's characters it's for, when the DM sent it to characters or a campaign. */
  about?: string;
  body: string;
  at: number;
  readAt?: number;
  /** The D&D language it's written in (29aj): read only by a character who knows it, or understands it by magic. */
  language?: string;
}
/** The DM's Sending to a character: who it seems to come from (fixed), the words, and the answer once given. */
export interface DmSending {
  id: string;
  character: string;
  characterName: string;
  from: string;
  body: string;
  at: number;
  reply?: string;
  repliedAt?: number;
}
export interface Thread {
  player: string;
  unread: number;
  count: number;
  latest?: Message;
}

/** C1: a combat the DM runs: its turn order (highest initiative first), round and whose turn (an entry's key). */
export interface EncounterEntry {
  key: string;
  /** S1: `summon`: those a character summoned, or a companion of theirs: their hit points are on its sheet. */
  kind: "pc" | "monster" | "summon";
  /** S1 (kind summon): whose they are, whether they act right after them, and (the DM's view) who they are there. */
  summoner?: string;
  after?: boolean;
  members?: { ref: string; name: string }[];
  /** A character's id (kind pc). */
  characterId?: string;
  name: string;
  /** P2 (the DM's view): what it really is, when `name` is one the DM gave it for the players. */
  trueName?: string;
  init: number | null;
  /** L1: a character sitting out for now: in the order, its turns skipped. */
  out?: boolean;
  // C2: a monster. The DM sees its numbers; players only how hurt it is (`health`).
  creature?: string;
  ac?: number;
  hp?: number;
  maxHp?: number;
  temp?: number;
  conditions?: string[];
  recharge?: string[];
  group?: string;
  initNote?: string;
  /** M2 (the DM's view): effects on it (Bless, Bane, Slow…), rounds left and what they change. */
  effects?: MonsterEffect[];
  // C5 (the DM's view): reaction used this round, Legendary Resistance, legendary actions, concentration.
  reactionUsed?: boolean;
  /** E2: its action and bonus action used this turn (the tabletop shows and sets them too). */
  used?: { action?: boolean; bonus?: boolean };
  lrUsed?: number;
  lrMax?: number;
  laMax?: number;
  laLeft?: number;
  concentration?: string;
  /** The DM's view: slots and uses a day it has spent (`slotKey`, `dayKey`). */
  spent?: Record<string, number>;
  /** R1 (the DM's view): in another creature's form: that creature is `creature` now; `was` is its own. */
  form?: { name: string; effect?: string; was: { creature?: string; ac?: number; hp?: number; maxHp?: number } };
  /** What players see it as (Polymorph). */
  formName?: string;
  custom?: {
    text?: string;
    cr?: number;
    // C4: what settles players' attacks and spells on the DM's own creature.
    saves?: Partial<Record<"str" | "dex" | "con" | "int" | "wis" | "cha", number>>;
    resist?: string[];
    immune?: string[];
    vulnerable?: string[];
    conditionImmune?: string[];
    magicResistance?: boolean;
  };
  health?: "unhurt" | "grazed" | "hurt" | "bloodied" | "near death" | "down";
  /** A player's view: what attacks against it have now (why is the DM's to say). */
  against?: Against;
  /** The DM's view: the player's account; a player's: whether it's one of theirs. */
  owner?: string;
  mine?: boolean;
  dex?: number | null;
}
export interface Encounter {
  id: string;
  campaign: string;
  round: number;
  turn: string | null;
  startedAt: number;
  seq: number;
  order: EncounterEntry[];
}

/** A player's messages with the DM. */
export class MessagesApi {
  constructor(private readonly fetchFn: FetchFn = (i, init) => fetch(i, init)) {}
  private async call<T>(path: string, init: RequestInit = {}): Promise<T | { error: string }> {
    let res: Response;
    try {
      res = await this.fetchFn(path, { credentials: "same-origin", redirect: "manual", cache: "no-store", ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) } });
    } catch {
      return { error: "No connection." };
    }
    if (res.type === "opaqueredirect" || res.status === 401 || (res.status >= 300 && res.status < 400)) return { error: "Your sign-in ran out: reload the app to sign in again." };
    if (!(res.headers.get("content-type") ?? "").includes("application/json")) return { error: "The account server isn't here." };
    const body = (await res.json()) as T & { error?: string };
    if (!res.ok) return { error: body.error ?? `HTTP ${res.status}` };
    return body;
  }
  list = () => this.call<{ messages: Message[] }>("/api/messages");
  /** L5: the sessions of my characters' campaigns, newest first (public notes only). */
  mySessions = () => this.call<{ v: string; campaigns: SessionCampaign[] }>("/api/sessions");
  /** L7: the same, or only "the same still" when nothing changed since `v`. */
  sessionsSince = (v?: string) => this.call<{ v: string; same?: true; campaigns?: SessionCampaign[] }>(`/api/sessions${v ? `?v=${encodeURIComponent(v)}` : ""}`);
  /** C1: my characters' combats, and which of my characters are in a campaign in session. */
  combats = () => this.call<{ encounters: Encounter[]; session: string[] }>("/api/combat");
  /** E6: how far everyone they see is from a character or a monster, on the tabletop's map (none: no map shows them). */
  near = (from: string) => this.call<{ near: Record<string, { feet: number; up?: number }> | null }>(`/api/combat/near?from=${encodeURIComponent(from)}`);
  /** A monster's breath or spell is about to go off: its area wants a place on the DM's map. `off`: not after all. */
  aim = (from: string, name: string, text?: string, off?: boolean) => this.call<{ ok: boolean }>("/api/combat/aim", { method: "POST", body: JSON.stringify({ from, name, ...(text ? { text } : {}), ...(off ? { off: true } : {}) }) });
  /** Who stands in the area of a spell of theirs on the map. */
  caught = (from: string, spell: string) => this.call<{ caught: { inside?: string[]; seen: string[] } | null }>(`/api/combat/caught?from=${encodeURIComponent(from)}&spell=${encodeURIComponent(spell)}`);
  combatInit = (id: string, characterId: string, init: number, dex: number) => this.call<{ ok: boolean }>(`/api/combat/${id}`, { method: "POST", body: JSON.stringify({ action: "init", characterId, init, dex }) });
  /** C5b: a combat's log (players: the public lines; the DM: theirs and what the summary counts). */
  combatLog = (id: string) => this.call<{ log: CombatLogLine[] }>(`/api/combat/${id}/log`);
  /** C5b: summaries of ended combats (one, by its combat's id). */
  combatHistory = (id?: string) => this.call<{ summaries: CombatHistoryItem[] }>(`/api/combat/history${id ? `?id=${encodeURIComponent(id)}` : ""}`);
  /** `key`: the turn of those it summoned, not its own. */
  combatEndTurn = (id: string, characterId: string, key?: string) => this.call<{ ok: boolean }>(`/api/combat/${id}`, { method: "POST", body: JSON.stringify({ action: "end-turn", characterId, ...(key ? { key } : {}) }) });
  /** S1: those who fight beside a character now, all of them. */
  /** What a character's concentration held on monsters ends. `keep`: what they concentrate on now. */
  combatRelease = (id: string, characterId: string, keep?: string) => this.call<{ ok: boolean }>(`/api/combat/${id}`, { method: "POST", body: JSON.stringify({ action: "release", characterId, ...(keep ? { keep } : {}) }) });
  combatSummons = (id: string, characterId: string, lines: unknown[]) => this.call<{ ok: boolean }>(`/api/combat/${id}`, { method: "POST", body: JSON.stringify({ action: "summons", characterId, lines }) });
  send = (body: string, language?: string) => this.call<{ id: string; at: number }>("/api/messages", { method: "POST", body: JSON.stringify({ body, ...(language ? { language } : {}) }) });
  markRead = () => this.call<{ read: boolean }>("/api/messages", { method: "POST", body: JSON.stringify({ read: true }) });
  sendings = () => this.call<{ sendings: DmSending[] }>("/api/sendings");
  answerSending = (id: string, reply: string) => this.call<{ replied: boolean }>(`/api/sendings/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ reply }) });
}

// ---- The admin page ----

/** L5: one session of a campaign: its number, title, dates and notes (markdown; the DM's own only to the DM). */
export interface CampaignSession {
  id: string;
  campaign: string;
  number: number;
  title: string;
  playedOn: string;
  inGame: string;
  publicNotes: string;
  gmNotes?: string;
  /** L7: still being written: only the DM has it. */
  draft?: boolean;
  /** When it was sent to the campaign's characters. */
  sentAt?: number;
  createdAt: number;
  updatedAt: number;
}
export type SessionFields = Partial<Pick<CampaignSession, "number" | "title" | "playedOn" | "inGame" | "publicNotes" | "gmNotes" | "draft">>;
/** A campaign with its sessions: my characters in it (the DM: every character in it, with names). */
export interface SessionCampaign {
  campaign: string;
  characters: string[];
  members?: { id: string; name: string }[];
  sessions: CampaignSession[];
}

export interface AdminCampaign {
  name: string;
  characters: { id: string; name: string }[];
  clock?: CampaignClock;
  updatedAt?: number;
  /** In session: its characters can target each other. */
  active?: boolean;
  /** Friendly fire (off: players only help each other). */
  friendlyFire?: boolean;
}

export interface AdminPlayer {
  email: string;
  limit: number;
  count: number;
  addedAt: number;
}
export interface AdminList {
  defaultLimit: number;
  admin: { email: string; count: number };
  players: AdminPlayer[];
  /** Accounts taken off the list whose characters are still kept. */
  removed: { email: string; count: number }[];
}
export const TAG_KINDS = ["player", "character", "level", "campaign", "general"] as const;
export type TagKind = (typeof TAG_KINDS)[number];
export interface AdminCharacter {
  id: string;
  owner: string;
  name: string;
  version: number;
  updatedAt: number;
  /** Its level, from its saved data. */
  level?: number;
  /** The admin's own tags (typed; empty ones fall back to the owner, the name and the level). */
  tags?: Partial<Record<TagKind, string>>;
}

/** The admin's calls; anything but a JSON answer comes back as an error message. */
export class AdminApi {
  constructor(private readonly fetchFn: FetchFn = (i, init) => fetch(i, init)) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T | { error: string }> {
    let res: Response;
    try {
      res = await this.fetchFn(path, { credentials: "same-origin", redirect: "manual", cache: "no-store", ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) } });
    } catch {
      return { error: "No connection." };
    }
    if (res.type === "opaqueredirect" || res.status === 401 || (res.status >= 300 && res.status < 400)) return { error: "Your sign-in ran out: reload the app to sign in again." };
    if (!(res.headers.get("content-type") ?? "").includes("application/json")) return { error: "The account server isn't here." };
    const body = (await res.json()) as T & { error?: string };
    if (!res.ok) return { error: body.error ?? `HTTP ${res.status}` };
    return body;
  }

  players = () => this.call<AdminList>("/api/admin/players");
  setPlayer = (email: string, limit?: number) => this.call<{ email: string; limit: number; count: number; note?: string }>(`/api/admin/players/${encodeURIComponent(email)}`, { method: "PUT", body: JSON.stringify(limit === undefined ? {} : { limit }) });
  removePlayer = (email: string) => this.call<{ email: string; characters: number }>(`/api/admin/players/${encodeURIComponent(email)}`, { method: "DELETE" });
  characters = () => this.call<{ characters: AdminCharacter[] }>("/api/admin/characters");
  character = (id: string) => this.call<AdminCharacter & { data: CloudData }>(`/api/admin/characters/${encodeURIComponent(id)}`);
  deleteCharacter = (id: string) => this.call<{ deleted: boolean }>(`/api/admin/characters/${encodeURIComponent(id)}`, { method: "DELETE" });
  /** To another account on the list (or the admin's); refused past their limit. */
  moveCharacter = (id: string, to: string, copy = false) => this.call<{ id: string; owner: string; from: string; copyOf?: string }>(`/api/admin/characters/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ to, ...(copy ? { copy: true } : {}) }) });
  threads = () => this.call<{ threads: Thread[] }>("/api/admin/messages");
  sendSending = (characters: string[], from: string, body: string) => this.call<{ sent: string[] }>("/api/admin/sendings", { method: "POST", body: JSON.stringify({ characters, from, body }) });
  sendingAnswers = () => this.call<{ answers: DmSending[] }>("/api/admin/sendings");
  seenAnswer = (id: string) => this.call<{ seen: boolean }>(`/api/admin/sendings/${encodeURIComponent(id)}`, { method: "POST", body: "{}" });
  thread = (player: string) => this.call<{ messages: Message[] }>(`/api/admin/messages/${encodeURIComponent(player)}`);
  readThread = (player: string) => this.call<{ read: boolean }>(`/api/admin/messages/${encodeURIComponent(player)}`, { method: "POST", body: "{}" });
  /** C1: the DM's combats, and the campaigns in session (to start one). */
  combats = () => this.call<{ encounters: Encounter[]; campaigns: { name: string; characters: { id: string; name: string; owner: string }[] }[] }>("/api/admin/combat");
  /** M3: the DM's own stat blocks, kept in the account. */
  creatures = () => this.call<{ creatures: unknown[] }>("/api/admin/creatures");
  saveCreature = (creature: { id: string }) => this.call<{ ok: true }>(`/api/admin/creatures/${creature.id}`, { method: "PUT", body: JSON.stringify({ creature }) });
  looks = () => this.call<{ looks: Record<string, Looks> }>("/api/admin/looks");
  findPicture = (link: string) => this.call<{ link: string }>("/api/admin/looks/find", { method: "POST", body: JSON.stringify({ link }) });
  saveLooks = (id: string, looks: Looks) => this.call<{ ok: true }>(`/api/admin/looks/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ looks }) });
  deleteCreature = (id: string) => this.call<{ ok: true }>(`/api/admin/creatures/${id}`, { method: "DELETE" });
  /** L1: `exclude`: characters of the campaign left out of it. */
  startCombat = (campaign: string, exclude: string[] = []) => this.call<Encounter>("/api/admin/combat", { method: "POST", body: JSON.stringify({ campaign, ...(exclude.length ? { exclude } : {}) }) });
  combatDo = (id: string, action: "next" | "prev" | "begin" | "end" | "init" | "add" | "monster" | "remove" | "log" | "pc", extra: Record<string, unknown> = {}) => this.call<Encounter | { ended: true }>(`/api/admin/combat/${id}`, { method: "POST", body: JSON.stringify({ action, ...extra }) });
  sendMessage = (to: { players?: string[]; characters?: string[]; campaign?: string }, body: string, language?: string) => this.call<{ sent: string[] }>("/api/admin/messages", { method: "POST", body: JSON.stringify({ ...to, body, ...(language ? { language } : {}) }) });
  campaigns = () => this.call<{ campaigns: AdminCampaign[] }>("/api/admin/campaigns");
  setClock = (name: string, clock: CampaignClock) => this.call<{ name: string; clock: CampaignClock }>(`/api/admin/campaigns/${encodeURIComponent(name)}`, { method: "PUT", body: JSON.stringify(clock) });
  removeClock = (name: string) => this.call<{ removed: boolean }>(`/api/admin/campaigns/${encodeURIComponent(name)}`, { method: "DELETE" });
  /** Puts a campaign in session (its characters can target each other) or out of it. */
  setFriendlyFire = (name: string, on: boolean) => this.call<{ name: string; friendlyFire: boolean }>(`/api/admin/campaigns/${encodeURIComponent(name)}/friendly-fire`, { method: "PUT", body: JSON.stringify({ on }) });
  /** L5: a campaign's sessions (with the DM's notes), a new one (the next number unless given), one changed or deleted. */
  sessions = (name: string) => this.call<{ campaign: string; sessions: CampaignSession[] }>(`/api/admin/campaigns/${encodeURIComponent(name)}/sessions`);
  newSession = (name: string, fields: SessionFields) => this.call<CampaignSession>(`/api/admin/campaigns/${encodeURIComponent(name)}/sessions`, { method: "POST", body: JSON.stringify(fields) });
  saveSession = (id: string, fields: SessionFields) => this.call<CampaignSession>(`/api/admin/sessions/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(fields) });
  deleteSession = (id: string) => this.call<{ id: string; deleted: boolean }>(`/api/admin/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
  setActive = (name: string, active: boolean) => this.call<{ name: string; active: boolean }>(`/api/admin/campaigns/${encodeURIComponent(name)}/active`, { method: "PUT", body: JSON.stringify({ active }) });
  setTags = (id: string, tags: Partial<Record<TagKind, string>>) => this.call<{ id: string; tags: Partial<Record<TagKind, string>> }>(`/api/admin/characters/${encodeURIComponent(id)}/tags`, { method: "PUT", body: JSON.stringify(tags) });
}

/**
 * Signing in again: a page the offline copy never answers (it goes to the server, so Cloudflare Access
 * shows its sign-in first), which then sends the browser back to the app.
 */
export const SIGN_IN_URL = "/api/signin";
export const signInAgain = () => location.assign(SIGN_IN_URL);

/**
 * Signing out: this browser forgets which account it was on (so the next person here sees the sign-in, not
 * the last account's characters), then Cloudflare Access ends the sign-in.
 */
export const signOut = () => {
  remember(undefined);
  location.assign(SIGN_OUT_URL);
};

/** Signing out of the account (Cloudflare Access's own address). */
export const SIGN_OUT_URL = "/cdn-cgi/access/logout";

/** For tests. */
export const _remember = remember;

/** C5b: a line of a combat's log. */
export interface CombatLogLine {
  id: string;
  at: number;
  kind: string;
  text: string;
  dmText?: string;
  data?: Record<string, unknown>;
}
/** C5b: an ended combat's summary, as kept. */
export interface CombatHistoryItem {
  id: string;
  campaign: string;
  characters: string[];
  startedAt: number;
  endedAt: number;
  summary: unknown;
}

/** M2: an effect on a monster: rounds left (down at the start of its turn), and its changes to its rolls and AC. */
export interface MonsterEffect {
  id: string;
  name: string;
  rounds?: number;
  from?: string;
  mods?: EffectMods;
  /** The condition it gives (Hold Person: paralyzed): its chip goes when it ends. */
  condition?: string;
  /** More of them, that go with it as well (Hypnotic Pattern: charmed and incapacitated). */
  also?: string[];
  /** R1: who cast it (a character's id), and that it lasts only while they concentrate. */
  by?: string;
  concentration?: boolean;
  /** It ends as this one (a line of the combat) starts or ends a turn, `n` times from now. */
  until?: { key: string; when: "start" | "end"; n?: number };
  /** Spent by the next attack against it, the next it makes, or its next save. */
  next?: "against" | "by" | "save";
}
export interface EffectMods {
  /** AC up or down (Shield of Faith +2, Slow −2). */
  ac?: number;
  /** Added to its attack rolls, saves, checks, Dexterity saves: "+1d4", "-1d4", "-2". */
  attack?: string;
  save?: string;
  check?: string;
  /** Added to its weapon damage (Enlarge +1d4, Reduce −1d4). */
  damage?: string;
  dexSave?: string;
  /** Some abilities' saves or checks (Enlarge: Strength with advantage). */
  saveModes?: Partial<Record<Ability, "advantage" | "disadvantage">>;
  checkModes?: Partial<Record<Ability, "advantage" | "disadvantage">>;
  /** Damage it resists, is immune or vulnerable to while it's on (Stoneskin, Protection from Energy). */
  resist?: string[];
  immune?: string[];
  vulnerable?: string[];
  attackMode?: "advantage" | "disadvantage";
  saveMode?: "advantage" | "disadvantage";
  checkMode?: "advantage" | "disadvantage";
  dexSaveMode?: "advantage" | "disadvantage";
  /** Attacks against it (Faerie Fire: advantage). */
  attackers?: "advantage" | "disadvantage";
  /** Feet more or less of its speeds. */
  speed?: number;
  note?: string;
}

import { asParty } from "../../store/src/opened.js";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateKeyPairSync, createSign } from "node:crypto";
import { handle, healthState, type Env } from "../src/index.js";
import { d1 } from "./d1.js";
import { clearKeyCache } from "../src/auth.js";

const TEAM = "table.cloudflareaccess.com";
const AUD = "aud-123";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...(publicKey.export({ format: "jwk" }) as JsonWebKey), kid: "k1", alg: "RS256" };
const certs = async (url: string) => (url === `https://${TEAM}/cdn-cgi/access/certs` ? new Response(JSON.stringify({ keys: [jwk] })) : new Response("", { status: 404 }));

const b64 = (o: unknown) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
function token(email: string, opts: { aud?: string; exp?: number; key?: typeof privateKey; iss?: string } = {}) {
  const h = b64({ alg: "RS256", kid: "k1", typ: "JWT" });
  const p = b64({ email, aud: [opts.aud ?? AUD], iss: opts.iss ?? `https://${TEAM}`, exp: opts.exp ?? Math.floor(Date.now() / 1000) + 3600, iat: Math.floor(Date.now() / 1000) });
  const s = createSign("RSA-SHA256").update(`${h}.${p}`).sign(opts.key ?? privateKey).toString("base64url");
  return `${h}.${p}.${s}`;
}

let env: Env;
/** How long the database takes to answer, at most (0: at once). */
const lag = { ms: 0 };
const ADMIN = "micyemail@gmail.com";
const call = async (method: string, path: string, as?: string | null, body?: unknown, headers: Record<string, string> = {}) => {
  const h: Record<string, string> = { ...headers };
  if (as) h["Cf-Access-Jwt-Assertion"] = token(as);
  const res = await handle(new Request(`https://app.example${path}`, { method, headers: h, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), env, certs);
  const text = await res.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, data };
};
const char = (id: string, name = "Hero") => ({ id, snapshot: { id, name }, ops: [] });
const save = (as: string, id: string, baseVersion?: number) => call("PUT", `/api/characters/${id}`, as, { data: char(id), name: "Hero", ...(baseVersion !== undefined ? { baseVersion } : {}) });

beforeAll(() => clearKeyCache());
beforeEach(() => {
  lag.ms = 0;
  env = { DB: d1(lag), ADMIN_EMAIL: ADMIN, TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, DEFAULT_LIMIT: "6", ASSETS: { fetch: async () => new Response("<app>") } as unknown as Fetcher };
});

describe("21a: who is signed in", () => {
  it("only a token signed by the Access team's key, for this app, not expired, counts", async () => {
    expect((await call("GET", "/api/me", null)).status).toBe(401);
    // An email header from the browser is never trusted.
    expect((await call("GET", "/api/me", null, undefined, { "Cf-Access-Authenticated-User-Email": ADMIN })).status).toBe(401);
    const bad = async (t: string) => (await handle(new Request("https://app.example/api/me", { headers: { "Cf-Access-Jwt-Assertion": t } }), env, certs)).status;
    expect(await bad(token(ADMIN, { key: other.privateKey }))).toBe(401);
    expect(await bad(token(ADMIN, { aud: "someone-else" }))).toBe(401);
    expect(await bad(token(ADMIN, { exp: Math.floor(Date.now() / 1000) - 10 }))).toBe(401);
    expect(await bad(token(ADMIN, { iss: "https://evil.cloudflareaccess.com" }))).toBe(401);
    expect(await bad("not.a.token")).toBe(401);
    expect((await call("GET", "/api/me", "MicyEmail@Gmail.com")).data).toMatchObject({ email: ADMIN, admin: true, limit: null });
  });
  it("signing in again: back to the app (Access has signed the person in on the way)", async () => {
    const r = await handle(new Request("https://app.example/api/signin", { headers: { "Cf-Access-Jwt-Assertion": token(ADMIN) } }), env, certs);
    expect([r.status, r.headers.get("location")]).toEqual([302, "/"]);
  });
  it("an account not on the list: no app, no API", async () => {
    const page = await call("GET", "/", "stranger@gmail.com");
    expect(page.status).toBe(403);
    expect(String(page.data)).toMatch(/isn't on the list/);
    expect((await call("GET", "/api/characters", "stranger@gmail.com")).status).toBe(403);
    expect((await call("GET", "/", ADMIN)).data).toBe("<app>");
    // Shown inside the tabletop's page, and nobody else's.
    const html = { ...env, ASSETS: { fetch: async () => new Response("<app>", { headers: { "content-type": "text/html", etag: "x" } }) } as unknown as Fetcher };
    const framed = async (e: Env) => (await handle(new Request("https://c.example/?window=character:a", { headers: { "cf-access-jwt-assertion": await token(ADMIN) } }), e)).headers;
    expect((await framed({ ...html, TABLETOP_URL: "https://vtt.example/" })).get("content-security-policy")).toBe("frame-ancestors 'self' https://vtt.example");
    expect((await framed(html)).get("content-security-policy")).toBe("frame-ancestors 'self'");
    expect((await framed(html)).get("etag")).toBe("x");
  });
});

describe("Cloudflare's own sign-in (ctx.access)", () => {
  const viaCtx = (email: string, aud = AUD) => handle(new Request("https://app.example/api/me"), env, certs, Date.now(), { access: { aud, getIdentity: async () => ({ email }) } });
  it("counts for this app only; a browser header never does", async () => {
    expect(await (await viaCtx(ADMIN)).json()).toMatchObject({ email: ADMIN, admin: true });
    expect((await viaCtx(ADMIN, "another-app")).status).toBe(401);
    expect((await viaCtx("stranger@gmail.com")).status).toBe(403);
  });
});

describe("21a: the admin's list", () => {
  it("adds a player (6 by default), changes the limit, removes them; players can't", async () => {
    expect((await call("PUT", "/api/admin/players/Nikos@Gmail.com", ADMIN, {})).data).toMatchObject({ email: "nikos@gmail.com", limit: 6 });
    expect((await call("GET", "/api/me", "nikos@gmail.com")).data).toMatchObject({ admin: false, limit: 6, count: 0 });
    expect((await call("PUT", "/api/admin/players/nikos@gmail.com", ADMIN, { limit: 8 })).data.limit).toBe(8);
    expect((await call("PUT", "/api/admin/players/nikos@gmail.com", ADMIN, { limit: -1 })).status).toBe(400);
    expect((await call("PUT", "/api/admin/players/not-an-email", ADMIN, {})).status).toBe(400);
    expect((await call("PUT", `/api/admin/players/${ADMIN}`, ADMIN, {})).status).toBe(400);
    expect((await call("GET", "/api/admin/players", "nikos@gmail.com")).status).toBe(403);
    expect((await call("PUT", "/api/admin/players/friend@gmail.com", "nikos@gmail.com", {})).status).toBe(403);
    const list = (await call("GET", "/api/admin/players", ADMIN)).data;
    expect(list.players).toEqual([expect.objectContaining({ email: "nikos@gmail.com", limit: 8, count: 0 })]);
    await call("DELETE", "/api/admin/players/nikos@gmail.com", ADMIN);
    expect((await call("GET", "/api/me", "nikos@gmail.com")).status).toBe(403);
  });
});

describe("21a: characters and the limit", () => {
  beforeEach(async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
  });
  it("six are kept; the seventh is blocked; deleting one makes room", async () => {
    for (let i = 1; i <= 6; i++) expect((await save("eleni@gmail.com", `c${i}`)).status).toBe(201);
    const seventh = await save("eleni@gmail.com", "c7");
    expect(seventh.status).toBe(403);
    expect(seventh.data).toMatchObject({ code: "limit", limit: 6, count: 6 });
    // Saving one she already has still works.
    expect((await save("eleni@gmail.com", "c1", 1)).status).toBe(200);
    expect((await call("DELETE", "/api/characters/c3", "eleni@gmail.com")).data.deleted).toBe(true);
    expect((await save("eleni@gmail.com", "c7")).status).toBe(201);
    expect((await call("GET", "/api/characters", "eleni@gmail.com")).data.characters).toHaveLength(6);
  });
  it("the admin has no limit", async () => {
    for (let i = 1; i <= 8; i++) expect((await save(ADMIN, `a${i}`)).status).toBe(201);
  });
  it("a lower limit keeps what they have but blocks new ones", async () => {
    for (let i = 1; i <= 3; i++) await save("eleni@gmail.com", `c${i}`);
    expect((await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, { limit: 2 })).data.note).toMatch(/already have 3/);
    expect((await save("eleni@gmail.com", "c4")).status).toBe(403);
    expect((await call("GET", "/api/characters", "eleni@gmail.com")).data.characters).toHaveLength(3);
  });
  it("someone else's character: can't be read, overwritten or deleted", async () => {
    await save("eleni@gmail.com", "mine");
    expect((await call("GET", "/api/characters/mine", "kostas@gmail.com")).status).toBe(403);
    expect((await save("kostas@gmail.com", "mine", 1)).status).toBe(403);
    expect((await call("DELETE", "/api/characters/mine", "kostas@gmail.com")).status).toBe(403);
    expect((await call("GET", "/api/characters", "kostas@gmail.com")).data.characters).toEqual([]);
    // The admin sees everyone's.
    expect((await call("GET", "/api/admin/characters", ADMIN)).data.characters).toEqual([expect.objectContaining({ id: "mine", owner: "eleni@gmail.com" })]);
    expect((await call("GET", "/api/admin/characters/mine", ADMIN)).data.data).toMatchObject({ id: "mine" });
  });
  it("a save from an older copy is refused with the newer one", async () => {
    await save("eleni@gmail.com", "c1");
    expect((await save("eleni@gmail.com", "c1", 1)).data.version).toBe(2);
    const stale = await save("eleni@gmail.com", "c1", 1);
    expect(stale.status).toBe(409);
    expect(stale.data.current).toMatchObject({ id: "c1", version: 2 });
    expect((await save("eleni@gmail.com", "c1")).status).toBe(409);
  });
  it("checks: id must match, size capped", async () => {
    expect((await call("PUT", "/api/characters/x1", "eleni@gmail.com", { data: char("x2") })).status).toBe(400);
    const big = { data: { ...char("x3"), pad: "a".repeat(1_600_000) } };
    expect((await call("PUT", "/api/characters/x3", "eleni@gmail.com", big)).status).toBe(413);
  });
  it("taken off the list: they can't get in; their characters stay for the admin", async () => {
    await save("kostas@gmail.com", "k1");
    expect((await call("DELETE", "/api/admin/players/kostas@gmail.com", ADMIN)).data).toMatchObject({ removed: true, characters: 1 });
    expect((await call("GET", "/api/characters", "kostas@gmail.com")).status).toBe(403);
    expect((await call("GET", "/api/admin/players", ADMIN)).data.removed).toEqual([{ email: "kostas@gmail.com", count: 1 }]);
  });
});

describe("25n: moving a character to another account", () => {
  it("the admin moves one of theirs to a player on the list; it leaves their list and joins the player's; never past the limit, never to someone off the list", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, { limit: 1 });
    await save(ADMIN, "c1");
    await save(ADMIN, "c2");
    expect((await call("POST", "/api/admin/characters/c1", ADMIN, { to: "nobody@gmail.com" })).status).toBe(400);
    expect((await call("POST", "/api/admin/characters/c1", ADMIN, { to: ADMIN })).status).toBe(400);
    const moved = await call("POST", "/api/admin/characters/c1", ADMIN, { to: "Eleni@Gmail.com" });
    expect(moved.data).toMatchObject({ id: "c1", owner: "eleni@gmail.com", from: ADMIN });
    expect((await call("GET", "/api/characters", ADMIN)).data.characters.map((c: { id: string }) => c.id)).toEqual(["c2"]);
    const hers = (await call("GET", "/api/characters", "eleni@gmail.com")).data.characters;
    expect(hers.map((c: { id: string }) => c.id)).toEqual(["c1"]);
    // At her limit (1): the next one isn't moved.
    const full = await call("POST", "/api/admin/characters/c2", ADMIN, { to: "eleni@gmail.com" });
    expect([full.status, full.data.code]).toEqual([409, "limit"]);
    // And back to the admin (no limit).
    expect((await call("POST", "/api/admin/characters/c1", ADMIN, { to: ADMIN })).data.owner).toBe(ADMIN);
    // Only the admin can move characters.
    expect((await call("POST", "/api/admin/characters/c1", "eleni@gmail.com", { to: "eleni@gmail.com" })).status).toBe(403);
  });
});

describe("25o: copies and the admin's tags", () => {
  it("a copy to another account (or to the admin) gets its own id; the original stays; tags are the admin's only", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, { limit: 3 });
    await save("eleni@gmail.com", "e1");
    // A copy of Eleni's character into the admin's account.
    const c = await call("POST", "/api/admin/characters/e1", ADMIN, { to: ADMIN, copy: true });
    expect(c.data).toMatchObject({ owner: ADMIN, from: "eleni@gmail.com", copyOf: "e1" });
    expect(c.data.id).not.toBe("e1");
    const mine = (await call("GET", `/api/characters/${c.data.id}`, ADMIN)).data;
    expect(mine.data.snapshot.id).toBe(c.data.id);
    expect((await call("GET", "/api/characters", "eleni@gmail.com")).data.characters.map((x: { id: string }) => x.id)).toEqual(["e1"]);
    // A copy to her own account too (a second one).
    expect((await call("POST", "/api/admin/characters/e1", ADMIN, { to: "eleni@gmail.com", copy: true })).data.owner).toBe("eleni@gmail.com");
    // Tags: typed by the admin; the list carries them and the level.
    expect((await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: " Ξέφωτο της Φωτιάς ", general: "", player: "Eleni" })).data.tags).toEqual({ campaign: "Ξέφωτο της Φωτιάς", player: "Eleni" });
    const list = (await call("GET", "/api/admin/characters", ADMIN)).data.characters;
    expect(list.find((x: { id: string }) => x.id === "e1").tags).toEqual({ campaign: "Ξέφωτο της Φωτιάς", player: "Eleni" });
    expect((await call("PUT", "/api/admin/characters/e1/tags", "eleni@gmail.com", { campaign: "x" })).status).toBe(403);
    // A copy made after the tags carries them.
    const c2 = await call("POST", "/api/admin/characters/e1", ADMIN, { to: ADMIN, copy: true });
    expect((await call("GET", "/api/admin/characters", ADMIN)).data.characters.find((x: { id: string }) => x.id === c2.data.id).tags.campaign).toBe("Ξέφωτο της Φωτιάς");
    // Back to the default: all empty.
    expect((await call("PUT", "/api/admin/characters/e1/tags", ADMIN, {})).data.tags).toEqual({});
  });
});

describe("27a: the DM opens a player's character", () => {
  it("the admin reads and saves it in place; it stays the player's; the admin can't delete it this way", async () => {
    // Players must be on the list to have characters.
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    expect((await save("eleni@gmail.com", "hers")).status).toBe(201);
    const got = await call("GET", "/api/characters/hers", ADMIN);
    expect(got.data).toMatchObject({ id: "hers", owner: "eleni@gmail.com", version: 1 });
    expect((await save(ADMIN, "hers", 1)).status).toBe(200);
    // A stale copy from the DM is refused with the newer one, like any device.
    expect((await save(ADMIN, "hers", 1)).status).toBe(409);
    const mine = await call("GET", "/api/characters", "eleni@gmail.com");
    expect(mine.data.characters).toEqual([expect.objectContaining({ id: "hers", owner: "eleni@gmail.com", version: 2 })]);
    expect((await call("GET", "/api/characters", ADMIN)).data.characters).toEqual([]);
    expect((await call("DELETE", "/api/characters/hers", ADMIN)).status).toBe(403);
    // Another player still can't.
    expect((await call("GET", "/api/characters/hers", "kostas@gmail.com")).status).toBe(403);
  });
});

describe("27b: campaign clocks", () => {
  it("one clock per Campaign tag: the admin sets it, players get it for their tagged characters only", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("eleni@gmail.com", "e2");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω, Πάτο2" });
    // A player can't set one.
    expect((await call("PUT", "/api/admin/campaigns/Έρω", "eleni@gmail.com", { kind: "normal", minutes: 10 })).status).toBe(403);
    expect((await call("PUT", "/api/admin/campaigns/Έρω", ADMIN, { kind: "weird", minutes: 10 })).status).toBe(400);
    expect((await call("PUT", "/api/admin/campaigns/Έρω", ADMIN, { kind: "custom", minutes: 10 })).status).toBe(400);
    expect((await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}`, ADMIN, { kind: "mithiologio", minutes: 5000 })).status).toBe(200);
    const list = (await call("GET", "/api/admin/campaigns", ADMIN)).data.campaigns;
    expect(list).toEqual([expect.objectContaining({ name: "Έρω", clock: { kind: "mithiologio", minutes: 5000 }, characters: expect.arrayContaining([expect.objectContaining({ id: "e1" }), expect.objectContaining({ id: "k1" })]) })]);
    expect((await call("GET", "/api/clocks", "eleni@gmail.com")).data.clocks).toEqual({ e1: { kind: "mithiologio", minutes: 5000 } });
    expect((await call("GET", "/api/clocks", "kostas@gmail.com")).data.clocks).toEqual({ k1: { kind: "mithiologio", minutes: 5000 } });
    expect(Object.keys((await call("GET", "/api/clocks", ADMIN)).data.clocks).sort()).toEqual(["e1", "k1"]);
    expect((await call("DELETE", `/api/admin/campaigns/${encodeURIComponent("Έρω")}`, ADMIN)).status).toBe(200);
    expect((await call("GET", "/api/clocks", "eleni@gmail.com")).data.clocks).toEqual({});
  });
});

describe("27c: messages", () => {
  it("the DM writes to a campaign, a character or a player; each player sees only their own thread and can answer", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    expect((await call("POST", "/api/admin/messages", ADMIN, { body: "   " })).status).toBe(400);
    expect((await call("POST", "/api/admin/messages", ADMIN, { body: "Hi", campaign: "Nowhere" })).status).toBe(400);
    const sent = await call("POST", "/api/admin/messages", ADMIN, { body: "Session on Friday", campaign: "Έρω" });
    expect(sent.data.sent.sort()).toEqual(["eleni@gmail.com", "kostas@gmail.com"]);
    await call("POST", "/api/admin/messages", ADMIN, { body: "Only you", characters: ["e1"] });
    const el = (await call("GET", "/api/messages", "eleni@gmail.com")).data.messages;
    expect(el.map((m: { body: string; fromDm: boolean; about?: string }) => [m.body, m.fromDm, m.about])).toEqual([["Session on Friday", true, "Hero"], ["Only you", true, "Hero"]]);
    expect((await call("GET", "/api/messages", "kostas@gmail.com")).data.messages).toHaveLength(1);
    // A player answers; the DM sees it unread, reads it.
    expect((await call("POST", "/api/messages", "eleni@gmail.com", { body: "I'll be there" })).status).toBe(201);
    const threads = (await call("GET", "/api/admin/messages", ADMIN)).data.threads;
    expect(threads.find((t: { player: string }) => t.player === "eleni@gmail.com")).toMatchObject({ unread: 1, count: 3, latest: { body: "I'll be there", fromDm: false } });
    await call("POST", "/api/admin/messages/eleni%40gmail.com", ADMIN, {});
    expect((await call("GET", "/api/admin/messages", ADMIN)).data.threads.find((t: { player: string }) => t.player === "eleni@gmail.com").unread).toBe(0);
    // The player marks the DM's read.
    await call("POST", "/api/messages", "eleni@gmail.com", { read: true });
    expect((await call("GET", "/api/messages", "eleni@gmail.com")).data.messages.filter((m: { fromDm: boolean; readAt?: number }) => m.fromDm && !m.readAt)).toEqual([]);
    // Players can't use the DM's side.
    expect((await call("GET", "/api/admin/messages", "eleni@gmail.com")).status).toBe(403);
    expect((await call("POST", "/api/admin/messages", "eleni@gmail.com", { body: "x", players: ["kostas@gmail.com"] })).status).toBe(403);
  });
});

describe("27f: the DM's Sending", () => {
  it("reaches the character's player with its sender fixed; their answer goes back to the DM once", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    expect((await call("POST", "/api/admin/sendings", ADMIN, { characters: ["e1"], body: "Come", from: "" })).status).toBe(400);
    expect((await call("POST", "/api/admin/sendings", ADMIN, { characters: ["e1"], body: "Come to the tower at dusk.", from: "Archmage Teliol" })).data.sent).toEqual(["Hero"]);
    const pending = (await call("GET", "/api/sendings", "eleni@gmail.com")).data.sendings;
    expect(pending).toEqual([expect.objectContaining({ character: "e1", from: "Archmage Teliol", body: "Come to the tower at dusk." })]);
    // Another player can't answer it.
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    expect((await call("POST", `/api/sendings/${pending[0].id}`, "kostas@gmail.com", { reply: "x" })).status).toBe(404);
    expect((await call("POST", `/api/sendings/${pending[0].id}`, "eleni@gmail.com", { reply: "On my way." })).status).toBe(200);
    expect((await call("GET", "/api/sendings", "eleni@gmail.com")).data.sendings).toEqual([]);
    const answers = (await call("GET", "/api/admin/sendings", ADMIN)).data.answers;
    expect(answers).toEqual([expect.objectContaining({ reply: "On my way.", characterName: "Hero" })]);
    await call("POST", `/api/admin/sendings/${answers[0].id}`, ADMIN, {});
    expect((await call("GET", "/api/admin/sendings", ADMIN)).data.answers).toEqual([]);
    // Both are in the message thread.
    const thread = (await call("GET", "/api/admin/messages/eleni%40gmail.com", ADMIN)).data.messages.map((m: { body: string }) => m.body);
    expect(thread).toEqual(["✦ Sending from Archmage Teliol: Come to the tower at dusk.", "✦ Answer to the Sending from Archmage Teliol: On my way."]);
  });
});

describe("28b: the party", () => {
  it("characters of one campaign see each other (without notes or story) and can send each other allowed changes", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    const withNotes = (id: string) => ({ id, snapshot: { id, name: id, notes: [{ id: "n", title: "secret" }], story: { backstory: "secret", calendar: { minutes: 5 } } }, ops: [{ id: "o1", at: "1", author: "player", type: "addNote", payload: { title: "secret", body: "x" } }, { id: "o2", at: "2", author: "player", type: "damage", payload: { amount: 1 } }] });
    await call("PUT", "/api/characters/e1", "eleni@gmail.com", { data: withNotes("e1"), name: "Eleni's" });
    await call("PUT", "/api/characters/k1", "kostas@gmail.com", { data: withNotes("k1"), name: "Kostas's" });
    await call("PUT", "/api/characters/k2", "kostas@gmail.com", { data: withNotes("k2"), name: "Other campaign" });
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    await call("PUT", "/api/admin/characters/k2/tags", ADMIN, { campaign: "Πάτο2" });
    const party = (await call("GET", "/api/party", "eleni@gmail.com")).data.party;
    expect(party.map((p: { id: string; with: string[] }) => [p.id, p.with])).toEqual([["k1", ["e1"]]]);
    expect(party[0].data.snapshot.notes).toEqual([]);
    expect(party[0].data.snapshot.story).toEqual({ calendar: { minutes: 5 } });
    expect(party[0].data.ops.map((o: { type: string }) => o.type)).toEqual(["damage"]);
    const op = { id: "p1", at: "3", author: "whoever", type: "addEffect", payload: { instanceId: "i", effect: "effect:bless" } };
    // Only from my own character, only to my campaign, only allowed kinds of change.
    expect((await call("POST", "/api/party/k1", "eleni@gmail.com", { from: "k1", ops: [op] })).status).toBe(403);
    expect((await call("POST", "/api/party/k2", "eleni@gmail.com", { from: "e1", ops: [op] })).status).toBe(403);
    expect((await call("POST", "/api/party/k1", "eleni@gmail.com", { from: "e1", ops: [{ ...op, type: "setDetails" }] })).status).toBe(400);
    expect((await call("POST", "/api/party/k1", "eleni@gmail.com", { from: "e1", ops: [op] })).status).toBe(200);
    const k1 = (await call("GET", "/api/characters/k1", "kostas@gmail.com")).data;
    expect(k1.version).toBe(2);
    expect(k1.data.ops.at(-1)).toMatchObject({ id: "p1", characterId: "k1", author: "party:Eleni's", type: "addEffect" });
    // The same change twice is added once.
    await call("POST", "/api/party/k1", "eleni@gmail.com", { from: "e1", ops: [op] });
    expect((await call("GET", "/api/characters/k1", "kostas@gmail.com")).data.data.ops.filter((o: { id: string }) => o.id === "p1")).toHaveLength(1);
  });
});

describe("29a: the DM's party view", () => {
  it("the DM gets every campaign's party, and can act from a player's character", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const party = (await call("GET", "/api/party", ADMIN)).data.party;
    expect(party.map((p: { id: string; with: string[] }) => [p.id, p.with]).sort()).toEqual([["e1", ["k1"]], ["k1", ["e1"]]]);
    const op = { id: "r1", at: "9", type: "removeEffect", payload: { instanceId: "i" } };
    expect((await call("POST", "/api/party/k1", ADMIN, { from: "e1", ops: [op] })).status).toBe(200);
  });

  it("N1: only what changed comes with its data; a character alone in its campaign is the DM's to see, not a player's", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    for (const [id, who, camp] of [["e1", "eleni@gmail.com", "Έρω"], ["k1", "kostas@gmail.com", "Έρω"], ["k2", "kostas@gmail.com", "Πάτο"]] as const) {
      expect((await call("PUT", `/api/characters/${id}`, who, { name: id, data: { id, snapshot: { id, name: id, notes: [], story: {} }, ops: [] } })).status).toBeLessThan(300);
      await call("PUT", `/api/admin/characters/${id}/tags`, ADMIN, { campaign: camp });
    }
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    type P = { id: string; version: number; data?: unknown; campaign?: string; owner?: string };
    const get = async (as: string, known = "") => (await call("GET", `/api/party${known && `?known=${known}`}`, as)).data.party as P[];
    const all = await get(ADMIN);
    expect(all.map((p) => [p.id, p.campaign, p.owner, !!p.data]).sort()).toEqual([["e1", "Έρω", "eleni@gmail.com", true], ["k1", "Έρω", "kostas@gmail.com", true], ["k2", "Πάτο", "kostas@gmail.com", true]]);
    const known = all.map((p) => `${p.id}:${p.version}`).join(",");
    expect((await get(ADMIN, known)).map((p) => !!p.data)).toEqual([false, false, false]);
    expect((await call("POST", "/api/party/k1", ADMIN, { from: "e1", ops: [{ id: "x1", at: "9", type: "damage", payload: { amount: 1 } }] })).status).toBe(200);
    expect((await get(ADMIN, known)).filter((p) => p.data).map((p) => p.id)).toEqual(["k1"]);
    // A player isn't told whose the others are, nor of one alone elsewhere; nonsense in `known` is ignored.
    const kostas = await get("eleni@gmail.com", "k1:abc,;drop,k1");
    expect(kostas.map((p) => [p.id, p.owner, !!p.data])).toEqual([["k1", undefined, true]]);
  });
});

describe("29c: asks between party members", () => {
  const callAt = async (at: number, method: string, path: string, as: string, body?: unknown) => {
    const res = await handle(new Request(`https://app.example${path}`, { method, headers: { "Cf-Access-Jwt-Assertion": token(as) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), env, certs, at);
    return { status: res.status, data: (await res.json()) as any };
  };
  it("a save asked of a party member: answered by its player, or by the caster's app once the time is up", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await save("kostas@gmail.com", "k2");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const body = { kind: "save", what: "Sacred Flame", ability: "dex", dc: 13 };
    // Only from my character, only to my campaign.
    expect((await call("POST", "/api/asks", "eleni@gmail.com", { from: "k1", target: "e1", kind: "save", body })).status).toBe(403);
    expect((await call("POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "k2", kind: "save", body })).status).toBe(403);
    expect((await call("POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "k1", kind: "dance", body })).status).toBe(400);
    const t0 = Date.now();
    const made = await callAt(t0, "POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "k1", kind: "save", body });
    expect(made.status).toBe(201);
    const id = made.data.ask.id;
    expect(made.data.ask).toMatchObject({ fromName: "Hero", targetId: "k1", deadline: t0 + 20000, body });
    // Both players see it; a stranger doesn't.
    expect((await call("GET", "/api/asks", "kostas@gmail.com")).data.asks.map((a: { id: string }) => a.id)).toEqual([id]);
    expect((await call("GET", "/api/asks", "eleni@gmail.com")).data.asks.map((a: { id: string }) => a.id)).toEqual([id]);
    await call("PUT", "/api/admin/players/maria@gmail.com", ADMIN, {});
    expect((await call("GET", "/api/asks", "maria@gmail.com")).data.asks).toEqual([]);
    expect((await call("POST", `/api/asks/${id}/answer`, "maria@gmail.com", { side: "target", answer: { success: true } })).status).toBe(403);
    // The caster's app can't answer while there's time.
    expect((await callAt(t0 + 5000, "POST", `/api/asks/${id}/answer`, "eleni@gmail.com", { side: "from", answer: { success: false, auto: true } })).status).toBe(409);
    // The player answers; a later answer from the caster's app doesn't replace it.
    const a1 = await callAt(t0 + 8000, "POST", `/api/asks/${id}/answer`, "kostas@gmail.com", { side: "target", answer: { success: true } });
    expect(a1.data).toMatchObject({ accepted: true, ask: { answer: { success: true }, answeredBy: "target", targetSeen: true, fromSeen: false } });
    const a2 = await callAt(t0 + 25000, "POST", `/api/asks/${id}/answer`, "eleni@gmail.com", { side: "from", answer: { success: false, auto: true } });
    expect(a2.data).toMatchObject({ accepted: false, ask: { answer: { success: true } } });
    // Kostas's side is done: he no longer gets it; Eleni does until her app has dealt with it.
    expect((await call("GET", "/api/asks", "kostas@gmail.com")).data.asks).toEqual([]);
    expect((await call("POST", `/api/asks/${id}/seen`, "eleni@gmail.com", { side: "from" })).status).toBe(200);
    expect((await call("GET", "/api/asks", "eleni@gmail.com")).data.asks).toEqual([]);
  });
  it("no answer in time: the caster's app rolls; the target's player still sees it until their app records the roll", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const t0 = Date.now();
    const id = (await callAt(t0, "POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "k1", kind: "save", body: { ability: "dex", dc: 13 } })).data.ask.id;
    const a = await callAt(t0 + 21000, "POST", `/api/asks/${id}/answer`, "eleni@gmail.com", { side: "from", answer: { success: false, auto: true } });
    expect(a.data).toMatchObject({ accepted: true, ask: { answeredBy: "from", fromSeen: true, targetSeen: false } });
    expect((await call("GET", "/api/asks", "eleni@gmail.com")).data.asks).toEqual([]);
    expect((await call("GET", "/api/asks", "kostas@gmail.com")).data.asks[0]).toMatchObject({ id, answer: { auto: true } });
    // The DM sees every campaign's.
    expect((await call("GET", "/api/asks", ADMIN)).data.asks.map((x: { id: string }) => x.id)).toEqual([id]);
    await call("POST", `/api/asks/${id}/seen`, "kostas@gmail.com", { side: "target" });
    expect((await call("GET", "/api/asks", "kostas@gmail.com")).data.asks).toEqual([]);
  });
});

describe("29d: campaigns in session", () => {
  it("party members can target each other only while the DM has their campaign in session", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω" });
    const op = { id: "p1", at: "3", type: "damage", payload: { amount: 2 } };
    const ask = { from: "e1", target: "k1", kind: "save", body: { ability: "dex", dc: 13 } };
    // Not in session: they still see each other, but can't target each other.
    expect((await call("GET", "/api/party", "eleni@gmail.com")).data.party[0]).toMatchObject({ id: "k1", active: false });
    expect((await call("POST", "/api/party/k1", "eleni@gmail.com", { from: "e1", ops: [op] })).data).toMatchObject({ code: "not-in-session" });
    expect((await call("POST", "/api/asks", "eleni@gmail.com", ask)).status).toBe(403);
    // Ending an effect (concentration) still goes through.
    expect((await call("POST", "/api/party/k1", "eleni@gmail.com", { from: "e1", ops: [{ id: "r1", at: "4", type: "removeEffect", payload: { instanceId: "i" } }] })).status).toBe(200);
    // Only the DM starts it.
    expect((await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, "eleni@gmail.com", { active: true })).status).toBe(403);
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    expect((await call("GET", "/api/admin/campaigns", ADMIN)).data.campaigns.find((c: { name: string }) => c.name === "Έρω")).toMatchObject({ active: true });
    expect((await call("GET", "/api/party", "eleni@gmail.com")).data.party[0]).toMatchObject({ active: true });
    expect((await call("POST", "/api/party/k1", "eleni@gmail.com", { from: "e1", ops: [op] })).status).toBe(200);
    const t0 = Date.now();
    const id = (await call("POST", "/api/asks", "eleni@gmail.com", ask)).data.ask.id;
    // Ended before the time ran out: the caster's app no longer rolls for them.
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: false });
    const late = await handle(new Request(`https://app.example/api/asks/${id}/answer`, { method: "POST", headers: { "Cf-Access-Jwt-Assertion": token("eleni@gmail.com") }, body: JSON.stringify({ side: "from", answer: { auto: true } }) }), env, certs, t0 + 30000);
    expect(late.status).toBe(403);
    expect((await call("GET", "/api/admin/campaigns", ADMIN)).data.campaigns.find((c: { name: string }) => c.name === "Έρω")).toMatchObject({ active: false });
  });
});

describe("L5: a campaign's sessions and their notes", () => {
  it("numbered in turn (or by hand), public notes for its players, the DM's notes for the DM only", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Άλλη" });
    const url = `/api/admin/campaigns/${encodeURIComponent("Έρω")}/sessions`;
    const s1 = (await call("POST", url, ADMIN, { title: "The pond", inGame: "12 Αραχνή 321", playedOn: "2026-12-19", publicNotes: "# Η λιμνούλα\nThey found it.", gmNotes: "The boss is **Ελπιδώρα**." })).data;
    expect(s1).toMatchObject({ number: 1, title: "The pond", gmNotes: "The boss is **Ελπιδώρα**." });
    expect((await call("POST", url, ADMIN, {})).data.number).toBe(2);
    expect((await call("POST", url, ADMIN, { number: 10 })).data.number).toBe(10);
    expect((await call("POST", url, ADMIN, {})).data.number).toBe(11);
    expect((await call("POST", url, ADMIN, { number: -1 })).status).toBe(400);
    // Changed: its number and its notes.
    const ch = (await call("PUT", `/api/admin/sessions/${s1.id}`, ADMIN, { number: 0, gmNotes: "Secret." })).data;
    expect(ch).toMatchObject({ number: 0, gmNotes: "Secret.", publicNotes: "# Η λιμνούλα\nThey found it." });
    // Players: only their campaign's, only the public notes; only the DM changes them.
    const el = (await call("GET", "/api/sessions", "eleni@gmail.com")).data;
    expect(el.campaigns.map((c: { campaign: string }) => c.campaign)).toEqual(["Έρω"]);
    expect(el.campaigns[0].sessions.map((x: { number: number }) => x.number)).toEqual([11, 10, 2, 0]);
    expect(JSON.stringify(el)).not.toContain("Secret");
    expect(el.campaigns[0].sessions[3]).not.toHaveProperty("gmNotes");
    expect((await call("GET", "/api/sessions", "kostas@gmail.com")).data.campaigns[0].sessions).toEqual([]);
    expect((await call("PUT", `/api/admin/sessions/${s1.id}`, "eleni@gmail.com", { publicNotes: "x" })).status).toBe(403);
    expect((await call("GET", url, "eleni@gmail.com")).status).toBe(403);
    // Deleted.
    expect((await call("DELETE", `/api/admin/sessions/${s1.id}`, ADMIN)).data.deleted).toBe(true);
    expect((await call("GET", url, ADMIN)).data.sessions.map((x: { number: number }) => x.number)).toEqual([11, 10, 2]);
  });
});

describe("L7: recaps sent to a whole campaign", () => {
  it("a draft is the DM's only; sent, every player of the campaign gets it; the DM sees every campaign", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    for (const id of ["e1", "k1"]) await call("PUT", `/api/admin/characters/${id}/tags`, ADMIN, { campaign: "Έρω" });
    const url = `/api/admin/campaigns/${encodeURIComponent("Έρω")}/sessions`;
    const d = (await call("POST", url, ADMIN, { publicNotes: "Half written", gmNotes: "Secret", draft: true })).data;
    expect(d).toMatchObject({ draft: true });
    const mine = async (who: string) => (await call("GET", "/api/sessions", who)).data;
    expect((await mine("eleni@gmail.com")).campaigns[0].sessions).toEqual([]);
    const had = await mine("eleni@gmail.com");
    // The same still: nothing is sent again (and a draft changing doesn't count).
    await call("PUT", `/api/admin/sessions/${d.id}`, ADMIN, { publicNotes: "Half written, more" });
    expect((await call("GET", `/api/sessions?v=${had.v}`, "eleni@gmail.com")).data).toEqual({ v: had.v, same: true });
    // Sent: both players have it, without the DM's notes.
    await call("PUT", `/api/admin/sessions/${d.id}`, ADMIN, { publicNotes: "Α".repeat(35000), draft: false });
    for (const who of ["eleni@gmail.com", "kostas@gmail.com"]) {
      const r = await call("GET", `/api/sessions?v=${had.v}`, who);
      expect(r.data.campaigns[0].sessions[0].publicNotes).toHaveLength(35000);
      expect(JSON.stringify(r.data)).not.toMatch(/Secret|gmNotes|members/);
    }
    expect((await call("PUT", `/api/admin/sessions/${d.id}`, ADMIN, { publicNotes: "Α".repeat(35001) })).status).toBe(400);
    // The DM, with no character in it: every campaign, its members, the DM's notes.
    const dm = await mine(ADMIN);
    expect(dm.campaigns[0]).toMatchObject({ campaign: "Έρω", members: [{ id: "e1" }, { id: "k1" }] });
    expect(dm.campaigns[0].sessions[0].gmNotes).toBe("Secret");
    // Every character leaves the campaign: the DM still finds its sessions.
    for (const id of ["e1", "k1"]) await call("PUT", `/api/admin/characters/${id}/tags`, ADMIN, { campaign: "" });
    expect((await call("GET", "/api/admin/campaigns", ADMIN)).data.campaigns).toMatchObject([{ name: "Έρω", characters: [] }]);
    for (const id of ["e1", "k1"]) await call("PUT", `/api/admin/characters/${id}/tags`, ADMIN, { campaign: "Έρω" });
    // Taken back.
    await call("PUT", `/api/admin/sessions/${d.id}`, ADMIN, { draft: true });
    expect((await mine("kostas@gmail.com")).campaigns[0].sessions).toEqual([]);
  });
  it("sessions written before (no draft column) stay with their players", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Παλιά" });
    await env.DB.prepare("CREATE TABLE campaign_sessions (id TEXT PRIMARY KEY, campaign TEXT NOT NULL, number INTEGER NOT NULL, title TEXT NOT NULL DEFAULT '', played_on TEXT NOT NULL DEFAULT '', in_game TEXT NOT NULL DEFAULT '', public_notes TEXT NOT NULL DEFAULT '', gm_notes TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)").run();
    await env.DB.prepare("INSERT INTO campaign_sessions (id, campaign, number, public_notes, created_at, updated_at) VALUES ('old', 'Παλιά', 1, 'From before', 5, 5)").run();
    expect((await call("GET", "/api/sessions", "eleni@gmail.com")).data.campaigns[0].sessions[0]).toMatchObject({ id: "old", publicNotes: "From before", sentAt: 5 });
  });
});

describe("N1: a combat with everyone at it at once", () => {
  const who = ["a", "b", "c", "d", "e"];
  const start = async () => {
    for (const w of who) {
      await call("PUT", `/api/admin/players/${w}@gmail.com`, ADMIN, {});
      await save(`${w}@gmail.com`, `pc-${w}`);
      await call("PUT", `/api/admin/characters/pc-${w}/tags`, ADMIN, { campaign: "Έρω" });
    }
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    return (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id as string;
  };
  const now = async () => (await call("GET", "/api/admin/combat", ADMIN)).data.encounters[0];
  it("five initiatives and the DM's monsters at the same moment: none is lost", async () => {
    const id = await start();
    lag.ms = 8;
    const all = await Promise.all([
      ...who.map((w, i) => call("POST", `/api/combat/${id}`, `${w}@gmail.com`, { action: "init", characterId: `pc-${w}`, init: 10 + i, dex: 1 })),
      call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "add", monsters: [{ name: "Goblin", hp: 7, init: 5 }] }),
      call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "add", monsters: [{ name: "Orc", hp: 15, init: 4 }] }),
    ]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200, 200]);
    expect((await now()).order.map((x: { name: string; init: number }) => x.init)).toEqual([14, 13, 12, 11, 10, 5, 4]);
  });
  it("a player ends their turn as the DM presses Next: one turn on, not two; the same for Next pressed twice", async () => {
    const id = await start();
    for (const [i, w] of who.entries()) await call("POST", `/api/combat/${id}`, `${w}@gmail.com`, { action: "init", characterId: `pc-${w}`, init: 20 - i });
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "begin" });
    expect((await now()).turn).toBe("pc:pc-a");
    lag.ms = 8;
    await Promise.all([call("POST", `/api/combat/${id}`, "a@gmail.com", { action: "end-turn", characterId: "pc-a" }), call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next", from: "pc:pc-a", round: 1 })]);
    expect((await now()).turn).toBe("pc:pc-b");
    await Promise.all([1, 2].map(() => call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next", from: "pc:pc-b", round: 1 })));
    expect((await now()).turn).toBe("pc:pc-c");
    // Late: the player's ended it already.
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next", from: "pc:pc-b", round: 1 });
    expect((await now()).turn).toBe("pc:pc-c");
    // An app from before sends no "from": it moves on as it did.
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next" });
    expect((await now()).turn).toBe("pc:pc-d");
  });
  it("two monsters changed at once both keep their change; a down one's turn moves on; everyone down or out doesn't break it", async () => {
    const id = await start();
    const e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "add", monsters: [{ name: "G1", hp: 7, init: 9 }, { name: "G2", hp: 7, init: 8 }] })).data;
    const [g1, g2] = ["G1", "G2"].map((n) => e.order.find((x: { name: string }) => x.name === n).key);
    lag.ms = 8;
    await Promise.all([call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "monster", key: g1, hp: 3 }), call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "monster", key: g2, conditions: ["prone"] })]);
    const o = (await now()).order;
    expect(o.find((x: { key: string }) => x.key === g1).hp).toBe(3);
    expect(o.find((x: { key: string }) => x.key === g2).conditions).toEqual(["prone"]);
    for (const w of who) await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "pc", op: "out", key: `pc:pc-${w}` });
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "begin" });
    for (const k of [g1, g2]) await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "monster", key: k, hp: 0 });
    expect((await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next" })).status).toBe(200);
  });
  it("the DM's page has every tagged character, one alone in its campaign too; a player's doesn't", async () => {
    await call("PUT", "/api/admin/players/a@gmail.com", ADMIN, {});
    await save("a@gmail.com", "solo");
    await call("PUT", "/api/admin/characters/solo/tags", ADMIN, { campaign: "Μόνος" });
    expect((await call("GET", "/api/party", ADMIN)).data.party.map((x: { id: string }) => x.id)).toEqual(["solo"]);
    expect((await call("GET", "/api/party", "a@gmail.com")).data.party).toEqual([]);
  });
});

describe("L1: who is in the combat", () => {
  it("characters left out at the start, sitting out (turns skipped, place kept), taken out, and joining", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    // Leaving everyone out: no combat.
    expect((await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω", exclude: ["e1", "k1"] })).status).toBe(400);
    const started = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω", exclude: ["k1"] })).data;
    expect(started.order.map((x: { characterId?: string }) => x.characterId)).toEqual(["e1"]);
    const id = started.id as string;
    // Kostas joins; one from another campaign can't, nor twice.
    await call("PUT", "/api/admin/players/maria@gmail.com", ADMIN, {});
    await save("maria@gmail.com", "m1");
    await call("PUT", "/api/admin/characters/m1/tags", ADMIN, { campaign: "Άλλη" });
    expect((await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "pc", op: "join", characterId: "m1" })).status).toBe(404);
    expect((await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "pc", op: "join", characterId: "k1" })).status).toBe(200);
    expect((await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "pc", op: "join", characterId: "k1" })).status).toBe(409);
    // Only the DM.
    expect((await call("POST", `/api/admin/combat/${id}`, "eleni@gmail.com", { action: "pc", op: "out", key: "pc:k1" })).status).toBe(403);
    const g = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "add", monsters: [{ name: "Goblin", ac: 15, hp: 7, dex: 2, init: 15 }] })).data.order.find((x: { kind: string }) => x.kind === "monster").key as string;
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "init", key: "pc:e1", init: 20 });
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "init", key: "pc:k1", init: 10 });
    expect((await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "begin" })).data.turn).toBe("pc:e1");
    // Eleni sits out while it's her turn: the turn moves on to the goblin, and her turns are skipped.
    const out = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "pc", op: "out", key: "pc:e1" })).data;
    expect(out.turn).toBe(g);
    expect(out.order.find((x: { key: string }) => x.key === "pc:e1")).toMatchObject({ out: true, init: 20 });
    expect((await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next" })).data.turn).toBe("pc:k1");
    const r2 = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next" })).data;
    expect(r2).toMatchObject({ turn: g, round: 2 });
    // Her own view says so.
    expect((await call("GET", "/api/combat", "eleni@gmail.com")).data.encounters[0].order.find((x: { key: string }) => x.key === "pc:e1")).toMatchObject({ out: true });
    // Back in: her place and initiative as they were; her turn comes at the top of the next round.
    expect((await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "pc", op: "in", key: "pc:e1" })).data.order.find((x: { key: string }) => x.key === "pc:e1").out).toBeUndefined();
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next" });
    expect((await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next" })).data).toMatchObject({ turn: "pc:e1", round: 3 });
    // Taken out: gone from the order (and can join again).
    const left = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "pc", op: "leave", key: "pc:k1" })).data;
    expect(left.order.map((x: { key: string }) => x.key)).toEqual(["pc:e1", g]);
    // (His campaign's combat, still in his list: without him in it.)
    expect((await call("GET", "/api/combat", "kostas@gmail.com")).data.encounters[0].order.some((x: { characterId?: string }) => x.characterId === "k1")).toBe(false);
    expect((await call("POST", `/api/combat/${id}`, "kostas@gmail.com", { characterId: "k1", action: "init", init: 12 })).status).toBe(403);
    // In the log.
    const log = (await call("GET", `/api/combat/${id}/log`, ADMIN)).data;
    expect(JSON.stringify(log)).toContain("sits out for now");
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "end" });
  });
});

describe("C3: the DM's monsters ask players", () => {
  it("only the DM, from a monster in a combat, of a character in its campaign; the player answers; the DM moves for them once the time is up", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Άλλη" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const id = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id;
    const e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "add", monsters: [{ name: "Goblin 1", creature: "creature:goblin", ac: 15, hp: 7, dex: 2, init: 18 }] })).data;
    const g = e.order.find((x: { name: string }) => x.name === "Goblin 1").key as string;
    const attack = { kind: "attack", body: { kind: "attack", what: "Goblin 1's Scimitar", ac: 14, melee: true }, moves: [{ kind: "roll", roll: { total: 16, natural: 12, d20s: [12], crit: false, critAt: 20 } }] };
    // A player can't ask from a monster; the DM can't from one that isn't in a combat, nor of a character outside its campaign, nor a helper's ask.
    expect((await call("POST", "/api/asks", "eleni@gmail.com", { from: g, target: "e1", ...attack })).status).toBe(403);
    expect((await call("POST", "/api/asks", ADMIN, { from: "m:nobody", target: "e1", ...attack })).status).toBe(404);
    expect((await call("POST", "/api/asks", ADMIN, { from: g, target: "k1", ...attack })).status).toBe(403);
    expect((await call("POST", "/api/asks", ADMIN, { from: g, target: "e1", kind: "notice", body: { kind: "notice", text: "x" } })).status).toBe(400);
    // A party member's help for the one it attacks (Protection, Interception): asked from the monster.
    expect((await call("POST", "/api/asks", ADMIN, { from: g, target: "e1", kind: "help", body: { kind: "help", group: "g1", stage: "before", forId: "e9", forName: "Kostas", options: ["protection"], what: "Scimitar" } })).status).toBe(201);
    const made = (await call("POST", "/api/asks", ADMIN, { from: g, target: "e1", ...attack })).data.ask;
    expect(made).toMatchObject({ fromId: g, fromName: "Goblin 1", targetId: "e1", turn: "target" });
    // Eleni sees it, with the goblin's name; she answers.
    const hers = (await call("GET", "/api/asks", "eleni@gmail.com")).data.asks.filter((a: { kind: string }) => a.kind === "attack");
    expect(hers.map((a: { fromName: string }) => a.fromName)).toEqual(["Goblin 1"]);
    const done = await call("POST", `/api/asks/${made.id}/move`, "eleni@gmail.com", { side: "target", seq: 0, move: { kind: "pass" }, next: "done", answer: { hit: true, ac: 14, used: [] } });
    expect(done.data).toMatchObject({ accepted: true, ask: { turn: "done", answeredBy: "target", answer: { hit: true } } });
    // A save she doesn't answer: the DM rolls for her once the time is up.
    const t0 = Date.now();
    const sv = (await call("POST", "/api/asks", ADMIN, { from: g, target: "e1", kind: "save", body: { kind: "save", what: "Goblin 1's Net", ability: "str", dc: 11 } })).data.ask;
    const at = async (ms: number, body: unknown) => {
      const res = await handle(new Request(`https://app.example/api/asks/${sv.id}/move`, { method: "POST", headers: { "Cf-Access-Jwt-Assertion": token(ADMIN) }, body: JSON.stringify(body) }), env, certs, ms);
      return { status: res.status, data: (await res.json()) as any };
    };
    const move = { side: "from", seq: 0, move: { kind: "save", auto: true }, next: "done", answer: { auto: true, success: false, used: [] } };
    // (The DM is the admin: both sides are theirs to answer, so it goes at once; the app waits for the time.)
    expect((await at(t0 + 30_000, move)).data).toMatchObject({ accepted: true, ask: { turn: "done", answeredBy: "from" } });
    expect((await call("GET", "/api/asks", ADMIN)).data.asks.some((a: { id: string }) => a.id === sv.id)).toBe(true);
  });
});
describe("C4: players on the DM's monsters", () => {
  it("a character in the combat's campaign asks a monster; only the DM settles it, however long it takes", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Άλλη" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    // Friendly fire off doesn't stop an attack on a monster.
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/friendly-fire`, ADMIN, { on: false });
    const id = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id;
    const e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "add", monsters: [{ name: "Goblin 1", creature: "creature:goblin", ac: 15, hp: 7, dex: 2, init: 18 }] })).data;
    const g = e.order.find((x: { name: string }) => x.name === "Goblin 1").key as string;
    const attack = { kind: "attack", body: { kind: "attack", what: "Longsword", ac: 0, melee: true }, moves: [{ kind: "roll", roll: { total: 17, natural: 12, d20s: [12], crit: false, critAt: 20 } }] };
    // Not from another campaign's character; not a helper's ask.
    expect((await call("POST", "/api/asks", "kostas@gmail.com", { from: "k1", target: g, ...attack })).status).toBe(403);
    expect((await call("POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: g, kind: "help", body: { kind: "help" } })).status).toBe(400);
    const made = await call("POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: g, ...attack });
    expect(made.status).toBe(201);
    expect(made.data.ask).toMatchObject({ fromId: "e1", targetId: g, targetName: "Goblin 1", turn: "target" });
    const askId = made.data.ask.id as string;
    // Her app can't settle it for the goblin, even once its time is up.
    const late = await handle(new Request(`https://app.example/api/asks/${askId}/move`, { method: "POST", headers: { "Cf-Access-Jwt-Assertion": token("eleni@gmail.com") }, body: JSON.stringify({ side: "from", seq: 0, move: { kind: "pass" }, next: "done", answer: { hit: true, used: [] } }) }), env, certs, Date.now() + 120_000);
    expect(late.status).toBe(409);
    // The DM does.
    const done = await call("POST", `/api/asks/${askId}/move`, ADMIN, { side: "target", seq: 0, move: { kind: "pass" }, next: "done", answer: { hit: true, used: [], health: "hurt" } });
    expect(done.data).toMatchObject({ accepted: true, ask: { turn: "done", answeredBy: "target", answer: { hit: true, health: "hurt" } } });
    // She sees how it went.
    expect((await call("GET", "/api/asks", "eleni@gmail.com")).data.asks.find((a: { id: string }) => a.id === askId)).toMatchObject({ answer: { hit: true } });
    // A monster that's down can't be asked.
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "monster", key: g, hp: 0 });
    expect((await call("POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: g, ...attack })).status).toBe(409);
  });
});
describe("C5: a monster's reaction, Legendary Resistance, legendary actions, concentration", () => {
  it("the DM sets them; its turn brings the reaction and legendary actions back; players never see them", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const id = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id;
    await call("POST", `/api/combat/${id}`, "eleni@gmail.com", { action: "init", character: "e1", init: 5, dex: 1 });
    const e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "add", monsters: [{ name: "Wyrm", ac: 18, hp: 200, dex: 0, init: 20, lrMax: 3, laMax: 3 }] })).data;
    const w = e.order.find((x: { name: string }) => x.name === "Wyrm");
    expect(w).toMatchObject({ lrMax: 3, lrUsed: 0, laMax: 3, laLeft: 3 });
    const after = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "monster", key: w.key, reactionUsed: true, laLeft: 1, lrUsed: 1, concentration: "Hold Person" })).data;
    expect(after.order.find((x: { key: string }) => x.key === w.key)).toMatchObject({ reactionUsed: true, laLeft: 1, lrUsed: 1, concentration: "Hold Person" });
    // Its turn: reaction and legendary actions back; Legendary Resistance and concentration stay.
    const r1 = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "begin" })).data;
    expect(r1.turn).toBe(w.key);
    expect(r1.order.find((x: { key: string }) => x.key === w.key)).toMatchObject({ reactionUsed: false, laLeft: 3, lrUsed: 1, concentration: "Hold Person" });
    const theirs = (await call("GET", "/api/combat", "eleni@gmail.com")).data.encounters[0].order.find((x: { key: string }) => x.key === w.key);
    expect(theirs).toEqual({ key: w.key, kind: "monster", name: "Wyrm", init: 20, health: "unhurt" });
    // V1: the DM's /api/combat has every combat (none of the DM's own characters is in it), seen like a player's.
    const dmView = (await call("GET", "/api/combat", ADMIN)).data.encounters;
    expect(dmView.map((x: { id: string }) => x.id)).toContain(id);
    expect(dmView.find((x: { id: string }) => x.id === id).order.find((x: { key: string }) => x.key === w.key)).toEqual({ key: w.key, kind: "monster", name: "Wyrm", init: 20, health: "unhurt" });
    // A player outside the campaign still sees none.
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    expect((await call("GET", "/api/combat", "kostas@gmail.com")).data.encounters).toEqual([]);
    // M2: effects count down at the start of its turn; one that ends takes its condition with it.
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "monster", key: w.key, conditions: ["paralyzed"], effects: [{ id: "hold-person", name: "Hold Person", rounds: 1, condition: "paralyzed" }, { id: "bless", name: "Bless", rounds: 3, mods: { attack: "+1d4", save: "+1d4", bogus: "x" } }, { id: "bad", name: "Bad", mods: { attack: "rm -rf" } }] });
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next" });
    const r3 = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next" })).data;
    expect(r3.turn).toBe(w.key);
    const w3 = r3.order.find((x: { key: string }) => x.key === w.key);
    expect(w3.effects).toEqual([{ id: "bless", name: "Bless", rounds: 2, mods: { attack: "+1d4", save: "+1d4" } }, { id: "bad", name: "Bad" }]);
    expect(w3.conditions).toEqual([]);
    expect((await call("GET", "/api/combat", "eleni@gmail.com")).data.encounters[0].order.find((x: { key: string }) => x.key === w.key).effects).toBeUndefined();
    // E8h: two conditions of one effect come and go together, unless another gives one too.
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "monster", key: w.key, conditions: ["charmed", "incapacitated", "prone", "poisoned"], effects: [{ id: "hp", name: "Hypnotic Pattern", rounds: 1, condition: "charmed", also: ["incapacitated", "poisoned"] }, { id: "ray", name: "Ray", rounds: 5, condition: "poisoned", also: [7, ""] }] });
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next" });
    const w4 = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next" })).data.order.find((x: { key: string }) => x.key === w.key);
    expect([w4.effects, w4.conditions]).toEqual([[{ id: "ray", name: "Ray", rounds: 4, condition: "poisoned" }], ["prone", "poisoned"]]);
    // Its breath is given its place on the DM's map: the DM's alone to ask.
    const told: unknown[] = [];
    const aim = (who: string, b: object) => call("POST", "/api/combat/aim", who, b);
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS campaigns (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL)").run();
    await env.DB.prepare("INSERT OR IGNORE INTO campaigns (id, name, created_at) VALUES (?, ?, ?)").bind("c1", "Έρω", 1).run();
    env.VTT = { aimed: async (...a: unknown[]) => void told.push(a[1]) } as unknown as Env["VTT"];
    expect((await aim("eleni@gmail.com", { from: w.key, name: "Fire Breath" })).status).toBe(403);
    expect((await aim(ADMIN, { from: "e1", name: "Fire Breath" })).status).toBe(400);
    expect((await aim(ADMIN, { from: w.key, name: "Fire Breath", text: "a 60-foot cone" })).data).toEqual({ ok: true });
    expect(told).toEqual([{ from: w.key, name: "Fire Breath", text: "a 60-foot cone" }]);
    // Ending concentration.
    const r2 = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "monster", key: w.key, concentration: null })).data;
    expect(r2.order.find((x: { key: string }) => x.key === w.key).concentration).toBeUndefined();
  });
});
describe("C5b: the combat log and the summaries", () => {
  it("lines for everyone (the DM's numbers only for the DM), rounds and falls by themselves; the summary kept for the characters in it", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Άλλη" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const id = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id;
    const e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "add", monsters: [{ name: "Ogre", ac: 11, hp: 59, dex: -1, init: 3 }] })).data;
    const o = e.order.find((x: { name: string }) => x.name === "Ogre").key;
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "begin" });
    expect((await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "log", kind: "damage", text: "Thalia: Longsword: it lands.", dmText: "9 slashing · HP 59 → 50", data: { from: "e1", amount: 9 } })).data).toEqual({ ok: true });
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "monster", key: o, hp: 0 });
    const hers = (await call("GET", `/api/combat/${id}/log`, "eleni@gmail.com")).data.log;
    expect(hers.map((l: { text: string }) => l.text)).toEqual(["Round 1: the fight begins.", "Thalia: Longsword: it lands.", "Ogre is down: prone, unconscious, and it drops what it's holding."]);
    expect(hers[1].dmText).toBeUndefined();
    expect(hers[1].data).toBeUndefined();
    const dms = (await call("GET", `/api/combat/${id}/log`, ADMIN)).data.log;
    expect(dms[1]).toMatchObject({ dmText: "9 slashing · HP 59 → 50", data: { from: "e1", amount: 9 } });
    // Kostas has no character in it; a player can't write the log.
    expect((await call("GET", `/api/combat/${id}/log`, "kostas@gmail.com")).status).toBe(403);
    expect((await call("POST", `/api/admin/combat/${id}`, "eleni@gmail.com", { action: "log", text: "x" })).status).toBe(403);
    // The end, with its summary: kept for Eleni's character, not shown to Kostas; the log goes.
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "end", summary: { campaign: "Έρω", rounds: 1, monstersDown: ["Ogre"] } });
    const mine = (await call("GET", "/api/combat/history", "eleni@gmail.com")).data.summaries;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ id, campaign: "Έρω", characters: ["e1"], summary: { rounds: 1, monstersDown: ["Ogre"] } });
    expect((await call("GET", `/api/combat/history?id=${id}`, "eleni@gmail.com")).data.summaries).toHaveLength(1);
    expect((await call("GET", "/api/combat/history", "kostas@gmail.com")).data.summaries).toEqual([]);
    expect((await call("GET", "/api/combat/history", ADMIN)).data.summaries).toHaveLength(1);
    expect((await call("GET", `/api/combat/${id}/log`, ADMIN)).status).toBe(404);
  });
});
describe("M3: the DM's stat blocks", () => {
  it("kept in the DM's account, only for the DM; a monster in combat can take one", async () => {
    const sb = { id: "creature:dm-abc", kind: "creature", name: "Bog Brute", size: "Large", type: "giant", ac: 14, hp: 40, speed: { walk: 30 }, abilities: { str: 18, dex: 10, con: 16, int: 6, wis: 10, cha: 6 }, cr: 2, traits: [], actions: [], source: { pack: "dm-creatures" } };
    expect((await call("PUT", "/api/admin/creatures/creature:dm-abc", "eleni@gmail.com", { creature: sb })).status).toBe(403);
    expect((await call("PUT", "/api/admin/creatures/creature:dm-abc", ADMIN, { creature: { ...sb, id: "creature:dm-other" } })).status).toBe(400);
    expect((await call("PUT", "/api/admin/creatures/creature:goblin", ADMIN, { creature: sb })).status).toBe(404);
    expect((await call("PUT", "/api/admin/creatures/creature:dm-abc", ADMIN, { creature: sb })).data).toEqual({ ok: true });
    expect((await call("GET", "/api/admin/creatures", ADMIN)).data.creatures).toEqual([sb]);
    expect((await call("GET", "/api/admin/creatures", "eleni@gmail.com")).status).toBe(403);
    // A monster takes it: its stat block, AC and hit points (its maximum first).
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const id = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id;
    const e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "add", monsters: [{ name: "Brute", ac: 11, hp: 20, dex: 0, init: 5, custom: { text: "big" } }] })).data;
    const key = e.order[0].key;
    const after = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "monster", key, creature: "creature:dm-abc", ac: 14, hp: 40, maxHp: 40 })).data;
    expect(after.order[0]).toMatchObject({ creature: "creature:dm-abc", ac: 14, hp: 40, maxHp: 40 });
    expect(after.order[0].custom).toBeUndefined();
    expect((await call("DELETE", "/api/admin/creatures/creature:dm-abc", ADMIN)).data).toEqual({ ok: true });
    expect((await call("GET", "/api/admin/creatures", ADMIN)).data.creatures).toEqual([]);
  });
});
describe("29e: the exchange", () => {
  const callAt = async (at: number, method: string, path: string, as: string, body?: unknown) => {
    const res = await handle(new Request(`https://app.example${path}`, { method, headers: { "Cf-Access-Jwt-Assertion": token(as) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), env, certs, at);
    return { status: res.status, data: (await res.json()) as any };
  };
  it("moves take turns; a stale move doesn't count; the other side's app moves only once the time is up; done ends it", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const t0 = Date.now();
    const made = await callAt(t0, "POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "k1", kind: "attack", body: { what: "Mace", ac: 13 }, moves: [{ kind: "roll", total: 15 }] });
    const id = made.data.ask.id;
    expect(made.data.ask).toMatchObject({ turn: "target", seq: 0, moves: [{ kind: "roll", total: 15, side: "from" }] });
    // Not Eleni's turn, and there's still time.
    expect((await callAt(t0 + 1000, "POST", `/api/asks/${id}/move`, "eleni@gmail.com", { side: "from", seq: 0, move: { kind: "pass" }, next: "done" })).status).toBe(409);
    // Kostas casts Shield: Eleni's turn.
    const m1 = await callAt(t0 + 2000, "POST", `/api/asks/${id}/move`, "kostas@gmail.com", { side: "target", seq: 0, move: { kind: "after", spell: { id: "spell:shield" } }, next: "from" });
    expect(m1.data).toMatchObject({ accepted: true, ask: { turn: "from", seq: 1, deadline: t0 + 22000 } });
    // A move from an older state doesn't count.
    expect((await callAt(t0 + 3000, "POST", `/api/asks/${id}/move`, "eleni@gmail.com", { side: "from", seq: 0, move: { kind: "x" }, next: "done" })).data.accepted).toBe(false);
    // Eleni doesn't answer in time: Kostas's app passes for her and ends it.
    expect((await callAt(t0 + 10000, "POST", `/api/asks/${id}/move`, "kostas@gmail.com", { side: "target", seq: 1, move: { kind: "pass" }, next: "done", answer: { hit: false } })).status).toBe(409);
    const m2 = await callAt(t0 + 23000, "POST", `/api/asks/${id}/move`, "kostas@gmail.com", { side: "target", seq: 1, move: { kind: "pass" }, next: "done", answer: { hit: false } });
    expect(m2.data).toMatchObject({ accepted: true, ask: { turn: "done", answer: { hit: false }, answeredBy: "target", targetSeen: true } });
    expect(m2.data.ask.moves.at(-1)).toMatchObject({ kind: "pass", side: "from", auto: true });
    expect((await callAt(t0 + 24000, "POST", `/api/asks/${id}/move`, "eleni@gmail.com", { side: "from", seq: 2, move: { kind: "x" }, next: "target" })).data.accepted).toBe(false);
  });
});

describe("29g: notices", () => {
  it("a notice to the caster is done at once: only the caster's side sees it, until seen", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const made = await call("POST", "/api/asks", "kostas@gmail.com", { from: "k1", target: "e1", kind: "notice", body: { kind: "notice", what: "Hold", text: "Kostas's save: 14, failed." } });
    expect(made.data.ask).toMatchObject({ turn: "done", answeredBy: "from", fromSeen: true, targetSeen: false });
    expect((await call("GET", "/api/asks", "kostas@gmail.com")).data.asks).toEqual([]);
    expect((await call("GET", "/api/asks", "eleni@gmail.com")).data.asks[0]).toMatchObject({ kind: "notice", body: { text: "Kostas's save: 14, failed." } });
    // A party member's effect can be updated (its save DC for the repeat saves).
    const up = { id: "u1", at: "9", type: "updateEffect", payload: { instanceId: "i", dc: 14 } };
    expect((await call("POST", "/api/party/k1", "eleni@gmail.com", { from: "e1", ops: [up] })).status).toBe(200);
  });
});

describe("29h: giving items", () => {
  it("an item given can be set up in the same send; another item of theirs can't be touched", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const add = { id: "g1", at: "1", type: "addItem", payload: { instanceId: "new", item: "item:wand", quantity: 1 } };
    const charge = { id: "g2", at: "2", type: "useCharge", payload: { instanceId: "new", amount: 3 } };
    expect((await call("POST", "/api/party/k1", "eleni@gmail.com", { from: "e1", ops: [add, charge] })).status).toBe(200);
    // Their own sword: not anyone else's to change.
    expect((await call("POST", "/api/party/k1", "eleni@gmail.com", { from: "e1", ops: [{ id: "g3", at: "3", type: "setItem", payload: { instanceId: "theirs", quantity: 0 } }] })).status).toBe(400);
  });
});

describe("29n: helpers", () => {
  it("asked at once; the first helper to use something counts, a later one is too late", async () => {
    for (const p of ["eleni", "kostas", "maria", "nikos"]) await call("PUT", `/api/admin/players/${p}@gmail.com`, ADMIN, {});
    for (const [p, c] of [["eleni", "e1"], ["kostas", "k1"], ["maria", "m1"], ["nikos", "n1"]]) {
      await save(`${p}@gmail.com`, c!);
      await call("PUT", `/api/admin/characters/${c}/tags`, ADMIN, { campaign: "Έρω" });
    }
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const body = { kind: "help", group: "g1", stage: "damage", what: "Mace", forName: "Kostas's" };
    const made = (await call("POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "m1", kind: "help", body })).data.ask;
    // Until the prompt appears, only the time for the helper's app to fetch it.
    expect(made.deadline - made.at).toBe(9000);
    const m = made.id;
    const n = (await call("POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "n1", kind: "help", body })).data.ask.id;
    expect((await call("POST", `/api/asks/${n}/answer`, "nikos@gmail.com", { side: "target", answer: { use: { id: "interception" }, used: [] } })).data).toMatchObject({ accepted: true });
    expect((await call("POST", `/api/asks/${m}/answer`, "maria@gmail.com", { side: "target", answer: { use: { id: "interception" }, used: [] } })).data).toMatchObject({ accepted: false, late: true });
    // An exchange can start on the asker's own turn.
    const own = await call("POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "k1", kind: "attack", body: { what: "Mace", ac: 12 }, turn: "from" });
    expect(own.data.ask.turn).toBe("from");
  });
});

describe("29q: a helper's 12 seconds (29u) start when their prompt appears", () => {
  const callAt = async (at: number, method: string, path: string, as: string, body?: unknown) => {
    const res = await handle(new Request(`https://app.example${path}`, { method, headers: { "Cf-Access-Jwt-Assertion": token(as) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), env, certs, at);
    return { status: res.status, data: (await res.json()) as any };
  };
  it("starts once, on the helper's side only, and not after the time to show it", async () => {
    for (const p of ["eleni", "kostas", "maria"]) await call("PUT", `/api/admin/players/${p}@gmail.com`, ADMIN, {});
    for (const [p, c] of [["eleni", "e1"], ["kostas", "k1"], ["maria", "m1"]]) {
      await save(`${p}@gmail.com`, c!);
      await call("PUT", `/api/admin/characters/${c}/tags`, ADMIN, { campaign: "Έρω" });
    }
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const body = { kind: "help", group: "g9", stage: "after", what: "Mace", forName: "Kostas" };
    const t0 = Date.now();
    const made = (await callAt(t0, "POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "m1", kind: "help", body })).data.ask;
    expect(made.deadline).toBe(t0 + 9000);
    // Not the attacker's to start, nor anyone else's.
    expect((await callAt(t0 + 1000, "POST", `/api/asks/${made.id}/start`, "eleni@gmail.com", { side: "from" })).status).toBe(400);
    expect((await callAt(t0 + 1000, "POST", `/api/asks/${made.id}/start`, "kostas@gmail.com", { side: "target" })).status).toBe(403);
    // The prompt appears 3 seconds in: 12 seconds from then.
    const s1 = await callAt(t0 + 3000, "POST", `/api/asks/${made.id}/start`, "maria@gmail.com", { side: "target" });
    expect(s1.data.ask).toMatchObject({ deadline: t0 + 15000, seq: 1 });
    // Only once.
    const s2 = await callAt(t0 + 5000, "POST", `/api/asks/${made.id}/start`, "maria@gmail.com", { side: "target" });
    expect(s2.data.ask.deadline).toBe(t0 + 15000);
    // Shown after the time to show it was up: nothing starts.
    const late = (await callAt(t0, "POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "m1", kind: "help", body: { ...body, group: "g10" } })).data.ask;
    const s3 = await callAt(t0 + 10_000, "POST", `/api/asks/${late.id}/start`, "maria@gmail.com", { side: "target" });
    expect(s3.data.ask).toMatchObject({ deadline: t0 + 9000, seq: 0 });
    // 29u: a helper's answer well after their time is too late (the attack moved on); nothing counts.
    const tooLate = await callAt(t0 + 15000 + 2500, "POST", `/api/asks/${made.id}/answer`, "maria@gmail.com", { side: "target", answer: { use: { id: "aura-of-the-guardian", name: "Aura of the Guardian", take: "all", said: "takes it" }, used: [] } });
    expect(tooLate.data).toMatchObject({ accepted: false, late: true });
    // The attacker's app closes one still open once the time is up: an answer after that doesn't count.
    const g3 = (await callAt(t0, "POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "m1", kind: "help", body: { ...body, group: "g11" } })).data.ask;
    await callAt(t0 + 1000, "POST", `/api/asks/${g3.id}/start`, "maria@gmail.com", { side: "target" });
    expect((await callAt(t0 + 12000, "POST", `/api/asks/${g3.id}/answer`, "eleni@gmail.com", { side: "from", answer: { used: [], late: true } })).status).toBe(409);
    expect((await callAt(t0 + 13500, "POST", `/api/asks/${g3.id}/answer`, "eleni@gmail.com", { side: "from", answer: { used: [], late: true } })).data.accepted).toBe(true);
    expect((await callAt(t0 + 13600, "POST", `/api/asks/${g3.id}/answer`, "maria@gmail.com", { side: "target", answer: { use: { id: "x", name: "X", said: "" }, used: [] } })).data.accepted).toBe(false);
    // Other asks don't start this way.
    const save1 = (await callAt(t0, "POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "k1", kind: "save", body: { ability: "dex", dc: 13 } })).data.ask;
    expect((await callAt(t0 + 1000, "POST", `/api/asks/${save1.id}/start`, "kostas@gmail.com", { side: "target" })).status).toBe(400);
  });
});

describe("29v: gifts are the DM's; versions with the asks", () => {
  const gift = (id: string, on = true) => ({ id, at: "5", author: "player", type: "setExtraFeature", payload: { feature: "feature:test-gift", on } });
  it("a player's save can't add a campaign gift or background extra; the DM's can, and it comes back unchanged", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    expect((await save("eleni@gmail.com", "e1")).status).toBe(201);
    const withOps = (ops: unknown[]) => ({ id: "e1", snapshot: { id: "e1", name: "Hero" }, ops });
    const mine = await call("PUT", "/api/characters/e1", "eleni@gmail.com", { data: withOps([gift("g1")]), name: "Hero", baseVersion: 1 });
    expect(mine.status).toBe(403);
    expect(mine.data.error).toMatch(/Only your DM/);
    // Taking one off isn't giving.
    expect((await call("PUT", "/api/characters/e1", "eleni@gmail.com", { data: withOps([gift("g0", false)]), name: "Hero", baseVersion: 1 })).status).toBe(200);
    expect((await call("PUT", "/api/characters/e1", ADMIN, { data: withOps([gift("g0", false), gift("g2")]), name: "Hero", baseVersion: 2 })).status).toBe(200);
    // The player's next save carries the DM's gift: fine.
    expect((await call("PUT", "/api/characters/e1", "eleni@gmail.com", { data: withOps([gift("g0", false), gift("g2"), { id: "d", at: "6", author: "player", type: "damage", payload: { amount: 1 } }]), name: "Hero", baseVersion: 3 })).status).toBe(200);
  });
  it("the asks list carries the versions of my characters and my party's only (the DM: all)", async () => {
    for (const p of ["eleni", "kostas", "maria"]) await call("PUT", `/api/admin/players/${p}@gmail.com`, ADMIN, {});
    for (const [p, c] of [["eleni", "e1"], ["kostas", "k1"], ["maria", "m1"]]) await save(`${p}@gmail.com`, c!);
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/m1/tags", ADMIN, { campaign: "Άλλη" });
    expect((await call("GET", "/api/asks", "eleni@gmail.com")).data.versions).toEqual({ e1: 1, k1: 1 });
    expect((await call("GET", "/api/asks", ADMIN)).data.versions).toEqual({ e1: 1, k1: 1, m1: 1 });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    // A party member's change moves the version: my other devices see it on their next poll.
    await call("POST", "/api/party/e1", "kostas@gmail.com", { from: "k1", ops: [{ id: "p1", at: "3", author: "x", type: "damage", payload: { amount: 2 } }] });
    expect((await call("GET", "/api/asks", "eleni@gmail.com")).data.versions).toEqual({ e1: 2, k1: 1 });
  });
});

describe("29af: friendly fire", () => {
  it("on by default; off, a player's attack or save on another player is refused, help still goes, the DM's characters too (L2)", async () => {
    for (const p of ["eleni", "kostas"]) await call("PUT", `/api/admin/players/${p}@gmail.com`, ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    for (const c of ["e1", "k1"]) await call("PUT", `/api/admin/characters/${c}/tags`, ADMIN, { campaign: "Έρω" });
    const camp = encodeURIComponent("Έρω");
    await call("PUT", `/api/admin/campaigns/${camp}/active`, ADMIN, { active: true });
    expect((await call("GET", "/api/admin/campaigns", ADMIN)).data.campaigns.find((c: { name: string }) => c.name === "Έρω").friendlyFire).toBe(true);
    expect((await call("GET", "/api/party", "eleni@gmail.com")).data.party[0].friendlyFire).toBe(true);
    const body = { kind: "save", what: "Sacred Flame", ability: "dex", dc: 13 };
    expect((await call("POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "k1", kind: "save", body })).status).toBe(201);
    // Off.
    expect((await call("PUT", `/api/admin/campaigns/${camp}/friendly-fire`, "eleni@gmail.com", { on: false })).status).toBe(403);
    expect((await call("PUT", `/api/admin/campaigns/${camp}/friendly-fire`, ADMIN, { on: false })).data).toEqual({ name: "Έρω", friendlyFire: false });
    expect((await call("GET", "/api/admin/campaigns", ADMIN)).data.campaigns.find((c: { name: string }) => c.name === "Έρω").friendlyFire).toBe(false);
    expect((await call("GET", "/api/party", "eleni@gmail.com")).data.party[0].friendlyFire).toBe(false);
    const refused = await call("POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "k1", kind: "save", body });
    expect(refused.status).toBe(403);
    expect(refused.data.code).toBe("no-friendly-fire");
    expect((await call("POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "k1", kind: "attack", body: { kind: "attack", what: "Mace", total: 15 } })).status).toBe(403);
    // A helper's moment (Aura of the Guardian) and healing sent still go.
    expect((await call("POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "k1", kind: "help", body: { kind: "help", forName: "Hero", options: [] } })).status).toBe(201);
    expect((await call("POST", "/api/party/k1", "eleni@gmail.com", { from: "e1", ops: [{ id: "h1", at: "5", type: "heal", payload: { amount: 5 } }] })).status).toBe(200);
    // L2: a character the DM plays (or opened) is held back too; only the DM's monsters aren't.
    expect((await call("POST", "/api/asks", ADMIN, { from: "e1", target: "k1", kind: "save", body })).status).toBe(403);
    // On again.
    await call("PUT", `/api/admin/campaigns/${camp}/friendly-fire`, ADMIN, { on: true });
    expect((await call("POST", "/api/asks", "eleni@gmail.com", { from: "e1", target: "k1", kind: "save", body })).status).toBe(201);
  });
});

describe("29ai: a talisman's uses, spent by its wearer", () => {
  it("another party member may spend a warlock's talisman uses; no other resource of theirs", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const spend = (id: string, resource: string) => ({ id, at: "1", type: "spendResource", payload: { resource, amount: 1 } });
    for (const [i, r] of [["t1", "pact-of-the-talisman"], ["t2", "protection-of-the-talisman"], ["t3", "bond-of-the-talisman"]] as const)
      expect((await call("POST", "/api/party/k1", "eleni@gmail.com", { from: "e1", ops: [spend(i, r)] })).status).toBe(200);
    expect((await call("POST", "/api/party/k1", "eleni@gmail.com", { from: "e1", ops: [spend("t4", "rage")] })).status).toBe(400);
  });
});

describe("29aj: a message's language", () => {
  it("is kept with the message, the DM's and the player's; none when not given", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await call("POST", "/api/admin/messages", ADMIN, { body: "The dragon wakes", characters: ["e1"], language: " Draconic " });
    await call("POST", "/api/admin/messages", ADMIN, { body: "Plain", players: ["eleni@gmail.com"] });
    expect((await call("POST", "/api/messages", "eleni@gmail.com", { body: "Drow words", language: "Undercommon" })).status).toBe(201);
    const ms = (await call("GET", "/api/messages", "eleni@gmail.com")).data.messages;
    expect(ms.map((m: { body: string; language?: string }) => [m.body, m.language])).toEqual([["The dragon wakes", "Draconic"], ["Plain", undefined], ["Drow words", "Undercommon"]]);
  });
});

describe("the party's copy of a character", () => {
  it("is to the letter what the app makes of the whole one, so the DM's page opens it once", async () => {
    const data = { ...char("k9"), snapshot: { ...char("k9").snapshot, name: "Kira", notes: [{ id: "n", text: "secret" }], story: { bonds: "secret", calendar: "x" } }, ops: [{ id: "1", type: "addNote" }, { id: "2", type: "damage" }, { id: "3", type: "setStory" }] };
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await call("PUT", "/api/characters/k9", "kostas@gmail.com", { data, name: "Kira" });
    await call("PUT", "/api/admin/characters/k9/tags", ADMIN, { campaign: "Έρω" });
    const whole = (await call("GET", "/api/characters/k9", ADMIN)).data.data;
    const theirs = (await call("GET", "/api/party", ADMIN)).data.party.find((x: { id: string }) => x.id === "k9").data;
    const mine = asParty(whole);
    expect(JSON.stringify(mine.snapshot)).toBe(JSON.stringify(theirs.snapshot));
    expect(mine.ops).toEqual(theirs.ops);
    expect(mine.ops.map((o) => (o as { id: string }).id)).toEqual(["2"]);
    expect(JSON.stringify(mine)).not.toContain("secret");
  });
});
describe("E6: how far everyone is, asked of the tabletop", () => {
  it("each player's question goes with their own characters of that campaign; nobody else's campaign, and no map is no trouble", async () => {
    for (const [who, id, campaign] of [["eleni", "e1", "Έρω"], ["eleni", "e2", "Άλλη"], ["kostas", "k1", "Άλλη"]] as const) {
      await call("PUT", `/api/admin/players/${who}@gmail.com`, ADMIN, {});
      await save(`${who}@gmail.com`, id);
      await call("PUT", `/api/admin/characters/${id}/tags`, ADMIN, { campaign });
      await call("PUT", `/api/admin/campaigns/${encodeURIComponent(campaign)}/active`, ADMIN, { active: true });
    }
    const near = (from: string, as: string) => call("GET", `/api/combat/near?from=${encodeURIComponent(from)}`, as);
    expect((await near("e1", "eleni@gmail.com")).data).toEqual({ near: null });
    const asked: unknown[][] = [];
    env.VTT = { saved: async () => {}, near: async (...a: unknown[]) => (asked.push(a.slice(1)), { x: { feet: 5 } }) } as unknown as Env["VTT"];
    const c = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id;
    const g = (await call("POST", `/api/admin/combat/${c}`, ADMIN, { action: "add", monsters: [{ name: "Goblin", ac: 15, hp: 7, dex: 2, init: 15 }] })).data.order.find((x: { kind: string }) => x.kind === "monster").key;
    // A campaign no tabletop has opened yet has no map.
    expect((await near("e1", "eleni@gmail.com")).data).toEqual({ near: null });
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS campaigns (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL)").run();
    await env.DB.prepare("INSERT OR IGNORE INTO campaigns (id, name, created_at) VALUES (?, ?, ?)").bind("c1", "Έρω", 1).run();
    expect((await near("e1", "eleni@gmail.com")).data).toEqual({ near: { x: { feet: 5 } } });
    // E8i: a breath catches another monster and a summoned wolf; slots are counted; what it held on another ends with it.
    const o2 = (await call("POST", `/api/admin/combat/${c}`, ADMIN, { action: "add", monsters: [{ name: "Ogre", ac: 11, hp: 59, init: 5 }] })).data.order.find((x: { name: string }) => x.name === "Ogre").key;
    const askIt = (who: string, b: object) => call("POST", "/api/asks", who, b);
    const body = { kind: "save", what: "Fire Breath", ability: "dex", dc: 15 };
    expect((await askIt(ADMIN, { from: g, target: o2, kind: "save", body })).data.ask).toMatchObject({ fromId: g, targetId: o2, kind: "save" });
    expect((await askIt("eleni@gmail.com", { from: g, target: o2, kind: "save", body })).status).toBe(403);
    expect((await askIt(ADMIN, { from: g, target: o2, kind: "attack", body: { ...body, kind: "attack" } })).status).toBe(400);
    expect((await askIt(ADMIN, { from: g, target: g, kind: "save", body })).status).toBe(403);
    const wolf = { kind: "boon", what: "Fire Breath", forName: "Wolf", dice: "1d20", ends: [], save: { ability: "dex", dc: 15, bonus: 2 } };
    const roll = (await askIt(ADMIN, { from: g, target: "e1", kind: "boon", body: wolf })).data.ask;
    expect(roll).toMatchObject({ targetId: "e1", kind: "boon" });
    expect((await call("POST", `/api/asks/${roll.id}/answer`, "eleni@gmail.com", { side: "target", answer: { used: [], boon: { saved: true, text: "15 + 2 = 17" } } })).status).toBe(200);
    expect((await askIt(ADMIN, { from: g, target: "e1", kind: "boon", body: { ...wolf, save: undefined } })).status).toBe(400);
    expect((await askIt("eleni@gmail.com", { from: "e1", target: "e1", kind: "boon", body: wolf })).status).not.toBe(201);
    const set = async (p: object) => (await call("POST", `/api/admin/combat/${c}`, ADMIN, { action: "monster", key: g, ...p })).data.order;
    const its = (o: { key: string }[], k: string) => o.find((x) => x.key === k) as Record<string, unknown>;
    expect(its(await set({ spent: { "slot:3": 2, "day:darkness": 1, "slot:12": 1, "day:x": 99 } }), g).spent).toEqual({ "slot:3": 2, "day:darkness": 1 });
    expect(its(await set({ spent: { "slot:3": 0 } }), g).spent).toEqual({ "day:darkness": 1 });
    expect(its(await set({ spent: null }), g).spent).toBeUndefined();
    await call("POST", `/api/admin/combat/${c}`, ADMIN, { action: "monster", key: o2, conditions: ["paralyzed", "prone"], effects: [{ id: "h", name: "Hold Monster", by: g, concentration: true, condition: "paralyzed" }] });
    expect(its(await set({ concentration: "Hold Monster" }), o2).conditions).toEqual(["paralyzed", "prone"]);
    const freed = its(await set({ concentration: null }), o2);
    expect([freed.conditions, freed.effects]).toEqual([["prone"], []]);
    await set({ spent: { "slot:1": 1 } });
    expect(JSON.stringify((await call("GET", "/api/combat", "eleni@gmail.com")).data)).not.toMatch(/spent|slot:/);
    await near(g, "eleni@gmail.com");
    await near(g, ADMIN);
    expect(asked).toEqual([["e1", ["e1"]], [g, ["e1"]], [g, null]]);
    // One beside a character: whoever may ask of the character.
    await near("e1~s.g-1", "eleni@gmail.com");
    expect(asked.pop()).toEqual(["e1~s.g-1", ["e1"]]);
    expect((await near("e1~s.g-1", "kostas@gmail.com")).status).toBe(403);
    expect((await near("e1", "kostas@gmail.com")).status).toBe(403);
    expect((await near(g, "kostas@gmail.com")).status).toBe(403);
    expect((await near("a b", ADMIN)).status).toBe(400);
    expect(asked).toHaveLength(3);
    env.VTT = { near: async () => { throw new Error("down"); } } as unknown as Env["VTT"];
    expect((await near("e1", "eleni@gmail.com")).data).toEqual({ near: null });
  });
});

describe("C1: the DM's combat", () => {
  const setup = async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await call("PUT", "/api/admin/players/kostas@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await save("kostas@gmail.com", "k1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", "/api/admin/characters/k1/tags", ADMIN, { campaign: "Έρω" });
  };
  it("only the DM starts it, and only for a campaign in session", async () => {
    await setup();
    expect((await call("POST", "/api/admin/combat", "eleni@gmail.com", { campaign: "Έρω" })).status).toBe(403);
    expect((await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).status).toBe(403);
    expect((await call("GET", "/api/combat", "eleni@gmail.com")).data).toEqual({ encounters: [], session: [] });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    expect((await call("GET", "/api/combat", "eleni@gmail.com")).data.session).toEqual(["e1"]);
    const e = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data;
    expect(e.order.map((x: { characterId: string; init: null }) => [x.characterId, x.init])).toEqual([["e1", null], ["k1", null]]);
    expect((await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).status).toBe(409);
  });
  it("players send their initiatives (their own characters only); the order follows; turns move on", async () => {
    await setup();
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const id = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id;
    expect((await call("POST", `/api/combat/${id}`, "eleni@gmail.com", { action: "init", characterId: "k1", init: 20 })).status).toBe(403);
    await call("POST", `/api/combat/${id}`, "eleni@gmail.com", { action: "init", characterId: "e1", init: 12, dex: 2 });
    await call("POST", `/api/combat/${id}`, "kostas@gmail.com", { action: "init", characterId: "k1", init: 17, dex: 1 });
    const seen = (await call("GET", "/api/combat", "eleni@gmail.com")).data.encounters[0];
    expect(seen.order.map((x: { name: string; init: number; mine: boolean; owner?: string }) => [x.init, x.mine, x.owner])).toEqual([[17, false, undefined], [12, true, undefined]]);
    let e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "begin" })).data;
    expect([e.round, e.turn]).toEqual([1, "pc:k1"]);
    // Eleni can't end Kostas's turn; Kostas ending his moves it to Eleni; hers ends the round.
    expect((await call("POST", `/api/combat/${id}`, "eleni@gmail.com", { action: "end-turn", characterId: "e1" })).data).toEqual({ ok: false });
    await call("POST", `/api/combat/${id}`, "kostas@gmail.com", { action: "end-turn", characterId: "k1" });
    await call("POST", `/api/combat/${id}`, "eleni@gmail.com", { action: "end-turn", characterId: "e1" });
    e = (await call("GET", "/api/admin/combat", ADMIN)).data.encounters[0];
    expect([e.round, e.turn]).toEqual([2, "pc:k1"]);
    e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "prev" })).data;
    expect([e.round, e.turn]).toEqual([1, "pc:e1"]);
    // The DM sets an initiative; then ends the combat for everyone.
    e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "init", key: "pc:e1", init: 25 })).data;
    expect(e.order[0].characterId).toBe("e1");
    expect((await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "end" })).data).toMatchObject({ ended: true });
    expect((await call("GET", "/api/combat", "eleni@gmail.com")).data.encounters).toEqual([]);
  });
});

describe("C2: monsters in the DM's combat", () => {
  it("the DM adds them; players see only their names, initiatives and how hurt they are; at 0 HP they lose their turn", async () => {
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const id = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id;
    expect((await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "add", monsters: [{ name: "No hp" }] })).status).toBe(400);
    let e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "add", monsters: [
      { name: "Goblin 1", creature: "creature:goblin", ac: 15, hp: 7, dex: 2, init: 18, initNote: "d20 16 + 2" },
      { name: "Goblin 2", creature: "creature:goblin", ac: 15, hp: 7, dex: 2, init: 18 },
    ] })).data;
    await call("POST", `/api/combat/${id}`, "eleni@gmail.com", { action: "init", characterId: "e1", init: 10 });
    const g1 = e.order.find((x: { name: string }) => x.name === "Goblin 1");
    expect(g1).toMatchObject({ kind: "monster", ac: 15, hp: 7, maxHp: 7, initNote: "d20 16 + 2" });
    e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "monster", key: g1.key, hp: 3, conditions: ["prone"], recharge: ["Fire Breath (Recharge 5–6)"] })).data;
    expect(e.order.find((x: { key: string }) => x.key === g1.key)).toMatchObject({ hp: 3, conditions: ["prone"], recharge: ["Fire Breath (Recharge 5–6)"] });
    const seen = (await call("GET", "/api/combat", "eleni@gmail.com")).data.encounters[0].order;
    expect(seen.map((x: object) => x)).toEqual([
      { key: g1.key, kind: "monster", name: "Goblin 1", init: 18, health: "bloodied", against: { near: ["advantage"], far: ["disadvantage"] } },
      expect.objectContaining({ kind: "monster", name: "Goblin 2", health: "unhurt" }),
      expect.objectContaining({ kind: "pc", characterId: "e1", mine: true }),
    ]);
    expect(JSON.stringify(seen)).not.toMatch(/"ac"|"hp"|prone|Fire Breath/);
    // Goblin 2 down: the turn goes from Goblin 1 to Eleni.
    const g2 = e.order.find((x: { name: string }) => x.name === "Goblin 2");
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "monster", key: g2.key, hp: 0 });
    e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "begin" })).data;
    expect(e.turn).toBe(g1.key);
    e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next" })).data;
    expect(e.turn).toBe("pc:e1");
    expect((await call("GET", "/api/combat", "eleni@gmail.com")).data.encounters[0].order[1].health).toBe("down");
    // Taken out on its turn: the turn moves on.
    await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "next" });
    e = (await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "remove", key: g1.key })).data;
    expect([e.turn, e.order.length]).toEqual(["pc:e1", 2]);
  });
});

describe("P2: a monster under another name", () => {
  const P = "eleni@gmail.com";
  const start = async () => {
    await call("PUT", `/api/admin/players/${P}`, ADMIN, {});
    await save(P, "e1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    return (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id as string;
  };
  const act = (id: string, body: unknown) => call("POST", `/api/admin/combat/${id}`, ADMIN, body);
  it("players are never told what it is: the order, the asks, the log; the DM is", async () => {
    const id = await start();
    const e = (await act(id, { action: "add", monsters: [{ name: "Doppelganger", alias: "Old Marta", creature: "creature:doppelganger", hp: 52, init: 12 }] })).data;
    const m = e.order.find((x: { kind: string }) => x.kind === "monster");
    expect(m).toMatchObject({ name: "Old Marta", trueName: "Doppelganger", creature: "creature:doppelganger" });
    const hit = await call("POST", "/api/asks", P, { from: "e1", target: m.key, kind: "attack", body: { kind: "attack", what: "Longbow", ac: 0 } });
    expect(hit.data.ask.targetName).toBe("Old Marta");
    expect((await call("POST", "/api/asks", ADMIN, { from: m.key, target: "e1", kind: "save", body: { kind: "save", what: "Slam", ability: "dex", dc: 12 } })).data.ask.fromName).toBe("Old Marta");
    await act(id, { action: "monster", key: m.key, hp: 0 });
    const down = await call("POST", "/api/asks", P, { from: "e1", target: m.key, kind: "attack", body: { kind: "attack", what: "Longbow", ac: 0 } });
    const seen = JSON.stringify([(await call("GET", "/api/combat", P)).data, (await call("GET", "/api/asks", P)).data, (await call("GET", `/api/combat/${id}/log`, P)).data, down.data]);
    expect(seen).toContain("Old Marta is down: prone, unconscious, and it drops what it's holding.");
    expect(seen.toLowerCase()).not.toContain("doppelganger");
  });
  it("given, changed and taken off in the fight; revealing says so, taking it off quietly doesn't", async () => {
    const id = await start();
    const e = (await act(id, { action: "add", monsters: [{ name: "Goblin", hp: 7, init: 5 }] })).data;
    const key = e.order.find((x: { kind: string }) => x.kind === "monster").key;
    const mon = async (p: Record<string, unknown>) => (await act(id, { action: "monster", key, ...p })).data.order.find((x: { key: string }) => x.key === key);
    const log = async () => (await call("GET", `/api/combat/${id}/log`, P)).data.log.map((l: { text: string }) => l.text);
    expect(await mon({ alias: "A child" })).toMatchObject({ name: "A child", trueName: "Goblin" });
    expect(await mon({ alias: "A small guard" })).toMatchObject({ name: "A small guard", trueName: "Goblin" });
    // Its hit points change nothing of it.
    expect(await mon({ hp: 5 })).toMatchObject({ name: "A small guard", trueName: "Goblin" });
    const quiet = await mon({ alias: null });
    expect([quiet.name, quiet.trueName]).toEqual(["Goblin", undefined]);
    expect((await log()).join()).not.toContain("really");
    await mon({ alias: "A child" });
    await mon({ alias: null, reveal: true });
    expect(await log()).toContain("A child is really Goblin!");
    // Its own name, or an empty one: no alias.
    expect((await mon({ alias: "Goblin" })).trueName).toBeUndefined();
    expect((await mon({ alias: "  " })).trueName).toBeUndefined();
  });
});

describe("R1: a monster in another creature's form", () => {
  const fight = async () => {
    await save(ADMIN, "d1");
    await call("PUT", "/api/admin/characters/d1/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const id = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id as string;
    const act = async (body: unknown) => (await call("POST", `/api/admin/combat/${id}`, ADMIN, body)).data;
    const e = await act({ action: "add", monsters: [{ name: "Goblin", creature: "creature:goblin", hp: 7, ac: 15, init: 5, lrMax: 1 }] });
    const key = e.order.find((x: { kind: string }) => x.kind === "monster").key as string;
    const mon = async (p: Record<string, unknown>) => (await act({ action: "monster", key, ...p })).order.find((x: { key: string }) => x.key === key);
    return { id, act, mon, key };
  };
  const poly = { id: "polymorph", name: "Polymorph", rounds: 2 };
  const toad = { creature: "creature:giant-toad", name: "Giant Toad", ac: 11, hp: 39, effect: "polymorph" };
  it("takes the form's numbers, changes it for another, and is back with its own hit points", async () => {
    const { mon } = await fight();
    await mon({ hp: 6 });
    expect(await mon({ effects: [poly], form: toad })).toMatchObject({ creature: "creature:giant-toad", ac: 11, hp: 39, maxHp: 39, form: { name: "Giant Toad", was: { creature: "creature:goblin", hp: 6, maxHp: 7, ac: 15, lrMax: 1 } } });
    await mon({ hp: 20 });
    expect(await mon({ form: { ...toad, creature: "creature:frog", name: "Frog", hp: 1 } })).toMatchObject({ hp: 1, maxHp: 1, form: { name: "Frog", was: { hp: 6 } } });
    const back = await mon({ form: null });
    expect(back).toMatchObject({ creature: "creature:goblin", ac: 15, hp: 6, maxHp: 7, lrMax: 1, effects: [] });
    expect(back.form).toBeUndefined();
  });
  it("at 0: back in its own form with the damage left over; ending the effect ends it; so does its time", async () => {
    const { mon, act, id } = await fight();
    await mon({ effects: [poly], form: toad });
    expect(await mon({ hp: 0, temp: 0, over: 3 })).toMatchObject({ creature: "creature:goblin", hp: 4, effects: [] });
    await mon({ effects: [poly], form: toad });
    expect((await mon({ effects: [] })).form).toBeUndefined();
    // More left over than it had: down.
    await mon({ effects: [poly], form: toad });
    expect((await mon({ hp: 0, over: 50 })).hp).toBe(0);
    await mon({ hp: 7 });
    await mon({ effects: [{ ...poly, rounds: 1 }], form: toad });
    await act({ action: "begin" });
    const m = (await act({ action: "next" })).order.find((x: { kind: string }) => x.kind === "monster");
    expect([m.form, m.hp, m.effects]).toEqual([undefined, 7, []]);
    const log = (await call("GET", `/api/combat/${id}/log`, ADMIN)).data.log.map((l: { text: string }) => l.text);
    expect(log).toContain("Goblin turns into: Giant Toad.");
    expect(log).toContain("Goblin is down: prone, unconscious, and it drops what it's holding.");
  });
  it("players see what it turned into, never its numbers; nonsense is refused", async () => {
    const { mon, id, key } = await fight();
    await call("PUT", "/api/admin/players/eleni@gmail.com", ADMIN, {});
    await save("eleni@gmail.com", "e1");
    await call("PUT", "/api/admin/characters/e1/tags", ADMIN, { campaign: "Έρω" });
    await mon({ form: { ...toad, effect: undefined } });
    const seen = (await call("GET", "/api/combat", "eleni@gmail.com")).data.encounters[0].order.find((x: { key: string }) => x.key === key);
    expect(seen).toEqual({ key, kind: "monster", name: "Goblin", init: 5, health: "unhurt", formName: "Giant Toad" });
    expect((await call("POST", `/api/admin/combat/${id}`, ADMIN, { action: "monster", key, form: { name: "x", creature: "../x", hp: 1, ac: 1 } })).status).toBe(400);
    // New parts of an effect are checked too.
    const e = await mon({ effects: [{ id: "a", name: "A", by: "e1", concentration: true, mods: { damage: "+1d4", saveModes: { str: "advantage", bad: "advantage", dex: "x" }, resist: ["fire", 3], hack: 1 } }] });
    expect(e.effects).toEqual([{ id: "a", name: "A", by: "e1", concentration: true, mods: { damage: "+1d4", saveModes: { str: "advantage" }, resist: ["fire"] } }]);
  });
});

describe("S1: those who fight beside a character", () => {
  const line = (group: string, name: string, o: object = {}) => ({ group, name, members: [{ ref: `s.${group}`, name }], ...o });
  const start = async () => {
    for (const w of ["e", "k"]) {
      await call("PUT", `/api/admin/players/${w}@gmail.com`, ADMIN, {});
      await save(`${w}@gmail.com`, w);
      await call("PUT", `/api/admin/characters/${w}/tags`, ADMIN, { campaign: "Έρω" });
    }
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const id = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id as string;
    await call("POST", `/api/combat/${id}`, "e@gmail.com", { action: "init", characterId: "e", init: 20 });
    await call("POST", `/api/combat/${id}`, "k@gmail.com", { action: "init", characterId: "k", init: 10 });
    return id;
  };
  const dm = (id: string, body: object) => call("POST", `/api/admin/combat/${id}`, ADMIN, body);
  const tell = (id: string, lines: unknown, who = "e") => call("POST", `/api/combat/${id}`, `${who}@gmail.com`, { action: "summons", characterId: who, lines });
  const now = async (who = ADMIN) => (await call("GET", who === ADMIN ? "/api/admin/combat" : "/api/combat", who)).data.encounters[0];
  const keys = async () => (await now()).order.map((x: { key: string }) => x.key);
  it("one that acts right after them stands behind them, one with its own initiative where it rolled, and each has its turn", async () => {
    const id = await start();
    expect((await tell(id, [line("ghost", "Undead Spirit", { after: true }), line("wolves", "Wolf ×8", { init: 15 })])).status).toBe(200);
    expect(await keys()).toEqual(["pc:e", "s:e:ghost", "s:e:wolves", "pc:k"]);
    expect((await dm(id, { action: "begin" })).data.turn).toBe("pc:e");
    expect((await call("POST", `/api/combat/${id}`, "e@gmail.com", { action: "end-turn", characterId: "e" })).data.ok).toBe(true);
    expect((await now()).turn).toBe("s:e:ghost");
    // Nobody else's to end; its summoner's, yes.
    expect((await call("POST", `/api/combat/${id}`, "k@gmail.com", { action: "end-turn", characterId: "k", key: "s:e:ghost" })).data.ok).toBe(false);
    expect((await call("POST", `/api/combat/${id}`, "e@gmail.com", { action: "end-turn", characterId: "e", key: "s:e:ghost" })).data.ok).toBe(true);
    expect((await now()).turn).toBe("s:e:wolves");
    // What players see of it: whose it is, no more.
    expect((await now("k@gmail.com")).order[1]).toEqual({ key: "s:e:ghost", kind: "summon", summoner: "e", name: "Undead Spirit", init: null, mine: false, after: true });
    expect((await now("e@gmail.com")).order[1].mine).toBe(true);
    const log = JSON.stringify((await call("GET", `/api/combat/${id}/log`, ADMIN)).data);
    expect(log).toContain("Undead Spirit joins the combat beside");
  });
  it("told twice, nothing changes; gone on its own turn, the turn moves on", async () => {
    const id = await start();
    const both = [line("ghost", "Undead Spirit", { after: true }), line("bear", "Bear", { after: true })];
    await tell(id, both);
    await dm(id, { action: "begin" });
    await dm(id, { action: "next" });
    const seq = (await now()).seq;
    await tell(id, both);
    expect((await now()).seq).toBe(seq);
    await tell(id, []);
    expect(await now()).toMatchObject({ turn: "pc:k", round: 1 });
    expect(await keys()).toEqual(["pc:e", "pc:k"]);
    // The last one of the round: a new round.
    await tell(id, [line("bear", "Bear", { after: true })], "k");
    await dm(id, { action: "next" });
    await tell(id, [], "k");
    expect(await now()).toMatchObject({ turn: "pc:e", round: 2 });
  });
  it("the DM's initiative for it stays till it's rolled anew", async () => {
    const id = await start();
    await tell(id, [line("bear", "Bear", { init: 15 })]);
    await dm(id, { action: "init", key: "s:e:bear", init: 5 });
    await tell(id, [line("bear", "Bear", { init: 15 }), line("ghost", "Ghost", { after: true })]);
    expect((await now()).order.find((x: { name: string }) => x.name === "Bear").init).toBe(5);
    await tell(id, [line("bear", "Bear", { init: 17 })]);
    expect((await now()).order.find((x: { name: string }) => x.name === "Bear").init).toBe(17);
  });
  it("they sit out, come back and leave with the one who summoned them", async () => {
    const id = await start();
    await tell(id, [line("ghost", "Ghost", { after: true })]);
    await dm(id, { action: "begin" });
    await dm(id, { action: "next" });
    expect((await dm(id, { action: "pc", op: "out", key: "pc:e" })).data.turn).toBe("pc:k");
    expect((await dm(id, { action: "next" })).data).toMatchObject({ turn: "pc:k", round: 2 });
    await dm(id, { action: "pc", op: "in", key: "pc:e" });
    await dm(id, { action: "next" });
    expect((await dm(id, { action: "next" })).data.turn).toBe("s:e:ghost");
    expect((await dm(id, { action: "pc", op: "leave", key: "pc:e" })).data).toMatchObject({ turn: "pc:k", order: [{ key: "pc:k" }] });
  });
  it("only one's own, and only what can be read", async () => {
    const id = await start();
    expect((await call("POST", `/api/combat/${id}`, "k@gmail.com", { action: "summons", characterId: "e", lines: [] })).status).toBe(403);
    for (const bad of [undefined, "x", [{}], [line("a b", "x")], [{ ...line("a", "x"), members: [] }], Array(21).fill(line("a", "x"))]) expect((await tell(id, bad)).status).toBe(400);
  });
});

describe("E8e: what a hit leaves for a moment", () => {
  it("ends with its caster's next turn, not by the target's rounds; a cast in another's turn ends a turn sooner; whoever isn't there, after a round", async () => {
    await save(ADMIN, "pc-x");
    await call("PUT", "/api/admin/characters/pc-x/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const id = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id as string;
    const act = async (b: object) => (await call("POST", `/api/admin/combat/${id}`, ADMIN, b)).data;
    await act({ action: "pc", op: "leave", key: "pc:pc-x" });
    let e = await act({ action: "add", monsters: [{ name: "Caster", hp: 20, init: 20 }, { name: "Target", hp: 20, init: 10 }, { name: "Last", hp: 20, init: 5 }] });
    const key = (n: string) => e.order.find((x: { name: string }) => x.name === n).key as string;
    const on = () => (e.order.find((x: { name: string }) => x.name === "Target").effects ?? []).map((x: { name: string }) => x.name);
    const put = async (until: object, more: object = {}) => (e = await act({ action: "monster", key: key("Target"), effects: [{ id: "guiding-bolt", name: "GB", until, next: "against", mods: { attackers: "advantage", speed: -10 }, ...more }] }));
    const next = async () => (e = await act({ action: "next" }));
    e = await act({ action: "begin" });
    await put({ key: key("Caster"), when: "end" });
    expect(e.order.find((x: { name: string }) => x.name === "Target").effects[0]).toMatchObject({ until: { n: 2 }, next: "against", mods: { speed: -10 } });
    // Sent back as it is, its count stays.
    await next();
    e = await act({ action: "monster", key: key("Target"), effects: e.order.find((x: { name: string }) => x.name === "Target").effects });
    await next();
    await next();
    expect([e.turn, on()]).toEqual([key("Caster"), ["GB"]]);
    await next();
    expect(on()).toEqual([]);
    // In the target's turn, till the start of its caster's next.
    await put({ key: key("Caster"), when: "start" }, { condition: "poisoned" });
    await act({ action: "monster", key: key("Target"), conditions: ["poisoned"] });
    await next();
    expect(on()).toEqual(["GB"]);
    await next();
    expect([on(), e.order.find((x: { name: string }) => x.name === "Target").conditions]).toEqual([[], []]);
    await put({ key: "pc:gone", when: "end" });
    expect(e.order.find((x: { name: string }) => x.name === "Target").effects[0]).toMatchObject({ rounds: 1 });
    await next();
    expect(on()).toEqual([]);
  });
});

describe("how hurt it looks, with temporary hit points", () => {
  it("grazed once they take a blow; unhurt again with more of them, or healed; hurt when it gets through", async () => {
    await save(ADMIN, "pc-x");
    await call("PUT", "/api/admin/characters/pc-x/tags", ADMIN, { campaign: "Έρω" });
    await call("PUT", `/api/admin/campaigns/${encodeURIComponent("Έρω")}/active`, ADMIN, { active: true });
    const id = (await call("POST", "/api/admin/combat", ADMIN, { campaign: "Έρω" })).data.id as string;
    const act = async (b: object) => (await call("POST", `/api/admin/combat/${id}`, ADMIN, b)).data;
    let e = await act({ action: "add", monsters: [{ name: "Shielded", hp: 10, init: 5 }] });
    const key = e.order.find((x: { name: string }) => x.name === "Shielded").key;
    const is = async (b: object) => ((e = await act({ action: "monster", key, ...b })), healthState(e.order.find((x: { key: string }) => x.key === key)));
    expect(await is({ temp: 8 })).toBe("unhurt");
    expect(await is({ hp: 10, temp: 3 })).toBe("grazed");
    expect(await is({ conditions: ["prone"] })).toBe("grazed");
    expect(await is({ temp: 9 })).toBe("unhurt");
    // Put right by hand, not a blow.
    expect(await is({ temp: 2 })).toBe("unhurt");
    expect(await is({ hp: 10, temp: 0 })).toBe("grazed");
    expect(await is({ hp: 9, temp: 0 })).toBe("hurt");
    expect(await is({ hp: 10, temp: 0 })).toBe("unhurt");
  });
});

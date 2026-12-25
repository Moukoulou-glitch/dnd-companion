import { beforeEach, describe, expect, it } from "vitest";
import { VttCampaign, VttCampaigns, VttMe, type Bridge } from "@dnd/vtt-contract";
import { handle as companion, type Env as CompanionEnv } from "../../server/src/index.js";
import { bridge } from "../../server/src/vtt.js";
import { d1 } from "../../server/test/d1.js";
import { handle, type Env } from "../src/index.js";
import { rooms } from "./fakes.js";

const DM = "dm@example.com";
const signedAs = (email: string | undefined, aud: string) => ({ access: { aud, getIdentity: async () => (email ? { email } : undefined) } });
let home: CompanionEnv;
let env: Env;
const get = async (path: string, as?: string, aud = "vtt") => {
  const res = await handle(new Request(`https://vtt.example${path}`), env, signedAs(as, aud));
  const text = await res.text();
  return { status: res.status, text, data: text.startsWith("{") ? JSON.parse(text) : undefined };
};
const put = async (as: string, path: string, body: unknown) => {
  const res = await companion(new Request(`https://app.example${path}`, { method: "PUT", body: JSON.stringify(body) }), home, undefined, Date.now(), signedAs(as, "home"));
  expect(res.status, path).toBeLessThan(300);
};
const hero = async (owner: string, id: string, name: string, campaign?: string) => {
  await put(owner, `/api/characters/${id}`, { data: { id, snapshot: { id, name }, ops: [] }, name });
  if (campaign) await put(DM, `/api/admin/characters/${id}/tags`, { campaign });
};

beforeEach(async () => {
  home = { DB: d1(), ADMIN_EMAIL: DM, TEAM_DOMAIN: "t.example", ACCESS_AUD: "home", DEFAULT_LIMIT: "6" };
  env = { COMPANION: bridge(home), ROOMS: rooms(), TEAM_DOMAIN: "t.example", ACCESS_AUD: "vtt", COMPANION_URL: "https://app.example/", ASSETS: { fetch: async () => new Response("<vtt>") } as unknown as Fetcher };
  for (const p of ["eleni", "kostas", "maria"]) await put(DM, `/api/admin/players/${p}@example.com`, {});
  await hero("eleni@example.com", "e1", "Lyra", "Red");
  await hero("kostas@example.com", "k1", "Thorn", "Red");
  await hero("kostas@example.com", "k2", "Ash", "Blue");
  await hero("maria@example.com", "m1", "Loner");
});

describe("Phase 1: the same people, campaigns and characters", () => {
  it("only accounts on the companion's list get in; the companion's own sign-in token doesn't count here", async () => {
    expect((await get("/", "stranger@example.com")).status).toBe(403);
    expect((await get("/api/me", "stranger@example.com")).status).toBe(403);
    expect((await get("/api/me")).status).toBe(401);
    expect((await get("/api/me", DM, "home")).status).toBe(401);
    expect((await get("/", "eleni@example.com")).text).toBe("<vtt>");
    expect(VttMe.parse((await get("/api/me", "eleni@example.com")).data)).toEqual({ email: "eleni@example.com", dm: false, companion: "https://app.example/" });
    expect((await get("/api/me", DM)).data.dm).toBe(true);
  });
  it("a player sees their campaigns only, and in one the party and which character is theirs", async () => {
    const mine = VttCampaigns.parse((await get("/api/campaigns", "eleni@example.com")).data).campaigns;
    expect(mine.map((c) => [c.name, c.characters, c.active])).toEqual([["Red", 2, false]]);
    const red = await get(`/api/campaigns/${mine[0]!.id}`, "eleni@example.com");
    expect(VttCampaign.parse(red.data).characters.map((c) => [c.name, c.mine])).toEqual([["Lyra", true], ["Thorn", false]]);
    // Nobody's address reaches another player.
    expect(red.text).not.toContain("@");
    expect((await get("/api/campaigns", "maria@example.com")).data.campaigns).toEqual([]);
  });
  it("someone else's campaign is refused like one that doesn't exist, even with its id", async () => {
    const all = (await get("/api/campaigns", DM)).data.campaigns as { id: string; name: string }[];
    expect(all.map((c) => c.name)).toEqual(["Blue", "Red"]);
    const blue = await get(`/api/campaigns/${all[0]!.id}`, "eleni@example.com");
    const none = await get("/api/campaigns/00000000-0000-4000-8000-000000000000", "eleni@example.com");
    expect([blue.status, blue.text]).toEqual([404, none.text]);
    expect((await get(`/api/campaigns/${all[0]!.id}`, DM)).status).toBe(200);
  });
  it("a campaign's id stays: asked again, asked by many at once, its characters gone", async () => {
    const answers = await Promise.all([DM, DM, "eleni@example.com", "kostas@example.com"].map((w) => get("/api/campaigns", w)));
    const ids = new Set(answers.flatMap((a) => (a.data.campaigns as { id: string; name: string }[]).filter((c) => c.name === "Red").map((c) => c.id)));
    expect(ids.size).toBe(1);
    for (const id of ["e1", "k1"]) await put(DM, `/api/admin/characters/${id}/tags`, {});
    const later = (await get("/api/campaigns", DM)).data.campaigns as { id: string; name: string; characters: number }[];
    expect(later.find((c) => c.name === "Red")).toMatchObject({ id: [...ids][0], characters: 0 });
    expect((await get(`/api/campaigns/${[...ids][0]}`, "eleni@example.com")).status).toBe(404);
  });
  it("taken off the list: out at once", async () => {
    await companion(new Request("https://app.example/api/admin/players/eleni@example.com", { method: "DELETE" }), home, undefined, Date.now(), signedAs(DM, "home"));
    expect((await get("/api/campaigns", "eleni@example.com")).status).toBe(403);
  });
  it("the companion down, or older than this tabletop: said so, nobody let in", async () => {
    env.COMPANION = { ...env.COMPANION, me: async () => { throw new Error("down"); } } as Bridge;
    expect([(await get("/api/me", DM)).status, (await get("/", DM)).status]).toEqual([503, 503]);
    env.COMPANION = { ...bridge(home), contract: async () => 0 };
    expect((await get("/api/me", DM)).data.code).toBe("version-mismatch");
  });
});

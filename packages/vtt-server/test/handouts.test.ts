import { beforeEach, describe, expect, it } from "vitest";
import type { Bridge } from "@dnd/vtt-contract";
import { FromRoom } from "../../vtt/src/shared/live.js";
import { HANDOUTS_MAX, HandoutsBackup, PICTURE_BYTES, type Handout, type HandoutData } from "../../vtt/src/shared/handouts.js";
import { handle, type Env } from "../src/index.js";
import { Live, type Seat, type Viewer } from "../src/live.js";
import { RoomStore } from "../src/room.js";
import { rooms, sql } from "./fakes.js";

const PICTURE = new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3, 4]);
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
function table() {
  let time = 1_000;
  const s = new RoomStore(sql(), () => time);
  const seats: (Seat & { got: string[] })[] = [];
  const live = new Live(s, () => seats, async (v) => ({ characters: v.characters, names: {} }), () => 1);
  const sit = (v: Partial<Viewer>) => {
    const p: (typeof seats)[number] = { viewer: { email: "p@x.gr", campaign: "c", dm: false, characters: [], checked: 1, look: null, ...v }, got: [], keep: (n) => void (p.viewer = n), send: (t) => void p.got.push(t), close: () => undefined };
    seats.push(p);
    live.joined(p);
    return p;
  };
  const last = (p: { got: string[] }) => {
    const m = p.got.map((g) => FromRoom.parse(JSON.parse(g))).filter((g) => g.type === "handouts").at(-1);
    if (m?.type !== "handouts") throw new Error("told nothing");
    return m;
  };
  const add = (h: Partial<HandoutData>) => value(s.addHandout({ name: "Letter", text: "", picture: null, to: null, ...h }));
  return { s, live, sit, last, add, pass: (ms: number) => void (time += ms), picture: () => ({ id: value(s.addPicture(PICTURE)).picture, width: 40, height: 30 }) };
}

describe("6c: handouts", () => {
  it("nobody hears of one till it's given; then only those it's for, and not who else has it", () => {
    const t = table();
    const h = t.add({ name: "The baron is the killer", text: "Burn this", picture: t.picture() });
    const [lyra, borin, screen, dm] = [t.sit({ characters: ["lyra"] }), t.sit({ characters: ["borin"] }), t.sit({ screen: true }), t.sit({ dm: true })];
    expect([lyra, borin, screen].map((p) => t.last(p))).toEqual(Array(3).fill({ type: "handouts", all: [], showing: null }));
    expect(t.last(dm).all).toEqual([h]);
    expect(t.s.putBefore(h.id)).toEqual({ ok: false, error: "not-found" });
    value(t.s.changeHandout(h.id, { to: ["lyra"] }));
    value(t.s.putBefore(h.id));
    t.live.handed();
    expect(t.last(lyra)).toEqual({ type: "handouts", all: [{ id: h.id, name: h.name, text: h.text, picture: h.picture }], showing: { id: h.id, at: 1000 } });
    for (const p of [borin, screen]) expect(p.got.join("")).not.toContain(h.id);
    expect(t.last(borin).showing).toBeNull();
    const gets = (who: string[] | "screen") => !!t.s.image(h.picture!.id, false, who);
    expect([gets(["lyra"]), gets(["borin"]), gets([]), gets("screen"), !!t.s.image(h.picture!.id, true)]).toEqual([true, false, false, false, true]);
    value(t.s.changeHandout(h.id, { to: "all" }));
    t.live.handed();
    expect([t.last(borin).all.length, t.last(screen).showing?.id, gets("screen"), gets([])]).toEqual([1, h.id, true, true]);
  });
  it("put away, they still have it; shown again, it opens again; taken back or deleted, it's gone", () => {
    const t = table();
    const h = t.add({ to: "all" });
    const p = t.sit({ characters: ["lyra"] });
    const see = () => (t.live.handed(), t.last(p));
    value(t.s.putBefore(h.id));
    const first = see().showing!.at;
    value(t.s.putBefore(null));
    expect(see()).toMatchObject({ all: [{ id: h.id }], showing: null });
    t.pass(5);
    value(t.s.putBefore(h.id));
    expect(see().showing!.at).toBeGreaterThan(first);
    value(t.s.changeHandout(h.id, { to: null }));
    expect(see()).toMatchObject({ all: [], showing: null });
    // Given again, it isn't before them by itself.
    value(t.s.changeHandout(h.id, { to: "all" }));
    expect(see()).toMatchObject({ all: [{}], showing: null });
    value(t.s.putBefore(h.id));
    value(t.s.deleteHandout(h.id));
    expect(see()).toMatchObject({ all: [], showing: null });
  });
  it("pictures: kept while a handout has them, whatever happens to the tokens; what isn't one isn't taken", () => {
    const t = table();
    const [one, two] = [t.picture(), t.picture()];
    const h = t.add({ picture: one, to: "all" });
    t.pass(2 * 86_400_000);
    value(t.s.changeHandout(h.id, { picture: two }));
    expect([!!t.s.image(one.id, true), !!t.s.image(two.id, true)]).toEqual([false, true]);
    expect(t.s.addPicture(new Uint8Array([1, 2, 3]))).toEqual({ ok: false, error: "bad-request" });
    expect(t.s.addPicture(new Uint8Array(PICTURE_BYTES + 1).fill(0).map((_, i) => PICTURE[i] ?? 0))).toEqual({ ok: false, error: "bad-request" });
    expect(t.s.addHandout({ name: "x", text: "", picture: { ...two, id: "nothing" }, to: null })).toEqual({ ok: false, error: "bad-request" });
    for (let n = 1; n < HANDOUTS_MAX; n++) t.add({});
    expect(t.s.addHandout({ name: "x", text: "", picture: null, to: null })).toEqual({ ok: false, error: "too-many" });
  });
  it("a backup holds them without who had them", () => {
    const h = { name: "Map", text: "", picture: null };
    expect(HandoutsBackup.safeParse({ format: "tabletop-handouts", version: 1, handouts: [h] }).success).toBe(true);
    expect(HandoutsBackup.parse({ format: "tabletop-handouts", version: 1, handouts: [{ ...h, name: " Map " }] }).handouts).toEqual([h]);
  });

  const RED = "11111111-1111-4111-8111-111111111111";
  let env: Env;
  beforeEach(() => {
    const red = { id: RED, name: "Red", active: true, characters: 1 };
    const bridge = { contract: async () => 2, me: async (e: string) => ({ allowed: true, admin: e === "dm@x.gr" }), campaigns: async () => ({ ok: true, value: [red] }), characters: async (e: string) => ({ ok: true, value: { campaign: red, characters: [{ id: "lyra", name: "Lyra", mine: e === "p@x.gr", version: 1 }] } }) } as unknown as Bridge;
    env = { COMPANION: bridge, ROOMS: rooms(), TEAM_DOMAIN: "t", ACCESS_AUD: "vtt", COMPANION_URL: "" } as Env;
  });
  const ask = (as: string, method: string, path: string, body?: unknown) =>
    handle(new Request(`https://vtt.example/api/campaigns/${RED}/${path}`, { method, headers: { origin: "https://vtt.example" }, ...(body === undefined ? {} : { body: body instanceof Uint8Array ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) }) }), env, { access: { aud: "vtt", getIdentity: async () => ({ email: as }) } });
  it("only the DM makes, reads and shows them; a player gets the picture once it's theirs, the shared screen once it's everyone's", async () => {
    const { picture } = (await (await ask("dm@x.gr", "POST", "handouts/pictures", PICTURE)).json()) as { picture: string };
    const made = await ask("dm@x.gr", "POST", "handouts", { name: "Map", text: "", picture: { id: picture, width: 4, height: 3 }, to: null });
    expect(made.status).toBe(201);
    const { id } = (await made.json()) as Handout;
    for (const [m, path, body] of [["GET", "handouts"], ["POST", "handouts/pictures", PICTURE], ["PATCH", `handouts/${id}`, { to: "all" }], ["PUT", "handouts/before", { handout: null }], ["DELETE", `handouts/${id}`]] as const) expect((await ask("p@x.gr", m, path, body)).status, `${m} ${path}`).toBe(404);
    const sees = async () => Promise.all([["p@x.gr", `images/${picture}`], ["q@x.gr", `images/${picture}`], ["dm@x.gr", `screen/images/${picture}`]].map(async ([who, path]) => (await ask(who!, "GET", path!)).status));
    expect(await sees()).toEqual([404, 404, 404]);
    expect((await ask("dm@x.gr", "PATCH", `handouts/${id}`, { to: ["stranger"] })).status).toBe(400);
    expect((await ask("dm@x.gr", "PATCH", `handouts/${id}`, { to: ["lyra"] })).status).toBe(200);
    expect(await sees()).toEqual([200, 404, 404]);
    expect((await ask("dm@x.gr", "PATCH", `handouts/${id}`, { to: "all" })).status).toBe(200);
    expect(await sees()).toEqual([200, 200, 200]);
    expect((await ask("dm@x.gr", "PUT", "handouts/before", { handout: id })).status).toBe(200);
  });
});

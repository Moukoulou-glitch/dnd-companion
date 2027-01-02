import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { ContentRegistry } from "@dnd/engine";
import { derive } from "@dnd/engine";
import { Character } from "@dnd/schema";
import { CharacterLog, HybridClock } from "@dnd/store";
import { Looks, fetchPublic, notPicture, pictureLink, pinLink, pinPicture, type Bridge } from "@dnd/vtt-contract";
import { tableRegistry } from "../../engine/test/helpers.js";
import { handle as companion, type Env as CompanionEnv } from "../../server/src/index.js";
import { bridge } from "../../server/src/vtt.js";
import { d1 } from "../../server/test/d1.js";
import { isOn, wanted, type Face } from "../../vtt/src/shared/faces.js";
import { TokenData, packTiles } from "../../vtt/src/shared/table.js";
import { handle, type Env } from "../src/index.js";
import { RoomStore } from "../src/room.js";
import { rooms, sql } from "./fakes.js";

const url = (x: string) => `https://i.imgur.com/${x}.png`;
describe("E3: a link to a picture", () => {
  it("imgur's, however it's pasted; an album's isn't one", () => {
    for (const x of ["https://i.imgur.com/eUJFzVV.png", "https://imgur.com/eUJFzVV", "imgur.com/eUJFzVV", "http://m.imgur.com/eUJFzVV.gifv", " https://i.imgur.com/eUJFzVV.PNG?1 "]) expect(pictureLink(x)).toBe(url("eUJFzVV"));
    expect(pictureLink("https://i.imgur.com/eUJFzVV.jpeg")).toBe("https://i.imgur.com/eUJFzVV.jpeg");
    for (const x of ["", "https://imgur.com/a/eUJFzVV", "https://imgur.com/gallery/abc12"]) expect(pictureLink(x)).toBeUndefined();
  });
  const ID = "1p6H6BNwufh7svA2RxnHBz1bqZPaZ4BMJ";
  it("Google Drive's, in every way it's copied; a folder isn't one", () => {
    for (const x of [`https://drive.google.com/file/d/${ID}/view?usp=sharing`, `https://drive.google.com/file/u/1/d/${ID}/view`, `https://drive.google.com/open?id=${ID}`, `https://drive.google.com/uc?export=view&id=${ID}`, `https://drive.google.com/thumbnail?id=${ID}&sz=w1000`, `https://lh3.googleusercontent.com/d/${ID}`, `https://lh3.googleusercontent.com/d/${ID}=w1600`]) expect(pictureLink(x)).toBe(`https://lh3.googleusercontent.com/d/${ID}=w1600`);
    expect(pictureLink(`https://drive.google.com/file/d/${ID}/view?usp=sharing&resourcekey=0-9Jw`)).toBe(`https://lh3.googleusercontent.com/d/${ID}=w1600?resourcekey=0-9Jw`);
    expect(pictureLink(`https://drive.google.com/drive/folders/${ID}`)).toBeUndefined();
    expect(notPicture(`https://drive.google.com/drive/folders/${ID}`)).toMatch(/Anyone with the link/);
  });
  it("a picture's own file on any site; its page isn't one", () => {
    for (const x of ["https://5e.tools/img/bestiary/tokens/MM/Goblin.webp", "https://i.pinimg.com/736x/53/09/d0/5309d0123dafbbb0277a7435673c9e64.jpg", "https://static.wikia.nocookie.net/x/images/a/ab/Orc.png/revision/latest?cb=1", "https://cdn.discordapp.com/attachments/1/2/a.png?ex=1&is=2"]) expect(pictureLink(x)).toBe(x);
    expect(pictureLink("http://5e.tools/img/Adult Red.webp")).toBeUndefined();
    expect(pictureLink("https://www.google.com/imgres?imgurl=https%3A%2F%2Fa.example.com%2Fb.jpg&x=1")).toBe("https://a.example.com/b.jpg");
    expect(pictureLink("https://5e.tools/bestiary.html#goblin_mm")).toBeUndefined();
    expect(notPicture("https://5e.tools/bestiary.html#goblin_mm")).toMatch(/5etools/);
  });
  it("nothing of a private network, nobody's sign-in, no script; what's kept is checked again", () => {
    for (const x of ["javascript:alert(1)//a.png", "data:image/png;base64,AA", "https://127.0.0.1/a.png", "https://[::1]/a.png", "https://2130706433/a.png", "https://localhost/a.png", "https://router.local/a.png", "https://a.com:8080/a.png", "https://me:pw@a.com/a.png", `https://a.com/${"x".repeat(700)}.png`]) expect(pictureLink(x), x).toBeUndefined();
    expect(Looks.safeParse({ main: "https://a.com/a.png", slots: [] }).success).toBe(true);
    for (const main of ["http://a.com/a.png", "https://a.com/a", "https://10.0.0.1/a.png"]) expect(Looks.safeParse({ main, slots: [] }).success).toBe(false);
  });
  it("a pin's page gives its picture, and only Pinterest's own pages are asked", async () => {
    for (const x of ["https://gr.pinterest.com/pin/142567144444540246/", "https://www.pinterest.co.uk/pin/some-words--142567144444540246/?x=1"]) expect(pinLink(x)).toBe("https://www.pinterest.com/pin/142567144444540246/");
    for (const x of ["https://www.pinterest.com/someone/board/", "https://pinterest.com.evil.com/pin/142567144444540246/", "https://evilpinterest.com/pin/142567144444540246/"]) expect(pinLink(x)).toBeUndefined();
    const asked: string[] = [];
    const web = (pages: Record<string, Response>) => (async (u: string) => (asked.push(u), pages[u] ?? new Response("", { status: 404 }))) as unknown as typeof fetch;
    const to = (location: string) => new Response(null, { status: 302, headers: { location } });
    const pin = "https://i.pinimg.com/736x/53/09/d0/5309d0123dafbbb0277a7435673c9e64.jpg";
    expect(await pinPicture("https://pin.it/3abcDEF", web({ "https://pin.it/3abcDEF": to("https://api.pinterest.com/url_shortener/3abcDEF/redirect/"), "https://api.pinterest.com/url_shortener/3abcDEF/redirect/": to("https://www.pinterest.com/pin/142567144444540246/sent/"), "https://www.pinterest.com/pin/142567144444540246/sent/": new Response(`<link href="https://i.pinimg.com/736x/00/00/00/other.jpg"><meta property="og:image" name="og:image" content="${pin}"/>`) }))).toBe(pin);
    asked.length = 0;
    expect(await pinPicture("https://pin.it/3abcDEF", web({ "https://pin.it/3abcDEF": to("https://evil.com/") }))).toBeUndefined();
    expect(asked).toEqual(["https://pin.it/3abcDEF"]);
  });
  it("what's fetched from here: followed only to public places, and not past its size", async () => {
    const web = (r: (u: string) => Response) => (async (u: string) => r(u)) as unknown as typeof fetch;
    expect(await fetchPublic("https://a.com/a.png", "image/*", 10, undefined, web(() => new Response(new Uint8Array(10))))).toHaveLength(10);
    expect(await fetchPublic("https://a.com/a.png", "image/*", 9, undefined, web(() => new Response(new Uint8Array(10))))).toBeUndefined();
    const asked: string[] = [];
    expect(await fetchPublic("https://a.com/a.png", "image/*", 10, undefined, web((u) => (asked.push(u), new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }))))).toBeUndefined();
    expect(asked).toEqual(["https://a.com/a.png"]);
  });
});

describe("E3: which picture a token wears", () => {
  const own: Looks = { main: url("human"), slots: [{ id: "a", name: "Dread", url: url("dread"), when: "Form of Dread" }, { id: "b", name: "Hurt", url: url("blood"), when: "Bloodied" }, { id: "c", name: "Wolf", url: url("wolfy"), when: null }] };
  const kept = { [url("human")]: "i-human", [url("dread")]: "i-dread", [url("wolfy")]: "i-wolf" };
  const face = (by: Face["by"], slot: string | null, base: string | null = null): Face => ({ by, slot, base });
  it("its own; the first whose thing is on; back again when it ends", () => {
    expect(wanted({ image: "mine" }, { own, active: [], kept })).toEqual({ link: url("human"), image: "i-human", face: face("auto", "main", "mine") });
    expect(wanted({ image: "i-human", face: face("auto", "main", "mine") }, { own, active: ["Bloodied", "Form of Dread"], kept })).toEqual({ link: url("dread"), image: "i-dread", face: face("auto", "a", "mine") });
    // Not here yet: to be fetched first.
    expect(wanted({ image: "i-human" }, { own, active: ["Bloodied"], kept })).toMatchObject({ link: url("blood"), image: null });
    // One that began in a link's picture has none of its own to go back to.
    expect(wanted({ image: "i-dread" }, { own: { ...own, main: null }, active: [], kept })).toEqual({ link: null, image: null, face: face("auto", null) });
    expect(wanted({ image: "mine" }, { own: { ...own, main: null }, active: ["form of dread"], kept })).toMatchObject({ image: "i-dread", face: { base: "mine" } });
    expect([isOn("Rage", ["Rage (Bear)"]), isOn("Rage", ["Courage"]), isOn("Rage", ["Rage: 1 minute"]), isOn(" ", ["x"])]).toEqual([true, false, true, false]);
  });
  it("one picked stays, whatever's on; one gone from the list doesn't", () => {
    expect(wanted({ image: null, face: face("hand", "c", "mine") }, { own, active: ["Form of Dread"], kept })).toMatchObject({ image: "i-wolf", face: { by: "hand", slot: "c", base: "mine" } });
    expect(wanted({ image: null, face: face("hand", "gone", "mine") }, { own, active: [], kept })).toMatchObject({ image: "i-human", face: { by: "auto" } });
    expect(wanted({ image: null, face: face("hand", "main") }, { own, active: ["Form of Dread"], kept })).toMatchObject({ image: "i-human" });
  });
  it("another creature's body has that one's picture, but for one of its own that's on", () => {
    const form: Looks = { main: url("beast"), slots: [] };
    expect(wanted({ image: null }, { own, form, active: [], kept })).toMatchObject({ link: url("beast") });
    expect(wanted({ image: null }, { own, form, active: ["Bloodied"], kept })).toMatchObject({ link: url("blood") });
  });
  it("one given here is left alone; one under another name isn't given away; one with no pictures is none of ours", () => {
    expect(wanted({ image: "x", face: face("own", null) }, { own, active: ["Form of Dread"], kept })).toBeUndefined();
    expect(wanted({ image: "x" }, { own, active: ["Form of Dread"], kept, masked: true })).toBeUndefined();
    expect(wanted({ image: "x", face: face("hand", "c") }, { own, active: [], kept, masked: true })).toMatchObject({ image: "i-wolf" });
    expect(wanted({ image: "x" }, { active: ["Form of Dread"], kept })).toBeUndefined();
    // Its links deleted since: as it was.
    expect(wanted({ image: "i-human", face: face("auto", "main", "mine") }, { active: [], kept })).toMatchObject({ image: "mine", face: { slot: null } });
  });
  it("Form of Dread shows among what's on while it lasts, by the engine's own word", () => {
    const reg: ContentRegistry = tableRegistry();
    const beren = JSON.parse(readFileSync(new URL("../../../content/fixtures/beren.json", import.meta.url), "utf8"));
    const c = Character.parse({ ...beren, classes: [{ class: "class:warlock", level: 5, subclass: "subclass:the-undead" }] });
    const log = new CharacterLog(c, reg, new HybridClock("t"), "p");
    const on = () => { const s = derive(log.character, reg); return [...s.effects.map((e) => e.name), ...s.toggles.filter((t) => t.on).map((t) => t.label)]; };
    expect(isOn("Form of Dread", on())).toBe(false);
    log.record("useAction", { action: "form-of-dread", rolled: 5 });
    expect(isOn("Form of Dread", on())).toBe(true);
  });
});

const pic = (n: number) => new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80, 0, 0, 0, n]);
describe("E3: kept by the room", () => {
  let at = 1_000_000;
  function table() {
    const db = sql();
    const s = new RoomStore(db, () => at);
    const { map } = s.startMap({ name: "Hall", width: 256, height: 256 });
    s.addTiles(map, packTiles([{ z: 0, x: 0, y: 0, body: pic(1) }]));
    const done = s.finishMap(map);
    if (!done.ok) throw new Error();
    s.show(done.value.id);
    const add = (t: object) => { const r = s.addToken(done.value.id, { x: 50, y: 50, ...t }); if (!r.ok) throw new Error(r.error); return r.value.id; };
    const image = (n: number) => { const r = s.addImage(pic(n)); if (!r.ok) throw new Error(); return r.value.image; };
    const token = (id: string) => { const r = s.tokens(done.value.id); return r.ok ? r.value.tokens.find((t) => t.id === id)! : undefined!; };
    return { db, s, scene: done.value.id, add, image, token };
  }
  it("beside the token, never in it: an older version still reads it, through every way it's written", () => {
    const t = table();
    const [mine, linked] = [t.image(1), t.image(2)];
    const id = t.add({ monster: "m:1", image: mine });
    t.s.changeToken(id, { image: linked, face: { by: "auto", slot: "main", base: mine } });
    t.s.setFight({ id: "f", round: 1, turn: "m:1", seq: 1, order: [{ key: "m:1", kind: "monster", name: "Goblin", init: 1, hp: 7, maxHp: 7 }] });
    t.s.changeToken(id, { x: 150 });
    expect(t.s.way(id, { do: "back" })).toBe(true);
    expect(t.token(id)).toMatchObject({ x: 50, label: "Goblin", image: linked, face: { by: "auto", slot: "main", base: mine } });
    const raw = t.db.exec("SELECT data FROM tokens").toArray().map((r) => JSON.parse(r.data as string));
    expect(raw).toHaveLength(1);
    expect(TokenData.safeParse(raw[0]).success).toBe(true);
    t.s.changeToken(id, { face: null });
    expect(t.token(id)).not.toHaveProperty("face");
  });
  it("players get the picture worn, and nothing of the others; those kept by link, and what a token wore before, stay", () => {
    const t = table();
    const [mine, linked, wolf, loose] = [t.image(1), t.image(2), t.image(3), t.image(4)];
    const id = t.add({ image: mine });
    expect(t.s.keepLink({ link: url("human"), image: linked }).ok).toBe(true);
    expect(t.s.keepLink({ link: url("wolfy"), image: wolf }).ok).toBe(true);
    expect(t.s.keepLink({ link: url("nope1"), image: "00000000-0000-4000-8000-000000000000" }).ok).toBe(false);
    t.s.changeToken(id, { image: linked, face: { by: "auto", slot: "main", base: mine } });
    const seen = t.s.table([]);
    expect(seen.tokens[0]).toMatchObject({ image: linked });
    expect(JSON.stringify(seen)).not.toMatch(/imgur|"face"|"base"/);
    expect([t.s.image(linked, false), t.s.image(wolf, false), t.s.image(mine, false)].map(Boolean)).toEqual([true, false, false]);
    at += 3 * 86_400_000;
    t.s.changeToken(id, { image: wolf });
    expect([linked, wolf, mine, loose].map((i) => !!t.s.image(i, true))).toEqual([true, true, true, false]);
  });
});

const DM = "dm@example.com";
const ELENI = "eleni@example.com";
describe("E3: the links, in the companion", () => {
  let home: CompanionEnv;
  let tabletop: Bridge;
  const phone = async (as: string, method: string, path: string, body?: unknown) => {
    const res = await companion(new Request(`https://app.example${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }), home, undefined, Date.now(), { access: { aud: "home", getIdentity: async () => ({ email: as }) } });
    return { status: res.status, data: (await res.json()) as any };
  };
  beforeAll(() => void 0);
  beforeEach(async () => {
    home = { DB: d1(), ADMIN_EMAIL: DM, TEAM_DOMAIN: "t.example", ACCESS_AUD: "home", DEFAULT_LIMIT: "6" };
    tabletop = bridge(home);
    await phone(DM, "PUT", `/api/admin/players/${ELENI}`, {});
  });
  const looks: Looks = { main: url("human"), slots: [{ id: "a", name: "Wolf", url: url("wolfy"), when: null }] };
  it("the DM's alone to set and to see; none left, none kept", async () => {
    expect((await phone(DM, "PUT", `/api/admin/looks/${encodeURIComponent("creature:werewolf")}`, { looks })).status).toBe(200);
    expect((await phone(DM, "PUT", "/api/admin/looks/lyra", { looks })).status).toBe(200);
    expect((await phone(DM, "GET", "/api/admin/looks")).data.looks).toEqual({ "creature:werewolf": looks, lyra: looks });
    expect([(await phone(ELENI, "GET", "/api/admin/looks")).status, (await phone(ELENI, "PUT", "/api/admin/looks/lyra", { looks })).status]).toEqual([403, 403]);
    expect([await tabletop.looks(DM), await tabletop.looks(ELENI)]).toMatchObject([{ ok: true, value: { lyra: looks } }, { ok: false, error: "denied" }]);
    expect((await phone(DM, "PUT", "/api/admin/looks/lyra", { looks: { main: "http://evil.example/x.png", slots: [] } })).status).toBe(400);
    expect((await phone(DM, "PUT", "/api/admin/looks/lyra", { looks: { main: null, slots: [] } })).status).toBe(200);
    expect(Object.keys((await phone(DM, "GET", "/api/admin/looks")).data.looks)).toEqual(["creature:werewolf"]);
  });
  it("at the tabletop, the DM's too", async () => {
    const RED = "11111111-1111-4111-8111-111111111111";
    const red = { id: RED, name: "Red", active: true, characters: 1 };
    const env = { COMPANION: { contract: async () => 2, me: async (e: string) => ({ allowed: true, admin: e === DM }), campaigns: async () => ({ ok: true, value: [red] }), characters: async () => ({ ok: true, value: { campaign: red, characters: [] } }), looks: async () => ({ ok: true, value: { lyra: looks } }) } as unknown as Bridge, ROOMS: rooms(), TEAM_DOMAIN: "t", ACCESS_AUD: "vtt", COMPANION_URL: "" } as Env;
    const ask = async (as: string, method: string, what: string, body?: unknown) => (await handle(new Request(`https://vtt.example/api/campaigns/${RED}/${what}`, { method, headers: { origin: "https://vtt.example" }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, { access: { aud: "vtt", getIdentity: async () => ({ email: as }) } }));
    expect(await (await ask(DM, "GET", "looks")).json()).toEqual({ looks: { lyra: looks } });
    expect(await (await ask(DM, "GET", "links")).json()).toEqual({ links: {} });
    expect([(await ask(ELENI, "GET", "looks")).status, (await ask(ELENI, "GET", "links")).status, (await ask(ELENI, "POST", "links", { link: url("human"), image: RED })).status, (await ask(DM, "POST", "links", { link: "https://evil.example/x.png", image: RED })).status]).toEqual([404, 404, 404, 400]);
  });
});

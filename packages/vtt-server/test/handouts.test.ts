import { beforeEach, describe, expect, it } from "vitest";
import type { Bridge } from "@dnd/vtt-contract";
import { FromRoom } from "../../vtt/src/shared/live.js";
import { HANDOUTS_MAX, HandoutsBackup, NOTES_MAX, PICTURE_BYTES, TRASH_DAYS, type Handout, type NewHandout } from "../../vtt/src/shared/handouts.js";
import { handle, type Env } from "../src/index.js";
import { Live, type Seat, type Viewer } from "../src/live.js";
import { RoomStore } from "../src/room.js";
import { docOf, EMPTY, findIn, headingsOf, linksIn, plain, readDoc, relinked, type Doc, type Mark } from "../../vtt/src/shared/doc.js";
import { rooms, sql } from "./fakes.js";

const PICTURE = new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3, 4]);
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
function table(db = sql()) {
  let time = 1_000;
  const s = new RoomStore(db, () => time);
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
  const add = (h: Partial<NewHandout>) => value(s.addHandout({ name: "Letter", picture: null, to: null, ...h }));
  return { db, s, live, sit, last, add, pass: (ms: number) => void (time += ms), picture: () => ({ id: value(s.addPicture(PICTURE)).picture, width: 40, height: 30 }) };
}

describe("6c: handouts", () => {
  it("nobody hears of one till it's given; then only those it's for, and not who else has it", () => {
    const t = table();
    const h = t.add({ name: "The baron is the killer", doc: docOf("Burn this"), picture: t.picture() });
    const [lyra, borin, screen, dm] = [t.sit({ characters: ["lyra"] }), t.sit({ characters: ["borin"] }), t.sit({ screen: true }), t.sit({ dm: true })];
    expect([lyra, borin, screen].map((p) => t.last(p))).toEqual([{ type: "handouts", all: [], showing: null, notes: [] }, { type: "handouts", all: [], showing: null, notes: [] }, { type: "handouts", all: [], showing: null }]);
    expect(t.last(dm).all).toEqual([h]);
    expect(t.s.putBefore(h.id)).toEqual({ ok: false, error: "not-found" });
    value(t.s.changeHandout(h.id, { to: ["lyra"] }));
    value(t.s.putBefore(h.id));
    t.live.handed();
    expect(t.last(lyra)).toEqual({ type: "handouts", all: [{ id: h.id, name: h.name, words: true, edition: 1, picture: h.picture, given: 1000, links: [] }], showing: { id: h.id, at: 1000 }, notes: [] });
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
    expect(t.s.deleteHandout(h.id)).toEqual({ ok: false, error: "bad-request" });
    value(t.s.changeHandout(h.id, { trashed: true }));
    expect(see()).toMatchObject({ all: [], showing: null });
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
    expect(t.s.addHandout({ name: "x", picture: { ...two, id: "nothing" }, to: null })).toEqual({ ok: false, error: "bad-request" });
    for (let n = 1; n < HANDOUTS_MAX; n++) t.add({});
    expect(t.s.addHandout({ name: "x", picture: null, to: null })).toEqual({ ok: false, error: "too-many" });
  });
  it("a backup holds them without who had them", () => {
    const h = { name: "Map", text: "", picture: null };
    expect(HandoutsBackup.safeParse({ format: "tabletop-handouts", version: 1, handouts: [h] }).success).toBe(true);
    expect(HandoutsBackup.parse({ format: "tabletop-handouts", version: 1, handouts: [{ ...h, name: " Map ", text: "One\n\nTwo" }] })).toEqual({ format: "tabletop-handouts", version: 2, handouts: [{ name: "Map", picture: null, folder: [], doc: docOf("One\n\nTwo") }] });
    const now = { name: "NPC", picture: null, folder: ["People", "Town"], tags: ["baron"], starred: true, template: false, doc: docOf("a"), secret: docOf("b") };
    expect(HandoutsBackup.parse({ format: "tabletop-handouts", version: 2, handouts: [now] }).handouts).toEqual([now]);
    expect(HandoutsBackup.safeParse({ format: "tabletop-handouts", version: 2, handouts: [{ ...now, doc: { v: 1, content: [{ type: "script" }] } }] }).success).toBe(false);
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
    const made = await ask("dm@x.gr", "POST", "handouts", { name: "Map", picture: { id: picture, width: 4, height: 3 }, to: null });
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

  it("a player's only ever asked-for words are their own; the secret notes reach nobody, by any way in", async () => {
    const post = async (b: object) => (await (await ask("dm@x.gr", "POST", "handouts", { name: "Baron", picture: null, to: null, ...b })).json()) as Handout;
    const { id } = await post({ doc: docOf("He greets you"), secret: docOf("VAMPIRE"), tags: ["VAMPIRE"] });
    const other = await post({ name: "VAMPIRE lair", doc: docOf("He greets nobody") });
    const ways = [`handouts/${id}/page`, "handouts/search?q=vampire", "handouts/search?q=greets", "handouts/pages", "handouts", `screen/handouts/${id}/page`, "screen/handouts/search?q=vampire"];
    const reads = async (who: string) => Promise.all(ways.map(async (w) => { const r = await ask(who, "GET", w); return [r.status, await r.text()] as const; }));
    for (const to of [null, ["lyra"], "all"]) {
      expect((await ask("dm@x.gr", "PATCH", `handouts/${id}`, { to })).status).toBe(200);
      for (const who of ["p@x.gr", "q@x.gr"]) {
        const got = await reads(who);
        expect(JSON.stringify(got)).not.toMatch(/VAMPIRE|secret/);
        expect(JSON.stringify(got)).not.toContain(other.id);
        const has = to === "all" || (!!to && who === "p@x.gr");
        expect([got[0]![0], got[1]![1], JSON.parse(got[2]![1]).hits.length, got[3]![0], got[4]![0]]).toEqual([has ? 200 : 404, '{"hits":[]}', has ? 1 : 0, 404, 404]);
      }
    }
    // The shared screen's the DM's sign-in, and still only what's everyone's.
    const screen = async () => Promise.all(ways.slice(5).map(async (w) => (await ask("dm@x.gr", "GET", w)).text()));
    expect((await screen()).join()).toMatch(/greets/);
    expect((await screen()).join()).not.toMatch(/VAMPIRE|secret/);
    expect(await (await ask("dm@x.gr", "GET", `handouts/${id}/page`)).text()).toContain("VAMPIRE");
    // None of it is theirs to change.
    for (const [m, path, b] of [["PUT", `handouts/${id}/page`, { edition: 1, doc: EMPTY }], ["POST", "handouts/folders", { name: "x", parent: null }], ["DELETE", "handouts/folders/11111111-1111-4111-8111-111111111111?contents=trash"]] as const) expect((await ask("p@x.gr", m, path, b)).status).toBe(404);
    const save = (edition: number, b: object) => ask("dm@x.gr", "PUT", `handouts/${id}/page`, { edition, ...b });
    expect((await save(1, { doc: docOf("x") })).status).toBe(200);
    const late = await save(1, { doc: docOf("y") });
    expect([late.status, ((await late.json()) as { code: string }).code]).toEqual([409, "changed"]);
    expect((await save(2, { doc: { v: 1, content: [{ type: "image", attrs: { src: "x" } }] } })).status).toBe(400);
  });

  it("a player's own notes: theirs to write, the DM's to read, nobody else's to know of", async () => {
    const made = await ask("p@x.gr", "POST", "notes", { name: "Υποψίες" });
    expect(made.status).toBe(201);
    const { id } = (await made.json()) as { id: string };
    expect((await ask("p@x.gr", "PUT", `notes/${id}/page`, { edition: 0, doc: docOf("Ο βαρόνος λέει ψέματα") })).status).toBe(200);
    expect((await ask("p@x.gr", "PUT", `notes/${id}/page`, { edition: 0, doc: docOf("older") })).status).toBe(409);
    expect((await ask("p@x.gr", "PUT", `notes/${id}/page`, { edition: 1, doc: { v: 1, content: [{ type: "script" }] } })).status).toBe(400);
    const read = async (who: string, path: string) => { const r = await ask(who, "GET", path); return [r.status, await r.text()] as const; };
    expect((await read("p@x.gr", `notes/${id}/page`))[1]).toContain("ψέματα");
    expect((await read("dm@x.gr", `notes/${id}/page`))[1]).toContain("ψέματα");
    expect((await read("p@x.gr", "handouts/search?q=ψεματα"))[1]).toContain(id);
    expect((await read("dm@x.gr", "handouts/search?q=ψεματα"))[1]).toContain(id);
    // Another player, and the screen they share.
    expect((await read("q@x.gr", `notes/${id}/page`))[0]).toBe(404);
    for (const [who, path] of [["q@x.gr", "handouts/search?q=ψεματα"], ["dm@x.gr", "screen/handouts/search?q=ψεματα"]] as const) expect(await read(who, path)).toEqual([200, '{"hits":[]}']);
    for (const path of ["notes/all", "notes"]) expect((await read("q@x.gr", path))[0]).toBe(405);
    expect((await read("dm@x.gr", `screen/notes/${id}/page`))[0]).toBe(400);
    for (const [m, path, b] of [["PUT", `notes/${id}/page`, { edition: 1, doc: docOf("x") }], ["PATCH", `notes/${id}`, { name: "x" }]] as const) expect((await ask("q@x.gr", m, path, b)).status).toBe(404);
    await ask("q@x.gr", "DELETE", `notes/${id}`);
    // The DM only reads.
    for (const [m, path, b] of [["PUT", `notes/${id}/page`, { edition: 1, doc: docOf("x") }], ["PATCH", `notes/${id}`, { name: "x" }], ["DELETE", `notes/${id}`], ["POST", "notes", { name: "x" }]] as const) expect((await ask("dm@x.gr", m, path, b)).status).toBe(405);
    const kept = JSON.parse((await read("dm@x.gr", "notes/all"))[1]) as { notes: { id: string; who: string; by: string }[] };
    expect(kept.notes).toMatchObject([{ id, who: "p@x.gr", by: "Lyra", name: "Υποψίες" }]);
    expect(await (await ask("dm@x.gr", "PUT", "notes/back", kept.notes[0])).json()).toEqual({ made: false });
    expect((await ask("p@x.gr", "PUT", "notes/back", kept.notes[0])).status).toBe(405);
    // Thrown away, the DM can't read it either.
    expect((await ask("p@x.gr", "DELETE", `notes/${id}`)).status).toBe(400);
    expect((await ask("p@x.gr", "PATCH", `notes/${id}`, { trashed: true })).status).toBe(200);
    expect((await read("dm@x.gr", `notes/${id}/page`))[0]).toBe(404);
    expect((await ask("p@x.gr", "DELETE", `notes/${id}`)).status).toBe(200);
    expect(await (await ask("dm@x.gr", "PUT", "notes/back", kept.notes[0])).json()).toEqual({ made: true });
    expect((await read("p@x.gr", `notes/${id}/page`))[1]).toContain("ψέματα");
  });
});

describe("J1: the journal", () => {
  const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
  it("a document: its allowed parts are kept, anything else refuses it, and unknown attributes are dropped", () => {
    const table = { type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", attrs: { colspan: 2, rowspan: 1, colwidth: null }, content: [p("A")] }, { type: "tableCell", attrs: { style: "x" }, content: [p("B")] }] }] };
    const d = readDoc({ v: 1, content: [{ type: "heading", attrs: { level: 2, id: "x" }, content: [{ type: "text", text: "H", marks: [{ type: "bold" }] }] }, { type: "orderedList", attrs: { start: 1, type: null }, content: [{ type: "listItem", content: [p("one")] }] }, { type: "horizontalRule" }, table] })!;
    expect(d.content[0]).toEqual({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "H", marks: [{ type: "bold" }] }] });
    expect(JSON.stringify(d)).not.toMatch(/style|null|"id"/);
    expect(plain(d)).toBe("H\none\nA\nB");
    for (const bad of [{ type: "image", attrs: { src: "http://x" } }, { type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:1" } }] }] }, { type: "listItem", content: [p("x")] }, { type: "heading", attrs: { level: 9 } }, "text"]) expect(readDoc({ v: 1, content: [bad] })).toBeUndefined();
    let deep: object = p("x");
    for (let n = 0; n < 60; n++) deep = { type: "blockquote", content: [deep] };
    expect(readDoc({ v: 1, content: [deep] })).toBeUndefined();
    expect(readDoc({ v: 1, content: [p("x".repeat(300_001))] })).toBeUndefined();
    expect(readDoc({ v: 2, content: [] })).toBeUndefined();
  });
  it("searching minds neither accents, nor capitals, nor which sigma", () => {
    expect(findIn("Ο Βαρόνος της Έρω", "βαρονοσ ερω")).toBe("Ο Βαρόνος της Έρω");
    expect(findIn("Ο Βαρόνος", "βαρονος κομης")).toBeUndefined();
    expect(findIn("Café", "CAFE")).toBe("Café");
    expect(findIn("x", "  ")).toBeUndefined();
    const t = table();
    const a = t.add({ name: "Λίμνη", doc: docOf("Κάτω από το νερό"), secret: docOf("Εκεί είναι ο Βαρόνος") });
    const b = t.add({ name: "Βαρόνος", tags: ["νερό"] });
    expect(t.s.search("βαρονοσ", null)).toEqual([{ id: b.id, where: "name", bit: "" }, { id: a.id, where: "secret", bit: "Εκεί είναι ο Βαρόνος" }]);
    expect(t.s.search("νερο", null).map((h) => h.where)).toEqual(["tag", "words"]);
    value(t.s.changeHandout(a.id, { trashed: true }));
    expect(t.s.search("νερο", null).length).toBe(1);
  });
  it("secret notes never go over a player's socket, and writing them doesn't show either", () => {
    const t = table();
    const h = t.add({ to: "all", doc: docOf("Seen"), secret: docOf("HIDDEN"), tags: ["HIDDEN"], folder: value(t.s.addFolder({ name: "HIDDEN", parent: null })).id });
    const [player, screen, dm] = [t.sit({ characters: ["lyra"] }), t.sit({ screen: true }), t.sit({ dm: true })];
    const n = [player.got.length, dm.got.length];
    value(t.s.savePage(h.id, { edition: 1, secret: docOf("HIDDEN again") }));
    t.live.handed();
    expect([player.got.length, dm.got.length]).toEqual([n[0], n[1]! + 1]);
    value(t.s.savePage(h.id, { edition: 2, doc: docOf("Seen anew") }));
    t.live.handed();
    expect(t.last(player).all).toEqual([{ id: h.id, name: "Letter", picture: null, words: true, edition: 2, given: 1000, links: [] }]);
    expect(value(t.s.words(h.id, ["lyra"]))).toEqual({ edition: 2, doc: docOf("Seen anew") });
    for (const q of [player, screen]) expect(q.got.join()).not.toMatch(/HIDDEN|secret|folder|tags/);
    expect(t.last(dm)).toMatchObject({ all: [{ secret: true, edition: 3, tags: ["HIDDEN"] }], folders: [{ name: "HIDDEN" }] });
  });
  it("two windows: the older save is refused, and what's there stays", () => {
    const t = table();
    const h = t.add({});
    expect(value(t.s.savePage(h.id, { edition: 1, doc: docOf("first") }))).toEqual({ edition: 2 });
    expect(t.s.savePage(h.id, { edition: 1, doc: docOf("second") })).toEqual({ ok: false, error: "changed" });
    expect(value(t.s.page(h.id))).toEqual({ edition: 2, doc: docOf("first"), secret: EMPTY });
  });
  it("folders: not into themselves; deleted, what's in them goes up, or into the trash and nobody has it", () => {
    const t = table();
    const f = (name: string, parent: string | null) => value(t.s.addFolder({ name, parent })).id;
    const a = f("A", null), b = f("B", a), c = f("C", b);
    const h = t.add({ folder: c, to: "all" });
    expect(t.s.changeFolder(a, { parent: c })).toEqual({ ok: false, error: "bad-request" });
    expect(t.s.changeFolder(a, { parent: a })).toEqual({ ok: false, error: "bad-request" });
    value(t.s.deleteFolder(b, "up"));
    expect(t.s.folders().map((x) => [x.name, x.parent])).toEqual([["A", null], ["C", a]]);
    expect(t.s.handouts()[0]!.folder).toBe(c);
    value(t.s.deleteFolder(c, "up"));
    expect(t.s.handouts()[0]!.folder).toBe(a);
    value(t.s.deleteFolder(a, "trash"));
    expect([t.s.folders(), t.s.handouts()[0]!.folder, t.s.handouts()[0]!.trashed, t.s.handouts()[0]!.to]).toEqual([[], null, 1000, null]);
    expect(t.s.changeHandout(h.id, { to: "all" })).toEqual({ ok: false, error: "bad-request" });
    value(t.s.changeHandout(h.id, { trashed: false }));
    expect(t.s.handouts()[0]!.trashed).toBeNull();
  });
  it("the trash: a month, then it's gone for good, secrets and all", () => {
    const t = table();
    const h = t.add({ secret: docOf("x") });
    value(t.s.changeHandout(h.id, { trashed: true }));
    t.pass((TRASH_DAYS - 1) * 86_400_000);
    t.add({});
    expect(t.s.handouts().length).toBe(2);
    t.pass(2 * 86_400_000);
    t.add({});
    expect(t.s.handouts().some((x) => x.id === h.id)).toBe(false);
    expect(t.db.exec("SELECT id FROM secrets").toArray()).toEqual([]);
  });
  it("letters of before the journal are read as they were, filed, and written on; what an older version changes since counts", () => {
    const t = table();
    t.db.exec("INSERT INTO handouts (id, data, created_at) VALUES ('old', ?, 5)", JSON.stringify({ name: "Old", text: "One\nTwo", picture: null, to: "all" }));
    expect(t.s.handouts()).toMatchObject([{ id: "old", edition: 0, words: true, folder: null, trashed: null, secret: false }]);
    expect(value(t.s.words("old", []))).toEqual({ edition: 0, doc: docOf("One\nTwo") });
    expect(t.s.search("two", []).length).toBe(1);
    value(t.s.changeHandout("old", { starred: true }));
    expect(value(t.s.page("old")).doc).toEqual(docOf("One\nTwo"));
    const bold: Doc = { v: 1, content: [{ type: "paragraph", content: [{ type: "text", text: "Three 🐉", marks: [{ type: "bold" }] }] }] };
    value(t.s.savePage("old", { edition: 0, doc: bold }));
    expect(value(t.s.page("old")).doc).toEqual(bold);
    const data = () => JSON.parse((t.db.exec("SELECT data FROM handouts").toArray()[0] as { data: string }).data) as { text: string };
    expect(data().text).toBe("Three 🐉");
    t.db.exec("UPDATE handouts SET data = ?", JSON.stringify({ ...data(), text: "By the older one" }));
    expect(value(table(t.db).s.page("old")).doc).toEqual(docOf("By the older one"));
  });
  it("a long one is kept whole, though an older version would only see its beginning", () => {
    const t = table();
    const long: Doc = docOf("x".repeat(3999) + "🐉" + "y".repeat(50_000));
    const h = t.add({ doc: long });
    expect(value(t.s.page(h.id)).doc).toEqual(long);
    value(t.s.savePage(h.id, { edition: 1, doc: long, secret: docOf("s") }));
    expect(value(t.s.page(h.id)).doc).toEqual(long);
    expect(t.s.pagesFrom(0)).toMatchObject({ pages: [{ id: h.id }], next: null });
  });
});

describe("J2: links between pages", () => {
  const t = (text: string, ...marks: Mark[]) => ({ type: "text", text, ...(marks.length ? { marks } : {}) });
  const p = (...content: object[]) => ({ type: "paragraph", content });
  const doc = (...content: object[]) => ({ v: 1, content }) as Doc;
  const to = (id: string, at?: string): Mark => ({ type: "page", attrs: { id, ...(at ? { at } : {}) } });
  it("kept by id, or a web address of the ordinary kind; nothing else", () => {
    const web = (href: unknown) => readDoc(doc(p({ type: "text", text: "x", marks: [{ type: "web", attrs: { href } }] })));
    expect(web("https://example.com/a")?.content[0]!.content![0]!.marks).toEqual([{ type: "web", attrs: { href: "https://example.com/a" } }]);
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "https://me:pw@example.com", "/c/x", "", null, `https://x.gr/${"a".repeat(2000)}`]) expect(web(bad)).toBeUndefined();
    for (const bad of [{ id: 5 }, { id: "a\"b" }, {}, undefined]) expect(readDoc(doc(p({ type: "text", text: "x", marks: [{ type: "page", attrs: bad }] })))).toBeUndefined();
    const d = readDoc(doc(p({ type: "text", text: "x", marks: [{ type: "page", attrs: { id: "abc", at: null, name: "SECRET" } }, { type: "bold" }] })))!;
    expect(d.content[0]!.content![0]!.marks).toEqual([{ type: "page", attrs: { id: "abc" } }, { type: "bold" }]);
    expect(linksIn(d)).toEqual(["abc"]);
    expect(headingsOf(doc({ type: "blockquote", content: [{ type: "heading", attrs: { level: 1 }, content: [t("Η "), t("κρύπτη", { type: "bold" })] }] }))).toEqual(["Η κρύπτη"]);
  });
  it("a link taken out leaves no seam in the words", () => {
    const d = doc(p(t("The "), t("baron", to("x")), t(" waits"), t("!", { type: "bold" })));
    expect(relinked(d, () => undefined)).toEqual(doc(p(t("The baron waits"), t("!", { type: "bold" }))));
    expect(relinked(d, (l) => l)).toEqual(d);
  });
  it("a player follows only to what they have: the rest is plain words, with no id, name or sign of it; it's a link once they have it", () => {
    const w = table();
    const lair = w.add({ name: "LAIR", doc: doc({ type: "heading", attrs: { level: 1 }, content: [t("CRYPT")] }) });
    const key = w.add({ name: "Key", to: ["lyra"] });
    const quest = w.add({ name: "Quest", to: "all", doc: doc(p(t("Go to "), t("the lake", to(lair.id, "CRYPT")), t(" with "), t("it", to(key.id, "GONE")))), secret: doc(p(t("see", to(lair.id)))) });
    const [lyra, borin, screen, dm] = [w.sit({ characters: ["lyra"] }), w.sit({ characters: ["borin"] }), w.sit({ screen: true }), w.sit({ dm: true })];
    const copy = (who: string[] | "screen") => value(w.s.words(quest.id, who)).doc;
    expect(copy(["borin"])).toEqual(docOf("Go to the lake with it"));
    expect(copy("screen")).toEqual(docOf("Go to the lake with it"));
    // Its heading isn't there: to the page.
    expect(copy(["lyra"])).toEqual(doc(p(t("Go to the lake with "), t("it", to(key.id)))));
    for (const q of [lyra, borin, screen]) expect(q.got.join()).not.toMatch(new RegExp(`LAIR|CRYPT|${lair.id}`));
    expect(borin.got.join()).not.toContain(key.id);
    expect(w.last(lyra).all.find((h) => h.id === quest.id)!.links).toEqual([key.id]);
    expect(w.last(dm).all.find((h) => h.id === quest.id)!.links.sort()).toEqual([key.id, lair.id].sort());
    const n = borin.got.length;
    w.pass(50);
    value(w.s.changeHandout(lair.id, { to: "all" }));
    w.live.handed();
    expect(borin.got.length).toBe(n + 1);
    expect(w.last(borin).all.find((h) => h.id === quest.id)).toMatchObject({ edition: 1, links: [lair.id], given: 1000 });
    expect(w.last(borin).all.find((h) => h.id === lair.id)).toMatchObject({ given: 1050 });
    expect(copy(["borin"])).toEqual(doc(p(t("Go to "), t("the lake", to(lair.id, "CRYPT")), t(" with it"))));
    // In the trash: plain words again; a link only in the secret notes is never theirs.
    value(w.s.changeHandout(lair.id, { trashed: true }));
    expect(copy(["borin"])).toEqual(docOf("Go to the lake with it"));
    value(w.s.changeHandout(lair.id, { trashed: false, to: "all" }));
    value(w.s.savePage(quest.id, { edition: 1, doc: docOf("Go") }));
    w.live.handed();
    expect(w.last(borin).all.find((h) => h.id === quest.id)!.links).toEqual([]);
    expect(w.s.handouts().find((h) => h.id === quest.id)!.links).toEqual([lair.id]);
  });
  it("another name or folder breaks none; rooms of before links open", () => {
    const db = sql();
    const old = { name: "Old", text: "x", picture: null, to: "all" };
    db.exec("CREATE TABLE handouts (id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at INTEGER NOT NULL)");
    db.exec("CREATE TABLE pages (id TEXT PRIMARY KEY, doc TEXT NOT NULL, plain TEXT NOT NULL, edition INTEGER NOT NULL, read_edition INTEGER NOT NULL, edited_at INTEGER NOT NULL, folder TEXT, tags TEXT, starred INTEGER, template INTEGER, trashed_at INTEGER)");
    db.exec("CREATE TABLE secrets (id TEXT PRIMARY KEY, doc TEXT NOT NULL, plain TEXT NOT NULL)");
    db.exec("INSERT INTO handouts VALUES ('old', ?, 7)", JSON.stringify(old));
    db.exec("INSERT INTO pages (id, doc, plain, edition, read_edition, edited_at) VALUES ('old', ?, 'x', 3, 2, 9)", JSON.stringify(docOf("x")));
    const w = table(db);
    expect(w.s.handoutsOf([])).toEqual([{ id: "old", name: "Old", picture: null, words: true, edition: 2, given: 7, links: [] }]);
    value(w.s.savePage("old", { edition: 3, secret: doc(p(t("y", to("old")))) }));
    expect(w.s.handouts()[0]!.links).toEqual(["old"]);
    value(w.s.changeHandout("old", { name: "New" }));
    expect(w.s.handouts()[0]!.links).toEqual(["old"]);
  });
});

describe("N1: players' notes", () => {
  it("over the live line only to whoever wrote them, and the DM, who's told whose they are", () => {
    const t = table();
    const [lyra, borin, screen, dm] = [t.sit({ email: "l@x.gr", characters: ["lyra"] }), t.sit({ email: "b@x.gr", characters: ["borin"] }), t.sit({ screen: true, email: "dm@x.gr" }), t.sit({ dm: true, email: "dm@x.gr" })];
    const n = value(t.s.addNote("l@x.gr", "Lyra", "PLAN"));
    value(t.s.saveNote(n.id, "l@x.gr", "Lyra, Kes", { edition: 0, doc: docOf("run") }));
    const before = [borin.got.length, screen.got.length];
    t.live.handed();
    expect([borin.got.length, screen.got.length]).toEqual(before);
    for (const p of [borin, screen]) expect(p.got.join()).not.toMatch(/PLAN|l@x/);
    expect(t.last(lyra).notes).toEqual([{ id: n.id, name: "PLAN", edition: 1, edited: 1000, words: true, links: [], trashed: null }]);
    expect(t.last(dm).notes).toMatchObject([{ id: n.id, by: "Lyra, Kes" }]);
    expect(t.last(screen).notes).toBeUndefined();
    value(t.s.changeNote(n.id, "l@x.gr", { trashed: true }));
    t.live.handed();
    expect([t.last(lyra).notes!.length, t.last(dm).notes!.length]).toEqual([1, 0]);
    t.pass((TRASH_DAYS + 1) * 86_400_000);
    value(t.s.addNote("b@x.gr", "", "other"));
    expect(t.s.notes("l@x.gr")).toEqual([]);
    expect(t.s.notes(null)).toMatchObject([{ by: "b@x.gr" }]);
  });
  it("as many as there's room for, each player's apart", () => {
    const t = table();
    for (let i = 0; i < NOTES_MAX; i++) value(t.s.addNote("a", "", "n"));
    expect(t.s.addNote("a", "", "n")).toEqual({ ok: false, error: "too-many" });
    value(t.s.addNote("b", "", "n"));
  });
});

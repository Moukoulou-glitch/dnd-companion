/**
 * The tabletop's Worker. Who's signed in comes from Cloudflare Access, as in the companion; whether they may come
 * in, and what they see, the companion says (its private entry point, env.COMPANION). It has no way to the
 * companion's database.
 */
import { CONTRACT_VERSION, CharacterOps, FightDo, HazardAsk, fetchPublic, pictureLink, pinLink, pinPicture, ownerOf, type Bridge } from "@dnd/vtt-contract";
import { BATCH_BYTES, IMAGE_BYTES, NewLink, NewMap, NewToken, SceneChange, TokenChange } from "../../vtt/src/shared/table";
import { signedIn, type AccessContext, type AuthEnv } from "../../server/src/auth";
import { imageType, type RoomAnswer, type RoomApi, type Whose } from "./room";
import type { Viewer } from "./live";
import { AreasChange } from "../../vtt/src/shared/areas";
import { GroundChange } from "../../vtt/src/shared/ground";
import { LightsChange } from "../../vtt/src/shared/lights";
import { WallsChange } from "../../vtt/src/shared/walls";
import { FogChange } from "../../vtt/src/shared/fog";
import { DOC_LENGTH } from "../../vtt/src/shared/doc";
import { Contents, FolderChange, HandoutChange, NewFolder, NewHandout, NewNote, NoteChange, NoteKept, NoteSave, PageSave, PICTURE_BYTES, SEARCH_LENGTH, type For } from "../../vtt/src/shared/handouts";
import { z } from "zod";
import { Diagonals } from "../../vtt/src/shared/measure";
import { LIVE_VERSION, Screen, Sight } from "../../vtt/src/shared/live";

export interface Env extends AuthEnv {
  COMPANION: Bridge;
  /** One room for each campaign, by its id. */
  ROOMS: { idFromName(name: string): unknown; get(id: never): RoomApi };
  ASSETS?: Fetcher;
  /** The companion's address, for the page's link to it. */
  COMPANION_URL: string;
}

/** A picture from the web, before it's cut to a token's size. */
const WEB_BYTES = 20_000_000;
/** Of those on the web also the kinds a browser opens but the room doesn't keep: it's given a copy. */
const webType = (b: Uint8Array) => imageType(b) ?? ((t) => (t.startsWith("GIF8") ? "image/gif" : /^ftypavi[fs]/.test(t.slice(4)) ? "image/avif" : undefined))(String.fromCharCode(...b.subarray(0, 12)));
const GUARD = { "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "same-origin" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...GUARD, "content-type": "application/json", "cache-control": "no-store" } });
const fail = (status: number, error: string, code: string) => json({ error, code }, status);
const page = (status: number, title: string, text: string) =>
  new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font-family:system-ui;padding:24px;max-width:520px;margin:auto;background:#141a26;color:#e8e1cf"><h1>${title}</h1><p>${text}</p>`, {
    status,
    headers: { ...GUARD, "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });

/** The campaigns this Worker has checked lately, for each person: a map's tiles don't ask the companion again each time. */
const checked = new Map<string, number>();
const CHECKED_MS = 5 * 60_000;
async function isCampaign(env: Env, email: string, campaign: string): Promise<boolean> {
  const key = `${email} ${campaign}`;
  if ((checked.get(key) ?? 0) > Date.now()) return true;
  const r = await env.COMPANION.campaigns(email);
  if (!r.ok || !r.value.some((c) => c.id === campaign)) return false;
  if (checked.size > 1000) checked.clear();
  checked.set(key, Date.now() + CHECKED_MS);
  return true;
}

/** Scenes, maps and tokens: the DM's. A player may only fetch a tile or a picture, and the room says which. */
async function inRoom(req: Request, env: Env, email: string, dm: boolean, campaign: string, what: string, rest: string, screen = false): Promise<Response> {
  const fetches = req.method === "GET" && (what === "maps" || what === "images" || (what === "handouts" && /^\/(?:search|[0-9a-f-]{36}\/page)$/.test(rest)));
  // A player's own pages, theirs alone to write.
  const notes = what === "notes" && !screen;
  if (!(dm || fetches || notes) || !(await isCampaign(env, email, campaign))) return fail(404, "That campaign isn't one of yours.", "not-found");
  const room = env.ROOMS.get(env.ROOMS.idFromName(campaign) as never);
  const answer = <T>(r: RoomAnswer<T>, status = 200) =>
    r.ok ? json(r.value, status) : r.error === "not-found" ? fail(404, "It isn't here any more.", "not-found") : r.error === "incomplete" ? fail(409, "Some of the map didn't arrive.", "incomplete") : r.error === "changed" ? fail(409, "It was saved from another window since.", "changed") : r.error === "too-many" ? fail(409, "There are as many of these here as it can hold.", "too-many") : fail(400, "That can't be read.", "bad-request");
  const body = async () => (await req.json().catch(() => undefined)) as unknown;
  const at = `${req.method} ${rest}`;
  /** A file kept here never changes, but for a tile cut at the cover's edge: kept by this browser too (never by anything in between). */
  const file = (f: { type: string; body: ArrayBuffer; cut?: boolean } | null) => (f ? new Response(f.body, { headers: { ...GUARD, "content-type": f.type, "cache-control": f.cut ? "no-store" : "private, max-age=31536000, immutable" } }) : fail(404, "It isn't here any more.", "not-found"));
  /** What was sent, unless it's more than `most` bytes. */
  const bytes = async (most: number) => {
    if (Number(req.headers.get("content-length") ?? 0) > most) return undefined;
    const b = await req.arrayBuffer();
    return b.byteLength > most ? undefined : b;
  };
  /** A token stands only for a character of this campaign. */
  const ours = async (character: string | null | undefined) => {
    if (!character) return true;
    const r = await env.COMPANION.characters(email, campaign);
    return r.ok && r.value.characters.some((c) => c.id === ownerOf(character));
  };
  /** Whose eyes a player's request has: their characters'. (None: the companion can't say.) */
  const theirEyes = async (): Promise<Whose | undefined> => {
    if (screen) return "screen";
    const r = await env.COMPANION.characters(email, campaign);
    return r.ok ? r.value.characters.filter((c) => c.mine).map((c) => c.id) : undefined;
  };
  if (what === "shown") {
    if (at !== "PUT ") return fail(405, "Not allowed.", "bad-request");
    const { scene } = ((await body()) ?? {}) as { scene?: unknown };
    if (scene !== null && !(typeof scene === "string" && scene.length < 100)) return fail(400, "Which scene?", "bad-request");
    return answer(await room.show(scene));
  }
  if (what === "screen") {
    const s = at === "PUT " ? Screen.safeParse(await body()) : undefined;
    return s?.success ? answer(await room.setScreen(s.data)) : fail(400, "That can't be set.", "bad-request");
  }
  if (what === "measure") {
    const sent = at === "PUT " ? ((await body()) as { diagonals?: unknown; counting?: unknown } | undefined) : undefined;
    if (typeof sent?.counting === "boolean") return answer(await room.setCounting(sent.counting));
    const d = sent && Diagonals.safeParse(sent.diagonals);
    return d?.success ? answer(await room.setDiagonals(d.data)) : fail(400, "That can't be set.", "bad-request");
  }
  /** A document's JSON, unless it's far too long. */
  const long = async () => {
    const sent = await bytes(DOC_LENGTH * 4 + 2000);
    try {
      return sent && (JSON.parse(new TextDecoder().decode(sent)) as unknown);
    } catch {
      return undefined;
    }
  };
  const TOO_LONG = () => fail(400, "Those words can't be kept: they're too long, or something in them isn't allowed.", "bad-request");
  if (what === "notes") {
    const [, one, page] = /^\/([0-9a-f-]{36})(\/page)?$/.exec(rest) ?? [];
    // The DM reads them; only to bring back a lost one from a backup does the DM write any.
    if (dm) {
      if (one && page && req.method === "GET") return answer(await room.note(one, null));
      if (at === "GET /all") return json(await room.notesFrom(Math.max(0, Number(new URL(req.url).searchParams.get("from")) || 0)));
      if (at !== "PUT /back") return fail(405, "Not allowed.", "bad-request");
      const n = NoteKept.safeParse(await long());
      return n.success ? answer(await room.noteBack(n.data)) : TOO_LONG();
    }
    if (one && page && req.method === "GET") return answer(await room.note(one, email));
    const r = await env.COMPANION.characters(email, campaign);
    if (!r.ok) return fail(404, "That campaign isn't one of yours.", "not-found");
    const names = r.value.characters.filter((c) => c.mine).map((c) => c.name).join(", ");
    if (at === "POST ") {
      const n = NewNote.safeParse(await body());
      return n.success ? answer(await room.addNote(email, names, n.data.name), 201) : fail(400, "That name can't be kept.", "bad-request");
    }
    if (one && page && req.method === "PUT") {
      const n = NoteSave.safeParse(await long());
      return n.success ? answer(await room.saveNote(one, email, names, n.data)) : TOO_LONG();
    }
    if (one && !page && req.method === "PATCH") {
      const c = NoteChange.safeParse(await body());
      return c.success ? answer(await room.changeNote(one, email, c.data)) : fail(400, "That name can't be kept.", "bad-request");
    }
    if (one && !page && req.method === "DELETE") return answer(await room.deleteNote(one, email));
    return fail(405, "Not allowed.", "bad-request");
  }
  if (what === "handouts") {
    const paper = /^\/([0-9a-f-]{36})\/page$/.exec(rest)?.[1];
    if (req.method === "GET" && (paper || rest === "/search")) {
      // A player's, or the shared screen's: their own copies, and nothing of what's kept from them.
      const whose = dm ? null : await theirEyes();
      if (whose === undefined) return fail(404, "That campaign isn't one of yours.", "not-found");
      if (paper) return dm ? answer(await room.page(paper)) : answer(await room.words(paper, whose));
      const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, SEARCH_LENGTH);
      return json({ hits: q.trim() ? await room.search(q, whose, screen ? undefined : dm ? null : email) : [] });
    }
    if (at === "GET /pages") return json(await room.pagesFrom(Math.max(0, Number(new URL(req.url).searchParams.get("from")) || 0)));
    if (paper && req.method === "PUT") {
      const p = PageSave.safeParse(await long());
      return p.success ? answer(await room.savePage(paper, p.data)) : TOO_LONG();
    }
    const folder = /^\/folders(?:\/([0-9a-f-]{36}))?$/.exec(rest);
    if (folder) {
      const sent = req.method === "DELETE" ? undefined : await body();
      const made = req.method === "POST" && !folder[1] ? NewFolder.safeParse(sent) : undefined;
      if (made?.success) return answer(await room.addFolder(made.data), 201);
      const changed = req.method === "PATCH" && folder[1] ? FolderChange.safeParse(sent) : undefined;
      if (changed?.success) return answer(await room.changeFolder(folder[1]!, changed.data));
      const contents = req.method === "DELETE" && folder[1] ? Contents.safeParse(new URL(req.url).searchParams.get("contents")) : undefined;
      return contents?.success ? answer(await room.deleteFolder(folder[1]!, contents.data)) : fail(400, "That folder can't be kept.", "bad-request");
    }
    if (at === "GET ") return json({ handouts: await room.handouts(), folders: await room.folders() });
    if (at === "POST /pictures") {
      const picture = await bytes(PICTURE_BYTES);
      return picture ? answer(await room.addPicture(picture), 201) : fail(413, "That picture is too big.", "bad-request");
    }
    if (at === "PUT /before") {
      const { handout } = ((await body()) ?? {}) as { handout?: unknown };
      return handout === null || (typeof handout === "string" && handout.length < 100) ? answer(await room.putBefore(handout)) : fail(400, "Which handout?", "bad-request");
    }
    const theirs = async (to: For | undefined) => {
      if (!Array.isArray(to)) return true;
      const r = await env.COMPANION.characters(email, campaign);
      return r.ok && to.every((id) => r.value.characters.some((c) => c.id === id));
    };
    const one = /^\/([0-9a-f-]{36})$/.exec(rest)?.[1];
    if (at === "POST ") {
      const h = NewHandout.safeParse(await body());
      return h.success && (await theirs(h.data.to)) ? answer(await room.addHandout(h.data), 201) : fail(400, "That handout can't be kept.", "bad-request");
    }
    if (one && req.method === "PATCH") {
      const c = HandoutChange.safeParse(await body());
      return c.success && (await theirs(c.data.to)) ? answer(await room.changeHandout(one, c.data)) : fail(400, "That handout can't be kept.", "bad-request");
    }
    if (one && req.method === "DELETE") return answer(await room.deleteHandout(one));
    return fail(405, "Not allowed.", "bad-request");
  }
  if (what === "scenes") {
    if (at === "GET ") return json(await room.scenes());
    const one = /^\/([0-9a-f-]{36})$/.exec(rest)?.[1];
    if (one && req.method === "PATCH") {
      const change = SceneChange.safeParse(await body());
      return change.success ? answer(await room.changeScene(one, change.data)) : fail(400, "That name or grid can't be kept.", "bad-request");
    }
    if (one && req.method === "DELETE") return answer(await room.deleteScene(one));
    const sight = /^\/([0-9a-f-]{36})\/(sight|seen)$/.exec(rest);
    if (sight?.[2] === "sight" && req.method === "GET") return answer(await room.sightOf(sight[1]!));
    if (sight?.[2] === "sight" && req.method === "PUT") {
      const s = Sight.safeParse(await body());
      return s.success ? answer(await room.setSight(sight[1]!, s.data)) : fail(400, "That can't be set.", "bad-request");
    }
    if (sight?.[2] === "seen" && req.method === "DELETE") return answer(await room.forget(sight[1]!));
    const areas = /^\/([0-9a-f-]{36})\/areas$/.exec(rest)?.[1];
    if (areas && req.method === "GET") return answer(await room.areas(areas));
    if (areas && req.method === "PATCH") {
      const change = AreasChange.safeParse(await body());
      return change.success ? answer(await room.changeAreas(areas, change.data)) : fail(400, "Those areas can't be kept.", "bad-request");
    }
    const ground = /^\/([0-9a-f-]{36})\/ground$/.exec(rest)?.[1];
    if (ground && req.method === "GET") return answer(await room.ground(ground));
    if (ground && req.method === "PATCH") {
      const change = GroundChange.safeParse(await body());
      return change.success ? answer(await room.changeGround(ground, change.data)) : fail(400, "Those heights can't be kept.", "bad-request");
    }
    const lights = /^\/([0-9a-f-]{36})\/lights$/.exec(rest)?.[1];
    if (lights && req.method === "GET") return answer(await room.lights(lights));
    if (lights && req.method === "PATCH") {
      const change = LightsChange.safeParse(await body());
      return change.success ? answer(await room.changeLights(lights, change.data)) : fail(400, "Those lights can't be kept.", "bad-request");
    }
    const walls = /^\/([0-9a-f-]{36})\/walls$/.exec(rest)?.[1];
    if (walls && req.method === "GET") return answer(await room.walls(walls));
    if (walls && req.method === "PATCH") {
      const change = WallsChange.safeParse(await body());
      return change.success ? answer(await room.changeWalls(walls, change.data)) : fail(400, "Those walls can't be kept.", "bad-request");
    }
    const cover = /^\/([0-9a-f-]{36})\/cover(\/tiles)?$/.exec(rest);
    if (cover && !cover[2] && req.method === "GET") return answer(await room.cover(cover[1]!));
    if (cover && !cover[2] && req.method === "PUT") {
      const change = FogChange.safeParse(await body());
      return change.success ? answer(await room.changeCover(cover[1]!, change.data)) : fail(400, "That can't be covered.", "bad-request");
    }
    if (cover?.[2] && req.method === "POST") {
      const q = new URL(req.url).searchParams;
      const batch = await bytes(BATCH_BYTES + 100_000);
      return batch ? answer(await room.coverTiles(cover[1]!, Number(q.get("edition")), q.has("first"), batch)) : fail(413, "Too much at once.", "bad-request");
    }
    const inScene = /^\/([0-9a-f-]{36})\/tokens$/.exec(rest)?.[1];
    if (inScene && req.method === "GET") return answer(await room.tokens(inScene));
    if (inScene && req.method === "POST") {
      const token = NewToken.safeParse(await body());
      if (!token.success || !(await ours(token.data.character))) return fail(400, "That token can't be added.", "bad-request");
      return answer(await room.addToken(inScene, token.data), 201);
    }
  } else if (what === "tokens") {
    const one = /^\/([0-9a-f-]{36})$/.exec(rest)?.[1];
    if (one && req.method === "PATCH") {
      const change = TokenChange.safeParse(await body());
      if (!change.success || !(await ours(change.data.character))) return fail(400, "That change can't be made.", "bad-request");
      return answer(await room.changeToken(one, change.data));
    }
    if (one && req.method === "DELETE") return answer(await room.deleteToken(one));
  } else if (what === "links") {
    if (at === "GET ") return json(await room.links());
    // What the DM's browser may not read itself is asked from here: a picture's own link or a pin's, and nothing of ours goes along.
    if (at === "POST /file") {
      const text = ((await body()) as { link?: unknown } | undefined)?.link;
      const link = typeof text !== "string" ? undefined : pinLink(text) ? await pinPicture(text) : pictureLink(text);
      if (!link) return fail(400, "That isn't a picture's link.", "bad-request");
      const file = await fetchPublic(link, "image/*", WEB_BYTES);
      const type = file && webType(file);
      return type ? new Response(file, { headers: { ...GUARD, "content-type": type, "cache-control": "no-store" } }) : fail(502, "That picture didn't come.", "bad-file");
    }
    if (at === "POST ") {
      const l = NewLink.safeParse(await body());
      return l.success ? answer(await room.keepLink(l.data), 201) : fail(400, "That isn't a picture's link.", "bad-request");
    }
  } else if (what === "images") {
    if (at === "POST ") {
      const picture = await bytes(IMAGE_BYTES);
      return picture ? answer(await room.addImage(picture), 201) : fail(413, "That picture is too big.", "bad-request");
    }
    const one = /^\/([0-9a-f-]{36})$/.exec(rest)?.[1];
    if (one && req.method === "GET") {
      // A player's own token shows under the cover too, so whose characters they are counts.
      return file(await room.image(one, dm, dm ? [] : ((await theirEyes()) ?? [])));
    }
  } else {
    if (at === "POST ") {
      const map = NewMap.safeParse(await body());
      return map.success ? json(await room.startMap(map.data), 201) : fail(400, "That map is too big, or has no name.", "bad-request");
    }
    const one = /^\/([0-9a-f-]{36})\/(tiles|done)$/.exec(rest);
    if (one && req.method === "POST" && one[2] === "done") return answer(await room.finishMap(one[1]!), 201);
    if (one && req.method === "POST") {
      const batch = await bytes(BATCH_BYTES + 400_000);
      return batch ? answer(await room.addTiles(one[1]!, batch)) : fail(413, "Too much at once.", "bad-request");
    }
    const t = /^\/([0-9a-f-]{36})\/(\d{1,2})\/(\d{1,3})\/(\d{1,3})$/.exec(rest);
    const b = /^\/([0-9a-f-]{36})\/(blocks|minis)$/.exec(rest);
    if (b?.[2] === "minis" && req.method === "POST") {
      const batch = await bytes(BATCH_BYTES + 100_000);
      return batch ? answer(await room.addMinis(b[1]!, batch)) : fail(413, "Too much at once.", "bad-request");
    }
    if (b?.[2] === "blocks" && req.method === "GET") {
      const q = new URL(req.url).searchParams;
      const at = (q.get("at") ?? "").split("_").flatMap((x) => { const m = /^(\d{1,3})\.(\d{1,3})$/.exec(x); return m ? [{ x: Number(m[1]), y: Number(m[2]) }] : []; });
      const got = await room.blocks(b[1]!, q.has("small"), at, screen ? "the screen" : email);
      return file(got && { type: "application/octet-stream", body: got, cut: true });
    }
    const p = /^\/([0-9a-f-]{36})\/pack\/(\d{1,2})\/(\d{1,3})\/(\d{1,3})$/.exec(rest);
    if (p && req.method === "GET") {
      const pack = await room.pack(p[1]!, Number(p[2]), Number(p[3]), Number(p[4]), dm);
      return file(pack && { type: "application/octet-stream", body: pack.body, cut: !pack.keep });
    }
    if (t && req.method === "GET") return file(await room.tile(t[1]!, Number(t[2]), Number(t[3]), Number(t[4]), dm));
  }
  return fail(405, "Not allowed.", "bad-request");
}

export async function handle(req: Request, env: Env, ctx?: AccessContext, fetcher?: (u: string) => Promise<Response>): Promise<Response> {
  let path = new URL(req.url).pathname.replace(/\/+$/, "") || "/";
  const api = path.startsWith("/api/");
  const email = await signedIn(req, env, ctx, fetcher);
  if (!email) return api ? fail(401, "Not signed in.", "signed-out") : page(401, "Not signed in", "Reload this page to sign in.");
  try {
    const me = await env.COMPANION.me(email);
    if (!me.allowed) return api ? fail(403, "This account isn't on the list.", "no-access") : page(403, "No access yet", "You're signed in, but this account isn't on the list. Ask your DM to add it, then reload this page.");
    if (!api) {
      if (!env.ASSETS) return new Response("Not found", { status: 404 });
      const res = await env.ASSETS.fetch(req);
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(GUARD)) out.headers.set(k, v);
      // A thread apart from the companion's in its windows (which says the same of itself).
      out.headers.set("origin-agent-cluster", "?1");
      return out;
    }
    // A change comes from this page only: another site's can't use someone's sign-in to make one.
    if (req.method !== "GET" && req.headers.get("origin") !== new URL(req.url).origin) return fail(403, "Not from this page.", "bad-request");
    // An older companion than this tabletop needs: said, never guessed around.
    if ((await env.COMPANION.contract()) < CONTRACT_VERSION) return fail(503, "The companion is being updated. Try again in a few minutes.", "version-mismatch");
    // The screen the players share round a table: the DM's to open, and it gets no more than a player would.
    const shared = /^(\/api\/campaigns\/[0-9a-f-]{36})\/screen(\/(?:live|maps|images|handouts)(?:\/.*)?)$/.exec(path);
    if (shared) {
      if (!me.admin || req.method !== "GET") return fail(404, "That campaign isn't one of yours.", "not-found");
      path = shared[1]! + shared[2]!;
    }
    const screen = !!shared;
    const room = /^\/api\/campaigns\/([0-9a-f-]{36})\/(scenes|maps|tokens|images|links|shown|screen|handouts|notes|measure)(\/.*)?$/.exec(path);
    const live = /^\/api\/campaigns\/([0-9a-f-]{36})\/live$/.exec(path);
    if (live) {
      // The page asks here the ordinary way too, to learn why a socket was refused: the reasons come first.
      if (new URL(req.url).searchParams.get("v") !== String(LIVE_VERSION)) return fail(409, "Reload this page for the latest version.", "reload");
      const r = await env.COMPANION.characters(email, live[1]!);
      if (!r.ok) return fail(404, "That campaign isn't one of yours.", "not-found");
      if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return json({ ok: true });
      // A browser lets any page open a socket here with this person's sign-in: only our own may.
      if (req.headers.get("origin") !== new URL(req.url).origin) return fail(403, "Not from this page.", "bad-request");
      const viewer: Viewer = { email, campaign: live[1]!, dm: me.admin && !screen, characters: screen ? [] : r.value.characters.filter((c) => c.mine).map((c) => c.id), checked: Date.now(), look: null, ...(screen ? { screen: true as const } : {}) };
      const names = Object.fromEntries(r.value.characters.map((c) => [c.id, c.name]));
      // A request of our own: nothing the browser sent goes to the room as our word.
      return await env.ROOMS.get(env.ROOMS.idFromName(live[1]!) as never).fetch(new Request("https://room/live", { headers: { upgrade: "websocket", "x-viewer": encodeURIComponent(JSON.stringify({ viewer, names })) } }));
    }
    const looks = /^\/api\/campaigns\/([0-9a-f-]{36})\/looks$/.exec(path);
    if (looks && req.method === "GET") {
      const r = me.admin ? await env.COMPANION.looks(email) : undefined;
      return r?.ok ? json({ looks: r.value }) : fail(404, "That campaign isn't one of yours.", "not-found");
    }
    const saved = /^\/api\/campaigns\/([0-9a-f-]{36})\/saved$/.exec(path);
    if (saved && req.method === "GET") {
      const known = Object.fromEntries((new URL(req.url).searchParams.get("known") ?? "").split(",").flatMap((x) => { const m = /^([A-Za-z0-9_-]{1,100}):(\d{1,12})$/.exec(x); return m ? [[m[1]!, Number(m[2])]] : []; }));
      const r = me.admin ? await env.COMPANION.saved(email, saved[1]!, known) : undefined;
      if (!r?.ok) return fail(404, "That campaign isn't one of yours.", "not-found");
      // Each character is JSON already: put in as it is, not read and written again.
      const { changed, ...rest } = r.value;
      const list = changed.map((c) => `${JSON.stringify({ id: c.id, name: c.name, version: c.version }).slice(0, -1)},"data":${c.data}}`);
      return new Response(`${JSON.stringify(rest).slice(0, -1)},"changed":[${list.join(",")}]}`, { headers: { ...GUARD, "content-type": "application/json", "cache-control": "no-store" } });
    }
    const fight = /^\/api\/campaigns\/([0-9a-f-]{36})\/fight\/([A-Za-z0-9_-]{1,100})$/.exec(path);
    if (fight && req.method === "POST") {
      if (!me.admin) return fail(404, "That campaign isn't one of yours.", "not-found");
      const what = FightDo.safeParse(await req.json().catch(() => undefined));
      if (!what.success) return fail(400, "Not something a combat does.", "bad-request");
      const r = await env.COMPANION.fightDo(email, fight[1]!, fight[2]!, what.data);
      if (!r.ok) return fail(409, "The Companion didn't do it: that combat is over, or has changed. Try again.", "refused");
      await env.ROOMS.get(env.ROOMS.idFromName(fight[1]!) as never).fought(fight[1]!);
      return json(r.value);
    }
    const hazard = /^\/api\/campaigns\/([0-9a-f-]{36})\/hazard$/.exec(path);
    if (hazard && req.method === "POST") {
      if (!me.admin) return fail(404, "That campaign isn't one of yours.", "not-found");
      const what = HazardAsk.safeParse(await req.json().catch(() => undefined));
      if (!what.success) return fail(400, "That can't be asked of a player.", "bad-request");
      const r = await env.COMPANION.hazard?.(email, hazard[1]!, what.data);
      return r?.ok ? json(r.value) : fail(409, "The Companion can't ask for it now.", "refused");
    }
    const change = /^\/api\/campaigns\/([0-9a-f-]{36})\/characters\/([A-Za-z0-9_-]{1,100})\/changes$/.exec(path);
    if (change && (req.method === "POST" || req.method === "DELETE")) {
      if (!me.admin) return fail(404, "That campaign isn't one of yours.", "not-found");
      const sent: unknown = await req.json().catch(() => undefined);
      const ops = req.method === "POST" ? CharacterOps.safeParse(sent) : undefined;
      const ids = req.method === "DELETE" ? z.array(z.string().max(100)).min(1).max(10).safeParse(sent) : undefined;
      if (!(ops?.success || ids?.success)) return fail(400, "That change can't be sent to a character.", "bad-request");
      const r = ops?.success ? await env.COMPANION.append(email, change[1]!, change[2]!, ops.data.ops) : await env.COMPANION.takeBack(email, change[1]!, change[2]!, ids!.data!);
      if (!r.ok) return r.error === "refused" ? fail(409, "The character kept changing. Nothing was sent; try again.", "refused") : fail(404, "That character isn't in this campaign.", "not-found");
      // The other windows of the DM's: the companion rings only for its own saves.
      await env.ROOMS.get(env.ROOMS.idFromName(change[1]!) as never).saved();
      return json(r.value);
    }
    if (room) return await inRoom(req, env, email, me.admin && !screen, room[1]!, room[2]!, room[3] ?? "", screen);
    if (req.method !== "GET") return fail(405, "Not allowed.", "bad-request");
    if (path === "/api/me") return json({ email, dm: me.admin, companion: env.COMPANION_URL });
    if (path === "/api/campaigns") {
      const r = await env.COMPANION.campaigns(email);
      return r.ok ? json({ campaigns: r.value }) : fail(403, "This account isn't on the list.", "no-access");
    }
    const one = /^\/api\/campaigns\/([0-9a-f-]{36})$/.exec(path);
    if (one) {
      const r = await env.COMPANION.characters(email, one[1]!);
      return r.ok ? json(r.value) : r.error === "denied" ? fail(403, "This account isn't on the list.", "no-access") : fail(404, "That campaign isn't one of yours.", "not-found");
    }
    return fail(404, "Unknown address.", "not-found");
  } catch (e) {
    console.error("companion", e);
    return api ? fail(503, "The companion can't be reached right now.", "companion-down") : page(503, "One moment", "The companion can't be reached right now. Reload this page in a minute.");
  }
}

export default {
  fetch: (req: Request, env: Env, ctx: ExecutionContext) => handle(req, env, ctx as unknown as AccessContext),
} satisfies ExportedHandler<Env>;

import { EMPTY, relinked, type Doc } from "./shared/doc";
import { besideRef, type BridgeCharacter } from "@dnd/vtt-contract";
import { api, ApiError, imageUrl } from "./api";
import { makeMinis } from "./minis";
import { saveCover } from "./saveCover";
import { Backup, FORMAT, allTiles, imageName, safeName, scenesIn, tileName } from "./shared/backup";
import { BATCH_BYTES, BATCH_TILES, packTiles, tileCount, type Scene, type TileOf } from "./shared/table";
import { HANDOUTS_FILE, HandoutsBackup, NOTES_FILE, NotesBackup, type NoteKept, pathOf, pictureName, type Filed, type HandoutsKept, type Page } from "./shared/handouts";
import type { z } from "zod";
import { unzip, zip, type Entry } from "./shared/zip";
import { tileBytes } from "./tiles";

type Progress = (done: number) => void;
const refuse = (text: string) => new ApiError(text, "bad-file");

/** One scene, whole: its map as it's kept, and all that stands on it. Read only. */
async function gather(campaign: string, scene: Scene, characters: BridgeCharacter[], folder: string, progress: Progress, signal: AbortSignal): Promise<Entry[]> {
  const [{ tokens }, { walls }, { lights }, { zones: ground }, { areas }, cover, sight] = await Promise.all([api.tokens(campaign, scene.id, signal), api.walls(campaign, scene.id), api.lights(campaign, scene.id), api.ground(campaign, scene.id), api.areas(campaign, scene.id), api.fog(campaign, scene.id), api.sight(campaign, scene.id)]);
  const about: Backup = {
    format: FORMAT,
    version: 1,
    name: scene.name,
    map: { width: scene.map.width, height: scene.map.height },
    grid: scene.grid,
    sight,
    tokens: tokens.map(({ id: _, monster: _monster, face: _face, ...t }) => ({ ...t, who: t.label || characters.find((c) => c.id === t.character)?.name || "" })),
    walls,
    lights,
    ground,
    // A spell someone keeps up isn't part of the place.
    areas: areas.filter((a) => !a.on && !a.by).map((a) => ({ ...a, ...(a.rule?.trap ? { shown: false, rule: { ...a.rule, trap: { ...a.rule.trap, found: undefined, sprung: undefined } } } : {}) })),
    cover: { on: cover.on, shapes: cover.shapes },
  };
  const out: Entry[] = [{ name: `${folder}scene.json`, body: new TextEncoder().encode(JSON.stringify(about, null, 1)) }];
  for (const id of new Set(tokens.flatMap((t) => [t.image, t.truly?.image]).filter((x): x is string => !!x))) {
    const res = await fetch(imageUrl(campaign, id), { credentials: "same-origin", redirect: "manual", signal });
    if (!res.ok) throw new ApiError("A token's picture didn't load. Try again.", "error");
    out.push({ name: folder + imageName(id), body: new Uint8Array(await res.arrayBuffer()) });
  }
  // In the order they're asked for sixteen at a time: neighbours together.
  const tiles = allTiles(scene.map).sort((a, b) => a.z - b.z || (a.y >> 2) - (b.y >> 2) || (a.x >> 2) - (b.x >> 2) || a.y - b.y || a.x - b.x);
  for (let i = 0; i < tiles.length; i += 64) {
    out.push(...(await Promise.all(tiles.slice(i, i + 64).map(async (t) => ({ name: folder + tileName(t), body: await tileBytes(campaign, scene.map.id, t) })))));
    signal.throwIfAborted();
    progress(Math.min(1, (i + 64) / tiles.length));
  }
  return out;
}
/** A file with these scenes, a folder for each. */
export async function backUp(campaign: string, scenes: Scene[], progress: Progress, signal: AbortSignal, handouts = false): Promise<Blob> {
  const { characters } = await api.campaign(campaign, signal);
  const all = scenes.reduce((n, s) => n + tileCount(s.map.width, s.map.height), 0);
  const entries: Entry[] = [];
  const folders = new Set<string>();
  let before = 0;
  for (const s of scenes) {
    let folder = safeName(s.name);
    for (let n = 2; folders.has(folder.toLowerCase()); n++) folder = `${safeName(s.name)} ${n}`;
    folders.add(folder.toLowerCase());
    const mine = tileCount(s.map.width, s.map.height);
    entries.push(...(await gather(campaign, s, characters, `${folder}/`, (d) => progress((before + d * mine) / all), signal)));
    before += mine;
  }
  if (handouts) {
    const { handouts: every, folders } = await api.handouts(campaign, signal);
    const all = every.filter((h) => h.trashed === null);
    const pages = new Map<string, Page>();
    for (let from: number | null = 0; from !== null; ) {
      const r: Awaited<ReturnType<typeof api.pagesFrom>> = await api.pagesFrom(campaign, from, signal);
      for (const p of r.pages) pages.set(p.id, p.page);
      from = r.next;
    }
    if (all.some((h) => !pages.has(h.id))) throw new ApiError("The journal changed meanwhile. Try again.", "error");
    const kept = all.map((h): Filed => ({ id: h.id, name: h.name, picture: h.picture, tags: h.tags, starred: h.starred, template: h.template, folder: pathOf(h.folder, folders), doc: pages.get(h.id)!.doc, ...(h.secret ? { secret: pages.get(h.id)!.secret } : {}) }));
    if (all.length) entries.push({ name: HANDOUTS_FILE, body: new TextEncoder().encode(JSON.stringify({ format: "tabletop-handouts", version: 2, handouts: kept } satisfies HandoutsKept, null, 1)) });
    for (const id of new Set(all.flatMap((h) => h.picture?.id ?? []))) {
      const res = await fetch(imageUrl(campaign, id), { credentials: "same-origin", redirect: "manual", signal });
      if (!res.ok) throw new ApiError("A handout's picture didn't load. Try again.", "error");
      entries.push({ name: pictureName(id), body: new Uint8Array(await res.arrayBuffer()) });
    }
  }
  if (handouts) {
    const notes: NoteKept[] = [];
    for (let from: number | null = 0; from !== null; ) {
      const r: Awaited<ReturnType<typeof api.notesFrom>> = await api.notesFrom(campaign, from, signal);
      notes.push(...r.notes);
      from = r.next;
    }
    if (notes.length) entries.push({ name: NOTES_FILE, body: new TextEncoder().encode(JSON.stringify({ format: "tabletop-notes", version: 1, notes }, null, 1)) });
  }
  return new Blob(zip(entries) as Uint8Array<ArrayBuffer>[], { type: "application/zip" });
}

/** A moment's lost connection doesn't lose it all. */
async function firmly<T>(signal: AbortSignal, go: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await go();
    } catch (e) {
      if (signal.aborted || tries === 4 || !(e instanceof ApiError) || !["offline", "companion-down", "error"].includes(e.code)) throw e;
      await new Promise((r) => setTimeout(r, 1000 * tries));
    }
  }
}
export interface Restored {
  scenes: string[];
  handouts: number;
  /** Players' own pages that were gone, and are theirs again. */
  notes: number;
  /** Tokens whose character isn't in this campaign: kept, by name only. */
  strangers: number;
}
/** The scenes of a file, made again beside those there are: nothing that's here is changed. One that doesn't come whole isn't left behind. */
export async function restore(campaign: string, file: File, progress: Progress, signal: AbortSignal): Promise<Restored> {
  const inside = unzip(new Uint8Array(await file.arrayBuffer()));
  const folders = inside && scenesIn(inside.keys());
  if (!inside || !folders?.length) throw refuse("That isn't a backup from here. Pick a .zip file you downloaded with Back up.");
  const get = async (name: string) => {
    const read = inside.get(name);
    if (!read) throw refuse(`The backup isn't whole: ${name} is missing.`);
    return read().catch((e: Error) => {
      throw refuse(e.message);
    });
  };
  // All of them are looked over before anything is made.
  const plans: { folder: string; about: Backup }[] = [];
  for (const folder of folders) {
    let json: unknown;
    try {
      json = JSON.parse(new TextDecoder().decode(await get(`${folder}scene.json`)));
    } catch (e) {
      throw e instanceof ApiError ? e : refuse("The backup can't be read.");
    }
    const about = Backup.safeParse(json);
    if (!about.success) throw refuse("This backup was made by another version of the tabletop, or has been changed. Reload the page and try again.");
    if (allTiles(about.data.map).some((t) => !inside.has(folder + tileName(t)))) throw refuse(`The backup isn't whole: some of ${about.data.name}'s map is missing.`);
    plans.push({ folder, about: about.data });
  }
  let papers: Filed[] = [];
  if (inside.has(HANDOUTS_FILE)) {
    const read = HandoutsBackup.safeParse(await get(HANDOUTS_FILE).then((b) => JSON.parse(new TextDecoder().decode(b)) as unknown).catch(() => undefined));
    if (!read.success || read.data.handouts.some((h) => h.picture && !inside.has(pictureName(h.picture.id)))) throw refuse("The backup isn't whole: its handouts can't be read.");
    papers = read.data.handouts as Filed[];
  }
  let notes: NoteKept[] = [];
  if (inside.has(NOTES_FILE)) {
    const read = NotesBackup.safeParse(await get(NOTES_FILE).then((b) => JSON.parse(new TextDecoder().decode(b)) as unknown).catch(() => undefined));
    if (!read.success) throw refuse("The backup isn't whole: the players' notes can't be read.");
    notes = read.data.notes as NoteKept[];
  }
  const { characters } = await api.campaign(campaign, signal);
  const all = plans.reduce((n, p) => n + tileCount(p.about.map.width, p.about.map.height), 0);
  const out: Restored = { scenes: [], strangers: 0, handouts: 0, notes: 0 };
  let sent = 0;
  for (const { folder, about } of plans) {
    const { map } = await api.startMap(campaign, { name: about.name, ...about.map }, signal);
    let made: Scene | undefined;
    try {
      let batch: (TileOf & { body: Uint8Array })[] = [];
      let bytes = 0;
      const send = async () => {
        if (!batch.length) return;
        const [packed, n] = [packTiles(batch), batch.length];
        [batch, bytes] = [[], 0];
        await firmly(signal, () => api.sendTiles(campaign, map, packed, signal));
        progress(((sent += n) / all) * 0.95);
      };
      for (const t of allTiles(about.map)) {
        const body = await get(folder + tileName(t));
        if (batch.length === BATCH_TILES || bytes + body.length > BATCH_BYTES) await send();
        batch.push({ ...t, body });
        bytes += body.length;
      }
      await send();
      made = await firmly(signal, () => api.finishMap(campaign, map, signal));
      const id = made.id;
      await api.changeScene(campaign, id, { grid: about.grid });
      if (about.walls.length) await api.changeWalls(campaign, id, { remove: [], put: about.walls });
      if (about.lights.length) await api.changeLights(campaign, id, { remove: [], put: about.lights });
      if (about.ground.length) await api.changeGround(campaign, id, { remove: [], put: about.ground });
      if (about.areas.length) await api.changeAreas(campaign, id, { remove: [], put: about.areas });
      const images = new Map<string, string>();
      for (const old of new Set(about.tokens.flatMap((t) => [t.image, t.truly?.image]).filter((x): x is string => !!x))) images.set(old, (await api.addImage(campaign, await get(folder + imageName(old)))).image);
      for (const { who, ...t } of about.tokens) {
        const ours = !t.character || characters.some((c) => c.id === t.character);
        if (!ours && !besideRef(t.character!)) out.strangers++;
        signal.throwIfAborted();
        await firmly(signal, () => api.addToken(campaign, id, { ...t, image: t.image && images.get(t.image)!, ...(t.truly ? { truly: { ...t.truly, image: t.truly.image && images.get(t.truly.image)! } } : {}), ...(ours ? {} : { character: null, label: (t.label || who || "Creature").slice(0, 40) }) }));
      }
      if (about.cover.on || about.cover.shapes.length) {
        const { width: w, height: h } = about.map;
        const nothing = { edition: 0, states: new Uint8Array(tileCount(w, h)) };
        await saveCover(campaign, id, made.map, nothing, about.cover.on, about.cover.shapes, { open: true, points: [[-9, -9], [w + 9, -9], [w + 9, h + 9], [-9, h + 9]] });
      }
      if (about.sight.on) await makeMinis(campaign, made.map, () => undefined, signal);
      await api.setSight(campaign, id, about.sight);
      out.scenes.push(about.name);
    } catch (e) {
      if (made) await api.deleteScene(campaign, made.id).catch(() => undefined);
      throw e;
    }
  }
  // Into the folders of those names, made where there aren't any. The oldest first, as they were made. Nobody has them
  // till they're shown again.
  const there = papers.length ? (await api.handouts(campaign, signal)).folders : [];
  const into = async (path: string[]) => {
    let at: string | null = null;
    for (const name of path) {
      let f = there.find((x) => x.parent === at && x.name === name);
      if (!f) there.push((f = await firmly(signal, () => api.addFolder(campaign, { name, parent: at }))));
      at = f.id;
    }
    return at;
  };
  const now = new Map<string, string>();
  const linking: { id: string; doc: Doc; secret?: Doc }[] = [];
  for (const { folder, id, ...h } of papers.reverse()) {
    signal.throwIfAborted();
    const body = h.picture && (await get(pictureName(h.picture.id)));
    const at = await into(folder);
    const picture = h.picture && { ...h.picture, id: (await firmly(signal, () => api.addPicture(campaign, body!))).picture };
    const made = await firmly(signal, () => api.addHandout(campaign, { ...h, picture, to: null, folder: at }));
    if (id) now.set(id, made.id);
    if (made.links.length) linking.push({ id: made.id, doc: h.doc ?? EMPTY, ...(h.secret ? { secret: h.secret } : {}) });
    out.handouts++;
  }
  // Their links lead to one another, not to those they were kept from.
  for (const { id, doc, secret } of linking) {
    signal.throwIfAborted();
    const anew = (d: Doc) => relinked(d, (l) => ({ ...l, id: now.get(l.id) ?? l.id }));
    await firmly(signal, () => api.savePage(campaign, id, { edition: 1, doc: anew(doc), ...(secret ? { secret: anew(secret) } : {}) })).catch((e: unknown) => {
      // Saved, though the answer was lost.
      if (!(e instanceof ApiError) || e.code !== "changed") throw e;
    });
  }
  // Each to whoever wrote it, unless they still have it. Links to pages that are gone go to those just made.
  const still = new Set(notes.length ? (await api.handouts(campaign, signal)).handouts.map((h) => h.id) : []);
  for (const n of notes) {
    signal.throwIfAborted();
    const doc = relinked(n.doc, (l) => ({ ...l, id: still.has(l.id) ? l.id : (now.get(l.id) ?? l.id) }));
    if ((await firmly(signal, () => api.noteBack(campaign, { ...n, doc }))).made) out.notes++;
  }
  progress(1);
  return out;
}
/** Hands a file to the browser to keep. */
export function hand(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

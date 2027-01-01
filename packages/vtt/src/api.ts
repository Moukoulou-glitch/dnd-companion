import { FightDone, Looks, VttCampaign, VttCampaigns, VttMe, type CharacterOp, type FightDo, HazardAnswers, type HazardAsk } from "@dnd/vtt-contract";
import { ImageKept, Links, MapStarted, Ok, Scene, Scenes, Token, Tokens, type NewLink, type NewMap, type NewToken, type SceneChange, type TokenChange } from "./shared/table";
import { Fog, type FogChange } from "./shared/fog";
import { Areas, type AreasChange } from "./shared/areas";
import { Ground, type GroundChange } from "./shared/ground";
import { Lights, type LightsChange } from "./shared/lights";
import { Walls, WallsKept, type WallsChange } from "./shared/walls";
import { LIVE_VERSION, Sight, type Screen } from "./shared/live";
import { Folder, Handout, Hits, Note, NoteKept, type NoteChange, type NoteSave, Page, PictureKept, SeenPage, type Contents, type FolderChange, type HandoutChange, type NewFolder, type NewHandout, type PageSave } from "./shared/handouts";
import type { Diagonals } from "./shared/measure";
import { z } from "zod";

/** Characters as the companion keeps them; what's in them is read by its own rules (rules.worker.ts). */
const Saved = z.object({
  active: z.boolean(),
  versions: z.record(z.number()),
  more: z.boolean(),
  changed: z.array(z.object({ id: z.string(), name: z.string(), version: z.number(), data: z.object({ snapshot: z.unknown(), ops: z.array(z.unknown()), undone: z.unknown().optional() }) })),
});
const AllLooks = z.object({ looks: z.record(Looks) });
const Changed = z.object({ version: z.number() });
const Added = z.object({ added: z.number() });

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

async function call<S extends z.ZodTypeAny>(method: string, path: string, schema: S, signal?: AbortSignal, sent?: unknown): Promise<z.infer<S>> {
  const raw = sent instanceof Uint8Array;
  let res: Response;
  try {
    res = await fetch(path, { method, ...(sent === undefined ? {} : { body: raw ? (sent as Uint8Array<ArrayBuffer>) : JSON.stringify(sent), headers: { "content-type": raw ? "application/octet-stream" : "application/json" } }), credentials: "same-origin", redirect: "manual", cache: "no-store", ...(signal ? { signal } : {}) });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ApiError("No connection. Check your internet and try again.", "offline");
  }
  // A sign-in that ran out sends a redirect to the sign-in page: a reload follows it.
  if (res.type === "opaqueredirect" || res.status === 401) throw new ApiError("Your sign-in has run out.", "signed-out");
  const body: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const b = (body ?? {}) as { error?: string; code?: string };
    throw new ApiError(b.error ?? `Something went wrong (${res.status}).`, b.code ?? "error");
  }
  const read = schema.safeParse(body);
  if (!read.success) throw new ApiError("The answer didn't make sense here. Reload the page for the latest version.", "version-mismatch");
  return read.data as z.infer<S>;
}

const get = <S extends z.ZodTypeAny>(path: string, schema: S, signal?: AbortSignal) => call("GET", path, schema, signal);
/** A campaign as the players' shared screen has it: the DM's to open, and told no more than a player is. */
export const screenOf = (campaign: string) => `${campaign}/screen`;
const of = (campaign: string) => `/api/campaigns/${campaign.split("/").map(encodeURIComponent).join("/")}`;

export const api = {
  me: (s?: AbortSignal) => get("/api/me", VttMe, s),
  campaigns: (s?: AbortSignal) => get("/api/campaigns", VttCampaigns, s),
  campaign: (id: string, s?: AbortSignal) => get(of(id), VttCampaign, s),
  saved: (c: string, known: Map<string, number>, s?: AbortSignal) => get(`${of(c)}/saved?known=${[...known].map(([id, v]) => `${encodeURIComponent(id)}:${v}`).join(",")}`, Saved, s),
  scenes: (c: string, s?: AbortSignal) => get(`${of(c)}/scenes`, Scenes, s),
  changeScene: (c: string, id: string, change: SceneChange) => call("PATCH", `${of(c)}/scenes/${id}`, Scene, undefined, change),
  deleteScene: (c: string, id: string) => call("DELETE", `${of(c)}/scenes/${id}`, Ok),
  startMap: (c: string, map: NewMap, s?: AbortSignal) => call("POST", `${of(c)}/maps`, MapStarted, s, map),
  sendTiles: (c: string, map: string, batch: Uint8Array, s?: AbortSignal) => call("POST", `${of(c)}/maps/${map}/tiles`, Added, s, batch),
  finishMap: (c: string, map: string, s?: AbortSignal) => call("POST", `${of(c)}/maps/${map}/done`, Scene, s),
  tokens: (c: string, scene: string, s?: AbortSignal) => get(`${of(c)}/scenes/${scene}/tokens`, Tokens, s),
  addToken: (c: string, scene: string, token: NewToken) => call("POST", `${of(c)}/scenes/${scene}/tokens`, Token, undefined, token),
  changeToken: (c: string, id: string, change: TokenChange) => call("PATCH", `${of(c)}/tokens/${id}`, Token, undefined, change),
  deleteToken: (c: string, id: string) => call("DELETE", `${of(c)}/tokens/${id}`, Ok),
  addMinis: (c: string, map: string, batch: Uint8Array) => call("POST", `${of(c)}/maps/${map}/minis`, Added, undefined, batch),
  sight: (c: string, scene: string) => get(`${of(c)}/scenes/${scene}/sight`, Sight),
  setSight: (c: string, scene: string, s: Sight) => call("PUT", `${of(c)}/scenes/${scene}/sight`, Ok, undefined, s),
  forget: (c: string, scene: string) => call("DELETE", `${of(c)}/scenes/${scene}/seen`, Ok),
  areas: (c: string, scene: string) => get(`${of(c)}/scenes/${scene}/areas`, Areas),
  changeAreas: (c: string, scene: string, a: AreasChange) => call("PATCH", `${of(c)}/scenes/${scene}/areas`, WallsKept, undefined, a),
  ground: (c: string, scene: string) => get(`${of(c)}/scenes/${scene}/ground`, Ground),
  changeGround: (c: string, scene: string, g: GroundChange) => call("PATCH", `${of(c)}/scenes/${scene}/ground`, WallsKept, undefined, g),
  lights: (c: string, scene: string) => get(`${of(c)}/scenes/${scene}/lights`, Lights),
  changeLights: (c: string, scene: string, l: LightsChange) => call("PATCH", `${of(c)}/scenes/${scene}/lights`, WallsKept, undefined, l),
  walls: (c: string, scene: string) => get(`${of(c)}/scenes/${scene}/walls`, Walls),
  changeWalls: (c: string, scene: string, w: WallsChange) => call("PATCH", `${of(c)}/scenes/${scene}/walls`, WallsKept, undefined, w),
  fog: (c: string, scene: string) => get(`${of(c)}/scenes/${scene}/cover`, Fog),
  changeFog: (c: string, scene: string, f: FogChange) => call("PUT", `${of(c)}/scenes/${scene}/cover`, Ok, undefined, f),
  fogTiles: (c: string, scene: string, edition: number, first: boolean, batch: Uint8Array) => call("POST", `${of(c)}/scenes/${scene}/cover/tiles?edition=${edition}${first ? "&first" : ""}`, Added, undefined, batch),
  changeCharacter: (c: string, id: string, ops: CharacterOp[]) => call("POST", `${of(c)}/characters/${encodeURIComponent(id)}/changes`, Changed, undefined, { ops }),
  takeBack: (c: string, id: string, ops: string[]) => call("DELETE", `${of(c)}/characters/${encodeURIComponent(id)}/changes`, Changed, undefined, ops),
  hazard: (c: string, what: HazardAsk) => call("POST", `${of(c)}/hazard`, HazardAnswers, undefined, what),
  fight: (c: string, fight: string, what: FightDo) => call("POST", `${of(c)}/fight/${encodeURIComponent(fight)}`, FightDone, undefined, what),
  handouts: (c: string, s?: AbortSignal) => get(`${of(c)}/handouts`, z.object({ handouts: z.array(Handout), folders: z.array(Folder) }), s),
  /** Its words: for the DM, with the secret notes. */
  page: (c: string, id: string, s?: AbortSignal) => get(`${of(c)}/handouts/${id}/page`, Page, s),
  seenPage: (c: string, id: string, s?: AbortSignal) => get(`${of(c)}/handouts/${id}/page`, SeenPage, s),
  savePage: (c: string, id: string, p: PageSave) => call("PUT", `${of(c)}/handouts/${id}/page`, z.object({ edition: z.number() }), undefined, p),
  pagesFrom: (c: string, from: number, s?: AbortSignal) => get(`${of(c)}/handouts/pages?from=${from}`, z.object({ pages: z.array(z.object({ id: z.string(), page: Page })), next: z.number().nullable() }), s),
  searchHandouts: (c: string, q: string, s?: AbortSignal) => get(`${of(c)}/handouts/search?q=${encodeURIComponent(q)}`, Hits, s),
  notePage: (c: string, id: string, s?: AbortSignal) => get(`${of(c)}/notes/${id}/page`, SeenPage, s),
  addNote: (c: string, name: string) => call("POST", `${of(c)}/notes`, Note, undefined, { name }),
  saveNote: (c: string, id: string, n: NoteSave) => call("PUT", `${of(c)}/notes/${id}/page`, z.object({ edition: z.number() }), undefined, n),
  changeNote: (c: string, id: string, n: NoteChange) => call("PATCH", `${of(c)}/notes/${id}`, Note, undefined, n),
  deleteNote: (c: string, id: string) => call("DELETE", `${of(c)}/notes/${id}`, Ok),
  notesFrom: (c: string, from: number, s?: AbortSignal) => get(`${of(c)}/notes/all?from=${from}`, z.object({ notes: z.array(NoteKept), next: z.number().nullable() }), s),
  noteBack: (c: string, n: NoteKept) => call("PUT", `${of(c)}/notes/back`, z.object({ made: z.boolean() }), undefined, n),
  addFolder: (c: string, f: NewFolder) => call("POST", `${of(c)}/handouts/folders`, Folder, undefined, f),
  changeFolder: (c: string, id: string, f: FolderChange) => call("PATCH", `${of(c)}/handouts/folders/${id}`, Folder, undefined, f),
  deleteFolder: (c: string, id: string, contents: Contents) => call("DELETE", `${of(c)}/handouts/folders/${id}?contents=${contents}`, Ok),
  addPicture: (c: string, picture: Uint8Array) => call("POST", `${of(c)}/handouts/pictures`, PictureKept, undefined, picture),
  addHandout: (c: string, h: NewHandout) => call("POST", `${of(c)}/handouts`, Handout, undefined, h),
  changeHandout: (c: string, id: string, h: HandoutChange) => call("PATCH", `${of(c)}/handouts/${id}`, Handout, undefined, h),
  deleteHandout: (c: string, id: string) => call("DELETE", `${of(c)}/handouts/${id}`, Ok),
  putBefore: (c: string, handout: string | null) => call("PUT", `${of(c)}/handouts/before`, Ok, undefined, { handout }),
  setDiagonals: (c: string, diagonals: Diagonals) => call("PUT", `${of(c)}/measure`, Ok, undefined, { diagonals }),
  setCounting: (c: string, counting: boolean) => call("PUT", `${of(c)}/measure`, Ok, undefined, { counting }),
  setScreen: (c: string, s: Screen) => call("PUT", `${of(c)}/screen`, Ok, undefined, s),
  show: (c: string, scene: string | null) => call("PUT", `${of(c)}/shown`, Ok, undefined, { scene }),
  whyNot: (c: string) => get(`${of(c)}/live?v=${LIVE_VERSION}`, Ok),
  looks: (c: string) => get(`${of(c)}/looks`, AllLooks),
  links: (c: string) => get(`${of(c)}/links`, Links),
  /** A picture from the web, through the room's Worker. */
  webPicture: async (c: string, link: string): Promise<Blob> => {
    const res = await fetch(`${of(c)}/links/file`, { method: "POST", body: JSON.stringify({ link }), headers: { "content-type": "application/json" }, credentials: "same-origin", redirect: "manual" });
    if (!res.ok) throw new ApiError("That picture didn't come.", "bad-file");
    return res.blob();
  },
  keepLink: (c: string, l: NewLink) => call("POST", `${of(c)}/links`, Ok, undefined, l),
  addImage: (c: string, picture: Uint8Array) => call("POST", `${of(c)}/images`, ImageKept, undefined, picture),
};
export const liveUrl = (campaign: string) => `${location.origin.replace(/^http/, "ws")}${of(campaign)}/live?v=${LIVE_VERSION}`;
export const imageUrl = (campaign: string, image: string) => `${of(campaign)}/images/${image}`;
export const blocksUrl = (campaign: string, map: string, small: boolean, at: string) => `${of(campaign)}/maps/${map}/blocks?${small ? "small&" : ""}at=${at}`;
export const packUrl = (campaign: string, map: string, pack: string, version: string) => `${of(campaign)}/maps/${map}/pack/${pack}${version ? `?f=${version}` : ""}`;
export const tileUrl = (campaign: string, map: string, z: number, x: number, y: number) => `${of(campaign)}/maps/${map}/${z}/${x}/${y}`;

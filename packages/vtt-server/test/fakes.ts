import { createRequire } from "node:module";
import type { NewLink, NewMap, NewToken, SceneChange, TokenChange } from "../../vtt/src/shared/table.js";
import type { Contents, FolderChange, HandoutChange, NewFolder, NewHandout, NoteChange, NoteKept, NoteSave, PageSave } from "../../vtt/src/shared/handouts.js";
import type { Diagonals } from "../../vtt/src/shared/measure.js";
import type { Screen, Sight } from "../../vtt/src/shared/live.js";
import type { AreasChange } from "../../vtt/src/shared/areas.js";
import type { LightsChange } from "../../vtt/src/shared/lights.js";
import type { WallsChange } from "../../vtt/src/shared/walls.js";
import type { FogChange } from "../../vtt/src/shared/fog.js";
import { RoomStore, type RoomApi, type Sql, type Whose } from "../src/room.js";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

/** A Durable Object's SQL over an in-memory SQLite: blobs come back as ArrayBuffers, as the real one gives them. */
export function sql(): Sql {
  const db = new DatabaseSync(":memory:");
  return {
    exec: (query, ...values) => {
      const rows = db.prepare(query).all(...(values.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v)) as never[])) as Record<string, unknown>[];
      return { toArray: () => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Uint8Array ? v.slice().buffer : v]))) };
    },
  };
}

/** Rooms in memory, made when first asked for. */
export function rooms() {
  const made = new Map<string, RoomApi>();
  return {
    made,
    idFromName: (name: string) => name,
    get: (name: never) => {
      if (!made.has(name)) {
        const s = new RoomStore(sql());
        made.set(name, {
          fetch: async (r: Request) => new Response(decodeURIComponent(r.headers.get("x-viewer")!)),
          show: async (id: string | null) => s.show(id),
          saved: async () => undefined,
          fought: async () => undefined,
          addMinis: async (m: string, b: ArrayBuffer) => s.addMinis(m, new Uint8Array(b)),
          sightOf: async (id: string) => s.sightOf(id),
          setSight: async (id: string, x: Sight) => s.setSight(id, x),
          forget: async (id: string) => s.forget(id),
          blocks: async (m: string, small: boolean, at: { x: number; y: number }[], email: string) => s.blocks(m, small, at, email),
          areas: async (id: string) => s.areas(id),
          changeAreas: async (id: string, c: AreasChange) => s.changeAreas(id, c),
          lights: async (id: string) => s.lights(id),
          changeLights: async (id: string, c: LightsChange) => s.changeLights(id, c),
          walls: async (id: string) => s.walls(id),
          changeWalls: async (id: string, c: WallsChange) => s.changeWalls(id, c),
          cover: async (id: string) => s.cover(id),
          coverTiles: async (id: string, e: number, f: boolean, b: ArrayBuffer) => s.coverTiles(id, e, f, new Uint8Array(b)),
          changeCover: async (id: string, c: FogChange) => s.changeCover(id, c),
          scenes: async () => s.scenes(0),
          startMap: async (m: NewMap) => s.startMap(m),
          addTiles: async (m: string, b: ArrayBuffer) => s.addTiles(m, new Uint8Array(b)),
          finishMap: async (m: string) => s.finishMap(m),
          changeScene: async (id: string, c: SceneChange) => s.changeScene(id, c),
          deleteScene: async (id: string) => s.deleteScene(id),
          tile: async (m: string, z: number, x: number, y: number, dm: boolean) => s.tile(m, z, x, y, dm),
          pack: async (m: string, z: number, x: number, y: number, dm: boolean) => s.pack(m, z, x, y, dm),
          tokens: async (id: string) => s.tokens(id),
          addToken: async (id: string, t: NewToken) => s.addToken(id, t),
          changeToken: async (id: string, c: TokenChange) => s.changeToken(id, c),
          deleteToken: async (id: string) => s.deleteToken(id),
          addImage: async (b: ArrayBuffer) => s.addImage(new Uint8Array(b)),
          links: async () => s.links(),
          keepLink: async (l: NewLink) => s.keepLink(l),
          handouts: async () => s.handouts(),
          addPicture: async (b: ArrayBuffer) => s.addPicture(new Uint8Array(b)),
          addHandout: async (h: NewHandout) => s.addHandout(h),
          folders: async () => s.folders(),
          words: async (id: string, w: Whose | null) => s.words(id, w),
          page: async (id: string) => s.page(id),
          pagesFrom: async (n: number) => s.pagesFrom(n),
          savePage: async (id: string, p: PageSave) => s.savePage(id, p),
          search: async (q: string, w: Whose | null, who?: string | null) => s.search(q, w, who),
          note: async (id: string, w: string | null) => s.note(id, w),
          addNote: async (w: string, c: string, n: string) => s.addNote(w, c, n),
          saveNote: async (id: string, w: string, c: string, n: NoteSave) => s.saveNote(id, w, c, n),
          changeNote: async (id: string, w: string, c: NoteChange) => s.changeNote(id, w, c),
          deleteNote: async (id: string, w: string) => s.deleteNote(id, w),
          notesFrom: async (n: number) => s.notesFrom(n),
          noteBack: async (n: NoteKept) => s.noteBack(n),
          addFolder: async (f: NewFolder) => s.addFolder(f),
          changeFolder: async (id: string, c: FolderChange) => s.changeFolder(id, c),
          deleteFolder: async (id: string, c: Contents) => s.deleteFolder(id, c),
          changeHandout: async (id: string, c: HandoutChange) => s.changeHandout(id, c),
          deleteHandout: async (id: string) => s.deleteHandout(id),
          putBefore: async (id: string | null) => s.putBefore(id),
          setDiagonals: async (d: Diagonals) => s.setDiagonals(d),
          setCounting: async (on: boolean) => s.setCounting(on),
          setScreen: async (x: Screen) => s.setScreen(x),
          image: async (id: string, dm: boolean, whose: Whose) => s.image(id, dm, whose),
        });
      }
      return made.get(name)!;
    },
  };
}

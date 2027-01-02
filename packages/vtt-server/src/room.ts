/**
 * A campaign's room: its scenes and maps, in the room's own database (a Durable Object's SQLite). Nothing about a
 * character is kept here. The tiles are here too: one place to keep, count and delete.
 */
import { LABEL_MAX, PACK, packTiles, type TileOf, Grid, IMAGE_BYTES, NO_GRID, PLAIN_TOKEN, TILE_BYTES, TOKENS_MAX, TokenData, followsSize, levelsOf, resized, tileCount, tilesAt, unpackTiles, type NewLink, type NewMap, type NewToken, type Scene, type SceneChange, type Scenes, type Token, type TokenChange } from "../../vtt/src/shared/table";
import { COVERED, OPEN, bytesOf, fromText, openAt, tileIndex, toText, tokenOpen, type Fog, type FogChange, type Shape } from "../../vtt/src/shared/fog";
import { FULL_AT_ONCE, MINIS_AT_ONCE, MINI_Z, SEEN_STEP, blockSeen, packBits, seenOf, tokenInSight, unpackBits } from "../../vtt/src/shared/blocks";
import type { Seen } from "../../vtt/src/shared/vision";
import { Eyes } from "../../vtt/src/shared/eyes";
import { FLAT, Heights, feetOf, landOf, settled, type Feet, type Land, ZONES_MAX, Zone, type Ground, type GroundChange, type SeenZone } from "../../vtt/src/shared/ground";
import { Ambient, LIGHTS_MAX, Light, reach, towards, type Lights, type LightsChange } from "../../vtt/src/shared/lights";
import { Look, glowing, sensesOf } from "../../vtt/src/shared/look";
import { WALLS_MAX, Wall, type Walls, type WallsChange } from "../../vtt/src/shared/walls";
import { aurasOfSpells, auraTo, within, type Standing } from "../../vtt/src/shared/auras";
import { bare, castKey, driftFor } from "../../vtt/src/shared/casts";
import { lookOf, powerOf, type Fx } from "../../vtt/src/shared/fx";
import { seenBy } from "../../vtt/src/shared/hazards";
import { AREAS_MAX, Area, touched, type Areas, type AreasChange, type SeenArea } from "../../vtt/src/shared/areas";
import { z } from "zod";
import { Face } from "../../vtt/src/shared/faces";
import { DOOR_FEET, feetToPx, isProne, lampHeld, lampSet, statureOf } from "../../vtt/src/shared/tall";
import { STOPS_MAX, Way, settledWay, type Stop, type WayDo } from "../../vtt/src/shared/movement";
import { Diagonals, measure } from "../../vtt/src/shared/measure";
import { unseen } from "../../vtt/src/shared/numbers";
import { type Aimed, Fight, besideRef, besideId, isOf, isThing, ownerOf, WEAPON, type CaughtIn, type Landed, type Struck } from "@dnd/vtt-contract";
import { EMPTY, docOf, findIn, headingsOf, isEmpty, linksIn, plain, readDoc, relinked, type Doc } from "../../vtt/src/shared/doc";
import { FOLDERS_MAX, HANDOUTS_MAX, HANDOUT_TEXT, HandoutData, NOTES_MAX, PICTURE_BYTES, Showing, TRASH_DAYS, foldersIn, type Contents, type Folder, type FolderChange, type Handout, type HandoutChange, type Hit, type NewFolder, type NewHandout, type Note, type NoteChange, type NoteKept, type NoteSave, type Page, type PageSave, type Picture, type SeenHandout, type SeenPage } from "../../vtt/src/shared/handouts";
import { clingSigns } from "../../vtt/src/shared/clings";
import { SCREEN, Screen, Vitals, type Faint, type SeenDoor, type SeenFight, type SeenScene, type SeenToken, type Sight } from "../../vtt/src/shared/live";

/** The part of a Durable Object's SQL it uses (a stand-in in the tests). */
export interface Sql {
  exec(query: string, ...values: unknown[]): { toArray(): Record<string, unknown>[] };
}
/** Whose view: a player's characters, or the screen they share round a table. */
export type Whose = string[] | "screen";
export type RoomAnswer<T> = { ok: true; value: T } | { ok: false; error: "not-found" | "bad-request" | "incomplete" | "too-many" | "changed" };

/** What the Worker asks of a room. `dm`: whether the DM asks; a player gets only what they may see. */
export interface RoomApi {
  /** Someone sits down: a WebSocket's start, with who it is in x-viewer (the Worker's word). */
  fetch(req: Request): Promise<Response>;
  show(scene: string | null): Promise<RoomAnswer<{ ok: true }>>;
  /** A character of this campaign was saved in the companion. */
  saved(): Promise<void>;
  aimedOf(what: Aimed): Promise<void>;
  askedOf(landed?: Landed, struck?: Struck, to?: string[]): Promise<void>;
  caught(from: string, spell: string, characters: string[] | null): Promise<CaughtIn | null>;
  near(from: string, characters: string[] | null): Promise<Record<string, { feet: number; up?: number }> | null>;
  /** The companion's combat changed: asked for, and told. */
  fought(campaign: string): Promise<void>;
  /** Small copies of a map's blocks, made in the DM's browser: a player's sight needs them. */
  addMinis(map: string, batch: ArrayBuffer): Promise<RoomAnswer<{ added: number }>>;
  sightOf(scene: string): Promise<RoomAnswer<Sight>>;
  setSight(scene: string, sight: Sight): Promise<RoomAnswer<{ ok: true }>>;
  forget(scene: string): Promise<RoomAnswer<{ ok: true }>>;
  /** Blocks of the map in play that this player has seen something of. */
  blocks(map: string, small: boolean, at: { x: number; y: number }[], email: string): Promise<ArrayBuffer | null>;
  ground(scene: string): Promise<RoomAnswer<Ground>>;
  changeGround(scene: string, change: GroundChange): Promise<RoomAnswer<{ edition: number }>>;
  lights(scene: string): Promise<RoomAnswer<Lights>>;
  changeLights(scene: string, change: LightsChange): Promise<RoomAnswer<{ edition: number }>>;
  areas(scene: string): Promise<RoomAnswer<Areas>>;
  changeAreas(scene: string, change: AreasChange): Promise<RoomAnswer<{ edition: number }>>;
  walls(scene: string): Promise<RoomAnswer<Walls>>;
  changeWalls(scene: string, change: WallsChange): Promise<RoomAnswer<{ edition: number }>>;
  cover(scene: string): Promise<RoomAnswer<Fog>>;
  coverTiles(scene: string, edition: number, first: boolean, batch: ArrayBuffer): Promise<RoomAnswer<{ added: number }>>;
  changeCover(scene: string, change: FogChange): Promise<RoomAnswer<{ ok: true }>>;
  scenes(): Promise<Scenes>;
  startMap(map: NewMap): Promise<{ map: string }>;
  addTiles(map: string, batch: ArrayBuffer): Promise<RoomAnswer<{ added: number }>>;
  finishMap(map: string): Promise<RoomAnswer<Scene>>;
  changeScene(id: string, change: SceneChange): Promise<RoomAnswer<Scene>>;
  deleteScene(id: string): Promise<RoomAnswer<{ ok: true }>>;
  tile(map: string, z: number, x: number, y: number, dm: boolean): Promise<{ type: string; body: ArrayBuffer; cut?: boolean } | null>;
  /** The tiles of a pack this person may see (PACK across and down). `keep`: it's the map's own, and never changes. */
  pack(map: string, z: number, x: number, y: number, dm: boolean): Promise<{ body: ArrayBuffer; keep: boolean } | null>;
  tokens(scene: string): Promise<RoomAnswer<{ tokens: Token[] }>>;
  addToken(scene: string, token: NewToken): Promise<RoomAnswer<Token>>;
  changeToken(id: string, change: TokenChange): Promise<RoomAnswer<Token>>;
  deleteToken(id: string): Promise<RoomAnswer<{ ok: true }>>;
  addImage(body: ArrayBuffer): Promise<RoomAnswer<{ image: string }>>;
  links(): Promise<{ links: Record<string, string> }>;
  keepLink(l: NewLink): Promise<RoomAnswer<{ ok: true }>>;
  handouts(): Promise<Handout[]>;
  addPicture(body: ArrayBuffer): Promise<RoomAnswer<{ picture: string }>>;
  folders(): Promise<Folder[]>;
  words(id: string, whose: Whose | null): Promise<RoomAnswer<SeenPage>>;
  page(id: string): Promise<RoomAnswer<Page>>;
  pagesFrom(from: number): Promise<{ pages: { id: string; page: Page }[]; next: number | null }>;
  savePage(id: string, p: PageSave): Promise<RoomAnswer<{ edition: number }>>;
  search(q: string, whose: Whose | null, who?: string | null): Promise<Hit[]>;
  note(id: string, who: string | null): Promise<RoomAnswer<SeenPage>>;
  addNote(who: string, names: string, name: string): Promise<RoomAnswer<Note>>;
  saveNote(id: string, who: string, names: string, n: NoteSave): Promise<RoomAnswer<{ edition: number }>>;
  changeNote(id: string, who: string, c: NoteChange): Promise<RoomAnswer<Note>>;
  deleteNote(id: string, who: string): Promise<RoomAnswer<{ ok: true }>>;
  notesFrom(from: number): Promise<{ notes: NoteKept[]; next: number | null }>;
  noteBack(n: NoteKept): Promise<RoomAnswer<{ made: boolean }>>;
  addFolder(f: NewFolder): Promise<RoomAnswer<Folder>>;
  changeFolder(id: string, c: FolderChange): Promise<RoomAnswer<Folder>>;
  deleteFolder(id: string, contents: Contents): Promise<RoomAnswer<{ ok: true }>>;
  addHandout(h: NewHandout): Promise<RoomAnswer<Handout>>;
  changeHandout(id: string, change: HandoutChange): Promise<RoomAnswer<Handout>>;
  deleteHandout(id: string): Promise<RoomAnswer<{ ok: true }>>;
  putBefore(id: string | null): Promise<RoomAnswer<{ ok: true }>>;
  setDiagonals(how: Diagonals): Promise<RoomAnswer<{ ok: true }>>;
  setCounting(on: boolean): Promise<RoomAnswer<{ ok: true }>>;
  setScreen(screen: Screen): Promise<RoomAnswer<{ ok: true }>>;
  image(id: string, dm: boolean, whose: Whose): Promise<{ type: string; body: ArrayBuffer } | null>;
}

const DAY = 86_400_000;
/** A tile's key is one number, its map's first: a map's tiles lie together, and go together. */
const PER_MAP = 2 ** 18;
const tileKey = (map: number, z: number, x: number, y: number) => map * PER_MAP + z * 2 ** 14 + x * 2 ** 7 + y;

/** What an image is, from its first bytes; anything else isn't kept. */
export function imageType(b: Uint8Array): string | undefined {
  const text = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  if (b[0] === 0x89 && text(1, 4) === "PNG") return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  return undefined;
}

type MapRow = { num: number; id: string; name: string; width: number; height: number; done: number };
type SceneRow = { id: string; name: string; updated_at: number; grid: string | null; map: string; width: number; height: number };
/** A grid as kept; one that can't be read (or none yet) is no grid, never a scene that won't open. */
function gridOf(text: string | null): Grid {
  try {
    return Grid.parse(JSON.parse(text ?? "null"));
  } catch {
    return NO_GRID;
  }
}
const sceneOut = (r: SceneRow): Scene => ({ id: r.id, name: r.name, map: { id: r.map, width: r.width, height: r.height }, grid: gridOf(r.grid), updatedAt: r.updated_at });
const SCENES = "SELECT s.id, s.name, s.updated_at, s.grid, m.id AS map, m.width, m.height FROM scenes s JOIN maps m ON m.num = s.map";

const stopAt = (t: { x: number; y: number; height?: number | undefined }, ground: number): Stop => ({ x: t.x, y: t.y, ...(t.height ? { height: t.height } : {}), ...(ground ? { ground } : {}) });
export class RoomStore {
  private readonly sql: Sql;
  /** What was read since the last change. Nobody else writes here, so until then it's still so; each row read counts against the day's. */
  private readonly lately = new Map<string, unknown[]>();
  /** What each has in sight, until the same. */
  private readonly looks = new Map<string, Look>();
  constructor(
    sql: Sql,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.sql = {
      exec: (query, ...values) => {
        if (!/^(SELECT|PRAGMA)/.test(query)) {
          this.lately.clear();
          this.looks.clear();
        }
        return sql.exec(query, ...values);
      },
    };
    sql.exec("CREATE TABLE IF NOT EXISTS maps (num INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS scenes (id TEXT PRIMARY KEY, name TEXT NOT NULL, map INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)");
    // 2b: rooms from before grids.
    if (!this.rows<{ name: string }>("PRAGMA table_info(scenes)").some((c) => c.name === "grid")) sql.exec("ALTER TABLE scenes ADD COLUMN grid TEXT");
    // 2c: tokens, their pictures, and how each character's token looked last (for the next scene it's put in).
    sql.exec("CREATE TABLE IF NOT EXISTS tokens (id TEXT PRIMARY KEY, scene TEXT NOT NULL, image TEXT, data TEXT NOT NULL, created_at INTEGER NOT NULL)");
    sql.exec("CREATE INDEX IF NOT EXISTS tokens_scene ON tokens (scene)");
    sql.exec("CREATE TABLE IF NOT EXISTS looks (character TEXT PRIMARY KEY, image TEXT, data TEXT NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS faces (token TEXT PRIMARY KEY, data TEXT NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS links (link TEXT PRIMARY KEY, image TEXT NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, type TEXT NOT NULL, body BLOB NOT NULL, created_at INTEGER NOT NULL)");
    // 3a: which scene the players see; characters' names and numbers as last told (the companion's, never changed here).
    // Their pictures apart from the tokens': those go when no token has them.
    sql.exec("CREATE TABLE IF NOT EXISTS handouts (id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at INTEGER NOT NULL)");
    // J1, beside them, so that an older version still reads what it knows: their formatted words and how they're filed;
    // and the DM's own notes, in a table no player's route reads.
    sql.exec("CREATE TABLE IF NOT EXISTS pages (id TEXT PRIMARY KEY, doc TEXT NOT NULL, plain TEXT NOT NULL, edition INTEGER NOT NULL, read_edition INTEGER NOT NULL, edited_at INTEGER NOT NULL, folder TEXT, tags TEXT, starred INTEGER, template INTEGER, trashed_at INTEGER)");
    sql.exec("CREATE TABLE IF NOT EXISTS secrets (id TEXT PRIMARY KEY, doc TEXT NOT NULL, plain TEXT NOT NULL)");
    // J2: the pages each links to; and when one was given out.
    for (const [table, column, type] of [["pages", "links", "TEXT"], ["pages", "given_at", "INTEGER"], ["secrets", "links", "TEXT"]] as const)
      if (!this.rows<{ name: string }>(`PRAGMA table_info(${table})`).some((c) => c.name === column)) sql.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    // N1: the players' own pages. `who`: the sign-in it belongs to; `names`: their characters when they last wrote.
    sql.exec("CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, who TEXT NOT NULL, names TEXT NOT NULL, name TEXT NOT NULL, doc TEXT NOT NULL, plain TEXT NOT NULL, links TEXT NOT NULL, edition INTEGER NOT NULL, edited_at INTEGER NOT NULL, trashed_at INTEGER)");
    sql.exec("CREATE TABLE IF NOT EXISTS folders (id TEXT PRIMARY KEY, name TEXT NOT NULL, parent TEXT)");
    sql.exec("CREATE TABLE IF NOT EXISTS pictures (id TEXT PRIMARY KEY, type TEXT NOT NULL, body BLOB NOT NULL, created_at INTEGER NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT)");
    sql.exec("CREATE TABLE IF NOT EXISTS people (character TEXT PRIMARY KEY, name TEXT, vitals TEXT)");
    // 4d: how each scene is seen, what each player has seen of it, and the maps' blocks made small.
    sql.exec("CREATE TABLE IF NOT EXISTS sights (scene TEXT PRIMARY KEY, is_on INTEGER NOT NULL, shared INTEGER NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS seen (scene TEXT NOT NULL, who TEXT NOT NULL, bits BLOB NOT NULL, PRIMARY KEY (scene, who))");
    sql.exec("CREATE TABLE IF NOT EXISTS minis (key INTEGER PRIMARY KEY, body BLOB NOT NULL)");
    // 4d2: whether what was seen stays in sight, dim.
    if (!this.rows<{ name: string }>("PRAGMA table_info(sights)").some((c) => c.name === "memory")) this.sql.exec("ALTER TABLE sights ADD COLUMN memory INTEGER NOT NULL DEFAULT 0");
    // D3: areas of effect.
    sql.exec("CREATE TABLE IF NOT EXISTS areas (scene TEXT NOT NULL, id TEXT NOT NULL, bearer TEXT, data TEXT NOT NULL, PRIMARY KEY (scene, id))");
    sql.exec("CREATE TABLE IF NOT EXISTS area_editions (scene TEXT PRIMARY KEY, edition INTEGER NOT NULL)");
    // 4e: lights set down on a scene, and how light it is without them.
    if (!this.rows<{ name: string }>("PRAGMA table_info(sights)").some((c) => c.name === "ambient")) this.sql.exec("ALTER TABLE sights ADD COLUMN ambient TEXT NOT NULL DEFAULT 'day'");
    sql.exec("CREATE TABLE IF NOT EXISTS lights (scene TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (scene, id))");
    sql.exec("CREATE TABLE IF NOT EXISTS light_editions (scene TEXT PRIMARY KEY, edition INTEGER NOT NULL)");
    // T1: heights of the ground.
    sql.exec("CREATE TABLE IF NOT EXISTS ground (scene TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (scene, id))");
    sql.exec("CREATE TABLE IF NOT EXISTS ground_editions (scene TEXT PRIMARY KEY, edition INTEGER NOT NULL)");
    // 4c: walls, doors and windows, and how many times a scene's have changed.
    sql.exec("CREATE TABLE IF NOT EXISTS walls (scene TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (scene, id))");
    sql.exec("CREATE TABLE IF NOT EXISTS wall_editions (scene TEXT PRIMARY KEY, edition INTEGER NOT NULL)");
    // 3b: what of a scene is covered, and its tiles cut without it (by the DM's browser), by edition.
    sql.exec("CREATE TABLE IF NOT EXISTS covers (scene TEXT PRIMARY KEY, is_on INTEGER NOT NULL, edition INTEGER NOT NULL, shapes TEXT NOT NULL, states TEXT NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS cut_tiles (scene TEXT NOT NULL, tile INTEGER NOT NULL, edition INTEGER NOT NULL, type TEXT NOT NULL, body BLOB NOT NULL, PRIMARY KEY (scene, tile, edition))");
    sql.exec("CREATE TABLE IF NOT EXISTS tiles (key INTEGER PRIMARY KEY, type TEXT NOT NULL, body BLOB NOT NULL)");
    // Once: heights were first only drawn, and tokens stood on them as if they weren't there.
    if (!this.rows("SELECT value FROM state WHERE key = 'stood'").length) {
      for (const { scene } of this.rows<{ scene: string }>("SELECT DISTINCT scene FROM ground")) this.carried(scene, FLAT);
      this.sql.exec("INSERT INTO state (key, value) VALUES ('stood', 'yes')");
    }
    // Once more: big ones stood on what was beneath their middle.
    if (!this.rows("SELECT value FROM state WHERE key = 'stood big'").length) {
      for (const { scene } of this.rows<{ scene: string }>("SELECT DISTINCT scene FROM ground")) {
        const middle = this.feet(scene);
        this.carried(scene, (x, y) => middle(x, y));
      }
      this.sql.exec("INSERT INTO state (key, value) VALUES ('stood big', 'yes')");
    }
  }
  private rows<T>(query: string, ...values: unknown[]): T[] {
    // Pictures and documents aren't kept, only what's asked for all the time.
    if (!query.startsWith("SELECT") || /\b(body|bits|doc|plain)\b/.test(query)) return this.sql.exec(query, ...values).toArray() as T[];
    const key = JSON.stringify([query, values]);
    let r = this.lately.get(key) as T[] | undefined;
    if (!r) {
      if (this.lately.size > 400) this.lately.clear();
      this.lately.set(key, (r = this.sql.exec(query, ...values).toArray() as T[]));
    }
    return r;
  }
  /** A change that was taken back whole: what was read in the middle of it isn't so. */
  startOver() {
    this.lately.clear();
    this.looks.clear();
    this.memory.clear();
  }
  private map(id: string): MapRow | undefined {
    return this.rows<MapRow>("SELECT * FROM maps WHERE id = ?", id)[0];
  }
  private scene(id: string): SceneRow | undefined {
    return this.rows<SceneRow>(`${SCENES} WHERE s.id = ?`, id)[0];
  }
  private dropMap(num: number) {
    this.sql.exec("DELETE FROM tiles WHERE key >= ? AND key < ?", num * PER_MAP, (num + 1) * PER_MAP);
    this.sql.exec("DELETE FROM minis WHERE key >= ? AND key < ?", num * PER_MAP, (num + 1) * PER_MAP);
    this.sql.exec("DELETE FROM maps WHERE num = ?", num);
  }

  scenes(bytes: number): Scenes {
    return { scenes: this.rows<SceneRow>(`${SCENES} ORDER BY s.created_at, s.id`).map(sceneOut), bytes, shown: this.shown() };
  }
  startMap(m: NewMap): { map: string } {
    // Uploads given up on (a closed window): their tiles go after a day.
    for (const old of this.rows<{ num: number }>("SELECT num FROM maps WHERE done = 0 AND created_at < ?", this.now() - DAY)) this.dropMap(old.num);
    const id = crypto.randomUUID();
    this.sql.exec("INSERT INTO maps (id, name, width, height, created_at) VALUES (?, ?, ?, ?, ?)", id, m.name, m.width, m.height, this.now());
    return { map: id };
  }
  addTiles(id: string, batch: Uint8Array): RoomAnswer<{ added: number }> {
    const m = this.map(id);
    if (!m) return { ok: false, error: "not-found" };
    const tiles = m.done ? undefined : unpackTiles(batch);
    if (!tiles) return { ok: false, error: "bad-request" };
    const levels = levelsOf(m.width, m.height);
    const kept: [number, string, Uint8Array][] = [];
    // All of a batch or none of it.
    for (const t of tiles) {
      const at = t.z < levels ? tilesAt(m.width, m.height, t.z) : { across: 0, down: 0 };
      const type = imageType(t.body);
      if (!type || t.x >= at.across || t.y >= at.down || t.body.length > TILE_BYTES) return { ok: false, error: "bad-request" };
      kept.push([tileKey(m.num, t.z, t.x, t.y), type, t.body]);
    }
    // Sent twice (an answer that got lost): the same tile again, once.
    for (const [key, type, body] of kept) this.sql.exec("INSERT OR REPLACE INTO tiles (key, type, body) VALUES (?, ?, ?)", key, type, body.slice().buffer);
    return { ok: true, value: { added: kept.length } };
  }
  /** Every tile is here: the map becomes a scene. Asked twice, the same scene. */
  finishMap(id: string): RoomAnswer<Scene> {
    const m = this.map(id);
    if (!m) return { ok: false, error: "not-found" };
    if (!m.done) {
      const n = this.rows<{ n: number }>("SELECT COUNT(*) AS n FROM tiles WHERE key >= ? AND key < ?", m.num * PER_MAP, (m.num + 1) * PER_MAP)[0]!.n;
      if (n !== tileCount(m.width, m.height)) return { ok: false, error: "incomplete" };
      this.sql.exec("UPDATE maps SET done = 1 WHERE num = ?", m.num);
      this.sql.exec("INSERT INTO scenes (id, name, map, created_at, updated_at) VALUES (?, ?, ?, ?, ?)", id, m.name, m.num, this.now(), this.now());
    }
    const s = this.scene(id);
    return s ? { ok: true, value: sceneOut(s) } : { ok: false, error: "not-found" };
  }
  changeScene(id: string, change: SceneChange): RoomAnswer<Scene> {
    if (!this.scene(id)) return { ok: false, error: "not-found" };
    if (change.name !== undefined) this.sql.exec("UPDATE scenes SET name = ? WHERE id = ?", change.name, id);
    if (change.grid !== undefined) this.sql.exec("UPDATE scenes SET grid = ? WHERE id = ?", JSON.stringify(change.grid), id);
    this.sql.exec("UPDATE scenes SET updated_at = ? WHERE id = ?", this.now(), id);
    return { ok: true, value: sceneOut(this.scene(id)!) };
  }
  deleteScene(id: string): RoomAnswer<{ ok: true }> {
    const s = this.rows<{ map: number }>("SELECT map FROM scenes WHERE id = ?", id)[0];
    if (!s) return { ok: false, error: "not-found" };
    this.sql.exec("DELETE FROM scenes WHERE id = ?", id);
    this.sql.exec("DELETE FROM faces WHERE token IN (SELECT id FROM tokens WHERE scene = ?)", id);
    this.sql.exec("DELETE FROM tokens WHERE scene = ?", id);
    for (const t of ["covers", "walls", "wall_editions", "sights", "seen", "lights", "light_editions", "areas", "area_editions", "ground", "ground_editions"]) this.sql.exec(`DELETE FROM ${t} WHERE scene = ?`, id);
    this.sql.exec("DELETE FROM cut_tiles WHERE scene = ?", id);
    this.dropImages();
    if (!this.rows("SELECT id FROM scenes WHERE map = ? LIMIT 1", s.map).length) this.dropMap(s.map);
    return { ok: true, value: { ok: true } };
  }
  // ---- Walls ----

  wallsEdition(scene: string): number {
    return this.rows<{ edition: number }>("SELECT edition FROM wall_editions WHERE scene = ?", scene)[0]?.edition ?? 0;
  }
  walls(scene: string): RoomAnswer<Walls> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    const walls = this.rows<{ data: string }>("SELECT data FROM walls WHERE scene = ?", scene).flatMap((r) => {
      const w = Wall.safeParse(JSON.parse(r.data));
      return w.success ? [w.data] : [];
    });
    return { ok: true, value: { edition: this.wallsEdition(scene), walls } };
  }
  changeWalls(scene: string, { remove, put }: WallsChange): RoomAnswer<{ edition: number }> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    const after = new Set(this.rows<{ id: string }>("SELECT id FROM walls WHERE scene = ?", scene).map((r) => r.id));
    for (const id of remove) after.delete(id);
    for (const w of put) after.add(w.id);
    if (after.size > WALLS_MAX) return { ok: false, error: "too-many" };
    for (const id of remove) this.sql.exec("DELETE FROM walls WHERE scene = ? AND id = ?", scene, id);
    for (const w of put) this.sql.exec("INSERT OR REPLACE INTO walls (scene, id, data) VALUES (?, ?, ?)", scene, w.id, JSON.stringify(w));
    const edition = this.wallsEdition(scene) + 1;
    this.sql.exec("INSERT OR REPLACE INTO wall_editions (scene, edition) VALUES (?, ?)", scene, edition);
    return { ok: true, value: { edition } };
  }

  // ---- Heights of the ground ----

  groundEdition(scene: string): number {
    return this.rows<{ edition: number }>("SELECT edition FROM ground_editions WHERE scene = ?", scene)[0]?.edition ?? 0;
  }
  ground(scene: string): RoomAnswer<Ground> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    const zones = this.rows<{ data: string }>("SELECT data FROM ground WHERE scene = ?", scene).flatMap((r) => {
      const z = Zone.safeParse(JSON.parse(r.data));
      return z.success ? [z.data] : [];
    });
    return { ok: true, value: { edition: this.groundEdition(scene), zones } };
  }
  private grounds?: { key: string; feet: Feet } | undefined;
  private zones(scene: string): Zone[] {
    const g = this.ground(scene);
    return g.ok ? g.value.zones : [];
  }
  private cellOf(scene: string): number {
    const row = this.scene(scene);
    return row ? gridOf(row.grid).size : 100;
  }
  /** How high the ground is at any point of a scene. */
  private feet(scene: string | undefined): Feet {
    if (!scene) return FLAT;
    const key = `${scene} ${this.groundEdition(scene)} ${this.cellOf(scene)}`;
    if (this.grounds?.key !== key) {
      this.grounds = { key, feet: feetOf(this.zones(scene), this.cellOf(scene)) };
    }
    return this.grounds.feet;
  }
  /** The ground has changed under a scene's tokens: who stood on it stands on it still. */
  private carried(scene: string, was: Feet) {
    const is = this.feet(scene);
    for (const { id, face: _, height = 0, ...t } of this.tokensOf(scene)) {
      const to = settled(height, was(t.x, t.y, t.size), is(t.x, t.y, t.size));
      if (to !== height) this.sql.exec("UPDATE tokens SET data = ? WHERE id = ?", JSON.stringify({ ...t, ...(to ? { height: to } : {}) }), id);
    }
  }
  private tokensOf(scene: string): Token[] {
    const all = this.tokens(scene);
    return all.ok ? all.value.tokens : [];
  }
  changeGround(scene: string, { remove, put }: GroundChange): RoomAnswer<{ edition: number }> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    const was = this.feet(scene);
    const before = this.ground(scene);
    const old = before.ok ? before.value.zones : [];
    // One drawn or taken away now wasn't so when they walked there. One made a slope is only put right.
    if (remove.length || put.some((z) => !old.some((o) => o.id === z.id))) this.walkedBefore(scene, landOf(old, this.cellOf(scene)));
    const after = new Set(this.rows<{ id: string }>("SELECT id FROM ground WHERE scene = ?", scene).map((r) => r.id));
    for (const id of remove) after.delete(id);
    for (const z of put) after.add(z.id);
    if (after.size > ZONES_MAX) return { ok: false, error: "too-many" };
    for (const id of remove) this.sql.exec("DELETE FROM ground WHERE scene = ? AND id = ?", scene, id);
    for (const z of put) this.sql.exec("INSERT OR REPLACE INTO ground (scene, id, data) VALUES (?, ?, ?)", scene, z.id, JSON.stringify(z));
    const edition = this.groundEdition(scene) + 1;
    this.sql.exec("INSERT OR REPLACE INTO ground_editions (scene, edition) VALUES (?, ?)", scene, edition);
    this.carried(scene, was);
    return { ok: true, value: { edition } };
  }
  private heights?: { key: string; of: Heights } | undefined;
  /**
   * What a player knows of the shown scene's heights. `bits`: what they see and remember of the map (none: it takes
   * no eyes). `was`: the state they were told of last; nothing's worked out when it's the same.
   */
  seenGround(bits: string | undefined, was: string | undefined): { key: string; scene: string; zones: SeenZone[] } | undefined {
    const id = this.shown();
    const row = id ? this.scene(id) : undefined;
    if (!row) return undefined;
    const key = `${row.id} ${this.groundEdition(row.id)} ${this.coverEdition(row.id)} ${bits ?? ""}`;
    if (key === was) return undefined;
    const g = this.ground(row.id);
    const zones = g.ok ? g.value.zones : [];
    if (!zones.length) return { key, scene: row.id, zones: [] };
    const made = `${row.id} ${this.groundEdition(row.id)}`;
    if (this.heights?.key !== made) this.heights = { key: made, of: new Heights(zones, row) };
    const seen = bits === undefined ? undefined : unpackBits(row, bytesOf(bits));
    const over = this.coveredBy(row.id);
    if (!seen && !over) return { key, scene: row.id, zones: this.heights.of.told() };
    // By the squares sight is kept in. One the cover touches isn't told of.
    const known = new Map<number, boolean>();
    const across = Math.ceil(row.width / SEEN_STEP);
    const knows = (x: number, y: number) => {
      const [i, j] = [Math.floor(x / SEEN_STEP), Math.floor(y / SEEN_STEP)];
      if (i < 0 || j < 0 || x >= row.width || y >= row.height) return false;
      const n = j * across + i;
      let is = known.get(n);
      if (is === undefined) {
        is = !seen || !!seen.bits[j * seen.across + i];
        if (is && over) is = [[0.5, 0.5], [0, 0], [1, 0], [1, 1], [0, 1]].every(([a, b]) => openAt(over, (i + a!) * SEEN_STEP, (j + b!) * SEEN_STEP));
        known.set(n, is);
      }
      return is;
    };
    return { key, scene: row.id, zones: this.heights.of.told(knows) };
  }

  // ---- Lights ----

  lightsEdition(scene: string): number {
    return this.rows<{ edition: number }>("SELECT edition FROM light_editions WHERE scene = ?", scene)[0]?.edition ?? 0;
  }
  lights(scene: string): RoomAnswer<Lights> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    const lights = this.rows<{ data: string }>("SELECT data FROM lights WHERE scene = ?", scene).flatMap((r) => {
      const l = Light.safeParse(JSON.parse(r.data));
      return l.success ? [l.data] : [];
    });
    return { ok: true, value: { edition: this.lightsEdition(scene), lights } };
  }
  changeLights(scene: string, { remove, put }: LightsChange): RoomAnswer<{ edition: number }> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    const after = new Set(this.rows<{ id: string }>("SELECT id FROM lights WHERE scene = ?", scene).map((r) => r.id));
    for (const id of remove) after.delete(id);
    for (const l of put) after.add(l.id);
    if (after.size > LIGHTS_MAX) return { ok: false, error: "too-many" };
    for (const id of remove) this.sql.exec("DELETE FROM lights WHERE scene = ? AND id = ?", scene, id);
    for (const l of put) this.sql.exec("INSERT OR REPLACE INTO lights (scene, id, data) VALUES (?, ?, ?)", scene, l.id, JSON.stringify(l));
    const edition = this.lightsEdition(scene) + 1;
    this.sql.exec("INSERT OR REPLACE INTO light_editions (scene, edition) VALUES (?, ?)", scene, edition);
    return { ok: true, value: { edition } };
  }

  // ---- Areas of effect ----

  areasEdition(scene: string): number {
    return this.rows<{ edition: number }>("SELECT edition FROM area_editions WHERE scene = ?", scene)[0]?.edition ?? 0;
  }
  private areasChanged(scene: string): number {
    const edition = this.areasEdition(scene) + 1;
    this.sql.exec("INSERT OR REPLACE INTO area_editions (scene, edition) VALUES (?, ?)", scene, edition);
    return edition;
  }
  areas(scene: string): RoomAnswer<Areas> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    const areas = this.rows<{ data: string }>("SELECT data FROM areas WHERE scene = ? ORDER BY rowid", scene).flatMap((r) => {
      const a = Area.safeParse(JSON.parse(r.data));
      return a.success ? [a.data] : [];
    });
    return { ok: true, value: { edition: this.areasEdition(scene), areas } };
  }
  changeAreas(scene: string, { remove, put }: AreasChange): RoomAnswer<{ edition: number }> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    // One that goes with a token goes with one of this scene's.
    if (put.some((a) => a.on && this.sceneOf(a.on) !== scene)) return { ok: false, error: "not-found" };
    const after = new Set(this.rows<{ id: string }>("SELECT id FROM areas WHERE scene = ?", scene).map((r) => r.id));
    for (const id of remove) after.delete(id);
    for (const a of put) after.add(a.id);
    if (after.size > AREAS_MAX) return { ok: false, error: "too-many" };
    for (const id of remove) this.sql.exec("DELETE FROM areas WHERE scene = ? AND id = ?", scene, id);
    for (const a of put) this.sql.exec("INSERT INTO areas (scene, id, bearer, data) VALUES (?, ?, ?, ?) ON CONFLICT (scene, id) DO UPDATE SET bearer = excluded.bearer, data = excluded.data", scene, a.id, a.on ?? null, JSON.stringify(a));
    return { ok: true, value: { edition: this.areasChanged(scene) } };
  }
  /** Those the DM lets players see; one that goes with a token they aren't told of would give it away. */
  private seenAreas(scene: string, tokens: SeenToken[], whose: Whose): SeenArea[] {
    const all = this.areas(scene);
    return (all.ok ? all.value.areas : []).flatMap(({ shown, rule, by: _by, lit: _lit, spreads: _spreads, ...a }) => (seenBy({ shown, rule }, whose === "screen" ? undefined : whose) && (!a.on || tokens.some((t) => t.id === a.on)) ? [{ ...a, ...(rule?.trap ? { trap: true } : {}) }] : []));
  }

  // ---- Sight ----

  private readonly eyes = new Eyes();
  /** What's been seen, as kept: one of a scene for each who. */
  private readonly memory = new Map<string, Seen>();
  sight(scene: string): Sight {
    const r = this.rows<{ is_on: number; shared: number; memory: number; ambient: string }>("SELECT is_on, shared, memory, ambient FROM sights WHERE scene = ?", scene)[0];
    return { on: !!r?.is_on, shared: !!r?.shared, memory: !!r?.memory, ambient: Ambient.catch("day").parse(r?.ambient) };
  }
  sightOf(scene: string): RoomAnswer<Sight> {
    return this.scene(scene) ? { ok: true, value: this.sight(scene) } : { ok: false, error: "not-found" };
  }
  setSight(scene: string, s: Sight): RoomAnswer<{ ok: true }> {
    const row = this.scene(scene);
    if (!row) return { ok: false, error: "not-found" };
    if (s.on) {
      const num = this.map(row.map)!.num;
      const have = this.rows<{ n: number }>("SELECT COUNT(*) AS n FROM minis WHERE key >= ? AND key < ?", num * PER_MAP, (num + 1) * PER_MAP)[0]!.n;
      const at = tilesAt(row.width, row.height, 0);
      if (have !== at.across * at.down) return { ok: false, error: "incomplete" };
    }
    this.sql.exec("INSERT OR REPLACE INTO sights (scene, is_on, shared, memory, ambient) VALUES (?, ?, ?, ?, ?)", scene, s.on ? 1 : 0, s.shared ? 1 : 0, s.memory ? 1 : 0, s.ambient);
    return { ok: true, value: { ok: true } };
  }
  addMinis(id: string, batch: Uint8Array): RoomAnswer<{ added: number }> {
    const m = this.map(id);
    if (!m) return { ok: false, error: "not-found" };
    const list = unpackTiles(batch, MINIS_AT_ONCE);
    const at = tilesAt(m.width, m.height, 0);
    if (!list?.every((t) => t.z === MINI_Z && t.x < at.across && t.y < at.down && imageType(t.body))) return { ok: false, error: "bad-request" };
    for (const t of list) this.sql.exec("INSERT OR REPLACE INTO minis (key, body) VALUES (?, ?)", tileKey(m.num, 0, t.x, t.y), t.body.slice().buffer);
    return { ok: true, value: { added: list.length } };
  }
  /** Everyone's memory of a scene, gone: they start in the dark again. */
  forget(scene: string): RoomAnswer<{ ok: true }> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    this.sql.exec("DELETE FROM seen WHERE scene = ?", scene);
    this.memory.clear();
    return { ok: true, value: { ok: true } };
  }
  /** What these characters' tokens see of a scene; nothing when it takes no eyes. */
  private inSight(scene: SceneRow, whose: Whose): Look | undefined {
    const s = this.sight(scene.id);
    if (!s.on) return undefined;
    const one = whose === "screen" ? this.through() : undefined;
    const key = `${scene.id} ${whose === "screen" ? `screen ${one ?? ""}` : s.shared ? `shared ${whose.join()}` : whose.join()}`;
    const had = this.looks.get(key);
    if (had) return had;
    const eyes = this.eyes.at(scene.id, `${this.wallsEdition(scene.id)} ${this.groundEdition(scene.id)}`, scene, () => {
      const w = this.walls(scene.id);
      return w.ok ? w.value.walls : [];
    }, gridOf(scene.grid).size, this.zones(scene.id));
    const feet = this.feet(scene.id);
    const tokens = this.tokensOf(scene.id);
    const cell = gridOf(scene.grid).size;
    // One that hides still sees, for its own player.
    const sees = (t: Token) => (one ? t.id === one : !!t.character && (whose === "screen" ? !t.hidden : whose.includes(ownerOf(t.character)) || (s.shared && !t.hidden)));
    const viewers = tokens.filter((t) => sees(t) && !isThing(t.character)).map((t) => ({ x: t.x, y: t.y, ...statureOf({ ...this.standing(t), ground: feet(t.x, t.y, t.size) }, cell), ...sensesOf(t.character ? this.vitals(t.character)?.senses : t.senses, cell, t.size) }));
    const set = this.lights(scene.id);
    // What a hidden creature carries would give it away.
    const glows = [...(set.ok ? set.value.lights : []).filter((l) => !l.off).map((l) => ({ g: l, at: glowing(l, l, cell, lampSet(l.height, cell, feet(l.x, l.y))) })), ...tokens.flatMap((t) => (t.glow && !t.hidden && !t.ethereal ? [{ g: t.glow, at: glowing(t.glow, t, cell, lampHeld({ ...t, ground: feet(t.x, t.y, t.size) }, cell), t.size) }] : []))];
    const look = new Look(eyes, viewers, glows.filter((x) => !x.g.darkness).map((x) => x.at), s.ambient, glows.filter((x) => x.g.darkness).map((x) => ({ x: x.at.x, y: x.at.y, radius: x.at.bright })));
    this.looks.set(key, look);
    return look;
  }
  /** A token as it stands: up in the air, or flat on the ground. */
  private standing<T extends Token>(t: T): T & { prone: boolean } {
    return { ...t, prone: isProne(t.character ? this.vitals(t.character)?.conditions : t.monster ? this.fight()?.order.find((e) => e.key === t.monster)?.conditions : undefined) };
  }
  private vitals(character: string): Vitals | undefined {
    const text = this.rows<{ vitals: string | null }>("SELECT vitals FROM people WHERE character = ?", character)[0]?.vitals;
    const v = text ? Vitals.safeParse(JSON.parse(text)) : undefined;
    return v?.success ? v.data : undefined;
  }
  private seenBy(scene: SceneRow, who: string): Seen {
    const key = `${scene.id} ${who}`;
    let s = this.memory.get(key);
    if (!s) {
      const r = this.rows<{ bits: ArrayBuffer }>("SELECT bits FROM seen WHERE scene = ? AND who = ?", scene.id, who)[0];
      s = r ? unpackBits(scene, new Uint8Array(r.bits)) : seenOf(scene);
      if (this.memory.size > 20) this.memory.clear();
      this.memory.set(key, s);
    }
    return s;
  }
  private who(scene: string, email: string) {
    if (email === "the screen") return email;
    return this.sight(scene).shared ? "the party" : email;
  }
  /** What a player sees now, with what they've seen when they remember it; and whether it's other than before. None: no eyes needed. */
  lookAround(email: string, characters: Whose): { scene: string; bits: string; more: boolean } | undefined {
    const id = this.shown();
    const row = id ? this.scene(id) : undefined;
    const look = row && this.inSight(row, characters);
    if (!row || !look) return undefined;
    const who = this.who(row.id, email);
    const was = this.seenBy(row, who);
    // Without memory there's only what they see now: the rest of the map isn't theirs any more, on the screen or off it.
    const { memory } = this.sight(row.id);
    const seen = memory ? was : seenOf(row);
    let more = look.mark(seen);
    if (!memory) {
      more = seen.bits.some((b, i) => b !== was.bits[i]) ? 1 : 0;
      this.memory.set(`${row.id} ${who}`, seen);
    }
    const bits = packBits(seen);
    if (more) this.sql.exec("INSERT OR REPLACE INTO seen (scene, who, bits) VALUES (?, ?, ?)", row.id, who, bits.buffer);
    return { scene: row.id, bits: toText(bits), more: more > 0 };
  }
  blocks(id: string, small: boolean, at: { x: number; y: number }[], email: string): ArrayBuffer | null {
    const m = this.map(id);
    const shown = this.shown();
    const row = shown ? this.scene(shown) : undefined;
    if (!m || !row || row.map !== id || !this.sight(row.id).on || at.length > (small ? MINIS_AT_ONCE : FULL_AT_ONCE)) return null;
    const seen = this.seenBy(row, this.who(row.id, email));
    const c = this.coverRow(row.id);
    const cover = c.on ? fromText(m, c.states) : undefined;
    const size = tilesAt(m.width, m.height, 0);
    const out: (TileOf & { body: Uint8Array })[] = [];
    for (const { x, y } of at) {
      if (x >= size.across || y >= size.down || !blockSeen(seen, x, y)) continue;
      const i = tileIndex(m, { z: 0, x, y });
      // Of one the cover cuts there's only what's left of it, at its own size.
      const is = c.on ? (cover?.[i] ?? COVERED) : OPEN;
      if (is === COVERED || (small && is !== OPEN)) continue;
      const r = small ? this.rows<{ body: ArrayBuffer }>("SELECT body FROM minis WHERE key = ?", tileKey(m.num, 0, x, y))[0] : is === OPEN ? this.rows<{ body: ArrayBuffer }>("SELECT body FROM tiles WHERE key = ?", tileKey(m.num, 0, x, y))[0] : this.cutTile(row.id, i, c.edition);
      if (r) out.push({ z: small ? MINI_Z : 0, x, y, body: new Uint8Array(r.body) });
    }
    return out.length ? (packTiles(out).buffer as ArrayBuffer) : null;
  }
  private cutTile(scene: string, tile: number, edition: number) {
    return this.rows<{ type: string; body: ArrayBuffer }>("SELECT type, body FROM cut_tiles WHERE scene = ? AND tile = ? AND edition <= ? ORDER BY edition DESC LIMIT 1", scene, tile, edition)[0];
  }
  /** A door as a body to be seen: standing on whatever ground is there. */
  private doorway(scene: SceneRow, p: { x: number; y: number }) {
    const [cell, g] = [gridOf(scene.grid).size, this.feet(scene.id)(p.x, p.y)];
    return { over: 0, up: feetToPx(g, cell), top: feetToPx(g + DOOR_FEET, cell) };
  }
  /** A door tried by a player. Not one they see: nothing happens, and nothing is said. */
  tryDoor(characters: string[], id: string, open: boolean): "done" | "locked" | undefined {
    const shown = this.shown();
    const row = shown ? this.scene(shown) : undefined;
    const look = row && this.inSight(row, characters);
    const door = look && this.eyes.doors((p) => look.sees(p, this.doorway(row, p))).find((d) => d.id === id);
    if (!row || !door || !!door.open === open) return undefined;
    if (door.locked) return "locked";
    return this.changeWalls(row.id, { remove: [], put: [{ ...door, open }] }).ok ? "done" : undefined;
  }

  // ---- What's covered ----

  private coverRow(scene: string): { on: boolean; edition: number; shapes: string; states: string } {
    const r = this.rows<{ is_on: number; edition: number; shapes: string; states: string }>("SELECT is_on, edition, shapes, states FROM covers WHERE scene = ?", scene)[0];
    return r ? { on: !!r.is_on, edition: r.edition, shapes: r.shapes, states: r.states } : { on: false, edition: 0, shapes: "[]", states: "" };
  }
  coverEdition(scene: string): number {
    return this.rows<{ edition: number }>("SELECT edition FROM covers WHERE scene = ?", scene)[0]?.edition ?? 0;
  }
  /** The shapes over the scene the players see; none: nothing of it is covered. */
  private coveredBy(scene: string): Shape[] | undefined {
    const c = this.coverRow(scene);
    return c.on ? (JSON.parse(c.shapes) as Shape[]) : undefined;
  }
  cover(scene: string): RoomAnswer<Fog> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    const c = this.coverRow(scene);
    return { ok: true, value: { ...c, shapes: JSON.parse(c.shapes) as Shape[] } };
  }
  /** Cut tiles for the next edition: nobody gets them until it's all here (changeCover). */
  coverTiles(scene: string, edition: number, first: boolean, batch: Uint8Array): RoomAnswer<{ added: number }> {
    const s = this.scene(scene);
    if (!s) return { ok: false, error: "not-found" };
    const now = this.coverEdition(scene);
    const tiles = unpackTiles(batch);
    if (edition !== now + 1 || !tiles) return { ok: false, error: "bad-request" };
    const kept: [number, string, Uint8Array][] = [];
    for (const t of tiles) {
      const at = t.z < levelsOf(s.width, s.height) ? tilesAt(s.width, s.height, t.z) : { across: 0, down: 0 };
      const type = imageType(t.body);
      if (!type || t.x >= at.across || t.y >= at.down) return { ok: false, error: "bad-request" };
      kept.push([tileIndex(s, t), type, t.body]);
    }
    // What's left of one given up on isn't this one's.
    if (first) this.sql.exec("DELETE FROM cut_tiles WHERE scene = ? AND edition > ?", scene, now);
    for (const [tile, type, body] of kept) this.sql.exec("INSERT OR REPLACE INTO cut_tiles (scene, tile, edition, type, body) VALUES (?, ?, ?, ?, ?)", scene, tile, edition, type, body.slice().buffer);
    return { ok: true, value: { added: kept.length } };
  }
  changeCover(scene: string, c: FogChange): RoomAnswer<{ ok: true }> {
    const s = this.scene(scene);
    if (!s) return { ok: false, error: "not-found" };
    const now = this.coverEdition(scene);
    const states = fromText(s, c.states);
    if (c.edition !== now || !states) return { ok: false, error: "bad-request" };
    if (!c.drew) this.sql.exec("DELETE FROM cut_tiles WHERE scene = ? AND edition > ?", scene, now);
    const have = this.rows<{ tile: number; edition: number }>("SELECT tile, edition FROM cut_tiles WHERE scene = ?", scene);
    const newest = new Map<number, number>();
    for (const h of have) newest.set(h.tile, Math.max(h.edition, newest.get(h.tile) ?? 0));
    // Every cut tile it speaks of is here, and all of the new ones came.
    const cut = states.reduce<number[]>((all, b, i) => (b > OPEN ? [...all, i] : all), []);
    if (have.filter((h) => h.edition === now + 1).length !== c.drew || cut.some((i) => !newest.has(i))) return { ok: false, error: "incomplete" };
    for (const h of have) if (states[h.tile]! <= OPEN || newest.get(h.tile) !== h.edition) this.sql.exec("DELETE FROM cut_tiles WHERE scene = ? AND tile = ? AND edition = ?", scene, h.tile, h.edition);
    this.sql.exec("INSERT OR REPLACE INTO covers (scene, is_on, edition, shapes, states) VALUES (?, ?, ?, ?, ?)", scene, c.on ? 1 : 0, now + 1, JSON.stringify(c.shapes), toText(states));
    return { ok: true, value: { ok: true } };
  }

  // ---- What the players see ----

  /** The scene the players see now (none: they wait). */
  shown(): string | null {
    const id = this.rows<{ value: string | null }>("SELECT value FROM state WHERE key = 'shown'")[0]?.value ?? null;
    return id && this.scene(id) ? id : null;
  }
  show(scene: string | null): RoomAnswer<{ ok: true }> {
    if (scene !== null && !this.scene(scene)) return { ok: false, error: "not-found" };
    this.sql.exec("INSERT OR REPLACE INTO state (key, value) VALUES ('shown', ?)", scene);
    return { ok: true, value: { ok: true } };
  }
  /** The companion's combat as last heard (none: no combat). */
  fight(): Fight | null {
    const text = this.rows<{ value: string | null }>("SELECT value FROM state WHERE key = 'fight'")[0]?.value;
    const f = text ? Fight.safeParse(JSON.parse(text)) : undefined;
    return f?.success ? f.data : null;
  }
  /**
   * A token of a monster in the combat goes by the combat's name for it, as it is now: under another name, under
   * another still, or revealed. One the DM named otherwise keeps that. `was`: the names it had till now.
   */
  private named(t: TokenData, f = this.fight(), was: Fight | null = null): TokenData {
    if (!t.monster || t.character) return t;
    const of = (x: Fight | null) => x?.order.find((e) => e.key === t.monster);
    const now = of(f);
    if (!now) return t;
    const cut = (name: string) => name.trim().slice(0, LABEL_MAX).trim();
    const its = [now, of(was)].flatMap((e) => (e ? [e.name, ...(e.trueName ? [e.trueName] : [])] : [])).map(cut);
    return t.label === null || its.includes(t.label) ? { ...t, label: cut(now.name) } : t;
  }
  /** Whether it's news, and whether tokens changed their names with it. */
  setFight(f: Fight | null): false | { tokens: boolean } {
    const text = f && JSON.stringify(f);
    if ((this.rows<{ value: string | null }>("SELECT value FROM state WHERE key = 'fight'")[0]?.value ?? null) === text) return false;
    const was = this.fight();
    this.sql.exec("INSERT OR REPLACE INTO state (key, value) VALUES ('fight', ?)", text);
    const up = f?.order.find((e) => e.key === f.turn);
    // The last character on the map to have had a turn: the shared screen stays with them while the monsters act.
    // Someone else's turn: what was picked on the shared screen was for the one before.
    if (this.screen().turn && (f?.id !== was?.id || f?.turn !== was?.turn || f?.round !== was?.round)) this.pick(null);
    const on = this.tokens(this.shown() ?? "");
    if (!f || (up?.kind === "pc" && on.ok && on.value.tokens.some((t) => t.character === up.characterId))) this.sql.exec("INSERT OR REPLACE INTO state (key, value) VALUES ('last', ?)", up?.characterId ?? null);
    let tokens = false;
    // In every scene: one waiting in the next room too.
    if (f)
      for (const r of this.monsterTokens()) {
        const { id, face: _, ...t } = r;
        const now = this.named(t, f, was);
        if (now.label === t.label) continue;
        this.sql.exec("UPDATE tokens SET data = ? WHERE id = ?", JSON.stringify(now), id);
        tokens = true;
      }
    return { tokens };
  }
  private monsterTokens(): Token[] {
    return this.rows<{ id: string; data: string }>("SELECT id, data FROM tokens WHERE json_extract(data, '$.monster') IS NOT NULL").flatMap((r) => this.readToken(r));
  }
  /** The combat for one player. `seen`: the tokens on their screen. */
  seenFight(whose: Whose, seen: SeenToken[]): SeenFight | null {
    const f = this.fight();
    if (!f) return null;
    const shown = this.shown();
    const here = shown ? this.tokens(shown) : undefined;
    const on = here?.ok ? here.value.tokens : [];
    // In any scene: one waiting hidden in the next room isn't given away by its turn.
    const monsters = this.monsterTokens();
    const told = f.order.filter((e) => {
      const its = e.kind === "monster" ? monsters.filter((t) => t.monster === e.key) : [];
      return !its.length || its.some((t) => !t.hidden && (!t.ethereal || seen.some((x) => x.id === t.id)));
    });
    const turn = told.findIndex((e) => e.key === f.turn);
    return {
      round: f.round,
      begun: f.turn !== null,
      turn: turn < 0 ? null : turn,
      order: told.map((e) => {
        const its = on.filter((t) => isOf(e, t));
        const who = e.characterId ?? e.summoner;
        const pack = its.length > 1 && e.kind === "summon" ? its.filter((t) => seen.some((x) => x.id === t.id)).map((t) => t.id) : [];
        return { name: e.name, monster: e.kind === "monster", mine: !!who && whose !== "screen" && whose.includes(who), ...(e.kind === "summon" ? { beside: true } : {}), ...(e.after ? { after: true } : {}), ...(pack.length ? { pack } : {}), init: e.init, ...(e.out ? { out: true } : {}), ...(e.health ? { health: e.health } : {}), token: its.find((t) => seen.some((x) => x.id === t.id))?.id ?? null, ...(whose === "screen" ? { eyes: its.find((t) => this.lends(t))?.id ?? null } : {}) };
      }),
    };
  }
  setNames(names: Record<string, string>) {
    const had = new Map(this.rows<{ character: string; name: string | null }>("SELECT character, name FROM people").map((r) => [r.character, r.name]));
    for (const [id, name] of Object.entries(names)) if (had.get(id) !== name) this.sql.exec("INSERT INTO people (character, name) VALUES (?, ?) ON CONFLICT(character) DO UPDATE SET name = excluded.name", id, name);
  }
  namesOf(characters: string[]): string[] {
    return characters.flatMap((c) => this.rows<{ name: string | null }>("SELECT name FROM people WHERE character = ?", c).flatMap((r) => r.name ?? []));
  }
  /** Numbers told by the DM's browser; whether any is news. */
  setVitals(of: Record<string, Vitals>): boolean {
    let news = false;
    for (const [id, v] of Object.entries(of).slice(0, 200)) {
      const text = JSON.stringify(v);
      if (this.rows<{ vitals: string | null }>("SELECT vitals FROM people WHERE character = ?", id)[0]?.vitals === text) continue;
      this.sql.exec("INSERT INTO people (character, vitals) VALUES (?, ?) ON CONFLICT(character) DO UPDATE SET vitals = excluded.vitals", id, text);
      for (const r of this.rows<{ id: string; scene: string; data: string }>("SELECT id, scene, data FROM tokens WHERE json_extract(data, '$.character') = ?", id)) {
        const { id: token, face: _, ...t } = this.readToken(r)[0] ?? { id: "", face: undefined };
        const now = token ? this.asBig(t as TokenData, r.scene) : t;
        if (now !== t) this.sql.exec("UPDATE tokens SET data = ? WHERE id = ?", JSON.stringify(now), token);
      }
      news = true;
    }
    return news;
  }
  /** The table as one player sees it: the scene shown, its tokens that aren't hidden, theirs marked. */
  table(whose: Whose): { scene: SeenScene | null; tokens: SeenToken[]; doors: SeenDoor[]; through?: string | null; picked?: boolean; party?: { token: string; name: string }[]; areas: SeenArea[] } {
    const id = this.shown();
    if (!id) return { scene: null, tokens: [], doors: [], areas: [] };
    const row = this.scene(id)!;
    const { map, grid } = sceneOut(row);
    const look = this.inSight(row, whose);
    const cover = this.coverRow(id);
    const over = this.coveredBy(id);
    const people = new Map(this.rows<{ character: string; name: string | null; vitals: string | null }>("SELECT character, name, vitals FROM people").map((r) => [r.character, r]));
    const all = this.tokens(id);
    const feet = this.feet(id);
    const through = whose === "screen" ? (this.through() ?? null) : undefined;
    /** Which side each is on, for whom an aura is: said to nobody. */
    const sides = new Map<string, Pick<Standing, "side" | "down">>();
    const seen = (all.ok ? all.value.tokens : []).flatMap((t): SeenToken[] => {
      const mine = whose !== "screen" && !!t.character && whose.includes(ownerOf(t.character));
      // The shared screen, seeing through all of the party, has each of them, as each has their own.
      const own = mine || t.id === through || (through === null && !!t.character && !t.hidden);
      const it = this.standing(t);
      const real = !!look && tokenInSight(look.real, grid.size, it);
      if (!own && (t.hidden || (t.ethereal && !(look && tokenInSight(look.beyond, grid.size, it))) || (over && !tokenOpen(over, grid.size, t)) || (look && !tokenInSight(look.sees, grid.size, it)))) return [];
      const who = t.character ? people.get(t.character) : undefined;
      const vitals = who?.vitals ? Vitals.omit({ senses: true, auras: true, ...(mine || whose === "screen" ? {} : { speeds: true as const }) }).safeParse(JSON.parse(who.vitals)) : undefined;
      const monster = t.monster ? this.fight()?.order.find((e) => e.key === t.monster) : undefined;
      const invisible = t.invisible || (vitals?.success && vitals.data.invisible) || (!t.character && unseen(monster));
      // Truesight's: the form behind the form. Said to nobody else, not even that there's one.
      const form = real && !own && t.truly?.as === "form" ? t.truly : undefined;
      const faint: Faint | undefined = t.hidden ? "hidden" : t.ethereal ? "ethereal" : real && t.truly?.as === "illusion" ? "illusion" : invisible && !(look && !own && tokenInSight(look.feels, grid.size, it)) ? "invisible" : undefined;
      const auras = auraTo(t) !== "all" ? [] : t.character ? (this.vitals(t.character)?.auras ?? []) : aurasOfSpells([...(monster?.effects ?? []), monster?.concentration]);
      const clings = t.hidden || form ? [] : clingSigns(monster?.effects, false);
      sides.set(t.id, { side: t.character ? "hero" : monster ? "foe" : undefined, down: monster?.hp === 0 });
      return [{ id: t.id, ...(isThing(t.character) ? { floats: driftFor(t.character)!.feet } : {}), x: t.x, y: t.y, size: t.size, rotation: t.rotation, ...(mine ? { sheet: isThing(t.character) ? ownerOf(t.character!) : t.character! } : {}), image: form?.image ?? t.image, color: t.color, shape: t.shape, ...(t.height ? { height: t.height } : {}), ...(feet(t.x, t.y, t.size) ? { ground: feet(t.x, t.y, t.size) } : {}), name: (form && (form.name || monster?.trueName)) || t.label || who?.name || "Creature", mine, ...(vitals?.success ? { vitals: vitals.data } : {}), ...(faint ? { faint } : {}), ...(t.shares && t.character ? { shares: true } : {}), ...(auras.length ? { auras } : {}), ...(clings.length ? { clings } : {}) }];
    });
    const things = new Set((all.ok ? all.value.tokens : []).flatMap((t) => (isThing(t.character) ? [t.id] : [])));
    const inside = seen.some((t) => t.auras) ? within(seen.filter((t) => !things.has(t.id)).map((t) => ({ ...t, ...sides.get(t.id) })), grid, this.diagonals()) : {};
    const tokens = seen.map((t) => (inside[t.id] ? { ...t, within: inside[t.id]! } : t));
    const doors = (look ? this.eyes.doors((p) => look.sees(p, this.doorway(row, p))) : []).filter((d) => !over || openAt(over, (d.points[0]![0] + d.points.at(-1)![0]) / 2, (d.points[0]![1] + d.points.at(-1)![1]) / 2));
    return {
      scene: { id, map, grid, cover: cover.on ? cover.states : null, sight: look?.told() ?? null, memory: this.sight(id).memory },
      tokens,
      doors: doors.map((d) => ({ id: d.id, ax: d.points[0]![0], ay: d.points[0]![1], bx: d.points.at(-1)![0], by: d.points.at(-1)![1], open: !!d.open })),
      areas: this.seenAreas(id, tokens, whose),
      ...(through === undefined ? {} : { through, picked: this.picked() !== undefined, party: (all.ok ? all.value.tokens : []).flatMap((t) => (t.character ? [{ token: t.id, name: t.label || people.get(t.character)?.name || "Creature" }] : [])) }),
    };
  }
  /**
   * How far everyone is from a character or a monster, on the scene the players see; for the DM, on whichever scene
   * they stand. `characters`: whose eyes (none: the DM's). One they don't see isn't told, nor is anything from one.
   */
  near(from: string, characters: string[] | null): Record<string, { feet: number; up?: number }> | null {
    const who = (t: Token) => t.character ?? t.monster ?? undefined;
    const on = (scene: string | null): Token[] => {
      const all = scene ? this.tokens(scene) : undefined;
      return all?.ok ? all.value.tokens : [];
    };
    const shown = this.shown();
    let scene = shown;
    if (characters === null && !on(shown).some((t) => who(t) === from)) scene = this.rows<{ scene: string; data: string; id: string }>("SELECT id, scene, data FROM tokens").find((r) => this.readToken(r).some((t) => who(t) === from))?.scene ?? null;
    const row = scene ? this.scene(scene) : undefined;
    if (!scene || !row) return null;
    const seen = characters === null ? undefined : new Set(this.table(characters).tokens.map((t) => t.id));
    const here = on(scene).filter((t) => who(t) && (!seen || seen.has(t.id)));
    const starts = here.filter((t) => who(t) === from);
    if (!starts.length) return null;
    const { grid } = sceneOut(row);
    const spot = (t: Token) => ({ x: t.x, y: t.y, size: t.size, ...(t.height ? { height: t.height } : {}) });
    const out: Record<string, { feet: number; up?: number }> = {};
    for (const t of here) {
      const id = who(t)!;
      if (id === from) continue;
      for (const s of starts) {
        const m = measure(grid, this.diagonals(), [spot(s), spot(t)]);
        if (out[id] && out[id].feet <= m.whole) continue;
        out[id] = { feet: m.whole, ...(m.up ? { up: m.up } : {}) };
      }
    }
    return out;
  }
  /**
   * Who stands in the area of a caster's spell, where they see it: on the scene the players see; for the DM, where the
   * caster stands. One that's hidden is never told, not even to the DM's pages: a list of targets is no place for it.
   */
  caught(from: string, spell: string, characters: string[] | null): CaughtIn | null {
    const who = (t: Token) => t.character ?? t.monster ?? undefined;
    const on = (scene: string | null): Token[] => {
      const all = scene ? this.tokens(scene) : undefined;
      return all?.ok ? all.value.tokens : [];
    };
    const shown = this.shown();
    const by = castKey(from, spell);
    const has = (scene: string | null) => on(scene).some((t) => who(t) === from) || (scene !== null && ((a) => a.ok && a.value.areas.some((x) => x.by === by))(this.areas(scene)));
    const scene = has(shown) ? shown : characters === null ? (this.rows<{ scene: string; data: string; id: string }>("SELECT id, scene, data FROM tokens").find((r) => this.readToken(r).some((t) => who(t) === from))?.scene ?? null) : null;
    const row = scene ? this.scene(scene) : undefined;
    if (!scene || !row) return null;
    const eyes = characters === null ? undefined : new Set(this.table(characters).tokens.map((t) => t.id));
    const all = on(scene);
    const here = all.filter((t) => who(t) && (!t.hidden || (characters === null && from.startsWith("m:"))) && !(t.character && isThing(t.character)) && (!eyes || eyes.has(t.id)));
    const areas = this.areas(scene);
    const its = (areas.ok ? areas.value.areas : []).filter((a) => a.by === by && (characters === null || !from.startsWith("m:") || seenBy(a, characters)));
    const ids = (list: Token[]) => [...new Set(list.map((t) => who(t)!))];
    const spot = (t: Token) => ({ id: t.id, x: t.x, y: t.y, size: t.size, ...(t.height ? { height: t.height } : {}) });
    const cell = sceneOut(row).grid.size;
    const inside = new Set(its.flatMap((a) => touched(a, [...here, ...all.filter((t) => t.id === a.on && !here.includes(t))].map(spot), cell).flatMap((t) => (t.how === "in" ? [t.id] : []))));
    return { seen: ids(here), ...(its.length ? { inside: ids(here.filter((t) => inside.has(t.id))) } : {}) };
  }
  /** How the players' shared screen sees. */
  screen(): Screen {
    const text = this.rows<{ value: string | null }>("SELECT value FROM state WHERE key = 'screen'")[0]?.value;
    const s = text ? Screen.safeParse(JSON.parse(text)) : undefined;
    return s?.success ? s.data : SCREEN;
  }
  setScreen(s: Screen): RoomAnswer<{ ok: true }> {
    this.sql.exec("INSERT OR REPLACE INTO state (key, value) VALUES ('screen', ?)", JSON.stringify(s));
    this.pick(null);
    return { ok: true, value: { ok: true } };
  }
  /** How the campaign counts squares. */
  diagonals(): Diagonals {
    const d = Diagonals.safeParse(this.rows<{ value: string | null }>("SELECT value FROM state WHERE key = 'diagonals'")[0]?.value);
    return d.success ? d.data : "five";
  }
  setDiagonals(how: Diagonals): RoomAnswer<{ ok: true }> {
    this.sql.exec("INSERT OR REPLACE INTO state (key, value) VALUES ('diagonals', ?)", how);
    return { ok: true, value: { ok: true } };
  }
  // ---- Movement in a turn ----

  /** Whether it's counted at all: yes, until the DM turns it off. */
  counting(): boolean {
    return this.rows<{ value: string | null }>("SELECT value FROM state WHERE key = 'counting'")[0]?.value !== "off";
  }
  setCounting(on: boolean): RoomAnswer<{ ok: true }> {
    this.sql.exec("INSERT OR REPLACE INTO state (key, value) VALUES ('counting', ?)", on ? "on" : "off");
    return { ok: true, value: { ok: true } };
  }
  /** This turn, by a name of its own (none: no combat has begun). */
  private turnNow(): string | undefined {
    const f = this.fight();
    return f?.turn ? `${f.id} ${f.round} ${f.turn}` : undefined;
  }
  /** Only of the one whose turn it is: what others do meanwhile isn't out of their own next turn's movement. */
  private itsTurn(t: Token): boolean {
    const f = this.fight();
    const e = f?.turn ? f.order.find((x) => x.key === f.turn) : undefined;
    // What floats is moved on its caster's turn.
    return !!e && (isOf(e, t) || (isThing(t.character) && isOf(e, { character: ownerOf(t.character!) })));
  }
  private waysKept(): Record<string, Way> {
    const turn = this.turnNow();
    const text = turn && this.rows<{ value: string | null }>("SELECT value FROM state WHERE key = 'ways'")[0]?.value;
    if (!text) return {};
    const kept = JSON.parse(text) as { turn: string; of: unknown };
    const of = kept.turn === turn ? z.record(Way).safeParse(kept.of) : undefined;
    return of?.success ? of.data : {};
  }
  private keepWay(id: string, way: Way) {
    this.sql.exec("INSERT OR REPLACE INTO state (key, value) VALUES ('ways', ?)", JSON.stringify({ turn: this.turnNow(), of: { ...this.waysKept(), [id]: way } }));
  }
  /** The ways of this turn. One that stands elsewhere than its last step was put there (it grew, say): that's free. */
  ways(): Record<string, Way> {
    if (!this.counting()) return {};
    return Object.fromEntries(
      Object.entries(this.waysKept()).flatMap(([id, w]) => {
        const t = this.token(id);
        return t && this.itsTurn(t) ? [[id, this.upTo(w, t)]] : [];
      }),
    );
  }
  private stop(t: Token): Stop {
    return stopAt(t, this.feet(this.sceneOf(t.id))(t.x, t.y, t.size));
  }
  private upTo(w: Way, t: Token): Way {
    const last = w.stops.at(-1)!;
    if (Math.hypot(last.x - t.x, last.y - t.y) < 1 && (last.height ?? 0) === (t.height ?? 0)) return w;
    return { ...w, stops: [...w.stops.slice(-(STOPS_MAX - 1)), { ...this.stop(t), free: true }] };
  }
  /** A player's: their own alone. Where a monster came from isn't theirs to know. */
  waysOf(whose: Whose): Record<string, Way> {
    return Object.fromEntries(
      Object.entries(this.ways()).filter(([id]) => {
        const t = this.token(id);
        // The shared screen shows the heroes' ways, whoever's.
        return !!t?.character && (whose === "screen" ? !t.hidden : whose.includes(ownerOf(t.character)));
      }),
    );
  }
  /** The ways of this turn on a scene, with what they climbed by the land as it is till now. */
  private walkedBefore(scene: string, land: Land) {
    const { grid } = sceneOut(this.scene(scene)!);
    for (const [id, w] of Object.entries(this.waysKept())) if (this.sceneOf(id) === scene) this.keepWay(id, { ...w, stops: settledWay(grid, this.diagonals(), w.stops, land, this.token(id)?.size) });
  }
  /** It moved, by someone's hand. `free`: it was moved, against its will. */
  private stepped(was: Token, now: Token, free = false) {
    if (!this.counting() || !this.itsTurn(now)) return;
    const w = this.waysKept()[now.id];
    const way: Way = w ? this.upTo(w, was) : { stops: [this.stop(was)], dash: 0 };
    const [before, last] = [way.stops.at(-2), way.stops.at(-1)!];
    const step: Stop = { ...this.stop(now), ...(free ? { free: true } : way.how ? { how: way.how } : {}) };
    const same = (a: Stop, b: Stop) => Math.hypot(a.x - b.x, a.y - b.y) < 1;
    // Higher and higher, five feet at a time: one step.
    const rising = !free && before && !last.free && same(before, last) && same(last, step) && last.how === step.how;
    const stops = [...(rising ? way.stops.slice(0, -1) : way.stops), step];
    // Past what's kept, it's counted from further on; nobody walks so many steps in a turn.
    this.keepWay(now.id, { ...way, stops: stops.slice(-STOPS_MAX) });
  }
  /** What someone does about a token's movement; whether there was anything to do. */
  way(id: string, act: WayDo): boolean {
    const t = this.token(id);
    if (!t || !this.counting() || !this.itsTurn(t)) return false;
    const kept = this.waysKept()[id];
    const w: Way = kept ? this.upTo(kept, t) : { stops: [this.stop(t)], dash: 0 };
    const last = w.stops.at(-1)!;
    if (act.do === "dash") this.keepWay(id, { ...w, dash: act.dash });
    else if (act.do === "how") {
      const { how: _, ...rest } = w;
      this.keepWay(id, { ...rest, ...(act.how ? { how: act.how } : {}) });
    } else if (act.do === "calm") {
      const { calm: _, ...rest } = w;
      this.keepWay(id, { ...rest, ...(act.calm ? { calm: true } : {}) });
    } else if (act.do === "again") this.keepWay(id, { ...w, stops: [this.stop(t)], dash: 0 });
    else if (w.stops.length < 2) return false;
    else if (act.do === "free") {
      const { free, ...step } = last;
      this.keepWay(id, { ...w, stops: [...w.stops.slice(0, -1), free ? step : { ...step, free: true }] });
    } else {
      const to = w.stops.at(-2)!;
      const { id: _, height: __, face: ___, ...data } = t;
      this.sql.exec("UPDATE tokens SET data = ? WHERE id = ?", JSON.stringify({ ...data, x: to.x, y: to.y, ...(to.height ? { height: to.height } : {}) }), id);
      this.keepWay(id, { ...w, stops: w.stops.slice(0, -1) });
    }
    return true;
  }
  /** Whether the shared screen may see through a token: a character's, or a creature's that players may know of. */
  private lends(t: Token): boolean {
    return !!t.character || (!t.hidden && !t.ethereal);
  }
  /** Picked on the shared screen itself: a token of the scene shown, or all of the party (none: nothing picked). */
  private picked(): string | undefined {
    const of = this.rows<{ value: string | null }>("SELECT value FROM state WHERE key = 'eyes'")[0]?.value ?? undefined;
    if (!of || of === "all") return of;
    const on = this.tokens(this.shown() ?? "");
    return on.ok && on.value.tokens.some((t) => t.id === of && this.lends(t)) ? of : undefined;
  }
  /** See through this one, on the shared screen, till the next turn (with none by turns: till another is picked). */
  pick(of: string | null) {
    if ((this.rows<{ value: string | null }>("SELECT value FROM state WHERE key = 'eyes'")[0]?.value ?? null) !== of) this.sql.exec("INSERT OR REPLACE INTO state (key, value) VALUES ('eyes', ?)", of);
  }
  /** Whose eyes the shared screen sees through now: a token of the scene shown (none: all of the party's). */
  private through(): string | undefined {
    const picked = this.picked();
    if (picked) return picked === "all" ? undefined : picked;
    const scene = this.shown();
    const all = scene ? this.tokens(scene) : undefined;
    const on = all?.ok ? all.value.tokens : [];
    const of = (character: string | null | undefined) => (character ? on.find((t) => t.character === character)?.id : undefined);
    const s = this.screen();
    const otherwise = s.who === "all" ? undefined : of(s.who);
    const f = s.turn ? this.fight() : null;
    const now = f?.order.find((e) => e.key === f.turn);
    if (!now) return otherwise;
    const last = () => of(this.rows<{ value: string | null }>("SELECT value FROM state WHERE key = 'last'")[0]?.value) ?? otherwise;
    if (now.kind === "pc") return of(now.characterId) ?? last();
    if (now.kind === "summon") return now.members?.map(of).find(Boolean) ?? of(now.summoner) ?? last();
    if (s.monsters === "who") return otherwise;
    // One that's hidden isn't given away by its eyes.
    return (s.monsters === "own" ? on.find((t) => t.monster === now.key && !t.hidden && !t.ethereal)?.id : undefined) ?? last();
  }
  private sceneOf(token: string): string | undefined {
    return this.rows<{ scene: string }>("SELECT scene FROM tokens WHERE id = ?", token)[0]?.scene;
  }
  /** Whether a token is on this person's screen; dragged to `to`, whether it's still in sight there. */
  // ---- E8: what's seen of what happens ----

  private readonly groups = new Map<string, string>();
  /** A name for those of one spell that says nothing: whose it is may be hidden. */
  private one(of: string): string {
    if (this.groups.size > 200) this.groups.clear();
    if (!this.groups.has(of)) this.groups.set(of, crypto.randomUUID());
    return this.groups.get(of)!;
  }
  /**
   * What someone sees of an attack, a save or a spell cast, on the scene before them (none: nothing of it). Only of
   * those they see: a bolt from the dark comes from nowhere, one at a hidden creature goes nowhere.
   */
  fxFor(v: { dm: boolean; characters: string[]; look: string | null; screen?: true | undefined }, s: Omit<Struck, "to" | "kind"> & { to?: string; kind: Struck["kind"] | "cast" | "heal" | "power" }): Fx | undefined {
    const id = v.dm ? v.look : this.shown();
    const row = id ? this.scene(id) : undefined;
    if (!id || !row) return undefined;
    const cell = gridOf(row.grid).size;
    const all = this.tokens(id);
    const real = all.ok ? all.value.tokens : [];
    const seen = v.dm ? undefined : new Set(this.table(v.screen ? "screen" : v.characters).tokens.map((t) => t.id));
    const of = (who: string | undefined) => (who ? real.filter((t) => (t.character ?? t.monster) === who) : []);
    // The weapon strikes from where it floats, when it's there.
    const weapon = s.spell === "spell:spiritual-weapon" && s.kind === "attack" ? of(besideId(s.from, WEAPON)) : [];
    const [froms, tos] = [weapon.length ? weapon : of(s.from), of(s.to)];
    // Several tokens for one: the two nearest each other.
    const pairs = froms.flatMap((f) => tos.map((t) => [f, t] as const)).sort(([a, b], [c, d]) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - d.x, c.y - d.y));
    const [from, to] = pairs[0] ?? [froms[0], tos[0]];
    const mark = (t: Token | undefined) => (t && (!seen || seen.has(t.id)) ? { x: t.x, y: t.y, size: t.size } : undefined);
    const [a, b] = [mark(from), mark(to)];
    const known = lookOf(s);
    const group = this.one(`${s.from} ${s.what}`);
    if (s.kind === "cast") return a && { group: s.id, act: "cast", look: known.look, from: a };
    if (s.kind === "power") return a && { group: s.id, act: "power", ...powerOf(s.what), from: a };
    if (s.kind === "heal") return a && { group: s.id, act: "land", look: "heal", to: a };
    // The blow itself was seen already.
    if (!b || s.kind === "burn") return undefined;
    const target = { ...b, ...(s.well === false ? { off: true } : {}) };
    if (s.kind === "flair") return { group: s.id, act: s.flair ?? "sneak", look: s.flair === "smite" ? (known.look === "blade" || known.look === "arrow" || known.look === "magic" ? "radiant" : known.look) : "dark", tier: s.tier ?? 1, ...(a ? { from: a } : {}), to: target };
    if (s.kind === "darts") return { group: s.id, act: "bolt", look: "force", ...(a ? { from: a } : {}), to: target, many: s.many ?? 3 };
    if (s.kind === "attack") return { group: s.id, act: (s.melee && !s.ranged) || weapon.length ? "strike" : "bolt", look: known.look, ...(s.crit ? { crit: true } : s.fumble ? { fumble: true } : {}), ...(a ? { from: a } : {}), to: target };
    if (!s.made) return { group: `${s.id} land`, act: "land", look: known.look, to: target };
    // Set down on the map already, where they may see it: that's where it goes off.
    const areas = this.areas(id);
    const area = (areas.ok ? areas.value.areas : []).find((x) => (!x.on || x.mid) && bare(x.label ?? "").toLowerCase() === s.what.toLowerCase() && (v.dm || x.aim || seenBy(x, v.screen ? undefined : v.characters)));
    const feet = (n: number) => (n / 5) * cell;
    return {
      group,
      act: "burst",
      look: known.look,
      ...(a && s.from !== s.to ? { from: a } : {}),
      to: target,
      shape: area?.shape === "sphere" || area?.shape === "cylinder" ? "sphere" : (known.shape ?? "each"),
      ...(area && (area.shape === "sphere" || area.shape === "cylinder") ? { place: ((on) => ({ x: on?.x ?? area.x, y: on?.y ?? area.y }))(area.on ? real.find((t) => t.id === area.on) : undefined), reach: feet(area.size) } : { ...(known.self && a ? { place: { x: a.x, y: a.y } } : {}), ...(known.feet ? { reach: feet(known.feet) } : {}) }),
    };
  }
  sees(v: { dm: boolean; characters: string[]; look: string | null; screen?: true | undefined }, id: string, to?: { x: number; y: number }): boolean {
    const scene = this.sceneOf(id);
    if (!scene) return false;
    if (v.dm) return v.look === scene;
    if (scene !== this.shown()) return false;
    const whose: Whose = v.screen ? "screen" : v.characters;
    // As their view was told to them: hidden, invisible, ethereal and all.
    if (!this.table(whose).tokens.some((t) => t.id === id)) return false;
    const t = this.token(id)!;
    if (!to || (whose !== "screen" && t.character && whose.includes(ownerOf(t.character)))) return true;
    const row = this.scene(scene)!;
    const cell = gridOf(row.grid).size;
    const over = this.coveredBy(scene);
    const look = this.inSight(row, whose);
    const there = this.standing({ ...t, ...to });
    return (!over || tokenOpen(over, cell, there)) && (!look || tokenInSight(t.ethereal ? look.beyond : look.sees, cell, there));
  }
  /** The DM moves any; a player, a character of theirs that they see. */
  mayMove(v: { dm: boolean; characters: string[]; look: string | null }, id: string): boolean {
    const t = this.token(id);
    return !!t && (v.dm || (this.sees(v, id) && !!t.character && v.characters.includes(ownerOf(t.character))));
  }

  /** The character of a player's own that a token of theirs stands for. */
  characterOf(v: { dm: boolean; characters: string[]; look: string | null }, id: string): string | undefined {
    return !v.dm && this.mayMove(v, id) ? (this.token(id)?.character ?? undefined) : undefined;
  }

  /** Pictures no token and no character's look uses go, a day after they came (one may be on its way to a token). */
  private dropImages() {
    this.sql.exec("DELETE FROM images WHERE created_at < ? AND id NOT IN (SELECT image FROM tokens WHERE image IS NOT NULL) AND id NOT IN (SELECT image FROM looks WHERE image IS NOT NULL) AND id NOT IN (SELECT json_extract(data, '$.truly.image') FROM tokens WHERE json_extract(data, '$.truly.image') IS NOT NULL) AND id NOT IN (SELECT image FROM links) AND id NOT IN (SELECT json_extract(data, '$.base') FROM faces WHERE json_extract(data, '$.base') IS NOT NULL)", this.now() - DAY);
  }
  private readToken(r: { id: string; data: string }): Token[] {
    // Kept beside it, never in it.
    const { face: _, ...data } = JSON.parse(r.data) as { face?: unknown };
    const t = TokenData.safeParse(data);
    if (!t.success) return [];
    const face = this.rows<{ token: string; data: string }>("SELECT token, data FROM faces").find((f) => f.token === r.id);
    return [{ id: r.id, ...t.data, ...(face ? { face: Face.parse(JSON.parse(face.data)) } : {}) }];
  }
  private token(id: string): Token | undefined {
    return this.rows<{ id: string; data: string }>("SELECT id, data FROM tokens WHERE id = ?", id).flatMap((r) => this.readToken(r))[0];
  }
  private hasImage(id: string | null): boolean {
    return id === null || this.rows("SELECT id FROM images WHERE id = ?", id).length > 0;
  }
  /** A token that goes by its character's size, at that size (the same one when there's nothing to change). */
  private asBig(t: TokenData, scene: string): TokenData {
    if (!followsSize(t)) return t;
    const text = this.rows<{ vitals: string | null }>("SELECT vitals FROM people WHERE character = ?", t.character)[0]?.vitals;
    const v = text ? Vitals.safeParse(JSON.parse(text)) : undefined;
    if (!v?.success || !v.data.size || v.data.size === t.size) return t;
    const now = { ...t, ...resized(gridOf(this.scene(scene)!.grid), t, v.data.size), fixed: false };
    // Bigger, it may stand on higher ground beside it; smaller, on lower.
    const feet = this.feet(scene);
    const { height: had = 0, ...rest } = now;
    const height = settled(had, feet(t.x, t.y, t.size), feet(now.x, now.y, now.size));
    return { ...rest, ...(height ? { height } : {}) };
  }
  /** How a character's token looks now, kept for the next one. */
  private remember({ character, image, color, shape, size, fixed }: TokenData) {
    // A summoned one never comes back as itself: its next has another id.
    if (character && !besideRef(character)?.startsWith("s.")) this.sql.exec("INSERT OR REPLACE INTO looks (character, image, data) VALUES (?, ?, ?)", character, image, JSON.stringify({ image, color, shape, size, fixed }));
  }
  tokens(scene: string): RoomAnswer<{ tokens: Token[] }> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    return { ok: true, value: { tokens: this.rows<{ id: string; data: string }>("SELECT id, data FROM tokens WHERE scene = ? ORDER BY created_at, rowid", scene).flatMap((r) => this.readToken(r)) } };
  }
  addToken(scene: string, token: NewToken): RoomAnswer<Token> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    if (this.rows<{ n: number }>("SELECT COUNT(*) AS n FROM tokens WHERE scene = ?", scene)[0]!.n >= TOKENS_MAX) return { ok: false, error: "too-many" };
    const look = token.character ? this.rows<{ data: string }>("SELECT data FROM looks WHERE character = ?", token.character)[0] : undefined;
    // One that goes by its character's size starts from one square, the place it was given; it grows from there.
    const kept = look ? (JSON.parse(look.data) as { fixed?: boolean }) : {};
    // Set down on the ground, unless it's said to be up in the air.
    const height = token.height ?? this.feet(scene)(token.x, token.y, token.size);
    const t = TokenData.safeParse({ ...PLAIN_TOKEN, ...kept, ...(kept.fixed === false ? { size: 1 } : {}), ...token, ...(height ? { height } : {}) });
    if (!t.success || !this.hasImage(t.data.image) || !this.hasImage(t.data.truly?.image ?? null)) return { ok: false, error: "bad-request" };
    const id = crypto.randomUUID();
    const made = this.named(this.asBig(t.data, scene));
    this.sql.exec("INSERT INTO tokens (id, scene, image, data, created_at) VALUES (?, ?, ?, ?, ?)", id, scene, made.image, JSON.stringify(made), this.now());
    this.remember(made);
    return { ok: true, value: { id, ...made } };
  }
  changeToken(id: string, { face, pushed, ...change }: TokenChange): RoomAnswer<Token> {
    const was = this.token(id);
    if (!was) return { ok: false, error: "not-found" };
    const { id: _, face: had, ...now } = was;
    if (face?.base && !this.hasImage(face.base)) return { ok: false, error: "bad-request" };
    const t = TokenData.safeParse({ ...now, ...change });
    if (!t.success || !this.hasImage(t.data.image) || !this.hasImage(t.data.truly?.image ?? null)) return { ok: false, error: "bad-request" };
    const feet = this.feet(this.sceneOf(id));
    // The ground carries whoever stands on it, up a hill and down again.
    if (!("height" in change)) t.data.height = settled(was.height ?? 0, feet(was.x, was.y, was.size), feet(t.data.x, t.data.y, t.data.size));
    if (!t.data.height) delete t.data.height;
    if (t.data.speed == null) delete t.data.speed;
    if (!t.data.shares) delete t.data.shares;
    // A beam that's carried turns the way its bearer goes.
    const { glow } = t.data;
    if (glow?.angle && glow.angle < 360 && !("glow" in change) && Math.hypot(t.data.x - was.x, t.data.y - was.y) > 1) t.data.glow = { ...glow, direction: towards(was, t.data) };
    const sized = "character" in change || "fixed" in change ? this.asBig(t.data, this.sceneOf(id)!) : t.data;
    const data = "monster" in change || "label" in change ? this.named(sized) : sized;
    this.sql.exec("UPDATE tokens SET image = ?, data = ? WHERE id = ?", t.data.image, JSON.stringify(data), id);
    // A move says nothing new about its looks.
    if (["image", "color", "shape", "size", "fixed", "character"].some((k) => k in change)) this.remember(data);
    // Another size moves its middle, not itself.
    if (!("size" in change) && !("fixed" in change) && (Math.hypot(data.x - was.x, data.y - was.y) >= 1 || (data.height ?? 0) !== (was.height ?? 0))) this.stepped(was, { id, ...data }, !!pushed);
    if (face) this.sql.exec("INSERT OR REPLACE INTO faces (token, data) VALUES (?, ?)", id, JSON.stringify(face));
    else if (face === null) this.sql.exec("DELETE FROM faces WHERE token = ?", id);
    if ("image" in change || "truly" in change) this.dropImages();
    const wears = face === undefined ? had : face;
    return { ok: true, value: { id, ...data, ...(wears ? { face: wears } : {}) } };
  }
  deleteToken(id: string): RoomAnswer<{ ok: true }> {
    if (!this.rows("SELECT id FROM tokens WHERE id = ?", id).length) return { ok: false, error: "not-found" };
    // What went with it goes with it.
    const scene = this.sceneOf(id)!;
    if (this.rows("SELECT id FROM areas WHERE bearer = ?", id).length) {
      this.sql.exec("DELETE FROM areas WHERE bearer = ?", id);
      this.areasChanged(scene);
    }
    const its = this.token(id)?.character;
    this.sql.exec("DELETE FROM tokens WHERE id = ?", id);
    // The numbers of one beside a character are kept only while it's on a map.
    if (its && besideRef(its) && !this.rows("SELECT id FROM tokens WHERE json_extract(data, '$.character') = ?", its).length) this.sql.exec("DELETE FROM people WHERE character = ?", its);
    this.sql.exec("DELETE FROM faces WHERE token = ?", id);
    this.dropImages();
    return { ok: true, value: { ok: true } };
  }
  addImage(body: Uint8Array): RoomAnswer<{ image: string }> {
    const type = imageType(body);
    if (!type || body.length > IMAGE_BYTES) return { ok: false, error: "bad-request" };
    const id = crypto.randomUUID();
    this.sql.exec("INSERT INTO images (id, type, body, created_at) VALUES (?, ?, ?, ?)", id, type, body.slice().buffer, this.now());
    return { ok: true, value: { image: id } };
  }
  links(): { links: Record<string, string> } {
    return { links: Object.fromEntries(this.rows<{ link: string; image: string }>("SELECT link, image FROM links").map((r) => [r.link, r.image])) };
  }
  keepLink({ link, image }: NewLink): RoomAnswer<{ ok: true }> {
    if (!this.hasImage(image)) return { ok: false, error: "bad-request" };
    this.sql.exec("INSERT OR REPLACE INTO links (link, image) VALUES (?, ?)", link, image);
    return { ok: true, value: { ok: true } };
  }
  image(id: string, dm: boolean, whose: Whose = []): { type: string; body: ArrayBuffer } | null {
    const shown = this.rows<{ id: string }>("SELECT id FROM pictures WHERE id = ?", id).length > 0;
    if (shown) {
      // A handout's: only to those who have it.
      if (!dm && !this.handoutsOf(whose).some((h) => h.picture?.id === id)) return null;
      return this.rows<{ type: string; body: ArrayBuffer }>("SELECT type, body FROM pictures WHERE id = ?", id)[0] ?? null;
    }
    // A player's: only one on a token they see.
    if (!dm && !this.table(whose).tokens.some((t) => t.image === id)) return null;
    return this.rows<{ type: string; body: ArrayBuffer }>("SELECT type, body FROM images WHERE id = ?", id)[0] ?? null;
  }
  /** All of them, the newest first, without their words. Those in the trash too: nobody has one of those. */
  handouts(): Handout[] {
    return this.rows<{ id: string; data: string; created_at: number; folder: string | null; tags: string | null; starred: number | null; template: number | null; edition: number | null; edited_at: number | null; trashed_at: number | null; secret: string | null; links: string | null; secret_links: string | null }>(
      "SELECT h.id, h.data, h.created_at, p.folder, p.tags, p.starred, p.template, p.edition, p.edited_at, p.trashed_at, s.id AS secret, p.links, s.links AS secret_links FROM handouts h LEFT JOIN pages p ON p.id = h.id LEFT JOIN secrets s ON s.id = h.id ORDER BY h.created_at DESC, h.rowid DESC",
    ).flatMap((r) => {
      const h = HandoutData.safeParse(JSON.parse(r.data));
      if (!h.success) return [];
      const { text, ...of } = h.data;
      return [{ id: r.id, ...of, words: !!text.trim(), folder: r.folder, tags: r.tags ? (JSON.parse(r.tags) as string[]) : [], starred: !!r.starred, template: !!r.template, edition: r.edition ?? 0, edited: r.edited_at ?? r.created_at, trashed: r.trashed_at, secret: !!r.secret, links: [...new Set([r.links, r.secret_links].flatMap((l) => (l ? (JSON.parse(l) as string[]) : [])))] }];
    });
  }
  /** Those a player has to look at; the shared screen, only what's everyone's. Named one by one: nothing else of it goes along. */
  handoutsOf(whose: Whose): SeenHandout[] {
    // Their edition counts the words they may read: that the DM's writing secret notes doesn't show either.
    // Its links are those of the words alone too, and only to what they have.
    const own = new Map(this.rows<{ id: string; read_edition: number; links: string | null; given_at: number | null; created_at: number }>("SELECT h.id, h.created_at, p.read_edition, p.links, p.given_at FROM handouts h LEFT JOIN pages p ON p.id = h.id").map((r) => [r.id, r]));
    const theirs = this.handouts().filter(({ to, trashed }) => trashed === null && (to === "all" || (to && whose !== "screen" && to.some((c) => whose.includes(c)))));
    const has = new Set(theirs.map((h) => h.id));
    return theirs.map(({ id, name, picture, words }) => {
      const o = own.get(id);
      return { id, name, picture, words, edition: o?.read_edition ?? 0, given: o?.given_at ?? o?.created_at ?? 0, links: o?.links ? (JSON.parse(o.links) as string[]).filter((l) => has.has(l)) : [] };
    });
  }
  folders(): Folder[] {
    return this.rows<Folder>("SELECT id, name, parent FROM folders ORDER BY name, id");
  }
  private textOf(id: string): string | undefined {
    const r = this.rows<{ data: string }>("SELECT data FROM handouts WHERE id = ?", id)[0];
    const h = r && HandoutData.safeParse(JSON.parse(r.data));
    return h?.success ? h.data.text : undefined;
  }
  /** Its words, for a player who has it or for the DM. The secret notes aren't even read here. */
  words(id: string, whose: Whose | null): RoomAnswer<SeenPage> {
    const theirs = whose === null ? undefined : this.handoutsOf(whose);
    if (theirs && !theirs.some((h) => h.id === id)) return { ok: false, error: "not-found" };
    const text = this.textOf(id);
    if (text === undefined) return { ok: false, error: "not-found" };
    const r = this.rows<{ doc: string; edition: number; read_edition: number }>("SELECT doc, edition, read_edition FROM pages WHERE id = ?", id)[0];
    const doc = r && readDoc(JSON.parse(r.doc));
    // Written before the journal, or by an older version since: its plain words are what counts.
    const as = doc && plain(doc).slice(0, HANDOUT_TEXT) === text ? doc : docOf(text);
    return { ok: true, value: { edition: (whose === null ? r?.edition : r?.read_edition) ?? 0, doc: theirs ? this.followed(as, new Set(theirs.map((h) => h.id))) : as } };
  }
  /** A player's copy: a link to what they haven't got is plain words, and one to a heading that isn't there now leads to the page. */
  private followed(doc: Doc, has: Set<string>): Doc {
    const headings = new Map<string, string[]>();
    const of = (id: string) => {
      const known = headings.get(id);
      if (known) return known;
      const w = this.words(id, null);
      const found = w.ok ? headingsOf(w.value.doc) : [];
      headings.set(id, found);
      return found;
    };
    return relinked(doc, ({ id, at }) => (has.has(id) ? { id, ...(at && of(id).includes(at) ? { at } : {}) } : undefined));
  }
  /** The DM's alone. */
  page(id: string): RoomAnswer<Page> {
    const w = this.words(id, null);
    if (!w.ok) return w;
    const s = this.rows<{ doc: string }>("SELECT doc FROM secrets WHERE id = ?", id)[0];
    return { ok: true, value: { ...w.value, secret: (s && readDoc(JSON.parse(s.doc))) ?? EMPTY } };
  }
  /** Every one that isn't in the trash, whole, some at a time: for a backup. */
  pagesFrom(from: number): { pages: { id: string; page: Page }[]; next: number | null } {
    const ids = this.handouts().filter((h) => h.trashed === null).map((h) => h.id);
    const pages: { id: string; page: Page }[] = [];
    let size = 0;
    for (const id of ids.slice(from)) {
      const p = this.page(id);
      if (p.ok) pages.push({ id, page: p.value });
      size += p.ok ? JSON.stringify(p.value).length : 0;
      if (pages.length >= 100 || size > 2_000_000) break;
    }
    return { pages, next: from + pages.length < ids.length && pages.length ? from + pages.length : null };
  }
  /** Keeps its words, unless they've been saved from somewhere else since. */
  savePage(id: string, { edition, doc, secret }: PageSave): RoomAnswer<{ edition: number }> {
    const had = this.words(id, null);
    if (!had.ok) return had;
    if (had.value.edition !== edition) return { ok: false, error: "changed" };
    this.ownPage(id, had.value);
    this.keepPage(id, doc ?? had.value.doc, edition + 1);
    if (doc) {
      const { data } = this.rows<{ data: string }>("SELECT data FROM handouts WHERE id = ?", id)[0]!;
      this.sql.exec("UPDATE handouts SET data = ? WHERE id = ?", JSON.stringify({ ...(JSON.parse(data) as HandoutData), text: plain(doc).slice(0, HANDOUT_TEXT) }), id);
    }
    if (secret) this.keepSecret(id, secret);
    return { ok: true, value: { edition: edition + 1 } };
  }
  /** One of before the journal has no row of its own yet. */
  private ownPage(id: string, { doc, edition }: SeenPage) {
    if (!this.rows("SELECT id FROM pages WHERE id = ?", id).length) this.keepPage(id, doc, edition);
  }
  private keepPage(id: string, doc: Doc, edition: number) {
    this.sql.exec("INSERT INTO pages (id, doc, plain, edition, read_edition, edited_at, links) VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?6) ON CONFLICT (id) DO UPDATE SET read_edition = read_edition + (doc <> excluded.doc), doc = excluded.doc, plain = excluded.plain, edition = excluded.edition, edited_at = excluded.edited_at, links = excluded.links", id, JSON.stringify(doc), plain(doc), edition, this.now(), JSON.stringify(linksIn(doc)));
  }
  private keepSecret(id: string, doc: Doc) {
    if (isEmpty(doc)) this.sql.exec("DELETE FROM secrets WHERE id = ?", id);
    else this.sql.exec("INSERT OR REPLACE INTO secrets (id, doc, plain, links) VALUES (?, ?, ?, ?)", id, JSON.stringify(doc), plain(doc), JSON.stringify(linksIn(doc)));
  }
  /** Those with every word of `q`: in the name first, then in the words. `whose` (none: the DM): only among their own, and never in the DM's notes. `who`: that player's own pages too (null: every player's, for the DM). */
  search(q: string, whose: Whose | null, who?: string | null): Hit[] {
    const list: (Pick<Handout, "id" | "name"> & { tags?: string[] })[] = whose === null ? this.handouts().filter((h) => h.trashed === null) : this.handoutsOf(whose);
    const words = new Map(this.rows<{ id: string; plain: string }>("SELECT id, plain FROM pages").map((r) => [r.id, r.plain]));
    const notes = whose === null ? new Map(this.rows<{ id: string; plain: string }>("SELECT id, plain FROM secrets").map((r) => [r.id, r.plain])) : undefined;
    const own = who === undefined ? [] : this.rows<{ id: string; name: string; plain: string }>("SELECT id, name, plain FROM notes WHERE trashed_at IS NULL AND (?1 IS NULL OR who = ?1) ORDER BY edited_at DESC", who);
    const ORDER = ["name", "tag", "words", "secret"];
    return list
      .flatMap((h): Hit[] => {
        for (const [where, text] of [["name", h.name], ["tag", h.tags?.join(" ") ?? ""], ["words", words.get(h.id) ?? this.textOf(h.id) ?? ""], ["secret", notes?.get(h.id) ?? ""]] as const) {
          const bit = findIn(text, q);
          if (bit !== undefined) return [{ id: h.id, where, bit: where === "words" || where === "secret" ? bit : "" }];
        }
        return [];
      })
      .concat(
        own.flatMap((n): Hit[] => {
          if (findIn(n.name, q) !== undefined) return [{ id: n.id, where: "name", bit: "" }];
          const bit = findIn(n.plain, q);
          return bit === undefined ? [] : [{ id: n.id, where: "words", bit }];
        }),
      )
      .sort((a, b) => ORDER.indexOf(a.where) - ORDER.indexOf(b.where))
      .slice(0, 100);
  }
  /** A player's own pages, those in their trash too; `who` null, for the DM: everyone's but those, and whose each is. */
  notes(who: string | null): Note[] {
    return this.rows<{ id: string; who: string; names: string; name: string; links: string; edition: number; edited_at: number; trashed_at: number | null; words: number }>(
      "SELECT id, who, names, name, links, edition, edited_at, trashed_at, edition > 0 AS words FROM notes WHERE who = ?1 OR (?1 IS NULL AND trashed_at IS NULL) ORDER BY edited_at DESC",
      who,
    ).map((n) => ({ id: n.id, name: n.name, edition: n.edition, edited: n.edited_at, words: !!n.words, links: JSON.parse(n.links) as string[], trashed: n.trashed_at, ...(who === null ? { by: n.names || n.who } : {}) }));
  }
  /** Its words: for whoever wrote it, or for the DM (`who` null) while it isn't thrown away. */
  note(id: string, who: string | null): RoomAnswer<SeenPage> {
    const n = this.rows<{ doc: string; edition: number }>("SELECT doc, edition FROM notes WHERE id = ?1 AND (who = ?2 OR (?2 IS NULL AND trashed_at IS NULL))", id, who)[0];
    return n ? { ok: true, value: { edition: n.edition, doc: readDoc(JSON.parse(n.doc)) ?? EMPTY } } : { ok: false, error: "not-found" };
  }
  addNote(who: string, names: string, name: string): RoomAnswer<Note> {
    this.sql.exec("DELETE FROM notes WHERE trashed_at < ?", this.now() - TRASH_DAYS * DAY);
    if (this.notes(who).length >= NOTES_MAX) return { ok: false, error: "too-many" };
    const id = crypto.randomUUID();
    this.sql.exec("INSERT INTO notes (id, who, names, name, doc, plain, links, edition, edited_at) VALUES (?, ?, ?, ?, ?, '', '[]', 0, ?)", id, who, names, name, JSON.stringify(EMPTY), this.now());
    return this.ownNote(id, who);
  }
  private ownNote(id: string, who: string): RoomAnswer<Note> {
    const n = this.notes(who).find((x) => x.id === id);
    return n ? { ok: true, value: n } : { ok: false, error: "not-found" };
  }
  saveNote(id: string, who: string, names: string, { edition, doc }: NoteSave): RoomAnswer<{ edition: number }> {
    const had = this.ownNote(id, who);
    if (!had.ok) return had;
    if (had.value.edition !== edition) return { ok: false, error: "changed" };
    this.sql.exec("UPDATE notes SET doc = ?, plain = ?, links = ?, names = ?, edition = ?, edited_at = ? WHERE id = ?", JSON.stringify(doc), plain(doc), JSON.stringify(linksIn(doc)), names, edition + 1, this.now(), id);
    return { ok: true, value: { edition: edition + 1 } };
  }
  changeNote(id: string, who: string, { name, trashed }: NoteChange): RoomAnswer<Note> {
    const had = this.ownNote(id, who);
    if (!had.ok) return had;
    if (name !== undefined) this.sql.exec("UPDATE notes SET name = ? WHERE id = ?", name, id);
    if (trashed !== undefined) this.sql.exec("UPDATE notes SET trashed_at = ? WHERE id = ?", trashed ? (had.value.trashed ?? this.now()) : null, id);
    return this.ownNote(id, who);
  }
  /** For good: only one that's in the trash. */
  deleteNote(id: string, who: string): RoomAnswer<{ ok: true }> {
    const had = this.ownNote(id, who);
    if (had.ok && had.value.trashed === null) return { ok: false, error: "bad-request" };
    this.sql.exec("DELETE FROM notes WHERE id = ? AND who = ?", id, who);
    return { ok: true, value: { ok: true } };
  }
  /** All of them whole, some at a time: for a backup. */
  notesFrom(from: number): { notes: NoteKept[]; next: number | null } {
    const ids = this.rows<{ id: string }>("SELECT id FROM notes WHERE trashed_at IS NULL ORDER BY id").slice(from);
    const notes: NoteKept[] = [];
    let size = 0;
    for (const { id } of ids) {
      const n = this.rows<{ who: string; names: string; name: string; doc: string; edited_at: number }>("SELECT who, names, name, doc, edited_at FROM notes WHERE id = ?", id)[0]!;
      notes.push({ id, who: n.who, by: n.names, name: n.name, doc: readDoc(JSON.parse(n.doc)) ?? EMPTY, edited: n.edited_at });
      size += n.doc.length;
      if (notes.length >= 100 || size > 2_000_000) break;
    }
    return { notes, next: notes.length < ids.length ? from + notes.length : null };
  }
  /** One from a backup, to whoever wrote it: only if it's gone, never over what they have now. */
  noteBack(n: NoteKept): RoomAnswer<{ made: boolean }> {
    if (this.rows("SELECT id FROM notes WHERE id = ?", n.id).length) return { ok: true, value: { made: false } };
    this.sql.exec("INSERT INTO notes (id, who, names, name, doc, plain, links, edition, edited_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)", n.id, n.who, n.by, n.name, JSON.stringify(n.doc), plain(n.doc), JSON.stringify(linksIn(n.doc)), n.edited);
    return { ok: true, value: { made: true } };
  }
  addFolder({ name, parent }: NewFolder): RoomAnswer<Folder> {
    const all = this.folders();
    if (all.length >= FOLDERS_MAX) return { ok: false, error: "too-many" };
    if (parent !== null && !all.some((f) => f.id === parent)) return { ok: false, error: "not-found" };
    const f = { id: crypto.randomUUID(), name, parent };
    this.sql.exec("INSERT INTO folders (id, name, parent) VALUES (?, ?, ?)", f.id, name, parent);
    return { ok: true, value: f };
  }
  changeFolder(id: string, change: FolderChange): RoomAnswer<Folder> {
    const all = this.folders();
    const had = all.find((f) => f.id === id);
    if (!had || (change.parent && !all.some((f) => f.id === change.parent))) return { ok: false, error: "not-found" };
    // Not into itself, nor into one of its own.
    if (change.parent && foldersIn(id, all).includes(change.parent)) return { ok: false, error: "bad-request" };
    const f = { ...had, ...change };
    this.sql.exec("UPDATE folders SET name = ?, parent = ? WHERE id = ?", f.name, f.parent, id);
    return { ok: true, value: f };
  }
  /** What was in it goes one up, folders and all; or into the trash, with everything deeper. */
  deleteFolder(id: string, contents: Contents): RoomAnswer<{ ok: true }> {
    const all = this.folders();
    const had = all.find((f) => f.id === id);
    if (!had) return { ok: false, error: "not-found" };
    if (contents === "up") {
      this.sql.exec("UPDATE pages SET folder = ? WHERE folder = ?", had.parent, id);
      this.sql.exec("UPDATE folders SET parent = ? WHERE parent = ?", had.parent, id);
      this.sql.exec("DELETE FROM folders WHERE id = ?", id);
      return { ok: true, value: { ok: true } };
    }
    const gone = foldersIn(id, all);
    for (const h of this.handouts()) if (h.folder && gone.includes(h.folder)) this.changeHandout(h.id, { ...(h.trashed === null ? { trashed: true } : {}), folder: null });
    for (const f of gone) this.sql.exec("DELETE FROM folders WHERE id = ?", f);
    return { ok: true, value: { ok: true } };
  }
  /** What's been in the trash for long enough goes for good. */
  private emptyTrash() {
    for (const h of this.handouts()) if (h.trashed !== null && h.trashed < this.now() - TRASH_DAYS * DAY) this.forgetHandout(h.id);
  }
  private forgetHandout(id: string) {
    for (const t of ["handouts", "pages", "secrets"]) this.sql.exec(`DELETE FROM ${t} WHERE id = ?`, id);
  }
  /** What's before the players now. */
  before(): Showing | null {
    const text = this.rows<{ value: string | null }>("SELECT value FROM state WHERE key = 'before'")[0]?.value;
    const s = text ? Showing.safeParse(JSON.parse(text)) : undefined;
    return s?.success ? s.data : null;
  }
  putBefore(id: string | null): RoomAnswer<{ ok: true }> {
    if (id !== null && !this.handouts().some((h) => h.id === id && h.to)) return { ok: false, error: "not-found" };
    this.sql.exec("INSERT OR REPLACE INTO state (key, value) VALUES ('before', ?)", id === null ? null : JSON.stringify({ id, at: this.now() }));
    return { ok: true, value: { ok: true } };
  }
  addPicture(body: Uint8Array): RoomAnswer<{ picture: string }> {
    const type = imageType(body);
    if (!type || body.length > PICTURE_BYTES) return { ok: false, error: "bad-request" };
    const id = crypto.randomUUID();
    this.sql.exec("INSERT INTO pictures (id, type, body, created_at) VALUES (?, ?, ?, ?)", id, type, body.slice().buffer, this.now());
    return { ok: true, value: { picture: id } };
  }
  /** Pictures no handout has go, a day after they came (one may be on its way to one). */
  private dropPictures() {
    this.sql.exec("DELETE FROM pictures WHERE created_at < ? AND id NOT IN (SELECT json_extract(data, '$.picture.id') FROM handouts WHERE json_extract(data, '$.picture.id') IS NOT NULL)", this.now() - DAY);
  }
  private hasPicture(h: { picture: Picture | null }): boolean {
    return !h.picture || this.rows("SELECT id FROM pictures WHERE id = ?", h.picture.id).length > 0;
  }
  private entry(id: string): Handout {
    return this.handouts().find((h) => h.id === id)!;
  }
  addHandout({ doc = EMPTY, secret, folder = null, tags = [], starred = false, template = false, ...h }: NewHandout): RoomAnswer<Handout> {
    this.emptyTrash();
    if (this.rows<{ n: number }>("SELECT COUNT(*) AS n FROM handouts")[0]!.n >= HANDOUTS_MAX) return { ok: false, error: "too-many" };
    if (!this.hasPicture(h) || (folder !== null && !this.folders().some((f) => f.id === folder))) return { ok: false, error: "bad-request" };
    const id = crypto.randomUUID();
    this.sql.exec("INSERT INTO handouts (id, data, created_at) VALUES (?, ?, ?)", id, JSON.stringify({ ...h, text: plain(doc).slice(0, HANDOUT_TEXT) } satisfies HandoutData), this.now());
    this.keepPage(id, doc, 1);
    this.file(id, { folder, tags, starred, template });
    if (secret) this.keepSecret(id, secret);
    this.dropPictures();
    return { ok: true, value: this.entry(id) };
  }
  private file(id: string, f: { folder: string | null; tags: string[]; starred: boolean; template: boolean }) {
    this.sql.exec("UPDATE pages SET folder = ?, tags = ?, starred = ?, template = ? WHERE id = ?", f.folder, JSON.stringify([...new Set(f.tags)]), f.starred ? 1 : 0, f.template ? 1 : 0, id);
  }
  changeHandout(id: string, { folder, tags, starred, template, trashed, ...change }: HandoutChange): RoomAnswer<Handout> {
    const had = this.handouts().find((h) => h.id === id);
    if (!had) return { ok: false, error: "not-found" };
    const binned = trashed ?? had.trashed !== null;
    // In the trash it's nobody's.
    if (binned && change.to) return { ok: false, error: "bad-request" };
    const h = HandoutData.safeParse({ name: had.name, picture: had.picture, to: had.to, text: this.textOf(id)!, ...change, ...(binned ? { to: null } : {}) });
    if (!h.success || !this.hasPicture(h.data) || (folder && !this.folders().some((f) => f.id === folder))) return { ok: false, error: "bad-request" };
    this.sql.exec("UPDATE handouts SET data = ? WHERE id = ?", JSON.stringify(h.data), id);
    if ([folder, tags, starred, template, trashed].some((x) => x !== undefined)) {
      this.ownPage(id, { doc: docOf(h.data.text), edition: had.edition });
      this.file(id, { folder: folder === undefined ? had.folder : folder, tags: tags ?? had.tags, starred: starred ?? had.starred, template: template ?? had.template });
      if (trashed !== undefined) this.sql.exec("UPDATE pages SET trashed_at = ? WHERE id = ?", trashed ? (had.trashed ?? this.now()) : null, id);
    }
    if (h.data.to && !had.to) {
      this.ownPage(id, { doc: docOf(h.data.text), edition: had.edition });
      this.sql.exec("UPDATE pages SET given_at = ? WHERE id = ?", this.now(), id);
    }
    if ("picture" in change) this.dropPictures();
    if (!h.data.to && this.before()?.id === id) this.putBefore(null);
    return { ok: true, value: this.entry(id) };
  }
  /** For good: only one that's in the trash. */
  deleteHandout(id: string): RoomAnswer<{ ok: true }> {
    const had = this.handouts().find((h) => h.id === id);
    if (had && had.trashed === null) return { ok: false, error: "bad-request" };
    this.forgetHandout(id);
    this.dropPictures();
    return { ok: true, value: { ok: true } };
  }
  pack(id: string, z: number, px: number, py: number, dm: boolean): { body: ArrayBuffer; keep: boolean } | null {
    const m = this.map(id);
    if (!m || z >= levelsOf(m.width, m.height)) return null;
    const at = tilesAt(m.width, m.height, z);
    const tiles: (TileOf & { body: Uint8Array })[] = [];
    let keep = true;
    for (let y = py * PACK; y < Math.min(at.down, (py + 1) * PACK); y++)
      for (let x = px * PACK; x < Math.min(at.across, (px + 1) * PACK); x++) {
        const t = this.tile(id, z, x, y, dm);
        if (t) tiles.push({ z, x, y, body: new Uint8Array(t.body) });
        if (!t || t.cut) keep = false;
      }
    return tiles.length ? { body: packTiles(tiles).buffer as ArrayBuffer, keep } : null;
  }
  tile(id: string, z: number, x: number, y: number, dm: boolean): { type: string; body: ArrayBuffer; cut?: boolean } | null {
    const m = this.map(id);
    if (!m || z >= levelsOf(m.width, m.height)) return null;
    const at = tilesAt(m.width, m.height, z);
    if (x >= at.across || y >= at.down) return null;
    // A player's: only the map of the scene they see, and of that only what's open.
    if (!dm) {
      const shown = this.shown();
      // With eyes it comes in blocks (above), and no other way.
      if (!shown || this.scene(shown)!.map !== id || this.sight(shown).on) return null;
      const c = this.coverRow(shown);
      if (c.on) {
        const i = tileIndex(m, { z, x, y });
        // Bytes that can't be read: nothing, never all of it.
        const is = fromText(m, c.states)?.[i] ?? COVERED;
        if (is === COVERED) return null;
        if (is !== OPEN) {
          const r = this.cutTile(shown, i, c.edition);
          return r ? { ...r, cut: true } : null;
        }
      }
    }
    return this.rows<{ type: string; body: ArrayBuffer }>("SELECT type, body FROM tiles WHERE key = ?", tileKey(m.num, z, x, y))[0] ?? null;
  }
}

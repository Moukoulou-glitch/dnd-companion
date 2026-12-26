/**
 * A campaign's room: its scenes and maps, in the room's own database (a Durable Object's SQLite). Nothing about a
 * character is kept here. The tiles are here too: one place to keep, count and delete.
 */
import { PACK, packTiles, type TileOf, Grid, IMAGE_BYTES, NO_GRID, PLAIN_TOKEN, TILE_BYTES, TOKENS_MAX, TokenData, followsSize, levelsOf, resized, tileCount, tilesAt, unpackTiles, type NewMap, type NewToken, type Scene, type SceneChange, type Scenes, type Token, type TokenChange } from "../../vtt/src/shared/table";
import { COVERED, OPEN, fromText, tileIndex, toText, tokenOpen, type Fog, type FogChange, type Shape } from "../../vtt/src/shared/fog";
import { WALLS_MAX, Wall, type Walls, type WallsChange } from "../../vtt/src/shared/walls";
import { Vitals, type SeenScene, type SeenToken } from "../../vtt/src/shared/live";

/** The part of a Durable Object's SQL it uses (a stand-in in the tests). */
export interface Sql {
  exec(query: string, ...values: unknown[]): { toArray(): Record<string, unknown>[] };
}
export type RoomAnswer<T> = { ok: true; value: T } | { ok: false; error: "not-found" | "bad-request" | "incomplete" | "too-many" };

/** What the Worker asks of a room. `dm`: whether the DM asks; a player gets only what they may see. */
export interface RoomApi {
  /** Someone sits down: a WebSocket's start, with who it is in x-viewer (the Worker's word). */
  fetch(req: Request): Promise<Response>;
  show(scene: string | null): Promise<RoomAnswer<{ ok: true }>>;
  /** A character of this campaign was saved in the companion. */
  saved(): Promise<void>;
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
  image(id: string, dm: boolean, characters: string[]): Promise<{ type: string; body: ArrayBuffer } | null>;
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

export class RoomStore {
  constructor(
    private readonly sql: Sql,
    private readonly now: () => number = () => Date.now(),
  ) {
    sql.exec("CREATE TABLE IF NOT EXISTS maps (num INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS scenes (id TEXT PRIMARY KEY, name TEXT NOT NULL, map INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)");
    // 2b: rooms from before grids.
    if (!this.rows<{ name: string }>("PRAGMA table_info(scenes)").some((c) => c.name === "grid")) sql.exec("ALTER TABLE scenes ADD COLUMN grid TEXT");
    // 2c: tokens, their pictures, and how each character's token looked last (for the next scene it's put in).
    sql.exec("CREATE TABLE IF NOT EXISTS tokens (id TEXT PRIMARY KEY, scene TEXT NOT NULL, image TEXT, data TEXT NOT NULL, created_at INTEGER NOT NULL)");
    sql.exec("CREATE INDEX IF NOT EXISTS tokens_scene ON tokens (scene)");
    sql.exec("CREATE TABLE IF NOT EXISTS looks (character TEXT PRIMARY KEY, image TEXT, data TEXT NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, type TEXT NOT NULL, body BLOB NOT NULL, created_at INTEGER NOT NULL)");
    // 3a: which scene the players see; characters' names and numbers as last told (the companion's, never changed here).
    sql.exec("CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT)");
    sql.exec("CREATE TABLE IF NOT EXISTS people (character TEXT PRIMARY KEY, name TEXT, vitals TEXT)");
    // 4c: walls, doors and windows, and how many times a scene's have changed.
    sql.exec("CREATE TABLE IF NOT EXISTS walls (scene TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (scene, id))");
    sql.exec("CREATE TABLE IF NOT EXISTS wall_editions (scene TEXT PRIMARY KEY, edition INTEGER NOT NULL)");
    // 3b: what of a scene is covered, and its tiles cut without it (by the DM's browser), by edition.
    sql.exec("CREATE TABLE IF NOT EXISTS covers (scene TEXT PRIMARY KEY, is_on INTEGER NOT NULL, edition INTEGER NOT NULL, shapes TEXT NOT NULL, states TEXT NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS cut_tiles (scene TEXT NOT NULL, tile INTEGER NOT NULL, edition INTEGER NOT NULL, type TEXT NOT NULL, body BLOB NOT NULL, PRIMARY KEY (scene, tile, edition))");
    sql.exec("CREATE TABLE IF NOT EXISTS tiles (key INTEGER PRIMARY KEY, type TEXT NOT NULL, body BLOB NOT NULL)");
  }
  private rows<T>(query: string, ...values: unknown[]): T[] {
    return this.sql.exec(query, ...values).toArray() as T[];
  }
  private map(id: string): MapRow | undefined {
    return this.rows<MapRow>("SELECT * FROM maps WHERE id = ?", id)[0];
  }
  private scene(id: string): SceneRow | undefined {
    return this.rows<SceneRow>(`${SCENES} WHERE s.id = ?`, id)[0];
  }
  private dropMap(num: number) {
    this.sql.exec("DELETE FROM tiles WHERE key >= ? AND key < ?", num * PER_MAP, (num + 1) * PER_MAP);
    this.sql.exec("DELETE FROM maps WHERE num = ?", num);
  }

  scenes(bytes: number): Scenes {
    return { scenes: this.rows<SceneRow>(`${SCENES} ORDER BY s.created_at, s.id`).map(sceneOut), bytes };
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
    this.sql.exec("DELETE FROM tokens WHERE scene = ?", id);
    for (const t of ["covers", "walls", "wall_editions"]) this.sql.exec(`DELETE FROM ${t} WHERE scene = ?`, id);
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
        const { id: token, ...t } = this.readToken(r)[0] ?? { id: "" };
        const now = token ? this.asBig(t as TokenData, r.scene) : t;
        if (now !== t) this.sql.exec("UPDATE tokens SET data = ? WHERE id = ?", JSON.stringify(now), token);
      }
      news = true;
    }
    return news;
  }
  /** The table as one player sees it: the scene shown, its tokens that aren't hidden, theirs marked. */
  table(characters: string[]): { scene: SeenScene | null; tokens: SeenToken[] } {
    const id = this.shown();
    if (!id) return { scene: null, tokens: [] };
    const { map, grid } = sceneOut(this.scene(id)!);
    const cover = this.coverRow(id);
    const over = this.coveredBy(id);
    const people = new Map(this.rows<{ character: string; name: string | null; vitals: string | null }>("SELECT character, name, vitals FROM people").map((r) => [r.character, r]));
    const all = this.tokens(id);
    const tokens = (all.ok ? all.value.tokens : []).flatMap((t): SeenToken[] => {
      const mine = !!t.character && characters.includes(t.character);
      if (t.hidden || (over && !mine && !tokenOpen(over, grid.size, t))) return [];
      const who = t.character ? people.get(t.character) : undefined;
      const vitals = who?.vitals ? Vitals.safeParse(JSON.parse(who.vitals)) : undefined;
      return [{ id: t.id, x: t.x, y: t.y, size: t.size, rotation: t.rotation, image: t.image, color: t.color, shape: t.shape, name: t.label || who?.name || "Creature", mine, ...(vitals?.success ? { vitals: vitals.data } : {}) }];
    });
    return { scene: { id, map, grid, cover: cover.on ? cover.states : null }, tokens };
  }
  private sceneOf(token: string): string | undefined {
    return this.rows<{ scene: string }>("SELECT scene FROM tokens WHERE id = ?", token)[0]?.scene;
  }
  /** Whether a token is on this person's screen; dragged to `to`, whether it's still in sight there. */
  sees(v: { dm: boolean; characters: string[]; look: string | null }, id: string, to?: { x: number; y: number }): boolean {
    const scene = this.sceneOf(id);
    if (!scene) return false;
    if (v.dm) return v.look === scene;
    const t = this.token(id);
    if (!t || t.hidden || scene !== this.shown()) return false;
    if (t.character && v.characters.includes(t.character)) return true;
    const over = this.coveredBy(scene);
    const cell = gridOf(this.scene(scene)!.grid).size;
    return !over || (tokenOpen(over, cell, t) && (!to || tokenOpen(over, cell, { ...t, ...to })));
  }
  /** The DM moves any; a player, a character of theirs that they see. */
  mayMove(v: { dm: boolean; characters: string[]; look: string | null }, id: string): boolean {
    const t = this.token(id);
    return !!t && (v.dm || (this.sees(v, id) && !!t.character && v.characters.includes(t.character)));
  }

  /** Pictures no token and no character's look uses go, a day after they came (one may be on its way to a token). */
  private dropImages() {
    this.sql.exec("DELETE FROM images WHERE created_at < ? AND id NOT IN (SELECT image FROM tokens WHERE image IS NOT NULL) AND id NOT IN (SELECT image FROM looks WHERE image IS NOT NULL)", this.now() - DAY);
  }
  private readToken(r: { id: string; data: string }): Token[] {
    const t = TokenData.safeParse(JSON.parse(r.data));
    return t.success ? [{ id: r.id, ...t.data }] : [];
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
    return { ...t, ...resized(gridOf(this.scene(scene)!.grid), t, v.data.size), fixed: false };
  }
  /** How a character's token looks now, kept for the next one. */
  private remember({ character, image, color, shape, size, fixed }: TokenData) {
    if (character) this.sql.exec("INSERT OR REPLACE INTO looks (character, image, data) VALUES (?, ?, ?)", character, image, JSON.stringify({ image, color, shape, size, fixed }));
  }
  tokens(scene: string): RoomAnswer<{ tokens: Token[] }> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    return { ok: true, value: { tokens: this.rows<{ id: string; data: string }>("SELECT id, data FROM tokens WHERE scene = ? ORDER BY created_at, rowid", scene).flatMap((r) => this.readToken(r)) } };
  }
  addToken(scene: string, token: NewToken): RoomAnswer<Token> {
    if (!this.scene(scene)) return { ok: false, error: "not-found" };
    if (this.rows<{ n: number }>("SELECT COUNT(*) AS n FROM tokens WHERE scene = ?", scene)[0]!.n >= TOKENS_MAX) return { ok: false, error: "too-many" };
    const look = token.character ? this.rows<{ data: string }>("SELECT data FROM looks WHERE character = ?", token.character)[0] : undefined;
    const t = TokenData.safeParse({ ...PLAIN_TOKEN, ...(look ? (JSON.parse(look.data) as object) : {}), ...token });
    if (!t.success || !this.hasImage(t.data.image)) return { ok: false, error: "bad-request" };
    const id = crypto.randomUUID();
    const made = this.asBig(t.data, scene);
    this.sql.exec("INSERT INTO tokens (id, scene, image, data, created_at) VALUES (?, ?, ?, ?, ?)", id, scene, made.image, JSON.stringify(made), this.now());
    this.remember(made);
    return { ok: true, value: { id, ...made } };
  }
  changeToken(id: string, change: TokenChange): RoomAnswer<Token> {
    const was = this.token(id);
    if (!was) return { ok: false, error: "not-found" };
    const { id: _, ...now } = was;
    const t = TokenData.safeParse({ ...now, ...change });
    if (!t.success || !this.hasImage(t.data.image)) return { ok: false, error: "bad-request" };
    const data = "character" in change || "fixed" in change ? this.asBig(t.data, this.sceneOf(id)!) : t.data;
    this.sql.exec("UPDATE tokens SET image = ?, data = ? WHERE id = ?", t.data.image, JSON.stringify(data), id);
    // A move says nothing new about its looks.
    if (["image", "color", "shape", "size", "fixed", "character"].some((k) => k in change)) this.remember(data);
    if ("image" in change) this.dropImages();
    return { ok: true, value: { id, ...data } };
  }
  deleteToken(id: string): RoomAnswer<{ ok: true }> {
    if (!this.rows("SELECT id FROM tokens WHERE id = ?", id).length) return { ok: false, error: "not-found" };
    this.sql.exec("DELETE FROM tokens WHERE id = ?", id);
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
  image(id: string, dm: boolean, characters: string[] = []): { type: string; body: ArrayBuffer } | null {
    // A player's: only one on a token they see.
    if (!dm && !this.table(characters).tokens.some((t) => t.image === id)) return null;
    return this.rows<{ type: string; body: ArrayBuffer }>("SELECT type, body FROM images WHERE id = ?", id)[0] ?? null;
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
      if (!shown || this.scene(shown)!.map !== id) return null;
      const c = this.coverRow(shown);
      if (c.on) {
        const i = tileIndex(m, { z, x, y });
        // Bytes that can't be read: nothing, never all of it.
        const is = fromText(m, c.states)?.[i] ?? COVERED;
        if (is === COVERED) return null;
        if (is !== OPEN) {
          const r = this.rows<{ type: string; body: ArrayBuffer }>("SELECT type, body FROM cut_tiles WHERE scene = ? AND tile = ? AND edition <= ? ORDER BY edition DESC LIMIT 1", shown, i, c.edition)[0];
          return r ? { ...r, cut: true } : null;
        }
      }
    }
    return this.rows<{ type: string; body: ArrayBuffer }>("SELECT type, body FROM tiles WHERE key = ?", tileKey(m.num, z, x, y))[0] ?? null;
  }
}

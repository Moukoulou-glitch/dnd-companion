/**
 * A campaign's room: its scenes and maps, in the room's own database (a Durable Object's SQLite). Nothing about a
 * character is kept here. The tiles are here too: one place to keep, count and delete.
 */
import { Grid, IMAGE_BYTES, NO_GRID, PLAIN_TOKEN, TILE_BYTES, TOKENS_MAX, TokenData, levelsOf, tileCount, tilesAt, unpackTiles, type NewMap, type NewToken, type Scene, type SceneChange, type Scenes, type Token, type TokenChange } from "../../vtt/src/shared/table";

/** The part of a Durable Object's SQL it uses (a stand-in in the tests). */
export interface Sql {
  exec(query: string, ...values: unknown[]): { toArray(): Record<string, unknown>[] };
}
export type RoomAnswer<T> = { ok: true; value: T } | { ok: false; error: "not-found" | "bad-request" | "incomplete" | "too-many" };

/** What the Worker asks of a room. */
export interface RoomApi {
  scenes(): Promise<Scenes>;
  startMap(map: NewMap): Promise<{ map: string }>;
  addTiles(map: string, batch: ArrayBuffer): Promise<RoomAnswer<{ added: number }>>;
  finishMap(map: string): Promise<RoomAnswer<Scene>>;
  changeScene(id: string, change: SceneChange): Promise<RoomAnswer<Scene>>;
  deleteScene(id: string): Promise<RoomAnswer<{ ok: true }>>;
  tile(map: string, z: number, x: number, y: number): Promise<{ type: string; body: ArrayBuffer } | null>;
  tokens(scene: string): Promise<RoomAnswer<{ tokens: Token[] }>>;
  addToken(scene: string, token: NewToken): Promise<RoomAnswer<Token>>;
  changeToken(id: string, change: TokenChange): Promise<RoomAnswer<Token>>;
  deleteToken(id: string): Promise<RoomAnswer<{ ok: true }>>;
  addImage(body: ArrayBuffer): Promise<RoomAnswer<{ image: string }>>;
  image(id: string): Promise<{ type: string; body: ArrayBuffer } | null>;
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
    this.dropImages();
    if (!this.rows("SELECT id FROM scenes WHERE map = ? LIMIT 1", s.map).length) this.dropMap(s.map);
    return { ok: true, value: { ok: true } };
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
  /** How a character's token looks now, kept for the next one. */
  private remember({ character, image, color, shape, size }: TokenData) {
    if (character) this.sql.exec("INSERT OR REPLACE INTO looks (character, image, data) VALUES (?, ?, ?)", character, image, JSON.stringify({ image, color, shape, size }));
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
    this.sql.exec("INSERT INTO tokens (id, scene, image, data, created_at) VALUES (?, ?, ?, ?, ?)", id, scene, t.data.image, JSON.stringify(t.data), this.now());
    this.remember(t.data);
    return { ok: true, value: { id, ...t.data } };
  }
  changeToken(id: string, change: TokenChange): RoomAnswer<Token> {
    const was = this.token(id);
    if (!was) return { ok: false, error: "not-found" };
    const { id: _, ...now } = was;
    const t = TokenData.safeParse({ ...now, ...change });
    if (!t.success || !this.hasImage(t.data.image)) return { ok: false, error: "bad-request" };
    this.sql.exec("UPDATE tokens SET image = ?, data = ? WHERE id = ?", t.data.image, JSON.stringify(t.data), id);
    // A move says nothing new about its looks.
    if (["image", "color", "shape", "size", "character"].some((k) => k in change)) this.remember(t.data);
    if ("image" in change) this.dropImages();
    return { ok: true, value: { id, ...t.data } };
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
  image(id: string): { type: string; body: ArrayBuffer } | null {
    return this.rows<{ type: string; body: ArrayBuffer }>("SELECT type, body FROM images WHERE id = ?", id)[0] ?? null;
  }
  tile(id: string, z: number, x: number, y: number): { type: string; body: ArrayBuffer } | null {
    const m = this.map(id);
    if (!m || z >= levelsOf(m.width, m.height)) return null;
    const at = tilesAt(m.width, m.height, z);
    if (x >= at.across || y >= at.down) return null;
    return this.rows<{ type: string; body: ArrayBuffer }>("SELECT type, body FROM tiles WHERE key = ?", tileKey(m.num, z, x, y))[0] ?? null;
  }
}

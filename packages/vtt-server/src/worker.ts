/** What Cloudflare runs: the tabletop's Worker, and a room for each campaign. */
import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import type { Aimed, Landed, Struck } from "@dnd/vtt-contract";
import type { NewLink, NewMap, NewToken, SceneChange, TokenChange } from "../../vtt/src/shared/table";
import type { AreasChange } from "../../vtt/src/shared/areas";
import type { GroundChange } from "../../vtt/src/shared/ground";
import type { LightsChange } from "../../vtt/src/shared/lights";
import type { Contents, FolderChange, HandoutChange, NewFolder, NewHandout, NoteChange, NoteKept, NoteSave, PageSave } from "../../vtt/src/shared/handouts";
import type { Diagonals } from "../../vtt/src/shared/measure";
import { CLOSED, LIVE_VERSION, type Screen, type Sight } from "../../vtt/src/shared/live";
import type { WallsChange } from "../../vtt/src/shared/walls";
import type { FogChange } from "../../vtt/src/shared/fog";
import type { Env } from "./index";
import { Live, type Seat, type Viewer } from "./live";
import { RoomStore, type RoomApi, type Sql, type Whose } from "./room";

export { default } from "./index";

/** The companion's bell, rung when it saves a character. Reached only through its service binding: no address. */
export class Bell extends WorkerEntrypoint<Env> {
  async saved(campaign: string) {
    await this.env.ROOMS.get(this.env.ROOMS.idFromName(campaign) as never).saved();
  }
  /** Someone's asked something of someone, or answered: a save, a reaction. */
  async asked(campaign: string, landed?: Landed, struck?: Struck, to?: string[]) {
    await this.env.ROOMS.get(this.env.ROOMS.idFromName(campaign) as never).askedOf(landed, struck, to);
  }
  /** How far everyone is from someone, for the companion's own pages. */
  async near(campaign: string, from: string, characters: string[] | null) {
    return this.env.ROOMS.get(this.env.ROOMS.idFromName(campaign) as never).near(from, characters);
  }
  async aimed(campaign: string, what: Aimed) {
    await this.env.ROOMS.get(this.env.ROOMS.idFromName(campaign) as never).aimedOf(what);
  }
  /** Who stands in someone's spell on the map. */
  async caught(campaign: string, from: string, spell: string, characters: string[] | null) {
    return this.env.ROOMS.get(this.env.ROOMS.idFromName(campaign) as never).caught(from, spell, characters);
  }
  async fight(campaign: string) {
    await this.env.ROOMS.get(this.env.ROOMS.idFromName(campaign) as never).fought(campaign);
  }
}

export class Room extends DurableObject<Env> implements RoomApi {
  private readonly store: RoomStore;
  private readonly live: Live;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new RoomStore(this.sqlOf(ctx));
    this.live = new Live(
      this.store,
      () => ctx.getWebSockets().filter((w) => w.readyState === WebSocket.OPEN).map((w) => this.seat(w)),
      async (v) => {
        // A bell may be lost; not for long.
        ctx.waitUntil(this.fought(v.campaign));
        const r = await env.COMPANION.characters(v.email, v.campaign);
        return r.ok ? { characters: v.screen ? [] : r.value.characters.filter((c) => c.mine).map((c) => c.id), names: Object.fromEntries(r.value.characters.map((c) => [c.id, c.name])) } : undefined;
      },
    );
    // Pages from before this version came: a socket outlives the code it was opened with, and they'd go on half told.
    for (const w of ctx.getWebSockets()) if ((w.deserializeAttachment() as { v?: number } | null)?.v !== LIVE_VERSION) w.close(CLOSED.reload, "A new version");
    // Answered without waking the room: an open table costs nothing while nobody does anything.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  /** The room's database (the local tabletop counts what it costs). */
  protected sqlOf(ctx: DurableObjectState): Sql {
    return ctx.storage.sql as unknown as Sql;
  }
  /** Who a socket belongs to is kept with it, so the room may sleep between messages. */
  private seat(socket: WebSocket): Seat & { socket: WebSocket } {
    return {
      socket,
      viewer: socket.deserializeAttachment() as Viewer,
      keep(v) {
        this.viewer = v;
        socket.serializeAttachment({ ...v, v: LIVE_VERSION });
      },
      send: (text) => socket.send(text),
      close: (code, why) => socket.close(code, why),
    };
  }
  override async fetch(req: Request): Promise<Response> {
    const { viewer, names } = JSON.parse(decodeURIComponent(req.headers.get("x-viewer")!)) as { viewer: Viewer; names: Record<string, string> };
    const [theirs, ours] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(ours);
    ours.serializeAttachment({ ...viewer, v: LIVE_VERSION });
    this.store.setNames(names);
    this.live.joined(this.seat(ours));
    // What happened while nobody was here.
    if (Date.now() - this.asked > 5000) this.ctx.waitUntil(this.fought(viewer.campaign));
    return new Response(null, { status: 101, webSocket: theirs });
  }
  override async webSocketMessage(socket: WebSocket, text: string | ArrayBuffer) {
    if (typeof text === "string") await this.live.said(this.seat(socket), socket, text);
  }
  override async webSocketClose(socket: WebSocket, code: number) {
    // 1005 and 1006 are the browser's own words for "no word": they can't be said back.
    socket.close(code === 1005 || code === 1006 ? 1000 : code);
    this.live.left(this.seat(socket));
  }
  override async webSocketError(socket: WebSocket) {
    this.live.left(this.seat(socket));
  }

  /** All of a change or none of it; then everyone at the table sees it. */
  private whole<T>(change: () => T, seen = true): T {
    let r: T;
    try {
      r = this.ctx.storage.transactionSync(change);
    } catch (e) {
      this.store.startOver();
      throw e;
    }
    if (seen) this.live.changed();
    return r;
  }
  async show(scene: string | null) {
    return this.whole(() => this.store.show(scene));
  }
  /** One question at a time, the last one after the last bell: an older answer never lands on a newer one. */
  private asking: Promise<void> | undefined;
  private bells = 0;
  private asked = 0;
  async fought(campaign: string): Promise<void> {
    this.bells++;
    this.asking ??= (async () => {
      try {
        while (this.bells) {
          this.bells = 0;
          this.asked = Date.now();
          const r = await this.env.COMPANION.fight(campaign);
          const news = r.ok && this.whole(() => this.store.setFight(r.value), false);
          // A new name is on its token too: everyone's view, not the order alone.
          if (news) news.tokens ? this.live.changed() : this.live.fought();
        }
      } catch (e) {
        // It stays as last heard; the next bell or the next to sit down asks again.
        console.warn("the companion's combat", e);
      } finally {
        this.bells = 0;
        this.asking = undefined;
      }
    })();
    return this.asking;
  }
  async near(from: string, characters: string[] | null) {
    return this.store.near(from, characters);
  }
  async caught(from: string, spell: string, characters: string[] | null) {
    return this.store.caught(from, spell, characters);
  }
  async aimedOf(what: Aimed) {
    this.live.aimed(what);
  }
  async askedOf(landed?: Landed, struck?: Struck, to?: string[]) {
    this.live.asked(landed, to);
    if (struck) this.live.struck(struck);
  }
  async saved() {
    this.live.saved();
  }
  async addMinis(map: string, batch: ArrayBuffer) {
    return this.whole(() => this.store.addMinis(map, new Uint8Array(batch)), false);
  }
  async sightOf(scene: string) {
    return this.store.sightOf(scene);
  }
  async setSight(scene: string, sight: Sight) {
    return this.whole(() => this.store.setSight(scene, sight));
  }
  async forget(scene: string) {
    return this.whole(() => this.store.forget(scene));
  }
  async blocks(map: string, small: boolean, at: { x: number; y: number }[], email: string) {
    return this.store.blocks(map, small, at, email);
  }
  async areas(scene: string) {
    return this.store.areas(scene);
  }
  async changeAreas(scene: string, change: AreasChange) {
    return this.whole(() => this.store.changeAreas(scene, change));
  }
  async ground(scene: string) {
    return this.store.ground(scene);
  }
  async changeGround(scene: string, change: GroundChange) {
    return this.whole(() => this.store.changeGround(scene, change));
  }
  async lights(scene: string) {
    return this.store.lights(scene);
  }
  async changeLights(scene: string, change: LightsChange) {
    return this.whole(() => this.store.changeLights(scene, change));
  }
  async walls(scene: string) {
    return this.store.walls(scene);
  }
  async changeWalls(scene: string, change: WallsChange) {
    return this.whole(() => this.store.changeWalls(scene, change));
  }
  async cover(scene: string) {
    return this.store.cover(scene);
  }
  async coverTiles(scene: string, edition: number, first: boolean, batch: ArrayBuffer) {
    return this.whole(() => this.store.coverTiles(scene, edition, first, new Uint8Array(batch)), false);
  }
  async changeCover(scene: string, change: FogChange) {
    return this.whole(() => this.store.changeCover(scene, change));
  }
  async scenes() {
    return this.store.scenes(this.ctx.storage.sql.databaseSize);
  }
  async startMap(map: NewMap) {
    return this.whole(() => this.store.startMap(map), false);
  }
  async addTiles(map: string, batch: ArrayBuffer) {
    return this.whole(() => this.store.addTiles(map, new Uint8Array(batch)), false);
  }
  async finishMap(map: string) {
    return this.whole(() => this.store.finishMap(map), false);
  }
  async changeScene(id: string, change: SceneChange) {
    return this.whole(() => this.store.changeScene(id, change));
  }
  async deleteScene(id: string) {
    return this.whole(() => this.store.deleteScene(id));
  }
  async tile(map: string, z: number, x: number, y: number, dm: boolean) {
    return this.store.tile(map, z, x, y, dm);
  }
  async pack(map: string, z: number, x: number, y: number, dm: boolean) {
    return this.store.pack(map, z, x, y, dm);
  }
  async tokens(scene: string) {
    return this.store.tokens(scene);
  }
  async addToken(scene: string, token: NewToken) {
    return this.whole(() => this.store.addToken(scene, token));
  }
  async changeToken(id: string, change: TokenChange) {
    return this.whole(() => this.store.changeToken(id, change));
  }
  async deleteToken(id: string) {
    return this.whole(() => this.store.deleteToken(id));
  }
  async links() {
    return this.store.links();
  }
  async keepLink(l: NewLink) {
    return this.whole(() => this.store.keepLink(l), false);
  }
  async addImage(body: ArrayBuffer) {
    return this.whole(() => this.store.addImage(new Uint8Array(body)), false);
  }
  async handouts() {
    return this.store.handouts();
  }
  async addPicture(body: ArrayBuffer) {
    return this.whole(() => this.store.addPicture(new Uint8Array(body)), false);
  }
  /** A change to what's beside the map: told to everyone, without the map. */
  private handed<T>(change: () => T): T {
    const r = this.whole(change, false);
    this.live.handed();
    return r;
  }
  async folders() {
    return this.store.folders();
  }
  async words(id: string, whose: Whose | null) {
    return this.store.words(id, whose);
  }
  async page(id: string) {
    return this.store.page(id);
  }
  async pagesFrom(from: number) {
    return this.store.pagesFrom(from);
  }
  async search(q: string, whose: Whose | null, who?: string | null) {
    return this.store.search(q, whose, who);
  }
  async note(id: string, who: string | null) {
    return this.store.note(id, who);
  }
  async addNote(who: string, names: string, name: string) {
    return this.handed(() => this.store.addNote(who, names, name));
  }
  async saveNote(id: string, who: string, names: string, n: NoteSave) {
    return this.handed(() => this.store.saveNote(id, who, names, n));
  }
  async changeNote(id: string, who: string, c: NoteChange) {
    return this.handed(() => this.store.changeNote(id, who, c));
  }
  async deleteNote(id: string, who: string) {
    return this.handed(() => this.store.deleteNote(id, who));
  }
  async notesFrom(from: number) {
    return this.store.notesFrom(from);
  }
  async noteBack(n: NoteKept) {
    return this.handed(() => this.store.noteBack(n));
  }
  async savePage(id: string, p: PageSave) {
    return this.handed(() => this.store.savePage(id, p));
  }
  async addFolder(f: NewFolder) {
    return this.handed(() => this.store.addFolder(f));
  }
  async changeFolder(id: string, c: FolderChange) {
    return this.handed(() => this.store.changeFolder(id, c));
  }
  async deleteFolder(id: string, contents: Contents) {
    return this.handed(() => this.store.deleteFolder(id, contents));
  }
  async addHandout(h: NewHandout) {
    return this.handed(() => this.store.addHandout(h));
  }
  async changeHandout(id: string, change: HandoutChange) {
    return this.handed(() => this.store.changeHandout(id, change));
  }
  async deleteHandout(id: string) {
    return this.handed(() => this.store.deleteHandout(id));
  }
  async putBefore(id: string | null) {
    return this.handed(() => this.store.putBefore(id));
  }
  async setDiagonals(how: Diagonals) {
    return this.whole(() => this.store.setDiagonals(how));
  }
  async setCounting(on: boolean) {
    return this.whole(() => this.store.setCounting(on));
  }
  async setScreen(screen: Screen) {
    return this.whole(() => this.store.setScreen(screen));
  }
  async image(id: string, dm: boolean, whose: Whose) {
    return this.store.image(id, dm, whose);
  }
}

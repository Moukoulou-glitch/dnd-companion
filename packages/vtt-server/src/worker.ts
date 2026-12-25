/** What Cloudflare runs: the tabletop's Worker, and a room for each campaign. */
import { DurableObject } from "cloudflare:workers";
import type { NewMap, NewToken, SceneChange, TokenChange } from "../../vtt/src/shared/table";
import type { Env } from "./index";
import { RoomStore, type RoomApi, type Sql } from "./room";

export { default } from "./index";

export class Room extends DurableObject<Env> implements RoomApi {
  private readonly store: RoomStore;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new RoomStore(ctx.storage.sql as unknown as Sql);
  }
  /** All of a change or none of it. */
  private whole<T>(change: () => T): T {
    return this.ctx.storage.transactionSync(change);
  }
  async scenes() {
    return this.store.scenes(this.ctx.storage.sql.databaseSize);
  }
  async startMap(map: NewMap) {
    return this.whole(() => this.store.startMap(map));
  }
  async addTiles(map: string, batch: ArrayBuffer) {
    return this.whole(() => this.store.addTiles(map, new Uint8Array(batch)));
  }
  async finishMap(map: string) {
    return this.whole(() => this.store.finishMap(map));
  }
  async changeScene(id: string, change: SceneChange) {
    return this.whole(() => this.store.changeScene(id, change));
  }
  async deleteScene(id: string) {
    return this.whole(() => this.store.deleteScene(id));
  }
  async tile(map: string, z: number, x: number, y: number) {
    return this.store.tile(map, z, x, y);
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
  async addImage(body: ArrayBuffer) {
    return this.whole(() => this.store.addImage(new Uint8Array(body)));
  }
  async image(id: string) {
    return this.store.image(id);
  }
}

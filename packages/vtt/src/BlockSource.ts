import { blocksUrl } from "./api";
import { FULL_AT_ONCE, MINIS_AT_ONCE, MINI_AT, blocksOf } from "./shared/blocks";
import { COVERED, OPEN } from "./shared/fog";
import { TILE, sizeAt, tilesAt, unpackTiles, type TileOf } from "./shared/table";

type At = { x: number; y: number };
const decode = (body: Uint8Array) => createImageBitmap(new Blob([body as Uint8Array<ArrayBuffer>], { type: "image/webp" }));
/** Pictures put together that are kept, besides the few of the map from afar. */
const KEPT = 80;

/** Asks for blocks a good many at a time: those wanted within a moment of each other go together. */
class Asker {
  private wanted = new Map<string, { at: At; done: ((b: Uint8Array | undefined) => void)[] }>();
  private timer?: ReturnType<typeof setTimeout> | undefined;
  constructor(
    private readonly url: (at: string) => string,
    private readonly most: number,
  ) {}
  get(at: At): Promise<Uint8Array | undefined> {
    return new Promise((done) => {
      const key = `${at.x}.${at.y}`;
      const w = this.wanted.get(key);
      if (w) w.done.push(done);
      else this.wanted.set(key, { at, done: [done] });
      this.timer ??= setTimeout(() => this.go(), 15);
    });
  }
  private go() {
    this.timer = undefined;
    const all = [...this.wanted];
    this.wanted.clear();
    for (let i = 0; i < all.length; i += this.most) void this.ask(all.slice(i, i + this.most));
  }
  private async ask(some: [string, { done: ((b: Uint8Array | undefined) => void)[] }][]) {
    const got = new Map<string, Uint8Array>();
    for (let tries = 0; tries < 3; tries++) {
      try {
        const res = await fetch(this.url(some.map(([k]) => k).join("_")), { credentials: "same-origin", redirect: "manual" });
        // None of them is theirs to see (any more): there's no point in asking again.
        if (res.status === 404) break;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        for (const t of unpackTiles(new Uint8Array(await res.arrayBuffer()), this.most) ?? []) got.set(`${t.x}.${t.y}`, t.body);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 500 * (tries + 1)));
      }
    }
    for (const [k, w] of some) for (const d of w.done) d(got.get(k));
  }
}

/** A player's map with eyes: tiles put together here from the blocks they've seen (shared/blocks.ts). */
export class BlockSource {
  private readonly full: Asker;
  private readonly small: Asker;
  private readonly minis = new Map<string, Uint8Array>();
  /** The latest whole ones, as they came: walking back into a room asks for nothing. */
  private readonly wholes = new Map<string, Uint8Array>();
  private readonly made = new Map<string, { canvas: OffscreenCanvas; has: Map<string, number> }>();
  /** What there is of each tile, by level (blockStates). */
  states: Uint32Array[] = [];
  constructor(
    campaign: string,
    private readonly map: { id: string; width: number; height: number },
  ) {
    this.full = new Asker((at) => blocksUrl(campaign, map.id, false, at), FULL_AT_ONCE);
    this.small = new Asker((at) => blocksUrl(campaign, map.id, true, at), MINIS_AT_ONCE);
  }
  state(t: TileOf): number {
    return this.states[t.z]?.[t.y * tilesAt(this.map.width, this.map.height, t.z).across + t.x] ?? COVERED;
  }
  async tile(t: TileOf): Promise<ImageBitmap> {
    if (!t.z) {
      const k = `${t.x}.${t.y} ${this.state(t)}`;
      const body = this.wholes.get(k) ?? (await this.full.get(t));
      if (body) {
        this.wholes.delete(k);
        this.wholes.set(k, body);
        if (this.wholes.size > 600) this.wholes.delete(this.wholes.keys().next().value!);
      }
      if (!body) throw new Error("Some of the map didn't load.");
      return decode(body);
    }
    const key = `${t.z}/${t.x}/${t.y}`;
    let m = this.made.get(key);
    if (m) this.made.delete(key);
    else {
      const s = sizeAt(this.map.width, this.map.height, t.z);
      m = { canvas: new OffscreenCanvas(Math.min(TILE, s.width - t.x * TILE), Math.min(TILE, s.height - t.y * TILE)), has: new Map() };
    }
    this.made.set(key, m);
    // From afar a tile is made of hundreds: those few are kept, and only what's new is put in.
    const near = [...this.made.keys()].filter((k) => Number(k.split("/")[0]) < 3);
    for (const k of near.slice(0, Math.max(0, near.length - KEPT))) this.made.delete(k);
    const { canvas, has } = m;
    const c = canvas.getContext("2d")!;
    const side = TILE / 2 ** t.z;
    let missing = false;
    await Promise.all(
      blocksOf(this.map, t).map(async (b) => {
        const k = `${b.x}.${b.y}`;
        const state = this.state({ z: 0, ...b });
        if ((has.get(k) ?? COVERED) === state) return;
        const [x, y] = [b.x * side - t.x * TILE, b.y * side - t.y * TILE];
        if (state === COVERED) c.clearRect(x, y, side, side);
        else if (state === OPEN) {
          let body = this.minis.get(k);
          if (!body && (body = await this.small.get(b))) this.minis.set(k, body);
          if (!body) return void (missing = true);
          const p = await decode(body);
          const at = MINI_AT[t.z]!;
          c.clearRect(x, y, side, side);
          c.drawImage(p, at.x, at.y, side, side, x, y, side, side);
          p.close();
        } else {
          // Cut by the cover: what's left of it, brought down here.
          const body = await this.full.get(b);
          if (!body) return void (missing = true);
          const p = await decode(body);
          c.clearRect(x, y, side, side);
          c.imageSmoothingQuality = "high";
          c.drawImage(p, x, y, p.width / 2 ** t.z, p.height / 2 ** t.z);
          p.close();
        }
        has.set(k, state);
      }),
    );
    if (missing && !has.size) throw new Error("Some of the map didn't load.");
    return createImageBitmap(canvas);
  }
}

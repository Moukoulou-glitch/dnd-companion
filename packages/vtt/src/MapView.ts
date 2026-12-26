import { Application, Container, Graphics, Sprite, Texture } from "pixi.js";
import { drawGrid } from "./drawGrid";
import { TokenLayer, type Drawn } from "./TokenLayer";
import { NO_GRID, TILE, levelsOf, snap, tilesAt, type Grid } from "./shared/table";
import { tileUrl } from "./api";

interface Tile {
  z: number;
  sprite?: Sprite;
  texture?: Texture;
  stop: AbortController;
  /** When it was last on the screen: the longest unseen go first. */
  seen: number;
  failed?: number;
}
/** A box on the map, in its pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** What happens to tokens on the map. */
export interface TokenEvents {
  select(id: string | undefined): void;
  /** Whether it's this person's to move (none given: every one is). */
  mayMove?(id: string): boolean;
  /** On its way, now and then while it's dragged. */
  drag?(id: string, x: number, y: number): void;
  move(id: string, x: number, y: number): void;
  remove(id: string): void;
}
const KEEP = 400;
const AT_ONCE = 8;
const MAX_ZOOM = 4;

/**
 * The map on the screen: drawn by the graphics card, tile by tile, at the level that fits the zoom. Coordinates are
 * the map's own pixels, whatever the zoom. It draws only when something changed.
 */
export class MapView {
  private readonly app = new Application();
  private readonly world = new Container();
  private readonly levels: Container[] = [];
  private readonly gridLines = new Graphics();
  private readonly box = new Graphics();
  private readonly tokens: TokenLayer;
  private grid: Grid = NO_GRID;
  /** Tokens let go go to the nearest place on the grid (Alt: not this time). */
  snapping = true;
  private gridDrawn = "";
  private boxing?: (box: Box) => void;
  private readonly tiles = new Map<string, Tile>();
  private readonly off = new AbortController();
  private waiting: { key: string; z: number; x: number; y: number }[] = [];
  private loading = 0;
  private drawn = 0;
  private asked = 0;
  private scale = 1;
  private left = 0;
  private top = 0;
  private fitted = true;
  private ready = false;
  private gone = false;
  private sizes?: ResizeObserver;

  constructor(
    private readonly host: HTMLElement,
    private readonly campaign: string,
    private readonly map: { id: string; width: number; height: number },
    private readonly zoomed: (percent: number) => void,
    private readonly trouble: (some: boolean) => void,
    private readonly on: TokenEvents,
  ) {
    this.tokens = new TokenLayer(campaign, () => this.ask());
  }

  async start(): Promise<void> {
    await this.app.init({ preference: "webgl", backgroundAlpha: 0, antialias: false, autoStart: false, sharedTicker: false, autoDensity: true, resolution: Math.min(window.devicePixelRatio || 1, 2), width: Math.max(1, this.host.clientWidth), height: Math.max(1, this.host.clientHeight) });
    // Left while it was starting.
    if (this.gone) return this.app.destroy(true, { children: true });
    this.ready = true;
    this.app.ticker.stop();
    this.host.appendChild(this.app.canvas);
    // The coarsest below: what's seen while the sharper tiles come.
    for (let z = levelsOf(this.map.width, this.map.height) - 1; z >= 0; z--) this.world.addChild((this.levels[z] = new Container()));
    this.world.addChild(this.gridLines, this.tokens.world, this.box);
    this.app.stage.addChild(this.world, this.tokens.labels);
    this.tokens.start(this.app.renderer.resolution);
    this.listen();
    this.sizes = new ResizeObserver(() => {
      this.app.renderer.resize(Math.max(1, this.host.clientWidth), Math.max(1, this.host.clientHeight));
      if (this.fitted) this.fit();
      else this.move();
    });
    this.sizes.observe(this.host);
    // Sent to a place already, while it was starting: it stays there.
    if (this.fitted) this.fit();
    else this.move();
  }

  destroy() {
    this.gone = true;
    this.off.abort();
    this.sizes?.disconnect();
    cancelAnimationFrame(this.asked);
    for (const t of this.tiles.values()) {
      t.stop.abort();
      t.texture?.destroy(true);
    }
    this.tiles.clear();
    this.tokens.destroy();
    if (this.ready) this.app.destroy(true, { children: true });
  }

  /** The whole map, in the middle. */
  fit() {
    const { clientWidth: w, clientHeight: h } = this.host;
    this.scale = this.smallest();
    this.left = (w - this.map.width * this.scale) / 2;
    this.top = (h - this.map.height * this.scale) / 2;
    this.move();
    this.fitted = true;
  }
  zoomBy(by: number, at = { x: this.host.clientWidth / 2, y: this.host.clientHeight / 2 }) {
    const next = Math.min(MAX_ZOOM, Math.max(this.smallest() / 2, this.scale * by));
    // What's under the pointer stays under it.
    this.left = at.x - ((at.x - this.left) * next) / this.scale;
    this.top = at.y - ((at.y - this.top) * next) / this.scale;
    this.scale = next;
    this.move();
  }
  panBy(x: number, y: number) {
    this.left += x;
    this.top += y;
    this.move();
  }
  retry() {
    for (const [key, t] of this.tiles) if (t.failed) this.tiles.delete(key);
    this.move();
  }

  setGrid(grid: Grid) {
    this.grid = grid;
    this.gridDrawn = "";
    this.tokens.setCell(grid.size);
    this.ask();
  }
  /** Dragged by someone else. */
  dragged(id: string, x: number, y: number) {
    this.tokens.dragOther(id, x, y);
    this.ask();
  }
  /** A point of the map, to the middle of the screen; near enough to see who stands there. */
  look(x: number, y: number) {
    this.scale = Math.min(MAX_ZOOM, Math.max(this.scale, 70 / this.grid.size));
    this.left = this.host.clientWidth / 2 - x * this.scale;
    this.top = this.host.clientHeight / 2 - y * this.scale;
    this.move();
  }
  setTokens(tokens: Drawn[], selected: string | undefined) {
    this.tokens.set(tokens, selected);
    this.ask();
  }
  /** The middle of the screen, on the map. */
  middle() {
    const inside = (v: number, side: number) => Math.max(0, Math.min(side, v / this.scale));
    return { x: inside(this.host.clientWidth / 2 - this.left, this.map.width), y: inside(this.host.clientHeight / 2 - this.top, this.map.height) };
  }
  /** The next drag draws a box and tells it (nothing: back to moving the map). What was drawn stays until then. */
  drawBox(done?: (box: Box) => void) {
    this.boxing = done;
    this.host.classList.toggle("boxing", !!done);
    if (!done) this.box.clear();
    this.ask();
  }

  private smallest() {
    return Math.min(1, (this.host.clientWidth / this.map.width) * 0.96, (this.host.clientHeight / this.map.height) * 0.96) || 1;
  }
  private move() {
    this.fitted = false;
    // Some of the map always stays in sight.
    const { clientWidth: w, clientHeight: h } = this.host;
    const edge = 80;
    this.left = Math.min(w - edge, Math.max(edge - this.map.width * this.scale, this.left));
    this.top = Math.min(h - edge, Math.max(edge - this.map.height * this.scale, this.top));
    this.zoomed(Math.round(this.scale * 100));
    this.ask();
  }
  private ask() {
    if (this.ready && !this.asked && !this.gone) this.asked = requestAnimationFrame(() => this.draw());
  }
  private draw() {
    this.asked = 0;
    this.drawn++;
    this.world.scale.set(this.scale);
    this.world.position.set(Math.round(this.left), Math.round(this.top));
    this.want();
    this.lines();
    const more = this.tokens.draw(this.scale, this.world.x, this.world.y);
    this.app.render();
    if (more) this.ask();
  }

  /** The grid's lines in sight; drawn again only when the view or the grid changed. */
  private lines() {
    const { width, height } = this.map;
    const from = (v: number, side: number) => Math.max(0, Math.min(side, -v / this.scale));
    const to = (v: number, screen: number, side: number) => Math.max(0, Math.min(side, (screen - v) / this.scale));
    const view = { x: from(this.left, width), y: from(this.top, height), right: to(this.left, this.host.clientWidth, width), bottom: to(this.top, this.host.clientHeight, height) };
    const key = `${this.scale} ${view.x} ${view.y} ${view.right} ${view.bottom}`;
    if (key === this.gridDrawn) return;
    this.gridDrawn = key;
    drawGrid(this.gridLines, this.grid, view, this.scale);
  }

  /** Which tiles this view needs: the coarsest level always, and the level whose pixels match the screen's. */
  private want() {
    const { width, height } = this.map;
    const last = levelsOf(width, height) - 1;
    const sharp = Math.min(last, Math.max(0, Math.floor(Math.log2(1 / (this.scale * this.app.renderer.resolution)) + 0.01)));
    const need: { key: string; z: number; x: number; y: number }[] = [];
    for (const z of new Set([last, sharp])) {
      const side = TILE * 2 ** z * this.scale;
      const { across, down } = tilesAt(width, height, z);
      const from = (v: number) => Math.max(0, Math.floor(-v / side));
      const to = (v: number, screen: number, n: number) => Math.min(n - 1, Math.floor((screen - v) / side));
      for (let y = from(this.top); y <= to(this.top, this.host.clientHeight, down); y++) for (let x = from(this.left); x <= to(this.left, this.host.clientWidth, across); x++) need.push({ key: `${z}/${x}/${y}`, z, x, y });
    }
    const keys = new Set(need.map((n) => n.key));
    // Sharper than the screen can show: hidden, not dropped (zooming back in shows it at once).
    this.levels.forEach((c, z) => (c.visible = z >= sharp));
    for (const [key, t] of this.tiles) {
      if (keys.has(key)) t.seen = this.drawn;
      else if (!t.sprite && !t.failed) {
        // Not here yet, and scrolled past.
        t.stop.abort();
        this.tiles.delete(key);
      }
    }
    // The middle of the screen first.
    const mid = (n: { z: number; x: number; y: number }) => Math.hypot(((n.x + 0.5) * TILE * 2 ** n.z) * this.scale + this.left - this.host.clientWidth / 2, ((n.y + 0.5) * TILE * 2 ** n.z) * this.scale + this.top - this.host.clientHeight / 2);
    this.waiting = need.filter((n) => !this.tiles.has(n.key)).sort((a, b) => b.z - a.z || mid(a) - mid(b));
    this.load();
    if (this.tiles.size > KEEP) {
      const old = [...this.tiles].filter(([key, t]) => t.sprite && !keys.has(key)).sort((a, b) => a[1].seen - b[1].seen);
      for (const [key, t] of old.slice(0, this.tiles.size - KEEP)) {
        t.sprite!.destroy();
        t.texture!.destroy(true);
        this.tiles.delete(key);
      }
    }
  }
  private load() {
    while (this.loading < AT_ONCE && this.waiting.length) {
      const n = this.waiting.shift()!;
      const t: Tile = { z: n.z, stop: new AbortController(), seen: this.drawn };
      this.tiles.set(n.key, t);
      this.loading++;
      void this.fetchTile(n, t).finally(() => {
        this.loading--;
        if (!this.gone) this.load();
      });
    }
  }
  private async fetchTile(n: { key: string; z: number; x: number; y: number }, t: Tile) {
    try {
      const res = await fetch(tileUrl(this.campaign, this.map.id, n.z, n.x, n.y), { credentials: "same-origin", redirect: "manual", signal: t.stop.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bitmap = await createImageBitmap(await res.blob());
      if (this.gone || t.stop.signal.aborted) return bitmap.close();
      t.texture = Texture.from(bitmap);
      t.sprite = new Sprite(t.texture);
      const by = 2 ** n.z;
      t.sprite.position.set(n.x * TILE * by, n.y * TILE * by);
      t.sprite.scale.set(by);
      this.levels[n.z]!.addChild(t.sprite);
      this.ask();
    } catch {
      if (this.gone || t.stop.signal.aborted) return;
      t.failed = Date.now();
      this.trouble(true);
    }
  }

  private listen() {
    const { host } = this;
    const on = { signal: this.off.signal };
    const at = (e: { clientX: number; clientY: number }) => {
      const r = host.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    host.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        // Lines or pages on some mice; pixels on the rest. A pinch on a touchpad comes as a wheel with Ctrl.
        const pixels = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
        this.zoomBy(Math.exp(-Math.max(-240, Math.min(240, pixels)) * (e.ctrlKey ? 0.01 : 0.0016)), at(e));
      },
      { ...on, passive: false },
    );
    /** Where on the map a point of the screen is. */
    const onMap = (p: { x: number; y: number }) => ({ x: Math.max(0, Math.min(this.map.width, (p.x - this.left) / this.scale)), y: Math.max(0, Math.min(this.map.height, (p.y - this.top) / this.scale)) });
    let corner: { x: number; y: number; id: number } | undefined;
    const boxTo = (e: PointerEvent): Box => {
      const p = onMap(at(e));
      return { x: Math.min(p.x, corner!.x), y: Math.min(p.y, corner!.y), width: Math.abs(p.x - corner!.x), height: Math.abs(p.y - corner!.y) };
    };
    /** A token held: where it was taken hold of, from its middle; it moves once the pointer has really moved. */
    let told = 0;
    let held: { id: string; pointer: number; dx: number; dy: number; from: { x: number; y: number }; moved: boolean } | undefined;
    let beside: { x: number; y: number } | undefined;
    const down = new Map<number, { x: number; y: number }>();
    host.addEventListener("pointerdown", (e) => {
      if (e.button > 1) return;
      e.preventDefault();
      host.focus({ preventScroll: true });
      host.setPointerCapture(e.pointerId);
      // Drawing a box: the first finger or the left button (the middle one still moves the map).
      if (this.boxing && e.button === 0 && !corner && !down.size) {
        corner = { ...onMap(at(e)), id: e.pointerId };
        return;
      }
      if (e.button === 0 && !down.size && !held && !this.boxing) {
        const p = at(e);
        const m = { x: (p.x - this.left) / this.scale, y: (p.y - this.top) / this.scale };
        const hit = this.tokens.at(m.x, m.y);
        // A click beside the tokens lets go of the one selected; moving the map doesn't.
        beside = hit ? undefined : p;
        if (hit) this.on.select(hit.id);
        // Not theirs: it's only looked at, and the drag moves the map.
        if (hit && (this.on.mayMove?.(hit.id) ?? true)) {
          held = { id: hit.id, pointer: e.pointerId, dx: hit.x - m.x, dy: hit.y - m.y, from: p, moved: false };
          return;
        }
      }
      down.set(e.pointerId, at(e));
      host.classList.add("moving");
    }, on);
    host.addEventListener("pointermove", (e) => {
      if (corner?.id === e.pointerId) {
        const b = boxTo(e);
        this.box.clear().rect(b.x, b.y, b.width, b.height).fill({ color: 0x55bcb1, alpha: 0.18 }).stroke({ color: 0x55bcb1, width: 2 / this.scale });
        return this.ask();
      }
      if (held?.pointer === e.pointerId) {
        const p = at(e);
        if (!held.moved && Math.hypot(p.x - held.from.x, p.y - held.from.y) < 4) return;
        held.moved = true;
        host.classList.add("moving");
        const to = onMap(p);
        this.tokens.drag(held.id, to.x + held.dx, to.y + held.dy);
        if (performance.now() - told > 80) {
          told = performance.now();
          this.on.drag?.(held.id, to.x + held.dx, to.y + held.dy);
        }
        return this.ask();
      }
      const was = down.get(e.pointerId);
      if (!was) {
        if (e.pointerType !== "touch" && !this.boxing) {
          const p = at(e);
          const over = this.tokens.at((p.x - this.left) / this.scale, (p.y - this.top) / this.scale);
          host.classList.toggle("on-token", !!over);
          if (this.tokens.point(over?.id)) this.ask();
        }
        return;
      }
      const now = at(e);
      const other = [...down].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        // Two fingers: the middle between them moves the map, the distance zooms it.
        const mid = { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 };
        this.panBy((now.x - was.x) / 2, (now.y - was.y) / 2);
        this.zoomBy(Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y)), mid);
      } else this.panBy(now.x - was.x, now.y - was.y);
      down.set(e.pointerId, now);
    }, on);
    const up = (e: PointerEvent) => {
      if (held?.pointer === e.pointerId) {
        const t = this.tokens.drop();
        host.classList.remove("moving");
        const { id, moved } = held;
        held = undefined;
        if (t && moved && e.type === "pointerup") {
          const to = this.snapping && !e.altKey ? snap(this.grid, t.size, t.x, t.y) : t;
          this.on.move(id, to.x, to.y);
        } else if (moved) {
          // Not let go, only lost (a call came in): the others see it back where it stands.
          const at = this.tokens.where(id);
          if (at) this.on.drag?.(id, at.x, at.y);
        }
        return this.ask();
      }
      if (corner?.id === e.pointerId) {
        const b = boxTo(e);
        corner = undefined;
        // A click, or a slip: not a box.
        if (e.type === "pointerup" && Math.min(b.width, b.height) * this.scale >= 12) this.boxing?.(b);
        else this.box.clear();
        return this.ask();
      }
      down.delete(e.pointerId);
      const p = at(e);
      if (beside && e.type === "pointerup" && Math.hypot(p.x - beside.x, p.y - beside.y) < 4) this.on.select(undefined);
      beside = undefined;
      if (!down.size) host.classList.remove("moving");
    };
    host.addEventListener("pointerup", up, on);
    host.addEventListener("pointercancel", up, on);
    host.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const chosen = this.tokens.chosen();
      if (chosen) {
        // The one selected moves by a square, instead of the map.
        const by = this.grid.size * (this.snapping && chosen.size < 1 ? 0.5 : 1);
        const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
        if (way || e.key === "Escape" || e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          if (e.key === "Escape") this.on.select(undefined);
          else if (!way) this.on.remove(chosen.id);
          else if (this.on.mayMove?.(chosen.id) ?? true) {
            const p = { x: Math.max(0, Math.min(this.map.width, chosen.x + way[0] * by)), y: Math.max(0, Math.min(this.map.height, chosen.y + way[1] * by)) };
            const to = this.snapping ? snap(this.grid, chosen.size, p.x, p.y) : p;
            this.on.move(chosen.id, to.x, to.y);
          }
          return;
        }
      }
      const step = 80;
      const act: Record<string, () => void> = { ArrowLeft: () => this.panBy(step, 0), ArrowRight: () => this.panBy(-step, 0), ArrowUp: () => this.panBy(0, step), ArrowDown: () => this.panBy(0, -step), "+": () => this.zoomBy(1.25), "=": () => this.zoomBy(1.25), "-": () => this.zoomBy(0.8), "0": () => this.fit() };
      const f = act[e.key];
      if (!f) return;
      e.preventDefault();
      f();
    }, on);
  }
}

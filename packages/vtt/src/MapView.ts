import { Application, Container, Graphics, Rectangle, Sprite, Texture, type BLEND_MODES } from "pixi.js";
import { drawGrid } from "./drawGrid";
import { TokenLayer, type Drawn } from "./TokenLayer";
import { NO_GRID, PACK, TILE, levelsOf, snap, tilesAt, type Grid } from "./shared/table";
import { loadTile, packOf } from "./tiles";
import { paintOpen } from "./cutTiles";
import { BlockSource } from "./BlockSource";
import { Veil } from "./Veil";
import { AreaLayer } from "./AreaLayer";
import type { Bearer, SeenArea } from "./shared/areas";
import { WayLayer, type Walked } from "./WayLayer";
import { GroundLayer } from "./GroundLayer";
import { FLAT, type Feet, type SeenZone, type Zone } from "./shared/ground";
import { FxLayer } from "./FxLayer";
import type { Fx } from "./shared/fx";
import { PingLayer } from "./PingLayer";
import { PushLayer } from "./PushLayer";
import type { Planned } from "./shared/pushes";
import { RulerLayer } from "./RulerLayer";
import { blockStates, tokenInSight } from "./shared/blocks";
import type { Diagonals, Ruler, Spot } from "./shared/measure";
import type { SeenDoor } from "./shared/live";
import type { Seen } from "./shared/vision";
import type { Tool } from "./WallTool";
import { Eyes } from "./shared/eyes";
import { reach, type Ambient, type Glow, type Light } from "./shared/lights";
import { isProne, lampHeld, lampSet, statureOf } from "./shared/tall";
import { sensesOf, Look, glowing, type Looked } from "./shared/look";
import type { Wall } from "./shared/walls";
import { COVERED, OPEN, tileIndex, type Shape } from "./shared/fog";

interface Tile {
  z: number;
  sprite?: Sprite;
  texture?: Texture;
  stop: AbortController;
  /** When it was last on the screen: the longest unseen go first. */
  seen: number;
  failed?: number;
  /** What of it was open when it was asked for. */
  state: number;
  /** The one it takes the place of, until it's here. */
  old?: { sprite: Sprite; texture: Texture };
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
  /** The ones selected go so many feet higher; whether there was one that may. */
  raise?(by: number): boolean;
  /** Several at once, in a box drawn over them (none given: the left button moves the map too). */
  many?(ids: string[]): void;
  /** One more with those selected, or one less (Shift and a click). */
  toggle?(id: string): void;
  /** Shift and a double click on one. */
  twice?(id: string): void;
  /** Several moved as one. */
  moveAll?(to: { id: string; x: number; y: number }[]): void;
  /** A right click on a token, at a point of the window (or the menu key, with one selected). */
  menu?(id: string, x: number, y: number): void;
  /** Held still on the map for a moment; `focus`: with Shift. */
  ping?(x: number, y: number, focus: boolean): void;
  /** A door clicked. */
  door?(d: SeenDoor): void;
}
/** A scene as one tries a token's eyes on it. */
export interface Trying {
  walls: Wall[];
  lights: Light[];
  ambient: Ambient;
  /** Those that carry a light, and the senses of the one selected, in feet. */
  tokens: (Drawn & { glow?: Glow | null | undefined })[];
  senses: Record<string, number> | undefined;
  feet: Feet;
  zones: readonly Zone[];
}
const KEEP = 400;
/** Packs of tiles on their way at once. */
const AT_ONCE = 6;
const MAX_ZOOM = 4;
/** Held still so long: a ping. */
const HOLD_MS = 500;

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
  /** The DM's: a shade over what the players don't see. */
  private readonly shade = new Sprite();
  /** A player's: what's open of each tile (none: all of it). */
  private open?: Uint8Array;
  private readonly tokens: TokenLayer;
  private grid: Grid = NO_GRID;
  /** Tokens let go go to the nearest place on the grid (Alt: not this time). */
  snapping = true;
  private gridDrawn = "";
  /** A player's with eyes: the map in blocks, and the dark over it. */
  private blocks?: BlockSource | undefined;
  private veil?: Veil | undefined;
  private readonly doorSigns = new Graphics();
  private readonly rulers = new RulerLayer(() => this.app.renderer.resolution, (s) => this.nameAt(s));
  /** How high the ground is at a point, as far as it's known here. */
  feet: Feet = FLAT;
  private readonly hills = new GroundLayer(() => this.app.renderer.resolution);
  private readonly pushes = new PushLayer();
  private readonly fx = new FxLayer();
  private readonly pings = new PingLayer(() => this.app.renderer.resolution);
  /** Where the pointer is over the map, on the screen. */
  private pointer?: { x: number; y: number } | undefined;
  private gliding = 0;
  private readonly spread = new AreaLayer(() => this.app.renderer.resolution, (id) => this.bearer(id), (id) => this.tokens.seenAt(id));
  private readonly ways = new WayLayer(() => this.app.renderer.resolution);
  /** Those of what floats, by the token: a layer each. */
  private readonly drifts = new Map<string, WayLayer>();
  private readonly drifting = new Container();
  private readonly driftWords = new Container();
  private doors: SeenDoor[] = [];
  private overDoor?: string | undefined;
  /** Walls being drawn (WallTool), over the tokens. */
  private readonly drawing = new Graphics();
  private tool?: Tool | undefined;
  /** The DM's: the token selected, its eyes tried out: the scene as they'd see it. */
  private eyes?: Trying | undefined;
  private readonly theirs = new Eyes();
  private tries = 0;
  /** Where the shade was last drawn from ("": there's none); nothing: to be drawn anew. */
  private eyesDrawn?: string | undefined;
  private boxing?: (box: Box) => void;
  private pathing?: (points: { x: number; y: number }[]) => void;
  private path: { x: number; y: number }[] = [];
  private readonly tiles = new Map<string, Tile>();
  private readonly off = new AbortController();
  private waiting: { key: string; z: number; x: number; y: number }[] = [];
  private readonly loading = new Map<string, number>();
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
    this.world.addChild(this.gridLines, this.shade);
    this.ground.addChild(this.world);
    this.above.addChild(this.hills.all, this.spread.shapes, this.fx.low, this.ways.lines, this.drifting, this.doorSigns, this.tokens.world, this.fx.high, this.pushes.shapes, this.spread.rings, this.drawing, this.rulers.lines, this.box);
    this.app.stage.addChild(this.ground, this.above, this.tokens.labels, this.spread.words, this.rulers.words, this.ways.words, this.driftWords, this.pings.shapes, this.pings.words);
    this.tokens.start(this.app.renderer.resolution);
    // A blend of our own: drawn only where something is drawn already. (Without it, the ordinary one.)
    const blends = this.app.renderer as unknown as { state?: { blendModesMap?: Record<string, number[]> }; gl?: WebGLRenderingContext };
    if (blends.state?.blendModesMap && blends.gl) blends.state.blendModesMap["on-map"] = [blends.gl.DST_ALPHA, blends.gl.ONE_MINUS_SRC_ALPHA, blends.gl.ZERO, blends.gl.ONE];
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
    cancelAnimationFrame(this.gliding);
    clearTimeout(this.flame);
    for (const t of this.tiles.values()) this.forget(t);
    this.tiles.clear();
    for (const s of this.replaced.values()) s.texture.destroy(true);
    if (this.shade.texture !== Texture.EMPTY) this.shade.texture.destroy(true);
    this.tokens.destroy();
    this.fx.destroy();
    this.veil?.destroy();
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
  /** The DM's shade, from the shapes; none: nothing is covered. */
  setShade(shapes: Shape[] | undefined) {
    const old = this.shade.texture;
    this.shade.visible = !!shapes;
    if (shapes) {
      // As fine as a picture this big may be; it's only a shade, the players' tiles are cut to the pixel.
      const by = Math.min(1, 2048 / Math.max(this.map.width, this.map.height));
      const canvas = new OffscreenCanvas(Math.ceil(this.map.width * by), Math.ceil(this.map.height * by));
      const c = canvas.getContext("2d")!;
      c.setTransform(by, 0, 0, by, 0, 0);
      paintOpen(c, shapes, "#000");
      c.globalCompositeOperation = "source-out";
      c.fillStyle = "#05070c";
      c.fillRect(0, 0, this.map.width, this.map.height);
      this.shade.texture = Texture.from(canvas as unknown as HTMLCanvasElement, true);
      this.shade.setSize(this.map.width, this.map.height);
      this.shade.alpha = 0.66;
    } else this.shade.texture = Texture.EMPTY;
    if (old !== Texture.EMPTY) old.destroy(true);
    this.ask();
  }
  /** A player's: which tiles there are for them now. Those covered since go at once; those cut anew, when they're here. */
  setOpen(open: Uint8Array | undefined) {
    this.open = open;
    // No grid over the dark: it would only say how big the map is.
    this.gridLines.blendMode = (open || this.blocks ? "on-map" : "normal") as BLEND_MODES;
    for (const [key, t] of this.tiles) {
      const [z, x, y] = key.split("/").map(Number) as [number, number, number];
      const now = this.stateOf({ z, x, y });
      if (now === t.state) continue;
      this.tiles.delete(key);
      const seen = t.sprite ? { sprite: t.sprite, texture: t.texture! } : t.old;
      if (now === COVERED || !seen) this.forget(t);
      else {
        t.stop.abort();
        this.replaced.set(key, seen);
      }
    }
    this.ask();
  }
  /** Over the dark: what one sees of tokens and doors is told, not covered. */
  private readonly above = new Container();
  /** The map as it lies, and what eyes make of it. */
  private readonly ground = new Container();
  /** A player's with eyes: what they see and have seen of the map (none: it takes no eyes). */
  setSight(s: { look: Looked; seen: Seen; memory: boolean; cover?: Uint8Array | undefined } | undefined) {
    if (!s) {
      if (!this.blocks) return;
      this.blocks = undefined;
      this.unveil();
    } else {
      this.blocks ??= new BlockSource(this.campaign, this.map);
      this.blocks.states = blockStates(this.map, s.seen, s.cover);
      this.veiled().set(s.look, s.memory ? s.seen : undefined);
    }
    this.setOpen(this.open);
  }
  private veiled(): Veil {
    if (!this.veil) {
      this.veil = new Veil();
      this.ground.filters = [this.veil.filter];
    }
    return this.veil;
  }
  private unveil() {
    this.ground.filters = [];
    this.veil?.destroy();
    this.veil = undefined;
  }
  setDoors(doors: SeenDoor[]) {
    this.doors = doors;
    this.ask();
  }
  private doorAt(p: { x: number; y: number }): SeenDoor | undefined {
    if (this.tool || this.boxing || this.pathing) return undefined;
    return this.doors.find((d) => Math.hypot((d.ax + d.bx) / 2 - p.x, (d.ay + d.by) / 2 - p.y) * this.scale < this.signSize(d) + 3);
  }
  /** How big a door's sign is on the screen: from afar no bigger than the door itself. */
  private signSize(d: SeenDoor) {
    return Math.max(4, Math.min(12, Math.hypot(d.bx - d.ax, d.by - d.ay) * this.scale * 0.6));
  }
  private drawDoors() {
    const g = this.doorSigns.clear();
    if (this.tool) return;
    for (const d of this.doors) {
      const color = d.open ? 0x8fe3a5 : 0x55bcb1;
      const px = 1 / this.scale;
      g.moveTo(d.ax, d.ay).lineTo(d.bx, d.by).stroke({ color: 0x0c1018, width: 8 * px, alpha: 0.7, cap: "round" });
      g.moveTo(d.ax, d.ay).lineTo(d.bx, d.by).stroke({ color, width: 4 * px, alpha: d.open ? 0.4 : 1, cap: "round" });
      const [x, y, r] = [(d.ax + d.bx) / 2, (d.ay + d.by) / 2, this.signSize(d) * (this.overDoor === d.id ? 1.17 : 1) * px];
      g.circle(x, y, r).fill({ color: 0x1d2533, alpha: 0.95 }).stroke({ color, width: 2 * px });
      // A door in its frame: filled when it's shut, ajar when it's open.
      if (d.open) g.poly([x - r * 0.4, y - r * 0.55, x + r * 0.15, y - r * 0.3, x + r * 0.15, y + r * 0.75, x - r * 0.4, y + r * 0.55]).fill(color).rect(x - r * 0.4, y - r * 0.55, r * 0.8, r * 1.1).stroke({ color, width: 1.5 * px });
      else g.rect(x - r * 0.4, y - r * 0.55, r * 0.8, r * 1.1).fill(color).circle(x + r * 0.2, y, r * 0.11).fill(0x1d2533);
    }
  }
  private readonly replaced = new Map<string, { sprite: Sprite; texture: Texture }>();
  private stateOf(t: { z: number; x: number; y: number }): number {
    if (this.blocks) return this.blocks.state(t);
    return this.open ? (this.open[tileIndex(this.map, t)] ?? COVERED) : OPEN;
  }
  /** Which form of a tile's pack is asked for: none when all of it is open, else one for what's open of each tile in it. */
  private versionOf(t: { z: number; x: number; y: number }): string {
    if (!this.open) return "";
    const at = tilesAt(this.map.width, this.map.height, t.z);
    const [x0, y0] = [t.x - (t.x % PACK), t.y - (t.y % PACK)];
    const states: number[] = [];
    for (let y = y0; y < Math.min(at.down, y0 + PACK); y++) for (let x = x0; x < Math.min(at.across, x0 + PACK); x++) states.push(this.stateOf({ z: t.z, x, y }));
    return states.every((s) => s === OPEN) ? "" : states.map((s) => s.toString(36)).join(".");
  }
  private forget(t: Tile) {
    t.stop.abort();
    for (const s of [t, t.old]) {
      s?.sprite?.destroy();
      s?.texture?.destroy(true);
    }
  }
  /** What the pointer does on the map from now on (none: moves it, and the tokens). */
  setTool(tool: Tool | undefined) {
    this.tool = tool;
    this.host.classList.toggle("boxing", !!tool);
    this.redraw();
  }
  /** Areas of effect; `doing`: the one in hand; `touched`: ringed. */
  setAreas(areas: SeenArea[], doing?: () => SeenArea | undefined, touched: { id: string; how: "in" | "edge" }[] = []) {
    Object.assign(this.spread, { areas, doing, touched });
    this.ask();
  }
  /** How high the ground lies; `shown`: whether it's drawn. */
  setGround(zones: readonly SeenZone[], shown: boolean, feet: Feet) {
    this.feet = this.spread.feet = feet;
    this.hills.set(zones);
    this.hills.all.visible = shown;
    this.ask();
  }
  /** The way of the one whose turn it is (none: nothing's counted). */
  setWay(way: Walked | undefined) {
    this.ways.way = way;
    this.ask();
  }
  /** The ways of what the one whose turn it is sends about. */
  setDrifts(all: readonly Walked[]) {
    for (const [id, l] of this.drifts)
      if (!all.some((w) => w.token === id)) {
        l.lines.destroy();
        l.words.destroy({ children: true });
        this.drifts.delete(id);
      }
    for (const w of all) {
      let l = this.drifts.get(w.token);
      if (!l) {
        this.drifts.set(w.token, (l = new WayLayer(() => this.app.renderer.resolution)));
        this.drifting.addChild(l.lines);
        this.driftWords.addChild(l.words);
      }
      l.way = w;
    }
    this.ask();
  }
  /** E8: something happened, to be seen. */
  happen(fx: Fx) {
    this.fx.add(fx);
    this.ask();
  }
  setFx(on: boolean) {
    this.fx.on = this.tokens.floating = on;
    this.ask();
  }
  /** Those offered to be pushed. */
  setPushes(all: readonly Planned[]) {
    this.pushes.all = all;
    this.ask();
  }
  /** A token where it's drawn now, and how big it is. */
  bearer(id: string): Bearer | undefined {
    return this.tokens.standing(id);
  }
  /** What someone measures, by their name; one's own: "" (nobody named: all the others' go). */
  setRuler(by: string | undefined, ruler?: Ruler) {
    if (by === undefined) this.rulers.clearOthers();
    else this.rulers.set(by, ruler);
    this.ask();
  }
  /** Who a place measured from or to is, when they're to be seen here. */
  nameAt(s: Spot): string | undefined {
    return s.size === undefined ? undefined : this.tokens.all(s.x, s.y).find((t) => t.x === s.x && t.y === s.y && t.size === s.size && (t.height ?? 0) === (s.height ?? 0))?.name;
  }
  setDiagonals(how: Diagonals) {
    this.rulers.diagonals = how;
    this.ask();
  }
  /** Who stands at a point, as a place to measure from. */
  standing(x: number, y: number): Spot | undefined {
    const t = this.tokenAt(x, y);
    return t && { x: t.x, y: t.y, size: t.size, ...(t.height ? { height: t.height } : {}), ...((t.height ?? 0) === (t.ground ?? 0) ? {} : { ground: t.ground ?? 0 }) };
  }
  /** All who stand at a point, to pick one of. */
  allAt(x: number, y: number): (Bearer & { id: string; name: string })[] {
    return this.tokens.all(x, y).map((t) => ({ id: t.id, name: t.name, x: t.x, y: t.y, size: t.size, ...(t.height ? { height: t.height } : {}), ...(t.ground ? { ground: t.ground } : {}) }));
  }
  tokenAt(x: number, y: number): (Bearer & { id: string }) | undefined {
    const t = this.tokens.at(x, y);
    return t && { id: t.id, x: t.x, y: t.y, size: t.size, ...(t.height ? { height: t.height } : {}), ...(t.ground ? { ground: t.ground } : {}) };
  }
  /** Something that stays moves by itself. */
  private alive = false;
  private flame?: ReturnType<typeof setTimeout> | undefined;
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");
  redraw() {
    this.ask();
  }
  /** The scene as the token selected sees it, also while it's dragged; none: as the DM does. */
  tryEyes(t: Trying | undefined) {
    this.eyes = t;
    this.eyesDrawn = undefined;
    if (t) this.theirs.at("tried", ++this.tries, this.map, () => t.walls, this.grid.size, t.zones);
    this.ask();
  }
  private look1() {
    // A player's own eyes are the room's to say.
    if (this.blocks) return;
    const t = this.eyes;
    const chosen = t && this.tokens.chosen();
    const at = chosen && this.tokens.shownAt(chosen.id);
    const key = at ? `${chosen.id} ${at.x} ${at.y}` : "";
    if (key === this.eyesDrawn) return;
    this.eyesDrawn = key;
    this.tokens.eyes = undefined;
    if (!t || !at) return this.unveil();
    const cell = this.grid.size;
    const glows = [...t.lights.filter((l) => !l.off).map((l) => ({ g: l, x: l.x, y: l.y, size: 1, how: lampSet(l.height, cell, t.feet(l.x, l.y)) })), ...t.tokens.flatMap((k) => (k.glow && !k.hidden ? [{ g: k.glow, ...(this.tokens.shownAt(k.id) ?? k), size: k.size, how: lampHeld(k, cell) }] : []))];
    const lit = glows.map(({ g, x, y, size, how }) => ({ dark: !!g.darkness, at: glowing(g, { x, y }, cell, how, size) }));
    const standing = (o: Drawn) => ({ ...o, prone: isProne(o.numbers?.conditions) });
    const look = new Look(
      this.theirs,
      [{ x: at.x, y: at.y, ...statureOf(standing(chosen), cell), ...sensesOf(t.senses, cell, chosen.size) }],
      lit.filter((l) => !l.dark).map((l) => l.at),
      t.ambient,
      lit.filter((l) => l.dark).map((l) => ({ x: l.at.x, y: l.at.y, radius: l.at.bright })),
    );
    this.veiled().set(look.told(), undefined);
    // Those it sees through its senses: the invisible whole, an illusion for what it is.
    this.tokens.eyes = (o) => (o.id === chosen.id || !o.faint || o.faint === "ethereal" || o.hidden ? (o.truly?.as === "illusion" && !o.faint && tokenInSight(look.real, cell, standing(o)) ? "illusion" : o.faint) : tokenInSight(look.feels, cell, standing(o)) ? undefined : o.faint);
  }
  /** Dragged by someone else. */
  dragged(id: string, x: number, y: number) {
    this.tokens.dragOther(id, x, y);
    this.ask();
  }
  /** A point of the map, to the middle of the screen; near enough to see who stands there. */
  look(x: number, y: number) {
    if (this.fitted) this.scale = this.smallest();
    this.scale = Math.min(MAX_ZOOM, Math.max(this.scale, 70 / this.grid.size));
    this.left = this.host.clientWidth / 2 - x * this.scale;
    this.top = this.host.clientHeight / 2 - y * this.scale;
    this.move();
  }
  /** Someone points here; one's own: "". `focus`: the map goes there too. */
  ping(by: string, x: number, y: number, focus: boolean) {
    this.pings.add({ by, x, y, focus });
    if (focus) this.glide(x, y);
    this.ask();
  }
  private panelOver(x: number, y: number) {
    const r = this.host.getBoundingClientRect();
    const el = document.elementFromPoint(r.left + x, r.top + y);
    if (!el || this.host.contains(el)) return undefined;
    const p = (el.closest("section, .bar, .panel, .window, .fight") ?? el).getBoundingClientRect();
    return { left: p.left - r.left, right: p.right - r.left };
  }
  /** The point the pointer is over; with none (a finger, or it's elsewhere), the middle of the screen. */
  pointed() {
    if (!this.pointer) return this.middle();
    const inside = (v: number, side: number) => Math.max(0, Math.min(side, v / this.scale));
    return { x: inside(this.pointer.x - this.left, this.map.width), y: inside(this.pointer.y - this.top, this.map.height) };
  }
  /** There as `look` goes, but one sees which way: unless one moves the map meanwhile, or wants no motion. */
  private glide(x: number, y: number) {
    cancelAnimationFrame(this.gliding);
    if (!this.ready) return this.look(x, y);
    const was = { scale: this.scale, left: this.left, top: this.top };
    this.look(x, y);
    if (this.calm.matches) return;
    const to = { scale: this.scale, left: this.left, top: this.top };
    const began = performance.now();
    let last = was;
    Object.assign(this, was);
    const step = () => {
      if (this.scale !== last.scale || this.left !== last.left || this.top !== last.top) return;
      const t = Math.min(1, (performance.now() - began) / 450);
      const e = 1 - (1 - t) ** 3;
      const scale = was.scale + (to.scale - was.scale) * e;
      this.scale = scale;
      this.left = was.left + (to.left - was.left) * e;
      this.top = was.top + (to.top - was.top) * e;
      this.move();
      last = { scale: this.scale, left: this.left, top: this.top };
      if (t < 1) this.gliding = requestAnimationFrame(step);
    };
    step();
  }
  /** The same for a screen nobody sits at: not when it shows all of the map, and at the zoom it's at. `other`: someone else; else, only when they've gone out of it. */
  follow(x: number, y: number, other: boolean) {
    if (this.ready && this.fitted) return;
    const [w, h] = [this.host.clientWidth, this.host.clientHeight];
    const [sx, sy] = [this.left + x * this.scale, this.top + y * this.scale];
    if (other || sx < w * 0.1 || sx > w * 0.9 || sy < h * 0.1 || sy > h * 0.9) this.look(x, y);
  }
  setTokens(tokens: Drawn[], selected: string | undefined, group?: ReadonlySet<string>) {
    this.tokens.set(tokens, selected, group);
    this.spread.auras = tokens.flatMap((t) => (t.auras ?? []).map((is) => ({ on: t.id, is })));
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

  /** Corners clicked one after the other: told when they're closed (nothing: back to moving the map). */
  drawPath(done?: (points: { x: number; y: number }[]) => void) {
    this.pathing = done;
    this.path = [];
    this.host.classList.toggle("boxing", !!(done || this.boxing));
    this.clearDrawn();
  }
  clearDrawn() {
    this.box.clear();
    this.path = [];
    this.ask();
  }
  private corner(p: { x: number; y: number }) {
    const near = (q: { x: number; y: number } | undefined, by: number) => !!q && Math.hypot(q.x - p.x, q.y - p.y) * this.scale < by;
    if (this.path.length > 2 && (near(this.path[0], 12) || near(this.path.at(-1), 4))) return this.closePath();
    if (!near(this.path.at(-1), 4) && this.path.length < 120) this.path.push(p);
    this.drawnPath(p);
  }
  private closePath() {
    const done = this.path;
    if (done.length > 2) this.pathing?.(done);
  }
  private drawnPath(to: { x: number; y: number }) {
    this.box.clear();
    const all = [...this.path, to];
    if (this.path.length > 1) this.box.poly(all).fill({ color: 0x55bcb1, alpha: 0.18 });
    all.forEach((p, i) => (i ? this.box.lineTo(p.x, p.y) : this.box.moveTo(p.x, p.y)));
    this.box.stroke({ color: 0x55bcb1, width: 2 / this.scale });
    if (this.path[0]) this.box.circle(this.path[0].x, this.path[0].y, 6 / this.scale).fill(0x55bcb1);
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
    this.above.scale.set(this.scale);
    this.above.position.copyFrom(this.world.position);
    this.look1();
    if (this.veil) {
      const [w, h] = [this.host.clientWidth, this.host.clientHeight];
      this.ground.filterArea = new Rectangle(0, 0, w, h);
      this.veil.draw(this.app.renderer, w, h, this.scale, this.world.x, this.world.y, this.calm.matches);
    }
    // Flames, and those one half sees, move by themselves; no more often than they need to.
    if ((this.veil?.moving || this.tokens.shimmers || this.alive) && !this.calm.matches && !this.flame && document.visibilityState === "visible")
      this.flame = setTimeout(() => {
        this.flame = undefined;
        this.ask();
      }, this.alive ? 45 : 66);
    this.hills.draw(this.grid.size, this.scale, (x, y) => !!this.tokens.at(x, y));
    this.drawDoors();
    this.want();
    this.lines();
    this.drawing.clear();
    this.tool?.draw(this.drawing, this.scale);
    const moving = this.tokens.draw(this.scale, this.world.x, this.world.y);
    const more = this.spread.draw(this.grid.size, this.scale, this.world.x, this.world.y, this.calm.matches) || moving;
    const { bursting, alive } = this.fx.draw(this.grid.size, this.spread.lain, this.calm.matches, this.tokens.clinging());
    if (alive && !this.alive) this.ask();
    this.alive = alive;
    const on = this.ways.way && this.tokens.heading(this.ways.way.token);
    this.ways.draw(on && { ...on, ...(this.snapping ? snap(this.grid, on.size, on.x, on.y) : {}) }, this.grid.size, this.scale, this.world.x, this.world.y);
    for (const [id, l] of this.drifts) {
      const at = this.tokens.heading(id);
      l.draw(at && { ...at, ...(this.snapping ? snap(this.grid, at.size, at.x, at.y) : {}) }, this.grid.size, this.scale, this.world.x, this.world.y);
    }
    this.rulers.draw(this.grid, this.scale, this.world.x, this.world.y);
    this.pushes.draw(this.grid.size, this.scale);
    const pinging = this.pings.draw(this.scale, this.world.x, this.world.y, this.host.clientWidth, this.host.clientHeight, this.calm.matches, (x, y) => this.panelOver(x, y));
    this.app.render();
    if (more || pinging || bursting) this.ask();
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
      for (let y = from(this.top); y <= to(this.top, this.host.clientHeight, down); y++) for (let x = from(this.left); x <= to(this.left, this.host.clientWidth, across); x++) if (this.stateOf({ z, x, y }) !== COVERED) need.push({ key: `${z}/${x}/${y}`, z, x, y });
    }
    const keys = new Set(need.map((n) => n.key));
    // Sharper than the screen can show: hidden, not dropped (zooming back in shows it at once).
    this.levels.forEach((c, z) => (c.visible = z >= sharp));
    for (const [key, t] of this.tiles) {
      if (keys.has(key)) t.seen = this.drawn;
      else if (!t.sprite && !t.failed) {
        // Not here yet, and scrolled past.
        this.forget(t);
        this.tiles.delete(key);
      }
    }
    for (const [key, t] of this.replaced) {
      if (keys.has(key)) continue;
      t.sprite.destroy();
      t.texture.destroy(true);
      this.replaced.delete(key);
    }
    // The middle of the screen first.
    const mid = (n: { z: number; x: number; y: number }) => Math.hypot(((n.x + 0.5) * TILE * 2 ** n.z) * this.scale + this.left - this.host.clientWidth / 2, ((n.y + 0.5) * TILE * 2 ** n.z) * this.scale + this.top - this.host.clientHeight / 2);
    this.waiting = need.filter((n) => !this.tiles.has(n.key)).sort((a, b) => b.z - a.z || mid(a) - mid(b));
    this.load();
    if (this.tiles.size > KEEP) {
      const old = [...this.tiles].filter(([key, t]) => t.sprite && !keys.has(key)).sort((a, b) => a[1].seen - b[1].seen);
      for (const [key, t] of old.slice(0, this.tiles.size - KEEP)) {
        this.forget(t);
        this.tiles.delete(key);
      }
    }
  }
  private load() {
    // The first ones in line, and with them every other from the same pack: they come in one answer.
    for (let i = 0; i < this.waiting.length; ) {
      const n = this.waiting[i]!;
      const pack = packOf(n);
      if (!this.loading.has(pack) && this.loading.size >= AT_ONCE) {
        i++;
        continue;
      }
      this.waiting.splice(i, 1);
      const old = this.replaced.get(n.key);
      this.replaced.delete(n.key);
      const t: Tile = { z: n.z, stop: new AbortController(), seen: this.drawn, state: this.stateOf(n), ...(old ? { old } : {}) };
      this.tiles.set(n.key, t);
      this.loading.set(pack, (this.loading.get(pack) ?? 0) + 1);
      void this.fetchTile(n, t).finally(() => {
        const left = this.loading.get(pack)! - 1;
        if (left) this.loading.set(pack, left);
        else this.loading.delete(pack);
        if (!this.gone) this.load();
      });
    }
  }
  private async fetchTile(n: { key: string; z: number; x: number; y: number }, t: Tile) {
    try {
      const bitmap = this.blocks ? await this.blocks.tile(n) : await loadTile(this.campaign, this.map.id, n, this.versionOf(n));
      if (this.gone || t.stop.signal.aborted) return bitmap.close();
      t.texture = Texture.from(bitmap);
      t.sprite = new Sprite(t.texture);
      const by = 2 ** n.z;
      t.sprite.position.set(n.x * TILE * by, n.y * TILE * by);
      t.sprite.scale.set(by);
      this.levels[n.z]!.addChild(t.sprite);
      t.old?.sprite.destroy();
      t.old?.texture.destroy(true);
      delete t.old;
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
    /** A press on the one that was selected already, with others in the same place: let go there, it's the next one's turn. */
    let next: { id: string; x: number; y: number } | undefined;
    let beside: { x: number; y: number } | undefined;
    const down = new Map<number, { x: number; y: number }>();
    /** The pointer the tool has taken, and a click that may be one for it. */
    let taken: number | undefined;
    let knock: { door: SeenDoor; x: number; y: number } | undefined;
    let clicked: { x: number; y: number } | undefined;
    /** The right button: it moves the map, whatever's in hand; a click with it ends what's being drawn. */
    let right: { x: number; y: number } | undefined;
    /** A box being drawn over tokens with the left one. */
    let lasso: { x: number; y: number; id: number; screen: { x: number; y: number }; held?: boolean } | undefined;
    /** Held still, with nothing in hand: a ping, once. */
    let hold: { id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | undefined;
    const unhold = () => {
      clearTimeout(hold?.timer);
      hold = undefined;
    };
    this.off.signal.addEventListener("abort", unhold);
    const holding = (e: PointerEvent) => {
      if (hold) return unhold(); // a second finger
      if (!this.on.ping || e.button || this.tool || this.boxing || this.pathing || down.size) return;
      const p = at(e);
      const m = { x: (p.x - this.left) / this.scale, y: (p.y - this.top) / this.scale };
      // One they'd move is often held a while before it goes: Q pings there.
      const hit = this.tokens.at(m.x, m.y);
      if (hit && (this.on.mayMove?.(hit.id) ?? true)) return;
      const focus = e.shiftKey;
      hold = { id: e.pointerId, ...p, timer: setTimeout(() => {
        hold = undefined;
        // Let go now, it isn't a click.
        knock = undefined;
        beside = undefined;
        next = undefined;
        if (lasso) lasso.held = true;
        const to = onMap(p);
        this.on.ping!(to.x, to.y, focus);
      }, HOLD_MS) };
    };
    host.addEventListener("pointerdown", holding, on);
    host.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "touch") this.pointer = at(e);
      if (hold?.id === e.pointerId && Math.hypot(at(e).x - hold.x, at(e).y - hold.y) > 5) unhold();
    }, on);
    for (const e of ["pointerup", "pointercancel"] as const) host.addEventListener(e, unhold, on);
    host.addEventListener("pointerleave", () => (this.pointer = undefined), on);
    host.addEventListener("contextmenu", (e) => e.preventDefault(), on);
    // Its two presses each did what Shift and a click does: in and out of those selected, so nothing's changed by them.
    host.addEventListener("dblclick", (e) => {
      if (!e.shiftKey || this.tool || !this.on.twice) return;
      const p = at(e);
      const hit = this.tokens.at((p.x - this.left) / this.scale, (p.y - this.top) / this.scale);
      if (hit) this.on.twice(hit.id);
    }, on);
    const exact = (e: PointerEvent): [number, number] => {
      const p = at(e);
      return [(p.x - this.left) / this.scale, (p.y - this.top) / this.scale];
    };
    host.addEventListener("pointerdown", (e) => {
      if (e.button > 2) return;
      e.preventDefault();
      host.focus({ preventScroll: true });
      host.setPointerCapture(e.pointerId);
      if (this.tool && e.button === 0 && !down.size) {
        if (this.tool.down(exact(e), { free: e.altKey, straight: e.shiftKey }, e.pointerType !== "touch")) {
          taken = e.pointerId;
          return;
        }
        clicked = at(e);
        down.set(e.pointerId, at(e));
        return;
      }
      // Drawing a box: the first finger or the left button (the middle one still moves the map).
      if (this.boxing && e.button === 0 && !corner && !down.size) {
        corner = { ...onMap(at(e)), id: e.pointerId };
        return;
      }
      if (e.button === 0 && !down.size && !held && this.pathing) beside = at(e);
      else if (e.button === 0 && !down.size && !held && !this.boxing) {
        const p = at(e);
        const m = { x: (p.x - this.left) / this.scale, y: (p.y - this.top) / this.scale };
        const seen = this.tokens.at(m.x, m.y);
        const all = seen ? this.tokens.all(m.x, m.y) : [];
        const chosen = this.tokens.chosen();
        // (A player's own comes before another's they were looking at.)
        const again = e.shiftKey || (seen && chosen && (this.on.mayMove?.(seen.id) ?? true) && !(this.on.mayMove?.(chosen.id) ?? true)) ? -1 : all.findIndex((t) => t.id === chosen?.id);
        // The one selected stays in hand, though another is over it; a click goes on to the one below.
        const hit = again < 0 ? seen : all[again];
        next = again >= 0 && all.length > 1 && !this.tokens.together(chosen!.id).length ? { id: all[(again + 1) % all.length]!.id, ...p } : undefined;
        const door = hit ? undefined : this.doorAt(m);
        if (door) knock = { door, ...p };
        // A click beside the tokens lets go of the one selected; moving the map doesn't.
        beside = hit || door ? undefined : p;
        if (hit && e.shiftKey && this.on.toggle) {
          beside = undefined;
          return this.on.toggle(hit.id);
        }
        if (hit) this.on.select(hit.id);
        // Not theirs: it's only looked at, and the drag moves the map.
        if (hit && (this.on.mayMove?.(hit.id) ?? true)) {
          held = { id: hit.id, pointer: e.pointerId, dx: hit.x - m.x, dy: hit.y - m.y, from: p, moved: false };
          return;
        }
      }
      if (e.button === 0 && e.pointerType !== "touch" && this.on.many && !down.size && !this.tool && !this.boxing && !this.pathing && beside) {
        lasso = { ...onMap(beside), id: e.pointerId, screen: beside };
        beside = undefined;
        return;
      }
      if (e.button === 2) right = at(e);
      down.set(e.pointerId, at(e));
      host.classList.add("moving");
    }, on);
    host.addEventListener("pointermove", (e) => {
      if (this.tool && (taken === e.pointerId || !down.size)) return this.tool.move(exact(e), { free: e.altKey, straight: e.shiftKey });
      if (lasso?.id === e.pointerId) {
        const p = onMap(at(e));
        this.box.clear().rect(Math.min(p.x, lasso.x), Math.min(p.y, lasso.y), Math.abs(p.x - lasso.x), Math.abs(p.y - lasso.y)).fill({ color: 0xf2d27a, alpha: 0.12 }).stroke({ color: 0xf2d27a, width: 1.5 / this.scale });
        return this.ask();
      }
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
      if (this.pathing && this.path.length) this.drawnPath(onMap(at(e)));
      if (!was) {
        if (e.pointerType !== "touch" && !this.boxing && !this.pathing) {
          const p = at(e);
          const over = this.tokens.at((p.x - this.left) / this.scale, (p.y - this.top) / this.scale);
          const door = over ? undefined : this.doorAt({ x: (p.x - this.left) / this.scale, y: (p.y - this.top) / this.scale })?.id;
          host.classList.toggle("on-token", !!over);
          host.classList.toggle("on-door", !!door);
          if (this.tokens.point(over?.id) || door !== this.overDoor) this.ask();
          this.overDoor = door;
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
      const after = next;
      next = undefined;
      if (after && e.type === "pointerup" && Math.hypot(at(e).x - after.x, at(e).y - after.y) < 4) {
        this.on.select(after.id);
        // It comes to the front, under the pointer.
        if (e.pointerType !== "touch") this.tokens.point(after.id);
      }
      if (taken === e.pointerId) {
        taken = undefined;
        return this.tool?.up(exact(e), { free: e.altKey, straight: e.shiftKey });
      }
      if (lasso?.id === e.pointerId) {
        const [p, s, l] = [onMap(at(e)), at(e), lasso];
        lasso = undefined;
        this.box.clear();
        if (e.type === "pointerup") {
          if (Math.hypot(s.x - l.screen.x, s.y - l.screen.y) < 4) l.held || this.on.select(undefined);
          else this.on.many?.(this.tokens.within({ x: Math.min(p.x, l.x), y: Math.min(p.y, l.y), width: Math.abs(p.x - l.x), height: Math.abs(p.y - l.y) }));
        }
        return this.ask();
      }
      if (right) {
        const p = at(e);
        if (e.type === "pointerup" && Math.hypot(p.x - right.x, p.y - right.y) < 4) {
          if (this.pathing) this.closePath();
          else if (this.tool) this.tool.key("Enter");
          else if (this.on.menu) {
            const hit = this.tokens.at((p.x - this.left) / this.scale, (p.y - this.top) / this.scale);
            if (hit) this.on.menu(hit.id, e.clientX, e.clientY);
          }
        }
        right = undefined;
      }
      if (clicked && this.tool) {
        const p = at(e);
        if (e.type === "pointerup" && Math.hypot(p.x - clicked.x, p.y - clicked.y) < 4) this.tool.click(exact(e), { free: e.altKey, straight: e.shiftKey });
      }
      clicked = undefined;
      if (held?.pointer === e.pointerId) {
        const with_ = this.tokens.together(held.id);
        const was = this.tokens.where(held.id);
        const t = this.tokens.drop();
        host.classList.remove("moving");
        const { id, moved } = held;
        held = undefined;
        if (t && moved && e.type === "pointerup") {
          const to = this.snapping && !e.altKey ? snap(this.grid, t.size, t.x, t.y) : t;
          // The rest of a group go as far as this one did: they keep their places among them.
          if (with_.length && was && this.on.moveAll) this.on.moveAll([{ id, x: to.x, y: to.y }, ...with_.map((o) => ({ id: o.id, x: o.x + to.x - was.x, y: o.y + to.y - was.y }))]);
          else this.on.move(id, to.x, to.y);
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
      if (knock && e.type === "pointerup" && Math.hypot(p.x - knock.x, p.y - knock.y) < 4) this.on.door?.(knock.door);
      knock = undefined;
      if (beside && e.type === "pointerup" && Math.hypot(p.x - beside.x, p.y - beside.y) < 4) {
        if (this.pathing) this.corner(onMap(p));
        else this.on.select(undefined);
      }
      beside = undefined;
      if (!down.size) host.classList.remove("moving");
    };
    host.addEventListener("pointerup", up, on);
    host.addEventListener("pointercancel", up, on);
    host.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (this.tool?.key(e.key)) return e.preventDefault();
      if (this.pathing && (e.key === "Enter" || e.key === "Escape")) {
        e.preventDefault();
        return e.key === "Enter" ? this.closePath() : this.clearDrawn();
      }
      if ((e.key === "PageUp" || e.key === "PageDown") && this.on.raise?.(e.key === "PageUp" ? 5 : -5)) return e.preventDefault();
      const chosen = this.tokens.chosen();
      if (chosen && e.key === "ContextMenu" && this.on.menu) {
        e.preventDefault();
        const r = host.getBoundingClientRect();
        return this.on.menu(chosen.id, r.left + this.left + chosen.x * this.scale, r.top + this.top + chosen.y * this.scale);
      }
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

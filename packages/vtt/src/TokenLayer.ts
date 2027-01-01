import { over } from "./shared/ground";
import { COLORS, lookOf } from "./shared/fx";
import { Container, Graphics, GraphicsContext, GraphicsPath, Matrix, Sprite, Text, Texture } from "pixi.js";
import { imageUrl } from "./api";
import type { Faint, Vitals } from "./shared/live";
import { hpColour, type Numbers } from "./shared/numbers";
import type { Aura, Within } from "./shared/auras";
import type { Orbit } from "./shared/circling";
import { RINGS, signOf } from "./shared/signs";
import { ON_IT, clingsIn } from "./shared/clings";
import type { Clinging } from "./FxLayer";
import { peek, piles, under, type Place } from "./shared/stack";
import type { Token } from "./shared/table";
import { KINDS, inWords, type Kind, type Marks } from "./shared/turns";
import { DM_MASK, type Fighter } from "@dnd/vtt-contract";

/** What it takes to draw a token, the DM's or a player's. */
export type Drawn = Omit<Token, "character" | "label" | "monster"> & { name: string; /** How high the ground is beneath it. */ ground?: number | undefined; /** It only floats there, moved by its caster: how far at a time. */ floats?: number | undefined; numbers?: Vitals & { missing?: string[] }; /** It's its turn. */ turn?: boolean; /** Out of the fight. */ down?: boolean; /** How hurt it looks, when its numbers aren't told. */ health?: string; /** What it has left of its turn. */ marks?: Marks | undefined; /** Its turn ended where someone else is. */ crowded?: boolean; /** Not quite there. */ faint?: Faint; /** Theirs, on a player's page. */ mine?: boolean; /** The conditions on it, by name. */ signs?: string[]; /** What surrounds it. */ auras?: Aura[] | undefined; /** The auras it stands in. */ within?: Within[] | undefined };
/** The DM's, with the name to show (its own label, or its character's). */
export type Shown = Token & { name: string; /** How high the ground is beneath it. */ ground?: number | undefined; /** It only floats there, moved by its caster: how far at a time. */ floats?: number | undefined; numbers?: Numbers; /** Its character can't be read here. */ unread?: boolean; faint?: Faint; /** The monster it stands for, in the combat now. */ fighter?: Fighter };

/** How much of one that's not quite there is seen, and how much that comes and goes; and what's said of it. */
const FAINT: Record<Faint, { alpha: number; by: number; text: string }> = {
  invisible: { alpha: 0.45, by: 0.15, text: "Invisible" },
  ethereal: { alpha: 0.38, by: 0.12, text: "On the Ethereal Plane" },
  illusion: { alpha: 0.5, by: 0.12, text: "An illusion" },
  hidden: { alpha: 0.5, by: 0, text: "Hidden" },
};
interface Made {
  token: Drawn;
  /** Where it's drawn: on its way to where it is. */
  x: number;
  y: number;
  /** Drawn for a size of 100, scaled to the grid's. */
  body: Container;
  face: Container;
  /** How much of it is seen: on its way to how much should be. */
  alpha: number;
  label: Text;
  /** How far it peeks out from under another: on its way there. */
  out: number;
  ac: Text;
  high: Text;
  /** The bar as it's drawn: on its way to what it is, and what was just lost, a moment behind. */
  bar?: { hp: number; lost: number; temp: number } | undefined;
  temp: Text;
  /** Another picture: what it wore, going, once the new one is here (`from`). */
  fade?: { old: Container; from?: number } | undefined;
  /** How lit each of its marks is: on its way to all or nothing. */
  lit: Partial<Record<Kind, number>>;
  /** The signs over it, by what they say: how far each has come out, or gone. */
  pins: Map<string, { g: Graphics; at: number }>;
  /** So many more than there's room for. */
  rest: Text;
  looks: string;
  /** What floats of it. */
  hang?: Container | undefined;
  /** What goes round it, and what it was made for. */
  round?: { key: string; all: { g: Graphics; is: Orbit["is"] }[] } | undefined;
}
const UNIT = 100;
const FADE_MS = 650;
/** Each sign is made once, for all tokens: twelve across from its middle. */
const made = new Map<string, GraphicsContext>();
function pin(d: string, color: number, ink: number): GraphicsContext {
  const key = `${color} ${d}`;
  let c = made.get(key);
  if (!c) {
    c = new GraphicsContext().circle(0, 0, 12).fill({ color }).stroke({ color: 0x0c1018, width: 2.5 });
    c.path(new GraphicsPath(d).transform(new Matrix(0.72, 0, 0, 0.72, -8.64, -8.64))).stroke({ color: ink, width: 1.8, cap: "round", join: "round" });
    made.set(key, c);
  }
  return c;
}
/** Action, bonus action, reaction: told apart by shape as by colour (TurnChips has the same). */
const MARKS: Record<Kind, number> = { action: 0x5fd38a, bonus: 0xffa94d, reaction: 0xd79bff };

/** E8: one that floats in the air by itself, when it has no picture of its own. */
export const floats = (t: { name: string; image?: string | null | undefined; floats?: number | undefined }) => !t.image && (t.floats !== undefined || /^spiritual weapon\b/i.test(t.name));
/** A hammer of light, for a square of 100. */
const orb = (t: { name: string; size: number }) => {
  const [c, bright] = COLORS[lookOf({ spell: t.name }).look];
  // As big on the map whatever it's in the middle of.
  const k = 1 / Math.max(1, t.size);
  const it = new Container();
  const g = new Graphics();
  for (const [r, a] of [[34, 0.12], [27, 0.2], [20, 0.4]] as const) g.circle(0, 0, r * k).fill({ color: c, alpha: a });
  g.circle(0, 0, 14 * k).fill(c).stroke({ color: 0x0c1018, width: 2.5 * k }).circle(-3 * k, -3 * k, 6 * k).fill(bright);
  it.addChild(g);
  return { g: new Graphics(), it };
};
/** The moon: a bright crescent, the rest of it dim. */
const moon = (t: { size: number }) => {
  const k = 1.6 / Math.max(1, t.size);
  const it = new Container();
  const g = new Graphics();
  for (const [r, a] of [[44, 0.08], [36, 0.13], [29, 0.22]] as const) g.circle(0, 0, r * k).fill({ color: 0x9db8f2, alpha: a });
  g.circle(0, 0, 22 * k).fill(0xe9eefb);
  for (const [x, y, r] of [[-8, -9, 5], [-12, 3, 3.6], [-3, 9, 4.6], [2, -3, 3], [-4, -16, 2.2]] as const) g.circle(x * k, y * k, r * k).fill({ color: 0xb4bfdc, alpha: 0.75 });
  // Its dark side: between its edge and where the light ends.
  const edge = (wide: number, down: boolean) => Array.from({ length: 25 }, (_, i) => ((a) => [Math.cos(a) * wide * k, Math.sin(a) * 22 * k])((down ? i / 24 - 0.5 : 0.5 - i / 24) * Math.PI)).flat();
  g.poly([...edge(22, true), ...edge(-13, false)]).fill({ color: 0x2c3963, alpha: 0.88 });
  g.circle(0, 0, 22 * k).stroke({ color: 0x0c1018, width: 2 * k });
  g.rotation = 0.4;
  it.addChild(g);
  return { g: new Graphics(), it };
};
/** One of those that go round somebody: its middle at 0, its point up. */
function circling(o: Orbit): Graphics {
  const g = new Graphics();
  if (o.is === "sword") {
    for (const [w, a] of [[15, 0.12], [9, 0.22]] as const) g.moveTo(0, -24).lineTo(0, 12).stroke({ color: 0x9fc4ff, width: w, alpha: a, cap: "round" });
    g.poly([-3.6, 9, -3.6, -21, 0, -28, 3.6, -21, 3.6, 9]).fill(0xf2f6ff).stroke({ color: 0x0c1018, width: 1.6, join: "round" });
    g.moveTo(0, 7).lineTo(0, -20).stroke({ color: 0x9aa9c8, width: 1.2 });
    return g.moveTo(0, 10).lineTo(0, 20).stroke({ color: 0x0c1018, width: 5.5, cap: "round" }).moveTo(-9, 10).lineTo(9, 10).stroke({ color: 0x0c1018, width: 6, cap: "round" }).moveTo(0, 10).lineTo(0, 20).stroke({ color: 0x8a4b2a, width: 3, cap: "round" }).moveTo(-9, 10).lineTo(9, 10).stroke({ color: 0xe8b84a, width: 3.6, cap: "round" });
  }
  if (o.is === "shield") {
    if (o.lit) for (const [r, a] of [[27, 0.14], [21, 0.22]] as const) g.circle(0, 0, r).fill({ color: 0xffd45e, alpha: a });
    const form = (k: number) => g.moveTo(0, -18 * k).lineTo(14 * k, -13 * k).lineTo(14 * k, 0).quadraticCurveTo(12 * k, 12 * k, 0, 19 * k).quadraticCurveTo(-12 * k, 12 * k, -14 * k, 0).lineTo(-14 * k, -13 * k).closePath();
    form(1).fill(0xcfd6e4).stroke({ color: 0x0c1018, width: 2, join: "round" });
    form(0.76).fill(o.lit ? 0x3f78c9 : 0x55688c);
    return g.moveTo(0, -11).lineTo(0, 11).moveTo(-8, -3).lineTo(8, -3).stroke({ color: 0xf2d27a, width: 3 });
  }
  const c = parseInt((o.color ?? "#ffd98a").slice(1), 16);
  for (const [r, a] of [[12, 0.16], [8.5, 0.3]] as const) g.circle(0, 0, r).fill({ color: c, alpha: a });
  return g.poly([0, -7, 5, -2, 3, 6, -3, 6, -5, -2]).fill(c).stroke({ color: 0x0c1018, width: 1.4, join: "round" }).poly([0, -5, 2.4, -1, -2.4, -1]).fill({ color: 0xffffff, alpha: 0.75 });
}
const weapon = () => {
  const g = new Graphics().ellipse(0, 40, 24, 7).fill({ color: 0x0c1018, alpha: 0.35 });
  const it = new Container();
  const form = (wide: number, color: number, alpha: number) =>
    new Graphics()
      .moveTo(0, -14).lineTo(0, 40).stroke({ color, width: 7 + wide, alpha, cap: "round" })
      .poly([-27, -34, -20, -39, 20, -39, 27, -34, 27, -15, 20, -10, -20, -10, -27, -15]).fill({ color, alpha }).stroke({ color, width: wide, alpha, join: "round" });
  it.addChild(form(22, 0xffd45e, 0.14), form(12, 0xffd45e, 0.25), form(5, 0xffe9a6, 0.9), form(0, 0xfffdf0, 1));
  it.addChild(new Graphics().moveTo(-14, -24.5).lineTo(14, -24.5).moveTo(0, -33).lineTo(0, -16).stroke({ color: 0xe0a93a, width: 3, cap: "round" }));
  it.rotation = 0.42;
  return { g, it };
};
/** The first letters of a name's first two words. */
export const initials = (name: string) =>
  // One under another name: the letters players see.
  name
    .split(DM_MASK)
    .at(-1)!
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w][0]!.toLocaleUpperCase("el"))
    .join("");

/** The tokens: pictures in a ring, on the map; their names over it, the same size at any zoom. */
export class TokenLayer {
  readonly world = new Container();
  readonly labels = new Container();
  private readonly made = new Map<string, Made>();
  private readonly pictures = new Map<string, Promise<Texture | undefined>>();
  private readonly ring = new Graphics();
  /** Hit points and armor class, over the tokens: as sharp at any zoom. */
  private readonly bars = new Graphics();
  /** Around the one whose turn it is: under the tokens, so that it hides nobody. */
  private readonly turn = new Graphics();
  private readonly info = new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "700", fontSize: 15, align: "center", fill: "#f3eee0", stroke: { color: "#0c1018", width: 4, join: "round" } } });
  private selected?: string;
  /** Several selected together (the DM's): they move as one. */
  private group: ReadonlySet<string> = new Set();
  /** Who's on top of whom, where some stand in one place. */
  private piles = new Map<string, Place>();
  /** How many there are in each pile. */
  private readonly counts: Text[] = [];
  private pointed?: string;
  private dragged?: { id: string; x: number; y: number; /** How far it has come: the rest of its group too. */ dx: number; dy: number };
  /** Dragged by someone else: where, and since when. */
  private readonly others = new Map<string, { x: number; y: number; at: number }>();
  private last = 0;
  private readonly still = matchMedia("(prefers-reduced-motion: reduce)");
  private cell = 100;
  private resolution = 1;
  private started = false;
  private gone = false;

  constructor(
    private readonly campaign: string,
    private readonly changed: () => void,
  ) {}

  /** Once there's a screen to draw on, and the letters' own font. */
  start(resolution: number) {
    this.resolution = resolution;
    this.started = true;
    this.world.addChildAt(this.turn, 0);
    this.world.addChild(this.ring);
    this.info.anchor.set(0.5, 0);
    this.info.resolution = resolution;
    this.labels.addChildAt(this.bars, 0);
    this.labels.addChild(this.info);
    void document.fonts.load('700 15px "Alegreya Sans"', "Αα").catch(() => undefined).then(() => {
      if (this.gone) return;
      const all = [...this.made.values()].map((m) => m.token);
      for (const id of [...this.made.keys()]) this.drop1(id);
      this.set(all, this.selected, this.group);
      this.changed();
    });
  }
  destroy() {
    this.gone = true;
    for (const p of this.pictures.values()) void p.then((t) => t?.destroy(true));
    this.pictures.clear();
  }
  setCell(size: number) {
    this.cell = size;
    this.arrange();
  }

  set(tokens: Drawn[], selected: string | undefined, group: ReadonlySet<string> = new Set()) {
    this.selected = selected;
    this.group = group;
    const here = new Set(tokens.map((t) => t.id));
    for (const id of [...this.made.keys()]) if (!here.has(id)) this.drop1(id);
    // The big ones below (arrange): a dragon doesn't hide who's under its wing.
    for (const t of tokens) {
      const looks = JSON.stringify([t.image, t.color, t.shape, t.name, floats(t) && t.size]);
      let m = this.made.get(t.id);
      if (!m || m.looks !== looks) {
        // The same one in another picture (a form taken, a mask off): the old one stays till the new is here.
        const old = m && !this.still.matches && m.token.image !== t.image && m.token.shape === t.shape && !m.fade ? m.face : undefined;
        old?.removeFromParent();
        const was = m && { x: m.x, y: m.y, alpha: m.alpha, out: m.out, bar: m.bar, lit: m.lit };
        const pins = m && [...m.pins].map(([k, p]) => [k, p.at] as const);
        if (m) this.drop1(t.id);
        m = Object.assign(this.make(t, looks), was);
        for (const [k, at] of pins ?? []) this.pinned(m, k, at);
        if (old) {
          m.body.addChildAt(old, 1);
          m.fade = { old, ...(t.image ? {} : { from: performance.now() }) };
        }
        this.made.set(t.id, m);
      }
      // It stands somewhere new: whoever dragged it let go.
      if (m.token.x !== t.x || m.token.y !== t.y) this.others.delete(t.id);
      m.token = t;
    }
    // As they're told, whatever was made anew.
    this.told = tokens;
    this.arrange();
  }
  private told: Drawn[] = [];
  /** Who's over whom. One on its way somewhere isn't in a pile till it's let go. */
  private arrange() {
    const moving = new Set([...this.others.keys(), ...(this.dragged ? [this.dragged.id, ...this.together(this.dragged.id).map((t) => t.id)] : [])]);
    this.piles = piles(this.told.filter((t) => !moving.has(t.id) && !floats(t)), this.cell, this.selected);
    const at = (t: Drawn) => this.piles.get(t.id)?.at ?? -1;
    for (const t of [...this.told].sort((a, b) => b.size - a.size || at(b) - at(a))) this.world.addChild(this.made.get(t.id)!.body);
    if (this.started) this.world.addChild(this.ring);
  }
  private drop1(id: string) {
    const m = this.made.get(id);
    if (!m) return;
    this.made.delete(id);
    // The picture stays for others (and for this one, made again).
    m.body.destroy({ children: true, texture: false });
    m.label.destroy();
    m.ac.destroy();
    m.high.destroy();
    m.temp.destroy();
    m.rest.destroy();
    for (const p of m.pins.values()) p.g.destroy();
  }

  /** Whether what floats does (else it hangs still). */
  floating = true;
  private make(t: Drawn, looks: string): Made {
    const body = new Container();
    const face = new Container();
    const air = floats(t) ? (/^spiritual weapon\b/i.test(t.name) ? weapon() : /^moonbeam\b/i.test(t.name) ? moon(t) : orb(t)) : undefined;
    const outline = (g: Graphics, by: number) => (t.shape === "circle" ? g.circle(0, 0, UNIT / 2 - by) : g.roundRect(-UNIT / 2 + by, -UNIT / 2 + by, UNIT - 2 * by, UNIT - 2 * by, 8));
    if (air) face.addChild(air.g, air.it);
    else face.addChild(outline(new Graphics(), 3).fill(0x263042));
    const letters = new Text({ text: initials(t.name) || "?", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 42, fill: t.color }, resolution: 3 });
    letters.anchor.set(0.5);
    if (!air) face.addChild(letters);
    const m: Made = { token: t, hang: air?.it, lit: {}, pins: new Map(), rest: new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 14, fill: "#f3eee0", stroke: { color: "#0c1018", width: 4, join: "round" } }, resolution: this.resolution }), out: 0, alpha: this.alphaOf(t, 0), x: t.x, y: t.y, body, face, looks, ac: new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 14, fill: "#0c1018" }, resolution: this.resolution }), temp: new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 14, fill: "#dff1ff", stroke: { color: "#0c1018", width: 3, join: "round" } }, resolution: this.resolution }), high: new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 14, fill: "#0c1018" }, resolution: this.resolution }), label: new Text({ text: t.name, style: { fontFamily: "Alegreya Sans", fontWeight: "700", fontSize: 15, fill: "#f3eee0", stroke: { color: "#0c1018", width: 4, join: "round" } }, resolution: this.resolution }) };
    m.label.anchor.set(0.5, 0);
    m.ac.anchor.set(0.5);
    m.high.anchor.set(0, 0.5);
    m.temp.anchor.set(0.5);
    m.rest.anchor.set(0.5);
    m.rest.visible = false;
    if (t.image)
      void this.picture(t.image).then((texture) => {
        if (this.gone || this.made.get(t.id) !== m) return;
        // Here, or never to be: either way the old one goes.
        if (m.fade) m.fade.from = performance.now();
        if (!texture) return this.changed();
        const s = new Sprite(texture);
        s.anchor.set(0.5);
        s.setSize(UNIT - 6);
        const mask = outline(new Graphics(), 3).fill(0xffffff);
        s.mask = mask;
        letters.visible = false;
        face.addChild(s, mask);
        this.changed();
      });
    if (air) body.addChild(face);
    else body.addChild(face, outline(new Graphics(), 2.5).stroke({ color: t.color, width: 5 }), outline(new Graphics(), 0.5).stroke({ color: 0x0c1018, width: 1.5, alpha: 0.8 }));
    this.labels.addChild(m.ac, m.high, m.temp, m.rest, m.label);
    return m;
  }
  /** The DM's, trying a token's eyes: how that one has another (none: as told). */
  eyes?: ((t: Drawn) => Faint | undefined) | undefined;
  private faintOf(t: Drawn): Faint | undefined {
    return this.eyes ? this.eyes(t) : t.faint;
  }
  private alphaOf(t: Drawn, now: number): number {
    const as = this.faintOf(t);
    const f = as && FAINT[as];
    const base = t.hidden ? 0.5 : t.down ? 0.55 : 1;
    // Each in its own time, slowly in and out of sight.
    return f ? Math.min(base, f.alpha + (this.still.matches ? 0 : f.by * Math.sin(now / 620 + ((t.x + t.y) % 7)))) : base;
  }
  /** Whether one of them comes and goes: another frame is needed, but not at once. */
  get shimmers(): boolean {
    return !this.still.matches && [...this.made.values()].some((m) => m.token.crowded || ((m.hang || m.round?.all.length) && this.floating) || FAINT[this.faintOf(m.token) ?? "hidden"].by);
  }
  private picture(id: string): Promise<Texture | undefined> {
    let p = this.pictures.get(id);
    if (!p) {
      p = (async () => {
        const res = await fetch(imageUrl(this.campaign, id), { credentials: "same-origin", redirect: "manual" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const t = Texture.from(await createImageBitmap(await res.blob()));
        // Small on a big map without shimmering.
        t.source.autoGenerateMipmaps = true;
        t.source.scaleMode = "linear";
        return t;
      })().catch(() => {
        // Its letters stay; asked for again the next time it's needed.
        this.pictures.delete(id);
        return undefined;
      });
      this.pictures.set(id, p);
    }
    return p;
  }

  /** The token one sees at a point of the map: the smallest there, and of a pile, whoever's on top (or peeks out there). */
  at(x: number, y: number): Drawn | undefined {
    const seen = this.told.map((t) => ({ ...t, x: t.x + peek(this.piles.get(t.id)) * t.size * this.cell }));
    const place = (t: Drawn) => this.piles.get(t.id)?.at ?? 0;
    const hit = under(seen, this.cell, x, y).sort((a, b) => Number(!!b.mine) - Number(!!a.mine) || a.size - b.size || place(a) - place(b))[0];
    return hit && this.made.get(hit.id)?.token;
  }
  /** All who stand at a point, in an order that's the same whoever's picked. */
  all(x: number, y: number): Drawn[] {
    return under(this.told, this.cell, x, y);
  }
  /** The pointer is over this one (or none): whether that's news. */
  point(id: string | undefined): boolean {
    const news = id !== this.pointed;
    this.pointed = id;
    return news;
  }
  chosen(): Drawn | undefined {
    return this.selected ? this.made.get(this.selected)?.token : undefined;
  }
  /** Where it's drawn now, on its way or in the hand. */
  shownAt(id: string): { x: number; y: number } | undefined {
    return this.made.get(id);
  }
  /** Where one sees it: in a pile, beside where it stands. */
  seenAt(id: string): { x: number; y: number; size: number } | undefined {
    const m = this.made.get(id);
    return m && { x: m.x + m.out * m.token.size * this.cell, y: m.y, size: m.token.size };
  }
  /** Those with something of a spell's round them, where they're drawn. */
  clinging(): Clinging[] {
    return [...this.made.values()].flatMap((m): Clinging[] => {
      const all = m.token.down || m.token.numbers?.hp === 0 ? [] : clingsIn(m.token.signs);
      return all.length ? [{ id: m.token.id, x: m.x + m.out * m.token.size * this.cell, y: m.y, size: m.token.size, all }] : [];
    });
  }
  standing(id: string): { x: number; y: number; name: string; size: number; height?: number; ground?: number } | undefined {
    const m = this.made.get(id);
    return m && { x: m.x, y: m.y, name: m.token.name, size: m.token.size, ...(m.token.height ? { height: m.token.height } : {}), ...(m.token.ground ? { ground: m.token.ground } : {}) };
  }
  /** Where it's going: where a hand has it now, or where it stands. */
  heading(id: string): { x: number; y: number; size: number } | undefined {
    const t = this.made.get(id)?.token;
    if (!t) return undefined;
    const d = this.dragged;
    const at = d?.id === id ? d : d && this.group.has(d.id) && this.group.has(id) ? { x: t.x + d.dx, y: t.y + d.dy } : (this.others.get(id) ?? t);
    return { x: at.x, y: at.y, size: t.size };
  }
  /** Those that go along when this one's dragged. */
  together(id: string): Drawn[] {
    return this.group.has(id) ? [...this.group].flatMap((g) => (g === id ? [] : (this.made.get(g)?.token ?? []))) : [];
  }
  /** Those whose middle is in a box on the map. */
  within(b: { x: number; y: number; width: number; height: number }): string[] {
    return [...this.made.values()].filter(({ token: t }) => t.x >= b.x && t.y >= b.y && t.x <= b.x + b.width && t.y <= b.y + b.height).map((m) => m.token.id);
  }
  where(id: string): { x: number; y: number } | undefined {
    return this.made.get(id)?.token;
  }
  drag(id: string, x: number, y: number) {
    const t = this.made.get(id)?.token;
    const news = !this.dragged;
    this.dragged = { id, x, y, dx: t ? x - t.x : 0, dy: t ? y - t.y : 0 };
    if (news) this.arrange();
  }
  /** Someone else is dragging it. */
  dragOther(id: string, x: number, y: number) {
    const news = !this.others.has(id);
    this.others.set(id, { x, y, at: performance.now() });
    if (news) this.arrange();
  }
  /** Let go: where it was left, and its size. */
  drop(): { x: number; y: number; size: number } | undefined {
    const d = this.dragged;
    this.dragged = undefined;
    if (d) this.arrange();
    const t = d && this.made.get(d.id)?.token;
    return d && t ? { x: d.x, y: d.y, size: t.size } : undefined;
  }

  /** Whether some are still on their way: another frame is needed. */
  draw(scale: number, left: number, top: number): boolean {
    const now = performance.now();
    const step = this.still.matches ? 1 : 1 - Math.exp(-Math.min(50, now - this.last) / 55);
    const before = this.last;
    this.last = now;
    let more = false;
    this.ring.clear();
    this.turn.clear();
    this.bars.clear();
    this.info.visible = false;
    let counted = 0;
    const told = this.pointed && this.made.has(this.pointed) ? this.pointed : this.selected;
    for (const m of this.made.values()) {
      const t = m.token;
      const d = this.dragged;
      const held = d?.id === t.id ? d : d && this.group.has(d.id) && this.group.has(t.id) ? { x: t.x + d.dx, y: t.y + d.dy } : undefined;
      const other = this.others.get(t.id);
      // No word for a while: they lost their line in the middle of it.
      if (other && now - other.at > 10_000) {
        this.others.delete(t.id);
        this.arrange();
      }
      const to = held ?? this.others.get(t.id) ?? t;
      if (held || Math.hypot(to.x - m.x, to.y - m.y) * scale < 0.5) [m.x, m.y] = [to.x, to.y];
      else {
        [m.x, m.y] = [m.x + (to.x - m.x) * step, m.y + (to.y - m.y) * step];
        more = true;
      }
      const alpha = this.alphaOf(t, now);
      if (Math.abs(alpha - m.alpha) < 0.02) m.alpha = alpha;
      else {
        m.alpha += (alpha - m.alpha) * (this.still.matches ? 1 : 1 - Math.exp(-Math.min(100, now - before) / 180));
        more ||= !this.faintOf(t);
      }
      m.body.alpha = m.alpha;
      m.label.alpha = t.hidden || this.faintOf(t) ? 0.7 : 1;
      const side = t.size * this.cell;
      const pile = this.piles.get(t.id);
      const out = peek(pile);
      if (Math.abs(out - m.out) < 0.01) m.out = out;
      else {
        m.out += (out - m.out) * step;
        more = true;
      }
      const x = m.x + m.out * side;
      const { y } = m;
      m.body.position.set(x, y);
      m.body.scale.set(side / UNIT);
      m.face.rotation = (t.rotation * Math.PI) / 180;
      if (m.hang) {
        const s = this.floating && !this.still.matches ? now / 1000 : 0;
        const k = 1 / Math.max(1, t.size);
        m.hang.position.y = (-5 + Math.sin(s * 1.9) * 4) * k;
        if (t.size === 1) m.hang.rotation = 0.42 + Math.sin(s * 1.1) * 0.09;
      }
      this.circle(m, now);
      if (m.fade) {
        m.fade.old.rotation = m.face.rotation;
        const gone = m.fade.from === undefined ? 0 : (now - m.fade.from) / FADE_MS;
        if (gone >= 1) {
          m.fade.old.destroy({ children: true, texture: false });
          m.fade = undefined;
        } else if (gone > 0) {
          m.fade.old.alpha = 1 - gone;
          // A ring of its colour runs out from it as it changes.
          const by = side / 2 + gone * side * 0.35;
          (t.shape === "circle" ? this.turn.circle(x, y, by) : this.turn.roundRect(x - by, y - by, 2 * by, 2 * by, side * 0.12)).stroke({ color: t.color, width: Math.max(3 / scale, side * 0.09 * (1 - gone)), alpha: 1 - gone });
        }
        more ||= m.fade?.from !== undefined;
      }
      // Names where there's room for them; the one pointed at or selected, always (over the others).
      const named = t.id === this.selected || t.id === this.pointed;
      const low = !!pile?.at;
      m.label.visible = named || (!low && m.label.width <= side * scale * (t.floats === undefined ? 1.3 : 3));
      if (named) this.labels.addChild(m.label);
      m.label.position.set(Math.round(left + x * scale), Math.round(top + (y + side / 2) * scale + 2));
      more = this.fill(m, now - before) || more;
      if (!low && side * scale >= 34) more = this.marks(m, left + x * scale, top + y * scale, side * scale, now - before) || more;
      more = this.signs(m, left + x * scale, top + y * scale, low ? 0 : side * scale, now - before) || more;
      this.numbers(m, left + x * scale, top + y * scale, side * scale, t.id === told, low);
      if (pile && pile.of > 1 && !low && side * scale >= 26) this.count(counted++, pile.of, left + (x + side * 0.46) * scale, top + (y + side * 0.06) * scale);
      if (t.turn) {
        // Rings, not a disc: one that's down is see-through.
        const wide = Math.max(side * 0.1, 7 / scale);
        const around = (by: number) => (t.shape === "circle" ? this.turn.circle(x, y, by) : this.turn.roundRect(x - by, y - by, 2 * by, 2 * by, side * 0.12));
        around(side / 2 + wide).stroke({ color: 0x55bcb1, width: wide * 1.6, alpha: 0.28 });
        around(side / 2 + wide / 2).stroke({ color: 0x55bcb1, width: wide, alpha: 0.95 });
      }
      if (t.crowded) {
        // It asks to be seen: a ring that comes and goes, wider as it fades.
        const beat = this.still.matches ? 0 : (Math.sin(now / 260) + 1) / 2;
        const by = side / 2 + (5 + 5 * beat) / scale;
        (t.shape === "circle" ? this.ring.circle(x, y, by) : this.ring.roundRect(x - by, y - by, 2 * by, 2 * by, side * 0.1)).stroke({ color: 0xffb84d, width: 4 / scale, alpha: 1 - 0.6 * beat });
      }
      if (t.id !== this.selected && !this.group.has(t.id)) continue;
      const r = side / 2 + 4 / scale;
      (t.shape === "circle" ? this.ring.circle(x, y, r) : this.ring.roundRect(x - r, y - r, 2 * r, 2 * r, side * 0.08)).stroke({ color: 0xf2d27a, width: 3 / scale });
    }
    for (const c of this.counts.slice(counted)) c.visible = false;
    return more;
  }
  /** What goes round it, where it is by now. */
  private circle(m: Made, now: number) {
    const want = m.token.numbers?.orbits ?? [];
    const key = want.length ? JSON.stringify(want) : "";
    if ((m.round?.key ?? "") !== key) {
      for (const o of m.round?.all ?? []) o.g.destroy();
      m.round = { key, all: want.map((o) => ({ g: circling(o), is: o.is })) };
      for (const o of m.round.all) m.body.addChild(o.g);
    }
    const all = m.round?.all ?? [];
    const s = this.floating && !this.still.matches ? now / 1000 : 0;
    // As big on the map whoever they go round; a little outside them.
    const k = 1 / Math.max(1, m.token.size);
    all.forEach(({ g, is }, i) => {
      const a = -0.6 + s * (is === "stone" ? 0.9 : 0.55) + (i * 2 * Math.PI) / all.length;
      const r = UNIT / 2 + (is === "stone" ? 13 : 20) * k;
      g.position.set(Math.cos(a) * r, Math.sin(a) * r + Math.sin(s * 2 + i) * 2 * k);
      g.scale.set(1.15 * k);
      // The sword leans the way it goes; the shield stands up.
      g.rotation = is === "sword" ? Math.sin(s * 1.3 + i) * 0.35 + 0.35 : Math.sin(s * 1.1 + i) * 0.12;
    });
  }
  /** How many are here, at the side of the one on top. */
  private count(i: number, n: number, x: number, y: number) {
    let c = this.counts[i];
    if (!c) {
      c = new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 15, fill: "#0c1018" }, resolution: this.resolution });
      c.anchor.set(0.5);
      this.counts.push(c);
    }
    this.labels.addChild(c);
    if (c.text !== String(n)) c.text = String(n);
    c.visible = true;
    c.position.set(Math.round(x), Math.round(y));
    this.bars.circle(Math.round(x), Math.round(y), 11).fill(0xf2d27a).stroke({ color: 0x0c1018, width: 1.5 });
  }
  /** Moves its bar towards what it is; whether it has further to go. */
  private fill(m: Made, ms: number): boolean {
    const n = m.token.numbers;
    if (!n || n.max <= 0) {
      m.bar = undefined;
      return false;
    }
    const part = (v: number) => Math.max(0, Math.min(1, v / n.max));
    const to = { hp: part(n.hp), temp: part(n.temp) };
    const b = (m.bar ??= { ...to, lost: to.hp });
    const go = (from: number, till: number, by: number) => (this.still.matches || Math.abs(till - from) < 0.004 ? till : from + (till - from) * (1 - Math.exp(-Math.min(50, ms) / by)));
    b.hp = go(b.hp, to.hp, 90);
    b.temp = go(b.temp, to.temp, 90);
    b.lost = b.lost < b.hp ? b.hp : go(b.lost, to.hp, 420);
    return b.hp !== to.hp || b.temp !== to.temp || b.lost !== to.hp;
  }
  /** Along its left side, what it has left of its turn: bright, or an empty outline. Whether one is still on its way. */
  private marks(m: Made, x: number, y: number, side: number, ms: number): boolean {
    const of = m.token.marks;
    if (!of) {
      m.lit = {};
      return false;
    }
    let more = false;
    const alpha = m.token.hidden || this.faintOf(m.token) ? 0.6 : 1;
    const r = Math.max(5, Math.min(11, side * 0.09));
    KINDS.forEach((k, i) => {
      const left = of[k];
      if (left === undefined) return void delete m.lit[k];
      const to = left ? 1 : 0;
      const was = m.lit[k] ?? to;
      const lit = (m.lit[k] = this.still.matches || Math.abs(to - was) < 0.02 ? to : was + (to - was) * (1 - Math.exp(-Math.min(50, ms) / 150)));
      if (lit !== to) more = true;
      // Round its left side, clear of the height above and the hit points below.
      const a = Math.PI + (1 - i) * Math.max(0.42, (2.5 * r) / side);
      const [cx, cy] = [x + Math.cos(a) * side * 0.52, y - Math.sin(a) * side * 0.52];
      // It swells as it comes back or goes.
      const s = r * (0.82 + 0.18 * lit + 0.7 * lit * (1 - lit) * 2);
      const shape = (by: number) => (k === "action" ? this.bars.circle(cx, cy, by) : this.bars.poly(k === "bonus" ? [cx, cy - by * 1.15, cx + by * 1.1, cy + by * 0.8, cx - by * 1.1, cy + by * 0.8] : [cx, cy - by * 1.2, cx + by * 1.2, cy, cx, cy + by * 1.2, cx - by * 1.2, cy]));
      shape(s + 1.5).fill({ color: 0x0c1018, alpha: 0.92 * alpha });
      if (lit > 0) shape(s).fill({ color: MARKS[k], alpha: lit * alpha });
      if (lit < 1) shape(s - 0.5).stroke({ color: MARKS[k], width: 1.5, alpha: 0.55 * (1 - lit) * alpha });
    });
    return more;
  }
  /** One of its signs, made: a condition by its name, an aura by "~", its colour and its name. */
  private pinned(m: Made, key: string, at = 0) {
    const s = key.startsWith("~") ? pin(RINGS, parseInt(key.slice(2, 8), 16), 0x0c1018) : pin(signOf(key).d, signOf(key).color, 0xffffff);
    const p = { g: new Graphics(s), at };
    this.labels.addChildAt(p.g, 1);
    m.pins.set(key, p);
    return p;
  }
  /** Over it, clear of its picture: the conditions on it, then the auras it stands in. Each pops out as it comes. Whether one is still on its way. */
  private signs(m: Made, x: number, y: number, side: number, ms: number): boolean {
    const t = m.token;
    const want = [...(t.signs ?? []), ...(t.within ?? []).map((w) => `~${w.color} ${w.name}`)];
    for (const k of want) if (!m.pins.has(k)) this.pinned(m, k);
    m.rest.visible = false;
    if (!m.pins.size) return false;
    const r = Math.max(7, Math.min(13, side * 0.13));
    const row = Math.max(2, Math.floor((side * 1.15) / (2 * r + 2)));
    const room = 2 * row;
    const shown = want.length > room ? want.slice(0, room - 1) : want;
    const of = want.length > room ? room : shown.length;
    const up = y - side / 2 - r - Math.max(2, side * 0.1);
    const place = (i: number) => {
      const inRow = Math.min(row, of - Math.floor(i / row) * row);
      return [Math.round(x + ((i % row) - (inRow - 1) / 2) * (2 * r + 2)), Math.round(up - Math.floor(i / row) * (2 * r + 2))] as const;
    };
    let more = false;
    const alpha = t.hidden || this.faintOf(t) ? 0.7 : 1;
    for (const [k, p] of m.pins) {
      const i = shown.indexOf(k);
      const to = i < 0 ? 0 : 1;
      p.at = this.still.matches || Math.abs(to - p.at) < 0.02 ? to : p.at + (to - p.at) * (1 - Math.exp(-Math.min(50, ms) / 110));
      if (p.at !== to) more = true;
      if (!p.at && !want.includes(k)) {
        p.g.destroy();
        m.pins.delete(k);
        continue;
      }
      p.g.visible = side >= 24 && p.at > 0;
      if (i >= 0) p.g.position.set(...place(i));
      // A little past its size on the way, so that a new one is noticed.
      p.g.scale.set((r / 12) * (p.at + 1.6 * p.at * (1 - p.at)));
      p.g.alpha = alpha * Math.min(1, p.at * 1.5);
    }
    if (want.length > room && side >= 24) {
      const text = `+${want.length - shown.length}`;
      if (m.rest.text !== text) m.rest.text = text;
      m.rest.visible = true;
      m.rest.position.set(...place(room - 1));
    }
    return more;
  }
  /** What the signs over it say, and what it carries round it. */
  private wordsOf(t: Drawn): string {
    const big = (s: string) => (s.startsWith(ON_IT) ? s.slice(ON_IT.length) : s).replace(/^./, (c) => c.toUpperCase());
    return [t.signs?.map(big).join(", "), t.auras?.length ? `Around it: ${t.auras.map((a) => `${a.name} (${a.feet} ft)`).join(", ")}` : "", t.within?.length ? `In: ${t.within.map((w) => w.name).join(", ")}` : ""].filter(Boolean).map((l) => `\n${l}`).join("");
  }
  /** A token's bar and armor class, `side` pixels wide on the screen; in words for the one pointed at or selected. */
  private numbers(m: Made, x: number, y: number, side: number, told: boolean, /** Under another: that one's are shown. */ low: boolean) {
    const n = m.token.numbers;
    // Too small for any of it.
    const bottom = y + side / 2;
    if (low) side = Math.min(side, 17);
    // Who stands on a hill isn't up in the air.
    const high = over(m.token);
    m.high.visible = !!high && side >= 26;
    if (m.high.visible) {
      // At its upper left: which way, and how many feet.
      const text = String(Math.abs(high));
      if (m.high.text !== text) m.high.text = text;
      const [cx, cy] = [Math.round(x - side * 0.4), Math.round(y - side * 0.38)];
      const w = m.high.width + 20;
      const a = m.token.hidden || this.faintOf(m.token) ? 0.7 : 1;
      const d = high > 0 ? 1 : -1;
      this.bars.roundRect(cx - w / 2, cy - 9, w, 18, 9).fill({ color: high > 0 ? 0xbfe3ff : 0xd8b48a, alpha: a }).stroke({ color: 0x0c1018, width: 1.5, alpha: a });
      const ax = cx - w / 2 + 9;
      this.bars.poly([ax - 4, cy + 3 * d, ax + 4, cy + 3 * d, ax, cy - 4 * d]).fill({ color: 0x0c1018, alpha: a });
      m.high.alpha = a;
      m.high.position.set(ax + 6, cy);
    }
    m.ac.visible = !!n && side >= 34;
    m.temp.visible = false;
    const as = this.faintOf(m.token);
    const alpha = m.token.hidden || as ? 0.6 : 1;
    const faint = as ? FAINT[as].text : "";
    if (m.token.down && !low) {
      const a = side * 0.26;
      this.bars.moveTo(x - a, y - a).lineTo(x + a, y + a).moveTo(x + a, y - a).lineTo(x - a, y + a).stroke({ color: 0xc23b48, width: Math.max(3, side * 0.09), cap: "round", alpha });
    }
    const words = told ? this.wordsOf(m.token) : "";
    if (told && !n && (m.token.health || faint || words)) this.tell(([m.token.health, faint].filter(Boolean).join(" · ") + words).replace(/^\n/, ""), x, bottom);
    if (!n) return;
    if (side >= 18) {
      const w = side * 0.78;
      const h = Math.max(4, Math.min(12, side * 0.1));
      const [left, top] = [x - w / 2, y + side / 2 - h - side * 0.04];
      this.bars.roundRect(left - 1.5, top - 1.5, w + 3, h + 3, h / 2 + 1.5).fill({ color: 0x0c1018, alpha: 0.9 * alpha });
      const b = m.bar;
      if (b && b.lost > b.hp) this.bars.roundRect(left, top, Math.max(h, w * b.lost), h, h / 2).fill({ color: 0xf3eee0, alpha: 0.85 * alpha });
      if (b && b.hp > 0) this.bars.roundRect(left, top, Math.max(h, w * b.hp), h, h / 2).fill({ color: hpColour(n.hp, n.max), alpha });
      // Temporary hit points: a bar of their own over it, as long as they are against the maximum, with how many.
      if (b && b.temp > 0) {
        const t = top - h - 3;
        const long = Math.max(h * 1.6, w * b.temp);
        this.bars.roundRect(left - 1.5, t - 1.5, w + 3, h + 3, h / 2 + 1.5).fill({ color: 0x0c1018, alpha: 0.75 * alpha });
        this.bars.roundRect(left, t, long, h, h / 2).fill({ color: 0x4fb4ff, alpha });
        this.bars.roundRect(left + h * 0.4, t + h * 0.18, Math.max(1, long - h * 0.8), Math.max(1, h * 0.22), 1).fill({ color: 0xffffff, alpha: 0.55 * alpha });
        m.temp.visible = side >= 44 && n.temp > 0;
        if (m.temp.visible) {
          const text = `+${n.temp}`;
          if (m.temp.text !== text) m.temp.text = text;
          m.temp.alpha = alpha;
          m.temp.position.set(Math.round(Math.min(left + w - m.temp.width / 2, left + long + m.temp.width / 2 + 3)), Math.round(t + h / 2));
        }
      }
    }
    if (m.ac.visible) {
      const s = Math.max(11, Math.min(20, side * 0.2));
      const [cx, cy] = [x + side * 0.38, y - side * 0.36];
      const size = Math.round(Math.max(14, s * 1.25));
      if (m.ac.style.fontSize !== size) m.ac.style.fontSize = size;
      // A shield.
      this.bars
        .poly([cx - s, cy - s * 0.95, cx, cy - s * 1.15, cx + s, cy - s * 0.95, cx + s, cy + s * 0.2, cx, cy + s * 1.3, cx - s, cy + s * 0.2])
        .fill({ color: 0xe9edf5, alpha })
        .stroke({ color: 0x0c1018, width: 2.5, join: "round", alpha });
      const k = s * 0.8;
      this.bars.poly([cx - k, cy - k * 0.9, cx, cy - k * 1.1, cx + k, cy - k * 0.9, cx + k, cy + k * 0.2, cx, cy + k * 1.25, cx - k, cy + k * 0.2]).stroke({ color: 0x5b7fb5, width: 1.5, join: "round", alpha });
      const text = String(n.ac);
      if (m.ac.text !== text) m.ac.text = text;
      m.ac.alpha = alpha;
      m.ac.position.set(Math.round(cx), Math.round(cy));
    }
    if (told) {
      const left = m.token.marks ? `\n${inWords(m.token.marks)}` : "";
      this.tell(`${n.hp}${n.temp ? ` + ${n.temp}` : ""} / ${n.max} HP · AC ${n.ac}${n.missing?.length ? " (?)" : ""}${faint ? ` · ${faint}` : ""}${left}${words}`, x, bottom);
    }
  }
  /** Words under the name of the one pointed at or selected. */
  private tell(text: string, x: number, bottom: number) {
    this.info.text = text;
    this.info.position.set(Math.round(x), Math.round(bottom + 19));
    this.info.visible = true;
    this.labels.addChild(this.info);
  }
}

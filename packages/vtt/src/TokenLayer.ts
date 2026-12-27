import { Container, Graphics, Sprite, Text, Texture } from "pixi.js";
import { imageUrl } from "./api";
import type { Faint, Vitals } from "./shared/live";
import { hpColour, type Numbers } from "./shared/numbers";
import type { Token } from "./shared/table";
import { DM_MASK, type Fighter } from "@dnd/vtt-contract";

/** What it takes to draw a token, the DM's or a player's. */
export type Drawn = Omit<Token, "character" | "label" | "monster"> & { name: string; numbers?: Vitals & { missing?: string[] }; /** It's its turn. */ turn?: boolean; /** Out of the fight. */ down?: boolean; /** How hurt it looks, when its numbers aren't told. */ health?: string; /** Not quite there. */ faint?: Faint };
/** The DM's, with the name to show (its own label, or its character's). */
export type Shown = Token & { name: string; numbers?: Numbers; /** Its character can't be read here. */ unread?: boolean; faint?: Faint; /** The monster it stands for, in the combat now. */ fighter?: Fighter };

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
  ac: Text;
  high: Text;
  looks: string;
}
const UNIT = 100;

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
  private readonly info = new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "700", fontSize: 15, fill: "#f3eee0", stroke: { color: "#0c1018", width: 4, join: "round" } } });
  private selected?: string;
  /** Several selected together (the DM's): they move as one. */
  private group: ReadonlySet<string> = new Set();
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
  }

  set(tokens: Drawn[], selected: string | undefined, group: ReadonlySet<string> = new Set()) {
    this.selected = selected;
    this.group = group;
    const here = new Set(tokens.map((t) => t.id));
    for (const id of [...this.made.keys()]) if (!here.has(id)) this.drop1(id);
    // The big ones below: a dragon doesn't hide who's under its wing.
    const order = [...tokens].sort((a, b) => b.size - a.size);
    for (const t of order) {
      const looks = JSON.stringify([t.image, t.color, t.shape, t.name]);
      let m = this.made.get(t.id);
      if (!m || m.looks !== looks) {
        const was = m && { x: m.x, y: m.y, alpha: m.alpha };
        if (m) this.drop1(t.id);
        m = Object.assign(this.make(t, looks), was);
        this.made.set(t.id, m);
      }
      // It stands somewhere new: whoever dragged it let go.
      if (m.token.x !== t.x || m.token.y !== t.y) this.others.delete(t.id);
      m.token = t;
      this.world.addChild(m.body);
    }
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
  }

  private make(t: Drawn, looks: string): Made {
    const body = new Container();
    const face = new Container();
    const outline = (g: Graphics, by: number) => (t.shape === "circle" ? g.circle(0, 0, UNIT / 2 - by) : g.roundRect(-UNIT / 2 + by, -UNIT / 2 + by, UNIT - 2 * by, UNIT - 2 * by, 8));
    face.addChild(outline(new Graphics(), 3).fill(0x263042));
    const letters = new Text({ text: initials(t.name) || "?", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 42, fill: t.color }, resolution: 3 });
    letters.anchor.set(0.5);
    face.addChild(letters);
    const m: Made = { token: t, alpha: this.alphaOf(t, 0), x: t.x, y: t.y, body, face, looks, ac: new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 14, fill: "#f3eee0" }, resolution: this.resolution }), high: new Text({ text: "", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 14, fill: "#0c1018" }, resolution: this.resolution }), label: new Text({ text: t.name, style: { fontFamily: "Alegreya Sans", fontWeight: "700", fontSize: 15, fill: "#f3eee0", stroke: { color: "#0c1018", width: 4, join: "round" } }, resolution: this.resolution }) };
    m.label.anchor.set(0.5, 0);
    m.ac.anchor.set(0.5);
    m.high.anchor.set(0, 0.5);
    if (t.image)
      void this.picture(t.image).then((texture) => {
        if (!texture || this.gone || this.made.get(t.id) !== m) return;
        const s = new Sprite(texture);
        s.anchor.set(0.5);
        s.setSize(UNIT - 6);
        const mask = outline(new Graphics(), 3).fill(0xffffff);
        s.mask = mask;
        letters.visible = false;
        face.addChild(s, mask);
        this.changed();
      });
    body.addChild(face, outline(new Graphics(), 2.5).stroke({ color: t.color, width: 5 }), outline(new Graphics(), 0.5).stroke({ color: 0x0c1018, width: 1.5, alpha: 0.8 }));
    this.labels.addChild(m.ac, m.high, m.label);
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
    return !this.still.matches && [...this.made.values()].some((m) => FAINT[this.faintOf(m.token) ?? "hidden"].by);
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

  /** The token at a point of the map: the smallest there, the last added first. */
  at(x: number, y: number): Drawn | undefined {
    return [...this.made.values()]
      .map((m) => m.token)
      .filter((t) => {
        const r = (t.size * this.cell) / 2;
        return t.shape === "circle" ? Math.hypot(t.x - x, t.y - y) <= r : Math.max(Math.abs(t.x - x), Math.abs(t.y - y)) <= r;
      })
      .reverse()
      .sort((a, b) => a.size - b.size)[0];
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
  standing(id: string): { x: number; y: number; size: number; height?: number } | undefined {
    const m = this.made.get(id);
    return m && { x: m.x, y: m.y, size: m.token.size, ...(m.token.height ? { height: m.token.height } : {}) };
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
    this.dragged = { id, x, y, dx: t ? x - t.x : 0, dy: t ? y - t.y : 0 };
  }
  /** Someone else is dragging it. */
  dragOther(id: string, x: number, y: number) {
    this.others.set(id, { x, y, at: performance.now() });
  }
  /** Let go: where it was left, and its size. */
  drop(): { x: number; y: number; size: number } | undefined {
    const d = this.dragged;
    this.dragged = undefined;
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
    const told = this.pointed && this.made.has(this.pointed) ? this.pointed : this.selected;
    for (const m of this.made.values()) {
      const t = m.token;
      const d = this.dragged;
      const held = d?.id === t.id ? d : d && this.group.has(d.id) && this.group.has(t.id) ? { x: t.x + d.dx, y: t.y + d.dy } : undefined;
      const other = this.others.get(t.id);
      // No word for a while: they lost their line in the middle of it.
      if (other && now - other.at > 10_000) this.others.delete(t.id);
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
      const { x, y } = m;
      const side = t.size * this.cell;
      m.body.position.set(x, y);
      m.body.scale.set(side / UNIT);
      m.face.rotation = (t.rotation * Math.PI) / 180;
      // Names where there's room for them; the one pointed at or selected, always (over the others).
      const named = t.id === this.selected || t.id === this.pointed;
      m.label.visible = named || m.label.width <= side * scale * 1.3;
      if (named) this.labels.addChild(m.label);
      m.label.position.set(Math.round(left + x * scale), Math.round(top + (y + side / 2) * scale + 2));
      this.numbers(m, left + x * scale, top + y * scale, side * scale, t.id === told);
      if (t.turn) {
        // Rings, not a disc: one that's down is see-through.
        const wide = Math.max(side * 0.1, 7 / scale);
        const around = (by: number) => (t.shape === "circle" ? this.turn.circle(x, y, by) : this.turn.roundRect(x - by, y - by, 2 * by, 2 * by, side * 0.12));
        around(side / 2 + wide).stroke({ color: 0x55bcb1, width: wide * 1.6, alpha: 0.28 });
        around(side / 2 + wide / 2).stroke({ color: 0x55bcb1, width: wide, alpha: 0.95 });
      }
      if (t.id !== this.selected && !this.group.has(t.id)) continue;
      const r = side / 2 + 4 / scale;
      (t.shape === "circle" ? this.ring.circle(x, y, r) : this.ring.roundRect(x - r, y - r, 2 * r, 2 * r, side * 0.08)).stroke({ color: 0xf2d27a, width: 3 / scale });
    }
    return more;
  }
  /** A token's bar and armor class, `side` pixels wide on the screen; in words for the one pointed at or selected. */
  private numbers(m: Made, x: number, y: number, side: number, told: boolean) {
    const n = m.token.numbers;
    const high = m.token.height ?? 0;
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
    m.ac.visible = !!n && side >= 54;
    const as = this.faintOf(m.token);
    const alpha = m.token.hidden || as ? 0.6 : 1;
    const faint = as ? FAINT[as].text : "";
    if (m.token.down) {
      const a = side * 0.26;
      this.bars.moveTo(x - a, y - a).lineTo(x + a, y + a).moveTo(x + a, y - a).lineTo(x - a, y + a).stroke({ color: 0xc23b48, width: Math.max(3, side * 0.09), cap: "round", alpha });
    }
    if (told && !n && (m.token.health || faint)) this.tell([m.token.health, faint].filter(Boolean).join(" · "), x, y + side / 2);
    if (!n) return;
    if (side >= 18) {
      const w = side * 0.78;
      const h = Math.max(4, Math.min(12, side * 0.1));
      const [left, top] = [x - w / 2, y + side / 2 - h - side * 0.04];
      this.bars.roundRect(left - 1.5, top - 1.5, w + 3, h + 3, h / 2 + 1.5).fill({ color: 0x0c1018, alpha: 0.9 * alpha });
      const part = n.max > 0 ? Math.max(0, Math.min(1, n.hp / n.max)) : 0;
      if (part > 0) this.bars.roundRect(left, top, Math.max(h, w * part), h, h / 2).fill({ color: hpColour(n.hp, n.max), alpha });
      // Temporary hit points: a second line along the top, as long as they are against the maximum.
      if (n.temp > 0 && n.max > 0) this.bars.roundRect(left, top - 1, Math.max(h, w * Math.min(1, n.temp / n.max)), Math.max(2, h * 0.35), 1).fill({ color: 0x7da4e8, alpha });
    }
    if (m.ac.visible) {
      const s = Math.min(15, side * 0.17);
      const [cx, cy] = [x + side * 0.36, y - side * 0.36];
      // A shield.
      this.bars
        .poly([cx - s, cy - s * 0.95, cx, cy - s * 1.15, cx + s, cy - s * 0.95, cx + s, cy + s * 0.2, cx, cy + s * 1.3, cx - s, cy + s * 0.2])
        .fill({ color: 0x263042, alpha: 0.95 * alpha })
        .stroke({ color: 0xc9d1e0, width: 1.5, alpha });
      const text = String(n.ac);
      if (m.ac.text !== text) m.ac.text = text;
      m.ac.alpha = alpha;
      m.ac.position.set(Math.round(cx), Math.round(cy));
    }
    if (told) {
      this.tell(`${n.hp}${n.temp ? ` + ${n.temp}` : ""} / ${n.max} HP · AC ${n.ac}${n.missing?.length ? " (?)" : ""}${faint ? ` · ${faint}` : ""}`, x, y + side / 2);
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

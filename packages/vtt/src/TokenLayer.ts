import { Container, Graphics, Sprite, Text, Texture } from "pixi.js";
import { imageUrl } from "./api";
import type { Token } from "./shared/table";

/** A token with the name to show (its own label, or its character's). */
export type Shown = Token & { name: string };

interface Made {
  token: Shown;
  /** Drawn for a size of 100, scaled to the grid's. */
  body: Container;
  face: Container;
  label: Text;
  looks: string;
}
const UNIT = 100;

/** The first letters of a name's first two words. */
export const initials = (name: string) =>
  name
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
  private selected?: string;
  private pointed?: string;
  private dragged?: { id: string; x: number; y: number };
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
    this.world.addChild(this.ring);
    void document.fonts.load('700 15px "Alegreya Sans"', "Αα").catch(() => undefined).then(() => {
      if (this.gone) return;
      const all = [...this.made.values()].map((m) => m.token);
      for (const id of [...this.made.keys()]) this.drop1(id);
      this.set(all, this.selected);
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

  set(tokens: Shown[], selected: string | undefined) {
    this.selected = selected;
    const here = new Set(tokens.map((t) => t.id));
    for (const id of [...this.made.keys()]) if (!here.has(id)) this.drop1(id);
    // The big ones below: a dragon doesn't hide who's under its wing.
    const order = [...tokens].sort((a, b) => b.size - a.size);
    for (const t of order) {
      const looks = JSON.stringify([t.image, t.color, t.shape, t.name]);
      let m = this.made.get(t.id);
      if (!m || m.looks !== looks) {
        if (m) this.drop1(t.id);
        m = this.make(t, looks);
        this.made.set(t.id, m);
      }
      m.token = t;
      m.body.alpha = t.hidden ? 0.5 : 1;
      m.label.alpha = t.hidden ? 0.7 : 1;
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
  }

  private make(t: Shown, looks: string): Made {
    const body = new Container();
    const face = new Container();
    const outline = (g: Graphics, by: number) => (t.shape === "circle" ? g.circle(0, 0, UNIT / 2 - by) : g.roundRect(-UNIT / 2 + by, -UNIT / 2 + by, UNIT - 2 * by, UNIT - 2 * by, 8));
    face.addChild(outline(new Graphics(), 3).fill(0x263042));
    const letters = new Text({ text: initials(t.name) || "?", style: { fontFamily: "Alegreya Sans", fontWeight: "800", fontSize: 42, fill: t.color }, resolution: 3 });
    letters.anchor.set(0.5);
    face.addChild(letters);
    const m: Made = { token: t, body, face, looks, label: new Text({ text: t.name, style: { fontFamily: "Alegreya Sans", fontWeight: "700", fontSize: 15, fill: "#f3eee0", stroke: { color: "#0c1018", width: 4, join: "round" } }, resolution: this.resolution }) };
    m.label.anchor.set(0.5, 0);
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
    this.labels.addChild(m.label);
    return m;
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
  at(x: number, y: number): Shown | undefined {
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
  chosen(): Shown | undefined {
    return this.selected ? this.made.get(this.selected)?.token : undefined;
  }
  drag(id: string, x: number, y: number) {
    this.dragged = { id, x, y };
  }
  /** Let go: where it was left, and its size. */
  drop(): { x: number; y: number; size: number } | undefined {
    const d = this.dragged;
    this.dragged = undefined;
    const t = d && this.made.get(d.id)?.token;
    return d && t ? { x: d.x, y: d.y, size: t.size } : undefined;
  }

  draw(scale: number, left: number, top: number) {
    this.ring.clear();
    for (const m of this.made.values()) {
      const t = m.token;
      const { x, y } = this.dragged?.id === t.id ? this.dragged : t;
      const side = t.size * this.cell;
      m.body.position.set(x, y);
      m.body.scale.set(side / UNIT);
      m.face.rotation = (t.rotation * Math.PI) / 180;
      // Names where there's room for them; the one pointed at or selected, always (over the others).
      const named = t.id === this.selected || t.id === this.pointed;
      m.label.visible = named || m.label.width <= side * scale * 1.3;
      if (named) this.labels.addChild(m.label);
      m.label.position.set(Math.round(left + x * scale), Math.round(top + (y + side / 2) * scale + 2));
      if (t.id !== this.selected) continue;
      const r = side / 2 + 4 / scale;
      (t.shape === "circle" ? this.ring.circle(x, y, r) : this.ring.roundRect(x - r, y - r, 2 * r, 2 * r, side * 0.08)).stroke({ color: 0xf2d27a, width: 3 / scale });
    }
  }
}

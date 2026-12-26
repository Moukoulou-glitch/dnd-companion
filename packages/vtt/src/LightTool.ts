import type { Graphics } from "pixi.js";
import { reach, towards, type Glow, type Light } from "./shared/lights";
import type { Change, Corner } from "./shared/walls";
import type { How, Tool } from "./WallTool";

/** Sets lights down on the map, takes hold of them, and moves them. */
export class LightTool implements Tool {
  lights: Light[] = [];
  cell = 100;
  picked?: string | undefined;
  /** What a click on an empty place sets down; none: it only lets go. */
  next?: Glow | undefined;
  private scale = 1;
  private held?: { light: Light; at: Corner; from: Corner; moved: boolean; /** Its handle: it's being aimed. */ aim?: number | undefined } | undefined;
  constructor(private readonly on: { change(c: Change<Light>): void; pick(id: string | undefined): void; redraw(): void }) {}

  private hit(p: Corner): Light | undefined {
    return [...this.lights].reverse().find((l) => Math.hypot(l.x - p[0], l.y - p[1]) * this.scale < 16);
  }
  /** Where the handle that aims a beam is: along its middle, always in reach. */
  private handle(l: Light, direction = l.direction ?? 0): Corner {
    const a = ((direction - 90) * Math.PI) / 180;
    const far = Math.max(46 / this.scale, Math.min(reach(l.bright || l.dim, this.cell), 220 / this.scale));
    return [l.x + Math.cos(a) * far, l.y + Math.sin(a) * far];
  }
  down(p: Corner, _how: How, mouse: boolean): boolean {
    const one = this.lights.find((l) => l.id === this.picked);
    if (one?.angle && one.angle < 360) {
      const h = this.handle(one);
      if (Math.hypot(h[0] - p[0], h[1] - p[1]) * this.scale < 14) {
        this.held = { light: one, at: [one.x, one.y], from: p, moved: false, aim: one.direction ?? 0 };
        return true;
      }
    }
    const light = this.hit(p);
    if (!light) return mouse;
    this.on.pick(light.id);
    this.held = { light, at: [light.x, light.y], from: p, moved: false };
    return true;
  }
  move(p: Corner, how: How) {
    const h = this.held;
    if (!h) return;
    if (!h.moved && Math.hypot(p[0] - h.from[0], p[1] - h.from[1]) * this.scale < 4) return;
    h.moved = true;
    if (h.aim !== undefined) {
      // By fives; to the degree with Alt.
      const way = towards(h.light, { x: p[0], y: p[1] });
      h.aim = how.free ? way : (Math.round(way / 5) * 5) % 360;
      return this.on.redraw();
    }
    h.at = [h.light.x + p[0] - h.from[0], h.light.y + p[1] - h.from[1]];
    this.on.redraw();
  }
  up(p: Corner, how: How) {
    const h = this.held;
    this.held = undefined;
    if (!h) return this.click(p, how);
    if (h.moved) this.on.change({ remove: [], put: [h.aim !== undefined ? { ...h.light, direction: h.aim } : { ...h.light, x: h.at[0], y: h.at[1] }] });
    this.on.redraw();
  }
  click(p: Corner, _how: How) {
    const light = this.hit(p);
    if (light) return this.on.pick(light.id);
    if (!this.next) return this.on.pick(undefined);
    const made: Light = { ...this.next, id: crypto.randomUUID(), x: Math.round(p[0]), y: Math.round(p[1]) };
    this.on.change({ remove: [], put: [made] });
    this.on.pick(made.id);
  }
  key(key: string): boolean {
    if (key === "Escape" && this.picked) {
      this.on.pick(undefined);
      return true;
    }
    if ((key === "Delete" || key === "Backspace") && this.picked) {
      this.on.change({ remove: [this.picked], put: [] });
      this.on.pick(undefined);
      return true;
    }
    return false;
  }
  draw(g: Graphics, scale: number) {
    this.scale = scale;
    const px = 1 / scale;
    for (const l of this.lights) {
      const [x, y] = this.held?.light.id === l.id ? this.held.at : [l.x, l.y];
      const color = parseInt(l.color.slice(1), 16);
      const picked = l.id === this.picked;
      if (picked) {
        const beam = !!l.angle && l.angle < 360;
        const direction = this.held?.light.id === l.id && this.held.aim !== undefined ? this.held.aim : (l.direction ?? 0);
        const [mid, half] = [((direction - 90) * Math.PI) / 180, ((l.angle ?? 360) * Math.PI) / 360];
        const shape = (r: number) => (beam ? g.moveTo(x, y).arc(x, y, r, mid - half, mid + half).lineTo(x, y).closePath() : g.circle(x, y, r));
        shape(reach(l.bright + l.dim, this.cell)).fill({ color, alpha: 0.06 }).stroke({ color, width: 1.5 * px, alpha: 0.6 });
        if (l.bright) shape(reach(l.bright, this.cell)).fill({ color, alpha: 0.08 }).stroke({ color, width: 1.5 * px });
        if (beam) {
          const [hx, hy] = this.handle({ ...l, x, y }, direction);
          g.moveTo(x, y).lineTo(hx, hy).stroke({ color: 0xffffff, width: 1.5 * px, alpha: 0.7 });
          g.circle(hx, hy, 7 * px).fill(0xffffff).stroke({ color: 0x0c1018, width: 1.5 * px });
        }
      }
      g.circle(x, y, 13 * px).fill({ color: 0x1d2533, alpha: 0.95 }).stroke({ color: picked ? 0xffffff : color, width: 2 * px });
      // A small sun; hollow when it's out.
      if (l.off) g.circle(x, y, 4 * px).stroke({ color, width: 1.5 * px });
      else g.circle(x, y, 4 * px).fill(color);
      for (let i = 0; i < 8 && !l.off; i++) {
        const a = (i * Math.PI) / 4;
        g.moveTo(x + Math.cos(a) * 6.5 * px, y + Math.sin(a) * 6.5 * px).lineTo(x + Math.cos(a) * 9.5 * px, y + Math.sin(a) * 9.5 * px);
        g.stroke({ color, width: 1.5 * px });
      }
    }
  }
}

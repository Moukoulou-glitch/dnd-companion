import { describe, expect, it, vi } from "vitest";

// Only what the layer asks of Pixi: its shapes and words, with no screen.
vi.mock("pixi.js", () => {
  class Container { children: unknown[] = []; visible = true; addChild(...c: unknown[]) { this.children.push(...c); } removeChildren() { return this.children.splice(0) as { destroy(): void }[]; } }
  const chain: object = new Proxy({}, { get: () => () => chain });
  class Graphics extends Container { clear() { return chain; } }
  class Text { anchor = { set: () => undefined }; position = { x: 0, y: 0, set(x: number, y: number) { this.x = x; this.y = y; } }; scale = { set: () => undefined }; destroy() { /* gone */ } }
  return { Container, Graphics, Text };
});
import { GroundLayer } from "../../vtt/src/GroundLayer.js";
import { Heights } from "../../vtt/src/shared/ground.js";

describe("T1: heights told before the map's screen is there", () => {
  it("are taken in, and written once it's drawn", () => {
    let screen: number | undefined;
    const layer = new GroundLayer(() => {
      if (!screen) throw new Error("no screen yet");
      return screen;
    });
    const zones = new Heights([{ id: "00000000-0000-4000-8000-000000000001", feet: 10, points: [[0, 0], [300, 0], [300, 300], [0, 300]] }], { width: 512, height: 512 }).told();
    layer.set(zones);
    screen = 1;
    layer.draw(100, 1, () => false);
    const words = layer.all.children[2] as unknown as { children: unknown[] };
    expect(words.children).toHaveLength(1);
    // Someone stands on it: elsewhere, and there it stays when they've gone.
    const at = () => (words.children[0] as { position: { x: number; y: number } }).position;
    const was = { x: at().x, y: at().y };
    layer.draw(100, 1, (x, y) => Math.hypot(x - was.x, y - was.y) < 60);
    const now = { x: at().x, y: at().y };
    expect(Math.hypot(now.x - was.x, now.y - was.y)).toBeGreaterThan(60);
    layer.draw(100, 1, () => false);
    expect({ x: at().x, y: at().y }).toEqual(now);
    layer.set([]);
    layer.draw(100, 1, () => false);
    expect(words.children).toHaveLength(0);
  });
});

import { describe, expect, it, vi } from "vitest";

// Only what the layer asks of Pixi: its shapes and words, with no screen.
vi.mock("pixi.js", () => {
  class Container { children: unknown[] = []; visible = true; addChild(...c: unknown[]) { this.children.push(...c); } removeChildren() { return this.children.splice(0) as { destroy(): void }[]; } }
  const chain: object = new Proxy({}, { get: () => () => chain });
  class Graphics extends Container { clear() { return chain; } }
  class Text { anchor = { set: () => undefined }; position = { set: () => undefined }; scale = { set: () => undefined }; destroy() { /* gone */ } }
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
    layer.draw(100, 1);
    const words = layer.all.children[2] as unknown as { children: unknown[] };
    expect(words.children).toHaveLength(1);
    layer.set([]);
    layer.draw(100, 1);
    expect(words.children).toHaveLength(0);
  });
});

import { describe, expect, it } from "vitest";
import { peek, piles, under, type Standing } from "../../vtt/src/shared/stack.js";
import { measure } from "../../vtt/src/shared/measure.js";
import { NO_GRID } from "../../vtt/src/shared/table.js";
import { RulerTool } from "../../vtt/src/RulerTool.js";

const t = (id: string, more: Partial<Standing> = {}): Standing => ({ id, x: 150, y: 150, size: 1, ...more });
const order = (all: Standing[], front?: string) => [...piles(all, 100, front)].sort((a, b) => a[1].at - b[1].at).map(([id]) => id);
const ids = (all: Standing[], x = 150, y = 150) => under(all, 100, x, y).map((k) => k.id);

describe("D2b: tokens in one place", () => {
  it("the higher on top; the fallen below; on one level, the last to come", () => {
    expect(order([t("ground"), t("bat", { height: 60 }), t("hawk", { height: 30 }), t("pit", { height: -10 })])).toEqual(["bat", "hawk", "ground", "pit"]);
    expect(order([t("a"), t("dead", { height: 60, down: true }), t("b")])).toEqual(["b", "a", "dead"]);
  });
  it("the one selected comes to the front; a player's own is there already", () => {
    const all = [t("mine", { mine: true }), t("bat", { height: 60 })];
    expect(order(all)).toEqual(["mine", "bat"]);
    expect(order(all, "bat")).toEqual(["bat", "mine"]);
  });
  it("a pile is of those as big, nearly in one place: not of neighbours, nor of a goblin under a dragon", () => {
    const p = piles([t("a"), t("b", { x: 160 }), t("next", { x: 250 }), t("dragon", { size: 3 }), t("half", { x: 200 })], 100);
    expect([...p].map(([id, x]) => [id, x.of])).toEqual([["b", 2], ["a", 2], ["next", 1], ["dragon", 1], ["half", 1]]);
  });
  it("those below peek out, and never wander off", () => {
    expect([0, 1].map((at) => peek({ at, of: 2 }))).toEqual([0, 0.3]);
    for (const of of [3, 6, 20]) expect(peek({ at: of - 1, of })).toBeCloseTo(0.6);
    expect(peek(undefined)).toBe(0);
  });
  it("all who stand at a point: one's own, then the smaller; the same order whoever's selected", () => {
    const all = [t("dragon", { size: 3, height: 30 }), t("goblin"), t("bat", { height: 60 }), t("rat", { size: 0.5 })];
    expect(ids(all)).toEqual(["rat", "bat", "goblin", "dragon"]);
    expect(ids(all, 150, 260)).toEqual(["dragon"]);
    expect(ids([...all, t("mine", { size: 2, mine: true })])[0]).toBe("mine");
    // A round one isn't in its corners; a square one is.
    expect(ids([t("round"), t("square", { shape: "square" })], 195, 195)).toEqual(["square"]);
  });
  it("the ruler, from one to another in the same place", () => {
    let now: { spots: unknown[] } | undefined;
    const bat = { x: 150, y: 150, size: 1, height: 60 };
    const goblin = { x: 150, y: 150, size: 1 };
    const tool = new RulerTool({ token: () => bat, changed: (r) => (now = r) });
    tool.grid = { ...NO_GRID, type: "square", size: 100 };
    const how = { free: false, straight: false };
    tool.click([150, 150], how);
    // Its way isn't done yet: nothing to pick from.
    expect(tool.still).toBe(false);
    tool.click([150, 150], how);
    expect(tool.still).toBe(true);
    tool.swap("last", goblin);
    expect(now!.spots).toEqual([bat, goblin]);
    expect(measure(tool.grid, "five", now!.spots as never)).toMatchObject({ total: 0, up: -60, whole: 60 });
    tool.swap("first", goblin);
    expect(now!.spots).toEqual([goblin, goblin]);
  });
});

import { describe, expect, it } from "vitest";
import { frameOf, NEWS_MS, USED_MS, Wakes } from "../../app/src/frame.js";
import { BAR, changed, fitted, front, opened as openIt, sheetOf, used, WARM, warmed, WINDOWS_MAX, type Win } from "../../vtt/src/shared/windows.js";

const SCREEN = { w: 1300, h: 900 };
const SIZE = { w: 440, h: 700 };
let made = 0;
const opened = (all: readonly Win[], of: string, title: string, size: typeof SIZE, room: typeof SCREEN) => openIt(all, of, title, size, room, `w${++made}`);

describe("E5: the companion's windows", () => {
  it("one for each thing, in front when it's asked for again, also when it was small", () => {
    let all: Win[] = opened([], "character:a", "Lyra", SIZE, SCREEN);
    all = opened(all, "character:b", "Borin", SIZE, SCREEN);
    expect(all.map((w) => [w.title, w.x])).toEqual([["Lyra", 320], ["Borin", 356]]);
    all = changed(all, "character:a", { small: true }, SCREEN);
    all = opened(all, "character:a", "Lyra", SIZE, SCREEN);
    expect(all).toHaveLength(2);
    expect(all[0]).toMatchObject({ small: false });
    expect(all[0]!.z).toBeGreaterThan(all[1]!.z);
    // Never in another order: moving one in the page would load it anew.
    all = front(all, "character:b");
    expect(all.map((w) => w.title)).toEqual(["Lyra", "Borin"]);
    expect(all[1]!.z).toBeGreaterThan(all[0]!.z);
  });
  it("so many and no more: the one longest behind goes", () => {
    let all: Win[] = [];
    for (let i = 0; i < WINDOWS_MAX; i++) all = opened(all, `character:${i}`, "x", SIZE, SCREEN);
    all = front(all, "character:0");
    all = opened(all, "character:new", "x", SIZE, SCREEN);
    expect(all.map((w) => w.of)).toEqual(["character:0", "character:2", "character:3", "character:4", "character:new"]);
  });
  it("one made ready is taken by the next to open, where it stands; it's nobody's till then", () => {
    let all = warmed(opened([], "character:a", "Lyra", SIZE, SCREEN), "ready");
    expect(warmed(all, "again")).toEqual(all);
    expect(used(all).map((w) => w.title)).toEqual(["Lyra"]);
    all = opened(all, "character:b", "Borin", SIZE, SCREEN);
    expect(all[1]).toMatchObject({ id: "ready", of: "character:b", x: 356 });
    expect(all.some((w) => w.of === WARM)).toBe(false);
    // It doesn't count among those that may be open, and none's made ready with no room for it.
    for (let i = 0; i < WINDOWS_MAX; i++) all = opened(warmed(all, `r${i}`), `character:${i}`, "x", SIZE, SCREEN);
    expect(used(all)).toHaveLength(WINDOWS_MAX);
    expect(warmed(all, "x").some((w) => w.of === WARM)).toBe(false);
  });
  it("always within reach: its bar stays on the screen, whatever it's dragged to or the screen becomes", () => {
    const w = opened([], "a", "x", SIZE, SCREEN)[0]!;
    expect(fitted({ ...w, x: 5000, y: -300 }, SCREEN)).toMatchObject({ x: 1220, y: 0 });
    expect(fitted({ ...w, x: -5000, y: 5000 }, SCREEN)).toMatchObject({ x: -360, y: 900 - BAR });
    expect(fitted({ ...w, w: 9999, h: 10 }, SCREEN)).toMatchObject({ w: 1284, h: 240 });
  });
  it("opens a sheet, a place in the combat, or a stat block; for a chair, nothing", () => {
    const fight = { id: "f1", order: [{ key: "m:1", creature: "creature:ogre" }] };
    expect(sheetOf({ character: "a", monster: null }, fight)).toEqual({ of: "character:a", what: "Sheet" });
    expect(sheetOf({ character: null, monster: "m:1", creature: "creature:ogre" }, fight)?.of).toBe("monster:f1:m:1");
    // A companion's own; what only floats there is its caster's.
    expect(sheetOf({ character: "a~c.wolf" }, null)?.of).toBe("character:a~c.wolf");
    expect(sheetOf({ character: "a~f.spiritual-weapon" }, null)?.of).toBe("character:a");
    // Its combat is over: its stat block still.
    expect(sheetOf({ character: null, monster: "m:1", creature: "creature:ogre" }, null)?.of).toBe("creature:creature:ogre");
    expect(sheetOf({ character: null }, fight)).toBeUndefined();
  });
  it("the companion reads the same from its address, and nothing else", () => {
    const of = (o: string) => frameOf(`?window=${encodeURIComponent(o)}`);
    expect(of("character:a~c.wolf")).toEqual({ open: "character", id: "a", beside: "c.wolf" });
    expect(of("warm")).toEqual({ open: "warm" });
    expect(of("character:p3-0")).toEqual({ open: "character", id: "p3-0" });
    expect(of("monster:f1:m:1")).toEqual({ open: "monster", enc: "f1", key: "m:1" });
    expect(of("creature:creature:ogre")).toEqual({ open: "creature", id: "creature:ogre" });
    expect([of("monster:f1"), of("monster::x"), of("admin:x"), of("character:"), frameOf(""), frameOf("?x=1")]).toEqual(Array(6).fill(undefined));
  });
  it("asks while it's used and for a little after news, then rests", () => {
    const w = new Wakes(0);
    expect([w.awake(1), w.awake(USED_MS + 1)]).toEqual([true, false]);
    // News: awake for a moment; it had been asleep.
    expect(w.wake(USED_MS + 10, NEWS_MS)).toBe(true);
    expect([w.awake(USED_MS + 20), w.awake(USED_MS + 11 + NEWS_MS)]).toEqual([true, false]);
    // News doesn't cut short what a touch gave.
    w.wake(1e6, USED_MS);
    expect(w.wake(1e6 + 5, NEWS_MS)).toBe(false);
    expect(w.awake(1e6 + USED_MS - 1)).toBe(true);
  });
});

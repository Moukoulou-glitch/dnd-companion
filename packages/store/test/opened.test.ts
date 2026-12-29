import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Character } from "@dnd/schema";
import { tableRegistry } from "../../engine/test/helpers.js";
import { CharacterLog, HybridClock, OpenCharacters } from "../src/index.js";

const reg = tableRegistry();
const base = Character.parse(JSON.parse(readFileSync("content/fixtures/beren.json", "utf8")));
/** Two devices on one character; each op a moment after the one before, or slipped in among the others'. */
function two() {
  let now = 1_800_000_000_000;
  const at = (name: string) => new HybridClock(name, () => (now += 7));
  return { a: new CharacterLog(base, reg, at("a"), "player"), b: new CharacterLog(base, reg, at("b"), "dm"), whole: (l: CharacterLog) => new CharacterLog(base, reg, at("c"), "x", [...l.operations], l.undone) };
}
const same = (l: CharacterLog, w: CharacterLog) => {
  expect(l.character).toEqual(w.character);
  expect(l.history.map((h) => [h.op.id, h.notes, h.hp])).toEqual(w.history.map((h) => [h.op.id, h.notes, h.hp]));
};

describe("a long log takes in what's new without starting over", () => {
  it("whatever comes, wherever it falls, whoever undoes what: the same as replaying it all", () => {
    const { a, b, whole } = two();
    let seed = 7;
    const r = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let i = 0; i < 260; i++) {
      const l = r(2) ? a : b;
      const what = r(12);
      if (what === 0) l.undo();
      else if (what === 1) l.redo();
      else if (what < 7) l.record("damage", { amount: 1 + r(6) });
      else l.record("heal", { amount: 1 + r(6) });
      if (r(5) === 0) {
        a.merge([...b.operations], b.undone);
        same(a, whole(a));
      }
      if (r(9) === 0) {
        b.merge([...a.operations], a.undone);
        same(b, whole(b));
      }
      // And it can still be undone after what came in.
      if (r(20) === 0) {
        a.undo();
        same(a, whole(a));
      }
    }
  });
  it("the account's newer copy, in this one's place: the same as opened from its start, and only what's new is worked out", () => {
    const { a, b } = two();
    let now = 1_900_000_000_000;
    const read = (l: CharacterLog, from = base) => new CharacterLog(from, reg, new HybridClock("d", () => (now += 7)), "player", JSON.parse(JSON.stringify(l.operations)), l.undone);
    for (let i = 0; i < 90; i++) a.record(i % 2 ? "heal" : "damage", { amount: 1 });
    let here = read(a).after(read(a));
    same(here, read(a));
    b.merge([...a.operations]);
    for (let i = 0; i < 40; i++) {
      if (i % 7 === 3) b.undo();
      else if (i % 7 === 5) a.record("heal", { amount: 2 });
      else b.record("damage", { amount: 1 + (i % 3) });
      b.merge([...a.operations], a.undone);
      here = read(b).after(here);
      same(here, read(b));
      // It can be gone on with, and undone.
      if (i % 5 === 0) {
        const more = read(b).after(here);
        more.record("damage", { amount: 1 });
        more.undo();
        expect(more.character).toEqual(here.character);
      }
    }
    // Another start: nothing of the old one holds.
    const other = { ...base, name: "Other" };
    same(read(b, other).after(here), read(b, other));
  });
  it("one more change to 600 is one more step, not 600", () => {
    const { a, b } = two();
    for (let i = 0; i < 600; i++) a.record(i % 2 ? "heal" : "damage", { amount: 1 });
    b.merge([...a.operations]);
    void b.character;
    a.record("damage", { amount: 3 });
    let t = performance.now();
    b.merge([...a.operations]);
    expect(b.character.hp).toEqual(a.character.hp);
    expect(performance.now() - t).toBeLessThan(150);
  });
  it("goes on from where it stood when the app was last open, if its log says the same", () => {
    const { a } = two();
    for (let i = 0; i < 40; i++) a.record("damage", { amount: 1 });
    const saved = (l: CharacterLog) => ({ id: "x", data: { snapshot: base, ops: [...l.operations], undone: l.undone } });
    const first = new OpenCharacters(reg);
    first.open(saved(a));
    const stood = JSON.parse(JSON.stringify(first.standing("x")));
    a.record("heal", { amount: 9 });
    expect(new OpenCharacters(reg, undefined, () => stood).open(saved(a)).character).toEqual(a.character);
    // One of them undone since, another snapshot: from before that.
    a.undo();
    a.undo();
    expect(new OpenCharacters(reg, undefined, () => stood).open(saved(a)).character).toEqual(a.character);
    expect(new OpenCharacters(reg, undefined, () => ({ ...stood, snapshot: "{}" })).open(saved(a)).character).toEqual(a.character);
  });
});

import { describe, expect, it } from "vitest";
import { CharacterLog, HybridClock, isUndone } from "@dnd/store";
import { mergeCopies, toCloud, type CloudData } from "../src/cloud.js";
import { loadCharacter, tableRegistry } from "../../engine/test/helpers.js";

const reg = tableRegistry();
const base = loadCharacter("beren");
let t = 1_700_000_000_000;
const clock = (d: string) => new HybridClock(d, () => (t += 1000));
const logOf = (d: string, data?: CloudData) => new CharacterLog(data?.snapshot ?? base, reg, clock(d), d, data?.ops ?? [], data?.undone);
const dataOf = (l: CharacterLog): CloudData => toCloud({ id: base.id, snapshot: l.base, ops: [...l.operations], undone: l.undone });
const hurt = (l: CharacterLog, amount: number) => l.record("damage", { amount });
const hp = (l: CharacterLog) => l.character.hp.current;
const full = hp(logOf("x"));

describe("0.5b: an undone change stays undone when copies join", () => {
  it("undone here while someone else's change reached the account", () => {
    const phone = logOf("phone");
    hurt(phone, 1);
    hurt(phone, 5);
    const account = logOf("dm", dataOf(phone));
    hurt(account, 2);
    phone.undo();
    const joined = mergeCopies(dataOf(phone), dataOf(account));
    expect(joined.ops.map((o) => (o.payload as { amount: number }).amount)).toEqual([1, 2]);
    // Whichever side joins them.
    expect(mergeCopies(dataOf(account), dataOf(phone)).ops).toEqual(joined.ops);
    phone.merge(joined.ops, joined.undone);
    expect(hp(phone)).toBe(full - 3);
  });
  it("the DM's open copy lets go of what the player undid, and doesn't send it back", () => {
    const phone = logOf("phone");
    hurt(phone, 5);
    const dm = logOf("dm", dataOf(phone));
    phone.undo();
    expect(dm.merge([...phone.operations], phone.undone)).toBe(1);
    hurt(dm, 2);
    expect(dataOf(dm).ops.length).toBe(1);
    expect(hp(dm)).toBe(full - 2);
  });
  it("redone: it's back, also on a device that heard it was undone", () => {
    const phone = logOf("phone");
    hurt(phone, 5);
    phone.undo();
    const tablet = logOf("tablet", dataOf(phone));
    hurt(tablet, 2);
    phone.redo();
    tablet.merge([...phone.operations], phone.undone);
    expect(hp(tablet)).toBe(full - 7);
    // Undone on two devices, redone on one: the other has nothing left to redo.
    const a = logOf("a", dataOf(phone));
    const b = logOf("b", dataOf(phone));
    a.undo();
    b.undo();
    a.redo();
    b.merge([...a.operations], a.undone);
    expect(b.canRedo).toBe(false);
    expect(b.operations.length).toBe(1);
  });
  it("saved before this version: opens as it was, and nothing extra is stored until something is undone", () => {
    const old = dataOf(logOf("phone"));
    expect("undone" in old).toBe(false);
    expect("undone" in mergeCopies(old, old)).toBe(false);
  });
  it("three devices changing and undoing at random end the same, in any order of joining", () => {
    let s = 7;
    const rnd = (n: number) => (s = (s * 48271) % 2147483647) % n;
    for (let round = 0; round < 40; round++) {
      const ds = ["a", "b", "c"].map((d) => logOf(d));
      for (let i = 0; i < 25; i++) {
        const l = ds[rnd(3)]!;
        const what = rnd(6);
        if (what < 3) hurt(l, 1);
        else if (what === 3) l.undo();
        else if (what === 4) l.redo();
        else {
          const o = ds[rnd(3)]!;
          l.merge([...o.operations], o.undone);
        }
      }
      const [a, b, c] = ds.map(dataOf) as [CloudData, CloudData, CloudData];
      const ids = (x: CloudData) => x.ops.map((o) => o.id);
      const one = mergeCopies(mergeCopies(a, b), c);
      expect(ids(mergeCopies(c, mergeCopies(b, a)))).toEqual(ids(one));
      expect(new Set(ids(one)).size).toBe(one.ops.length);
      expect(one.ops.some((o) => isUndone(one.undone, o.id))).toBe(false);
    }
  });
});

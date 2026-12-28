import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { ContentRegistry } from "@dnd/engine";
import { Character } from "@dnd/schema";
import { CharacterLog, HybridClock, parseOps } from "@dnd/store";
import type { Bridge } from "@dnd/vtt-contract";
import { tableRegistry } from "../../engine/test/helpers.js";
import { handle as companion, type Env as CompanionEnv } from "../../server/src/index.js";
import { bridge } from "../../server/src/vtt.js";
import { d1 } from "../../server/test/d1.js";
import { Opened } from "../../vtt/src/shared/change.js";
import type { Change, SavedCharacter } from "../../vtt/src/shared/numbers.js";
import { inWords, marksOf, monsterMarks, pair, turnOf, type Turn } from "../../vtt/src/shared/turns.js";

const cb = { myTurn: true, round: 2, action: 0, extraActions: 0, attacks: 0, bonus: 0, reaction: 0, moved: 0, dashes: 0 };
describe("E2: what's left of a turn", () => {
  it("as the sheet counts it: Action Surge, and an Attack action not finished yet", () => {
    expect(turnOf(cb, 1)).toMatchObject({ on: true, round: 2, action: 1, bonus: true, reaction: true });
    expect(turnOf({ ...cb, action: 1, attacks: 1 }, 2).action).toBe(1);
    expect(turnOf({ ...cb, action: 1, attacks: 2 }, 2).action).toBe(0);
    expect(turnOf({ ...cb, action: 1, extraActions: 1 }, 1).action).toBe(1);
    expect(turnOf({ ...cb, action: 2 }, 1).action).toBe(0);
  });
  it("between turns only the reaction counts; a phone that hasn't heard of the turn yet doesn't show the last one's", () => {
    const spent = turnOf({ ...cb, action: 1, bonus: 1, reaction: 1 }, 1);
    expect(marksOf(spent, true, 2)).toEqual({ action: false, bonus: false, reaction: false });
    expect(marksOf(spent, false, 2)).toEqual({ reaction: false });
    expect(marksOf({ ...spent, on: false }, true, 3)).toEqual({ action: true, bonus: true, reaction: true });
    // It ended its turn itself, a moment before the combat moved on.
    expect(marksOf({ ...spent, on: false }, true, 2)).toEqual({ action: false, bonus: false, reaction: false });
    expect(marksOf(undefined, true, 1)).toBeUndefined();
    expect(monsterMarks({ bonus: true }, true)).toEqual({ action: true, bonus: false, reaction: true });
    expect(monsterMarks({ bonus: true, reaction: true }, false)).toEqual({ reaction: false });
    expect(inWords({ action: true, bonus: false, reaction: true })).toBe("Left: action, reaction");
    expect(inWords({ reaction: false })).toBe("Left: nothing");
  });
  it("the map's feet become the sheet's, never added to them; Dashes follow whichever changed", () => {
    // It moved on the map: 20 ft; the sheet has 10 typed on the phone: 20, not 30.
    let r = pair(undefined, "t1", { spent: 20, dash: 0 }, { moved: 10, dashes: 0 });
    expect(r.walk).toEqual({ moved: 20, dashes: 0 });
    // Heard back: nothing more to do. Typed on the phone after that: left alone till it moves again.
    r = pair(r.now, "t1", { spent: 20, dash: 0 }, { moved: 20, dashes: 0 });
    expect([r.walk, r.dash]).toEqual([undefined, undefined]);
    r = pair(r.now, "t1", { spent: 20, dash: 0 }, { moved: 25, dashes: 0 });
    expect(r.walk).toBeUndefined();
    // Dash on the phone goes to the map; taken off on the map, off the sheet.
    r = pair(r.now, "t1", { spent: 20, dash: 0 }, { moved: 25, dashes: 1 });
    expect([r.dash, r.walk]).toEqual([1, undefined]);
    r = pair(r.now, "t1", { spent: 20, dash: 1 }, { moved: 25, dashes: 1 });
    expect([r.dash, r.walk]).toEqual([undefined, undefined]);
    r = pair(r.now, "t1", { spent: 20, dash: 0 }, { moved: 25, dashes: 1 });
    expect([r.dash, r.walk]).toEqual([undefined, { moved: 25, dashes: 0 }]);
    // Taken back: 0. Before any move, nothing's said of feet.
    expect(pair(r.now, "t1", { spent: 0, dash: 0 }, { moved: 20, dashes: 0 }).walk).toEqual({ moved: 0, dashes: 0 });
    expect(pair(undefined, "t1", undefined, { moved: 15, dashes: 0 }).walk).toBeUndefined();
    // Another turn: from the start, though the numbers are the same.
    expect(pair(r.now, "t2", { spent: 20, dash: 0 }, { moved: 0, dashes: 0 }).walk).toEqual({ moved: 20, dashes: 0 });
  });
});

const DM = "dm@example.com";
const ELENI = "eleni@example.com";
let content: ContentRegistry;
let home: CompanionEnv;
let tabletop: Bridge;
let red: string;
const phone = async (as: string, method: string, path: string, body?: unknown) => {
  const res = await companion(new Request(`https://app.example${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }), home, undefined, Date.now(), { access: { aud: "home", getIdentity: async () => ({ email: as }) } });
  return { status: res.status, data: (await res.json()) as any };
};
const now = async (): Promise<SavedCharacter> => { const r = (await phone(DM, "GET", "/api/characters/beren")).data; return { id: r.id, version: r.version, data: r.data }; };
const log = async () => { const c = await now(); return new CharacterLog(Character.parse(c.data.snapshot), content, new HybridClock("phone"), "eleni", parseOps(c.data.ops)); };
const sent = async (what: Change) => {
  const w = new Opened(content).work(await now(), what);
  return { ...w, ok: w.ops.length ? (await tabletop.append(DM, red, "beren", w.ops)).ok : undefined };
};
beforeAll(() => void (content = tableRegistry()));
beforeEach(async () => {
  home = { DB: d1(), ADMIN_EMAIL: DM, TEAM_DOMAIN: "t.example", ACCESS_AUD: "home", DEFAULT_LIMIT: "6" };
  tabletop = bridge(home);
  const snapshot = { ...JSON.parse(readFileSync(new URL("../../../content/fixtures/beren.json", import.meta.url), "utf8")), id: "beren" };
  await phone(DM, "PUT", `/api/admin/players/${ELENI}`, {});
  await phone(ELENI, "PUT", "/api/characters/beren", { data: { id: "beren", snapshot, ops: [] }, name: "Beren" });
  await phone(DM, "PUT", "/api/admin/characters/beren/tags", { campaign: "Red" });
  await phone(DM, "PUT", "/api/admin/campaigns/Red/active", { active: true });
  const all = await tabletop.campaigns(DM);
  red = all.ok ? all.value.find((c) => c.name === "Red")!.id : "";
});
describe("E2: the turn, in the companion", () => {
  /** The player's phone: in the combat, its turn begun. */
  const begin = async () => {
    const l = await log();
    l.record("startCombat", {});
    l.record("startTurn", {});
    await phone(ELENI, "PUT", "/api/characters/beren", { data: { id: "beren", snapshot: l.base, ops: l.operations }, name: "Beren", baseVersion: (await now()).version });
  };
  const combat = async () => (await log()).character.combat;
  it("feet and Dashes to what the map counts, through the character's own log; a Dash takes the action", async () => {
    // Not in a combat, or not its turn there: nothing goes.
    expect((await sent({ do: "walk", moved: 20, dashes: 0 })).ops).toEqual([]);
    await begin();
    expect((await sent({ do: "walk", moved: 20, dashes: 0 })).ok).toBe(true);
    expect(await combat()).toMatchObject({ moved: 20, dashes: 0, action: 0 });
    expect((await sent({ do: "walk", moved: 45, dashes: 1 })).ok).toBe(true);
    expect(await combat()).toMatchObject({ moved: 45, dashes: 1, action: 1 });
    expect((await sent({ do: "walk", moved: 45, dashes: 1 })).ops).toEqual([]);
    expect((await sent({ do: "walk", moved: 0, dashes: 0 })).ok).toBe(true);
    expect(await combat()).toMatchObject({ moved: 0, dashes: 0, action: 0 });
  });
  it("an action, a bonus action, a reaction: used and given back, a begun Attack action whole", async () => {
    expect(await sent({ do: "use", kind: "action", used: true })).toMatchObject({ ops: [], notes: [expect.stringContaining("isn't in the combat")] });
    await begin();
    for (const kind of ["action", "bonus", "reaction"] as const) expect((await sent({ do: "use", kind, used: true })).ok).toBe(true);
    expect(await combat()).toMatchObject({ action: 1, bonus: 1, reaction: 1 });
    await sent({ do: "use", kind: "bonus", used: false });
    await sent({ do: "use", kind: "action", used: false });
    expect(await combat()).toMatchObject({ action: 0, bonus: 0, reaction: 1 });
    const l = await log();
    l.record("useEconomy", { kind: "attack" });
    await phone(ELENI, "PUT", "/api/characters/beren", { data: { id: "beren", snapshot: l.base, ops: l.operations }, name: "Beren", baseVersion: (await now()).version });
    expect(await combat()).toMatchObject({ action: 1, attacks: 1 });
    await sent({ do: "use", kind: "action", used: false });
    expect(await combat()).toMatchObject({ action: 0, attacks: 0 });
  });
  it("a monster's: kept by the combat, back when its turn begins, never told to players", async () => {
    const id = (await phone(DM, "POST", "/api/admin/combat", { campaign: "Red" })).data.id;
    const e = (await phone(DM, "POST", `/api/admin/combat/${id}`, { action: "add", monsters: [{ name: "Ogre", hp: 59, init: 12 }, { name: "Goblin", hp: 7, init: 8 }] })).data;
    const key = e.order.find((x: { name: string }) => x.name === "Ogre").key;
    await phone(DM, "POST", `/api/admin/combat/${id}`, { action: "begin" });
    const do1 = (what: "action" | "bonus" | "reaction", used = true) => tabletop.fightDo(DM, red, id, { do: "many", changes: [{ do: "used", key, what, used }] });
    const its = async () => { const f = await tabletop.fight(red); return f.ok ? f.value!.order.find((x) => x.key === key)!.used : "?"; };
    expect(await its()).toBeUndefined();
    for (const k of ["action", "bonus", "reaction"] as const) expect((await do1(k)).ok).toBe(true);
    expect(await its()).toEqual({ action: true, bonus: true, reaction: true });
    await do1("bonus", false);
    expect(await its()).toEqual({ action: true, bonus: false, reaction: true });
    const theirs = (await phone(ELENI, "GET", "/api/combat")).data.encounters[0].order;
    expect(JSON.stringify(theirs)).not.toMatch(/used|reaction/i);
    // The goblin's turn leaves it as it is; its own brings all back.
    for (let i = 0; i < 3; i++) {
      const f = await tabletop.fight(red);
      if (f.ok && f.value!.turn !== key) expect(await its()).toMatchObject({ action: true });
      await phone(DM, "POST", `/api/admin/combat/${id}`, { action: "next" });
      if ((await tabletop.fight(red) as { value: { turn: string } }).value.turn === key) break;
    }
    expect(await its()).toBeUndefined();
  });
});

import { awake, onNews } from "../frame";
import { beside, farther, reachIn, useCaught, useNear } from "../near";
import { Distance } from "./Distance";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ABILITIES, ABILITY_NAMES, type Ability, type Character, type CreatureDef, type Operation } from "@dnd/schema";
import { AdminApi, Cloud, MessagesApi, type EncounterEntry, type Encounter, type MonsterEffect } from "../cloud";
import { conditionsOf, effectOnMonster, formOf, givenBy, leftBy, spent, without } from "../monsterEffects";
import { registry } from "../content";
import { durationTimer, riderOf } from "@dnd/engine";
import { ASK_GRACE_MS, beforeMoves, attackAnswer, attackDamage, attackHits, attackState, damageAfter, decideNext, describeAnswer, exchangeOptions, helperOptions, saveDamage, withMove, type Ask, type AskBoon, type AskDamage, type AskSave, type HelpUse, type Move } from "../partyAsks";
import { SaveChange } from "./SaveChange";
import { besideId, besideRef, isThing, ownerOf } from "@dnd/vtt-contract";
import { guardAura, besideFacts, besideMode, besideOps, besideRoll } from "../besideSaves";
import { bareName, costNow, legendaryPaid } from "../legendaryTurns";
import { casterLevel, costOf, dayKey, diceAt, levelsFor, magicOf, raysOf, slotKey, slotsLeft, spellAttack, spellAttacks } from "../monsterMagic";
import { diceOf, multiattackCount, thrownRng } from "../monsterDice";
import {
  changeSave,
  lrLeftOf,
  monsterDamage,
  conditionFrom,
  damageOnMonster,
  concentrationSave,
  hitsBack,
  effectRoll,
  effectDefense,
  attackShouldHave,
  rollTerms,
  combineModes,
  targetModes,
  monsterReactions,
  probe,
  healthOf,
  monsterSave,
  monsterSheet,
  attackBody,
  attackOutcome,
  attackStart,
  autoMove,
  CONDITION_IDS,
  conditionsInText,
  choosy,
  coversGround,
  plainName,
  statSaves,
  useOf,
  type StatSave,
  damageAsks,
  damageInText,
  damageOps,
  dmStep,
  rollAttack,
  rollDice,
  rollMove,
  saveInText,
  saveOps,
  trueName,
  type Mode,
  type MonsterAttack,
  type TargetSheet,
} from "../monsterAsks";

const api = new Cloud();
const table = new MessagesApi();
/** How many are left of a level's slots, or of a spell's uses: one taken, or given back. */
function Uses({ name, left, of, set }: { name: string; left: number; of: number; set: (left: number) => void }) {
  return (
    <span className="chip uses">
      <button aria-label={`${name}: one used`} disabled={left <= 0} onClick={() => set(left - 1)}>
        −
      </button>
      {name}: {left}/{of}
      <button aria-label={`${name}: one back`} disabled={left >= of} onClick={() => set(left + 1)}>
        +
      </button>
    </span>
  );
}
/** What takes off a character what a monster's concentration held on them. */
const heldOff = (h: { instanceId: string; also?: string[] }) => [h.instanceId, ...(h.also ?? [])].map((instanceId) => ({ type: "removeEffect", payload: { instanceId } }));

/** What the DM's phone gives the combat page: a player's character as it stands, and sending changes to it. */
export interface DmTools {
  /** `version`: the account's newest: one read before at that version isn't read again. */
  sheet: (id: string, version?: number) => Promise<TargetSheet | undefined>;
  /** A character as it stands: who's beside it is read from it. */
  character?: (id: string) => Promise<Character | undefined>;
  /** C5b: a character's snapshot and operations (the combat summary replays them). */
  raw?: (id: string) => Promise<{ snapshot: Character; ops: Operation[] } | undefined>;
  send: (ids: string[], ops: { type: never; payload: Record<string, unknown> }[]) => Promise<{ sent: string[]; failed: string[] }>;
}

/** What the DM's phone keeps about each of its monsters' asks: the attack behind it (its damage) and how its roll came. */
interface Kept {
  attack?: MonsterAttack;
  mode?: Mode;
  /** What its own effects and conditions gave it as it attacked: still so when the roll comes later. */
  fx?: { terms: { name: string; value: string }[]; modes: ("advantage" | "disadvantage")[] };
  /** It strikes from within 5 feet. */
  near?: boolean;
  rollText?: string;
  damageText?: string;
  damaged?: boolean;
  /** Its save's damage (rolled once for every target) and how it came. */
  saveText?: string;
  /** C5b: written in the combat log. */
  logged?: boolean;
  /** A summoned creature's save, asked of its player: what comes of it is put on their sheet by this browser, once. */
  beside?: { owner: string; ref: string; body: AskSave; immune: string[]; done?: boolean };
  /**
   * A condition the monster's save puts on a character, held by its concentration: which spell, which effect on
   * whom; `landed` once the save failed, `released` once its concentration ended it.
   */
  held?: { monster: string; spell: string; instanceId: string; /** The second condition with it. */ also?: string[]; target: string; targetName: string; effectName: string; landed?: boolean; released?: boolean };
}
const KEPT_KEY = "dnd-dm-monster-asks";
function readKept(): Record<string, Kept> {
  try {
    return JSON.parse(localStorage.getItem(KEPT_KEY) ?? "{}") as Record<string, Kept>;
  } catch {
    return {};
  }
}
function writeKept(k: Record<string, Kept>) {
  try {
    // The newest 60 only.
    localStorage.setItem(KEPT_KEY, JSON.stringify(Object.fromEntries(Object.entries(k).slice(-60))));
  } catch {
    /* fine */
  }
}

/** What's kept here with what another open copy of the app has kept since. */
function both(here: Record<string, Kept>): Record<string, Kept> {
  const all = readKept();
  for (const [id, k] of Object.entries(here)) {
    // Done once is done, though this copy hasn't heard.
    const done = all[id]?.beside?.done;
    all[id] = { ...all[id], ...k, ...(done && k.beside ? { beside: { ...k.beside, done } } : {}) };
  }
  return all;
}

/**
 * C3: the asks from the DM's monsters, polled every 2 seconds while the combat page is open. A player's turn whose
 * time is up: the DM's app moves for them (rolls the save from their sheet, or no reaction) and puts what it comes to
 * on their character. An attack whose target answered before the roll (Warding Flare, Portent): rolled now.
 */
export function useMonsterAsks(tools: DmTools | undefined) {
  const [asks, setAsks] = useState<Ask[]>([]);
  const [skew, setSkew] = useState(0);
  const [kept, setKept] = useState<Record<string, Kept>>(readKept);
  const sheets = useRef(new Map<string, { version: number | undefined; sheet: TargetSheet }>());
  /** Each character's version at the account, and when that was asked. */
  const versions = useRef<{ of: Record<string, number>; at: number; asking?: Promise<void> | undefined }>({ of: {}, at: 0 });
  /** Asked now, unless that was a moment ago: one small question in place of reading every sheet again. */
  const versionsNow = useCallback((): Promise<void> => {
    const v = versions.current;
    if (Date.now() - v.at < 500) return Promise.resolve();
    return (v.asking ??= api.asks().then((r) => {
      if (typeof r === "object" && r.versions) Object.assign(v, { of: r.versions, at: Date.now() });
      v.asking = undefined;
    }));
  }, []);
  const busy = useRef(false);
  const again = useRef(false);
  const moving = useRef(new Set<string>());
  /** Cleared by the DM: gone from the list (the server keeps sending one until the player's side has seen it too). */
  const cleared = useRef(new Set<string>());
  const keep = useCallback((id: string, k: Kept) => {
    setKept((was) => {
      // Another copy of the app (a window on the tabletop) may have kept some meanwhile.
      const next = both(was);
      next[id] = { ...next[id], ...k };
      writeKept(next);
      return next;
    });
  }, []);
  const sheetOf = useCallback(
    async (id: string, fresh = false) => {
      const had = sheets.current.get(id);
      if (!fresh && had) return had.sheet;
      await versionsNow();
      const version = versions.current.of[id];
      if (had && version !== undefined && had.version === version) return had.sheet;
      const sh = await tools?.sheet(id, version);
      if (sh) sheets.current.set(id, { version, sheet: sh });
      return sh;
    },
    [tools, versionsNow],
  );
  const merge = (a: Ask) => setAsks((list) => (list.some((x) => x.id === a.id) ? list.map((x) => (x.id === a.id ? a : x)) : [...list, a]));
  const keptRef = useRef(kept);
  keptRef.current = kept;
  // C5b: the combats open on the page, to find a monster's (its log).
  const encRef = useRef<Encounter[]>([]);
  const track = useCallback((list: Encounter[]) => {
    encRef.current = list;
  }, []);
  /** A line in the log of the combat this monster is in. */
  const log = useCallback(async (monster: string, line: { kind: string; text: string; dmText?: string; data?: Record<string, unknown> }) => {
    const e = encRef.current.find((x) => x.order.some((o) => o.key === monster));
    if (e) await admin.combatDo(e.id, "log", line);
  }, []);

  /** A move from the DM's side (its own, or for the player whose time is up); the ops its answer puts on them. */
  const move = useCallback(
    async (a: Ask, m: Omit<Move, "side" | "at">, next: "target" | "from" | "done", answer?: unknown, side: "from" | "target" = "from") => {
      const r = await api.moveAsk(a.id, side, a.seq ?? 0, m, next, answer);
      if ("error" in r) return undefined;
      merge(r.ask as Ask);
      return r.accepted ? (r.ask as Ask) : undefined;
    },
    [],
  );
  /** Guiding Bolt's light on a character: this attack against them was the one with advantage. */
  const spendOn = useCallback(
    (id: string, sheet: TargetSheet) => {
      const gone = (sheet.effects as { id: string; instanceId?: string }[]).flatMap((e) => (e.id === "effect:guiding-bolt" && e.instanceId ? [{ type: "removeEffect", payload: { instanceId: e.instanceId } }] : []));
      if (gone.length && tools) void tools.send([id], gone as never);
    },
    [tools],
  );
  const step = useCallback(
    async (a: Ask, now: number) => {
      // Another monster's save is the DM's to settle; a summoned creature's is asked of its player.
      if (a.targetId.startsWith("m:") || a.kind === "boon") return;
      const what = dmStep(a, now, ASK_GRACE_MS);
      if (what === "none" || moving.current.has(`${a.id}:${a.seq ?? 0}`)) return;
      moving.current.add(`${a.id}:${a.seq ?? 0}`);
      const sheet = await sheetOf(a.targetId);
      if (what === "roll") {
        const k = keptRef.current[a.id];
        if (!k?.attack || !sheet) {
          await move(a, { kind: "pass", auto: true }, "done", { used: [], hit: false });
          return;
        }
        const before = (a.moves ?? []).filter((m) => m.kind === "before");
        const portent = before.find((m) => m.portent !== undefined)?.portent;
        const dis = before.some((m) => m.disadvantage);
        // Disadvantage from their reaction: with advantage too, the two cancel out.
        const mode: Mode = dis ? (k.mode === "advantage" ? "normal" : "disadvantage") : (k.mode ?? "normal");
        const md = combineModes(mode, ...(k.fx?.modes ?? []), ...targetModes(sheet, k.near ?? k.attack.kind === "melee"));
        const r = rollAttack(k.attack.toHit, md, await thrownRng(portent !== undefined ? [] : md === "normal" ? [20] : [20, 20]), portent, rollTerms(k.fx?.terms ?? []));
        spendOn(a.targetId, sheet);
        keep(a.id, { rollText: r.text });
        const rm = rollMove(r.roll, sheet);
        // After the roll the player may still answer it (Shield); the DM's own side has nothing more.
        const after = withMove(a, "from", rm);
        const next = decideNext(after, { target: sheet });
        await move(a, rm, next, next === "done" ? attackAnswer(after) : undefined);
        return;
      }
      const auto = autoMove(a, sheet);
      if (!auto) return;
      const done = await move(a, auto.move, "done", auto.answer);
      if (!done || !tools) return;
      // The DM's app ended it: what it comes to goes on the character from here.
      const b = done.body;
      const ans = done.answer as { success?: boolean; evasion?: boolean; taken?: { amount: number; type?: string }[] } | undefined;
      if (b.kind === "save" && ans?.success !== undefined) {
        const ops = saveOps(b, ans.success, ans.evasion, a.fromId);
        if (ops.length) await tools.send([a.targetId], ops as never);
      }
      if (b.kind === "damage") {
        const ops = damageOps(ans?.taken ?? b.parts, !!b.magical, a.fromId);
        if (ops.length) await tools.send([a.targetId], ops as never);
      }
    },
    [keep, move, sheetOf, tools, spendOn],
  );
  /** What a summoned creature's save came to, onto its player's sheet: once, whichever copy of the app gets there first. */
  const landBeside = useCallback(
    async (a: Ask) => {
      const saved = (a.answer as { boon?: { saved?: boolean } } | undefined)?.boon?.saved;
      if (saved === undefined || !tools) return;
      const go = async () => {
        // As it's written, not as this copy last knew it: another may have done it since.
        const k = (readKept()[a.id] ?? keptRef.current[a.id])?.beside;
        if (!k || k.done) return;
        const mark = (done: boolean) => {
          const now = both(keptRef.current);
          now[a.id] = { ...now[a.id], beside: { ...k, done } };
          writeKept(now);
          keptRef.current = now;
          keep(a.id, { beside: { ...k, done } });
        };
        mark(true);
        const ops = besideOps(k.ref, k.body, saved, k.immune);
        const r = ops.length ? await tools.send([k.owner], ops as never) : undefined;
        if (r?.failed.length) mark(false);
      };
      if ("locks" in navigator) await navigator.locks.request(`beside ${a.id}`, { ifAvailable: true }, async (lock) => void (lock && (await go())));
      else await go();
    },
    [tools, keep],
  );
  /** Rolled here for its player: their time is up, or the DM does it. */
  const rollBeside = useCallback(async (a: Ask, side: "from" | "target") => {
    const b = a.body;
    if (b.kind !== "boon" || !b.save || a.answer || moving.current.has(`${a.id}:beside`)) return;
    moving.current.add(`${a.id}:beside`);
    const r = await api.answerAsk(a.id, side, { used: [], boon: besideRoll(b.save), ...(side === "from" ? { auto: true } : {}) });
    moving.current.delete(`${a.id}:beside`);
    if (!("error" in r)) merge(r.ask as Ask);
  }, []);
  /** A summoned creature or companion has to save: its player is asked to roll for it. What to say of it, when nobody was. */
  const askBeside = useCallback(
    async (from: string, id: string, body: AskSave, saveText?: string, party: { id: string; name: string }[] = []): Promise<string> => {
      const owner = ownerOf(id);
      const ref = besideRef(id);
      const ch = await tools?.character?.(owner);
      const f = ch && ref ? besideFacts(ch, registry, ref) : undefined;
      if (!f || !ref || !tools) return "A summoned creature: it can't be read now, not asked.";
      if (f.hp <= 0) return `${f.name} is down already.`;
      const how = besideMode(f, body.ability, !!body.magical);
      if ("fails" in how) {
        const ops = besideOps(ref, body, false, f.immune);
        const r = ops.length ? await tools.send([owner], ops as never) : undefined;
        return `${f.name} is ${how.fails}: it fails${r?.failed.length ? " (not sent: the connection?)" : ""}.`;
      }
      // A paladin it stands near enough to, by the map: the best of them.
      const guards = await Promise.all(
        party.map(async (p) => {
          const mate = p.id === owner ? ch : await tools.character?.(p.id);
          const g = mate && guardAura(mate, registry);
          if (!g) return undefined;
          const r = await table.near(p.id);
          const feet = "error" in r ? undefined : r.near?.[id]?.feet;
          return feet !== undefined && feet <= g.feet ? { ...g, name: p.name } : undefined;
        }),
      );
      const guard = guards.flatMap((g) => (g ? [g] : [])).sort((a, b) => b.bonus - a.bonus)[0];
      const r = await api.ask(from, owner, "boon", { kind: "boon", what: body.what, forName: f.name.slice(0, 60), dice: "1d20", ends: [], save: { ability: body.ability, dc: body.dc, bonus: (f.saves[body.ability]?.bonus ?? 0) + (guard?.bonus ?? 0), ...(guard ? { note: `+${guard.bonus} of it from ${guard.name}'s Aura of Protection`.slice(0, 100) } : {}), ...(f.saves[body.ability]?.dice ? { dice: f.saves[body.ability]!.dice! } : {}), ...(how.mode ? { mode: how.mode, why: how.why! } : {}) } } satisfies AskBoon, undefined, undefined);
      if ("error" in r) return `${f.name}: not asked (${r.error}).`;
      keep(r.ask.id, { beside: { owner, ref, body, immune: f.immune }, ...(saveText ? { saveText } : {}) });
      merge(r.ask as Ask);
      return "";
    },
    [tools, keep],
  );
  const refresh = useCallback(async (): Promise<void> => {
    if (busy.current) return void (again.current = true);
    busy.current = true;
    keptRef.current = both(keptRef.current);
    try {
      const r = await api.asks();
      if (typeof r !== "object") return;
      if (r.versions) Object.assign(versions.current, { of: r.versions, at: Date.now() });
      // C3: the monsters' own asks; C4: players' on the monsters (the DM settles those).
      // (A helper's ask, Protection for the one attacked, waits on its own: not listed.)
      const mine = (r.asks as Ask[]).filter((a) => a.kind !== "help" && (a.kind !== "boon" || (!a.fromId.startsWith("m:hz-") && !!(a.body as AskBoon).save)) && (a.fromId.startsWith("m:") || (a.targetId.startsWith("m:") && !a.answer)));
      setAsks((was) => {
        // Kept until the DM clears it, though the server stops sending one both sides have seen.
        const ids = new Set(mine.map((a) => a.id));
        const next = [...was.filter((a) => !ids.has(a.id)), ...mine].filter((a) => !cleared.current.has(a.id));
        return JSON.stringify(next) === JSON.stringify(was) ? was : next;
      });
      const sk = r.now - Date.now();
      // A new clock only when it's really off (this runs all over the app now, not on the Combat page alone).
      setSkew((was) => (Math.abs(was - sk) > 500 ? sk : was));
      for (const a of mine) if (a.fromId.startsWith("m:")) void step(a, Date.now() + sk);
      for (const a of mine) {
        if (a.kind !== "boon" || !keptRef.current[a.id]?.beside) continue;
        if (a.answer) void landBeside(a);
        else if (Date.now() + sk > a.deadline + ASK_GRACE_MS) void rollBeside(a, "from");
      }
      // C5b: a monster's ask that's over (answered here or on the player's phone): in the combat log, once.
      for (const a of mine) {
        if (!a.fromId.startsWith("m:") || !a.answer || keptRef.current[a.id]?.logged) continue;
        const k = keptRef.current[a.id];
        const landed = !!k?.held && a.body.kind === "save" && (a.answer as { success?: boolean }).success === false;
        keep(a.id, { logged: true, ...(landed ? { held: { ...k!.held!, landed: true } } : {}) });
        // Its concentration ended while they were still saving: the condition comes straight off.
        if (landed && k!.held!.released && tools) void tools.send([k!.held!.target], heldOff(k!.held!) as never);
        const ans = a.answer as { hit?: boolean; taken?: { amount: number }[]; success?: boolean };
        const st = a.body.kind === "attack" ? attackState(a) : undefined;
        const amount = a.body.kind === "damage" ? (ans.taken ?? a.body.parts).reduce((n, p) => n + p.amount, 0) : a.body.kind === "save" && ans.success !== undefined ? saveDamage(a.body, ans.success, false).reduce((n, p) => n + p.amount, 0) : 0;
        void log(a.fromId, {
          kind: a.body.kind,
          text: `${a.fromName}: ${describeAnswer(a, (ab) => ABILITY_NAMES[ab])}`,
          ...(k?.rollText || k?.damageText || k?.saveText ? { dmText: [k.rollText && `Roll: ${k.rollText}`, k.damageText && `Damage: ${k.damageText}`, k.saveText && `Damage on a failure: ${k.saveText}`].filter(Boolean).join(" · ") } : {}),
          data: { from: a.fromId, fromName: a.fromName, to: a.targetId, toName: a.targetName, ...(amount > 0 ? { amount } : {}), ...(st && ans.hit && st.crit ? { crit: true } : {}), ...(st && st.natural === 1 ? { nat1: true } : {}) },
        });
      }
    } finally {
      busy.current = false;
      if (again.current) {
        again.current = false;
        void refresh();
      }
    }
  }, [step, keep, log, tools, landBeside, rollBeside]);
  useEffect(() => {
    // No combat left: nothing waits.
    if (!tools) return setAsks((was) => (was.length ? [] : was));
    void refresh();
    const every = setInterval(() => awake() && void refresh(), 2000);
    const off = onNews("asks", () => void refresh());
    return () => {
      clearInterval(every);
      off();
    };
  }, [tools, refresh]);
  const create = useCallback(async (from: string, target: string, body: Ask["body"], moves?: Omit<Move, "side" | "at">[], turn?: "from" | "target") => {
    const r = await api.ask(from, target, body.kind, body, moves, turn);
    if ("error" in r) return r.error;
    merge(r.ask as Ask);
    return r.ask as Ask;
  }, []);
  /** Off the DM's list only (a player's ask on a monster, settled: the player's side still has to see it). */
  const forget = useCallback((id: string) => {
    cleared.current.add(id);
    setAsks((list) => list.filter((a) => a.id !== id));
  }, []);
  const clear = useCallback(async (id: string) => {
    cleared.current.add(id);
    setAsks((list) => list.filter((a) => a.id !== id));
    await api.askSeen(id, "from");
  }, []);
  /** Changes straight onto a character (damage nobody reacts to): what went wrong, or "". */
  const send = useCallback(
    async (id: string, ops: { type: string; payload: Record<string, unknown> }[]) => {
      if (!tools) return "Only the DM can send.";
      const r = await tools.send([id], ops as never);
      return r.failed.length ? `Not sent: ${r.failed.join("; ")}` : "";
    },
    [tools],
  );
  /** A line for the DM at the top of the list (concentration lost), until they close it. */
  const [note, setNote] = useState("");
  /**
   * Its concentration ends: what it held on characters (Hold Person's paralysis) comes off them. Says who's free.
   */
  const release = useCallback(
    async (monster: string, spell: string, name: string) => {
      const mine = Object.entries(keptRef.current).filter(([, k]) => k.held && k.held.monster === monster && !k.held.released && k.held.spell.toLowerCase() === spell.toLowerCase());
      // A save still being answered: ended already, so its condition comes off as soon as it lands.
      for (const [id, k] of mine) if (!k.held!.landed) keep(id, { held: { ...k.held!, released: true } });
      const held = mine.filter(([, k]) => k.held!.landed);
      const pending = mine.length - held.length;
      if (!tools || (!held.length && !pending)) return "";
      const freed: string[] = [];
      const failed: string[] = [];
      for (const [id, k] of held) {
        const r = await tools.send([k.held!.target], heldOff(k.held!) as never);
        if (r.failed.length) failed.push(k.held!.targetName);
        else {
          freed.push(`${k.held!.targetName} (${k.held!.effectName})`);
          keep(id, { held: { ...k.held!, released: true } });
        }
      }
      const said = `${freed.length ? `${spell} ends: ${freed.join(", ")} free.` : `${spell} ends.`}${pending ? ` ${pending} save${pending === 1 ? "" : "s"} still being answered: no condition will stay.` : ""}${failed.length ? ` Not freed (no connection?): ${failed.join(", ")}.` : ""}`.trim();
      if (freed.length) void log(monster, { kind: "concentration", text: `${name} loses concentration on ${spell}: ${freed.join(", ")} free.` });
      return said;
    },
    [tools, keep, log],
  );
  /**
   * The others in the monster's combat who could step in for the one it attacks (Protection, Glorious Defense,
   * Interception…): asked all at once, the first one used counts; waits for them (their time, a little more).
   */
  const helpers = useCallback(
    async (monster: string, stage: "before" | "after" | "damage", forId: string, forName: string, ctx: { what: string; total?: number; ac?: number; crit?: boolean; parts?: { amount: number; type?: string }[]; melee?: boolean; ranged?: boolean; by?: string }, onWait?: (s: string | null) => void): Promise<{ use: HelpUse; helperId: string; helperName: string } | undefined> => {
      const e = encRef.current.find((x) => x.order.some((o) => o.key === monster));
      if (!e) return undefined;
      const mates = e.order.filter((o) => o.kind === "pc" && o.characterId && o.characterId !== forId);
      const can = (await Promise.all(mates.map(async (p) => ({ p, sh: await sheetOf(p.characterId!, true) })))).flatMap(({ p, sh }) => {
        const options = sh ? helperOptions(sh as never, stage, { ...(ctx.crit ? { crit: true } : {}), toggles: sh.toggles ?? [] }) : [];
        return options.length ? [{ id: p.characterId!, name: p.name, options }] : [];
      });
      if (!can.length) return undefined;
      const group = crypto.randomUUID();
      const ids = (await Promise.all(can.map((h) => api.ask(monster, h.id, "help", { kind: "help", group, stage, forId, forName, options: h.options, ...ctx }, undefined, undefined)))).flatMap((r) => ("error" in r ? [] : [r.ask.id]));
      if (!ids.length) return undefined;
      onWait?.(`${can.map((h) => h.name).join(", ")} can step in for ${forName}: waiting for them…`);
      try {
        for (;;) {
          // Every second, or as soon as there's word of an answer.
          await new Promise<void>((ok) => {
            const go = () => (clearTimeout(t), off(), ok());
            const t = setTimeout(go, 1000);
            const off = onNews("asks", go);
          });
          const r = await api.asks();
          if (typeof r !== "object") continue;
          const now = r.now;
          const list = ids.map((id) => (r.asks as Ask[]).find((a) => a.id === id));
          const won = list.find((a) => (a?.answer as { use?: HelpUse } | undefined)?.use);
          if (won) return { use: (won.answer as { use: HelpUse }).use, helperId: won.targetId, helperName: won.targetName };
          if (list.every((a) => !a || a.answer)) return undefined;
          const last = Math.max(...list.map((a) => a?.deadline ?? 0));
          if (now > last + 2500) {
            // Time's up: each still open is closed here, so a late answer can't count too (one that got in first wins).
            let late: { use: HelpUse; helperId: string; helperName: string } | undefined;
            let open = false;
            for (const a of list) {
              if (!a || a.answer) continue;
              const x = await api.answerAsk(a.id, "from", { used: [], late: true });
              if ("error" in x) {
                if (/still time/i.test(x.error)) open = true;
                continue;
              }
              const use = (x.ask.answer as { use?: HelpUse } | undefined)?.use;
              if (!x.accepted && use && !late) late = { use, helperId: x.ask.targetId, helperName: x.ask.targetName };
            }
            if (late) return late;
            if (!open) return undefined;
          }
        }
      } finally {
        onWait?.(null);
      }
    },
    [sheetOf],
  );
  return { asks, skew, kept, keep, create, move, clear, forget, sheetOf, refresh, send, note, say: setNote, track, log, release, helpers, spendOn, askBeside, rollBeside };
}
export type MonsterAsks = ReturnType<typeof useMonsterAsks>;

const ABILITY_SHORT = (a: Ability) => ABILITY_NAMES[a].slice(0, 3);
/** M1: the target that isn't in the app. */
const OTHER = "__someone-else";
/** L3: each monster's attacks this round (on this phone), by combat, monster and round. */
const attacksMade = new Map<string, number>();

/** The monster's attacks from its stat block (structured), or none for the DM's own (typed below). */
/** "reach 10 ft.", "range 80/320 ft."; of one that can be either, the farther. */
const reachOfText = (text: string, kind: "melee" | "ranged") => reachIn(/\brange (\d+(?:\/\d+)? ?(?:ft|feet))/i.exec(text)?.[1], true) ?? reachIn(/\breach (\d+ ?(?:ft|feet))/i.exec(text)?.[1]) ?? (kind === "melee" ? { feet: 5 } : undefined);
function attacksOf(def: CreatureDef | undefined): MonsterAttack[] {
  return (def?.actions ?? [])
    .filter((x) => x.attack)
    .map((x) => {
      const a = x.attack!;
      // Extra damage in its text ("plus 7 (2d6) poison damage") comes along: the first part is the attack's own.
      const extra = damageInText(x.text).slice(1);
      return { name: x.name, kind: a.kind, toHit: a.toHit, dice: a.damage, bonus: a.damageBonus, type: a.damageType, ...(reachOfText(x.text, a.kind) ? { reach: reachOfText(x.text, a.kind) } : {}), ...(extra.length ? { extra } : {}) };
    });
}

interface SaveForm {
  name: string;
  ability: Ability;
  dc: string;
  dice: string;
  bonus: string;
  type: string;
  onSuccess: "half" | "none";
  condition: string;
  rounds: string;
  magical: boolean;
  /** A second condition that comes with the first. */
  also?: string;
  /** One of its spells: what it is, and the effect it leaves. */
  spell?: { id: string; name: string; level: number };
  effect?: { id: string; name: string; rounds?: number };
  /** More damage of another type in the same hit (Flame Strike). */
  more?: { dice: string; type: string }[];
  /** Its area was sent to the map. */
  aimed?: boolean;
  /** It picks whom it takes: its own side isn't picked by itself. */
  choosy?: boolean;
  /** What it takes: legendary actions, or a slot or a use of the spell. `pay`: the DM's tick. */
  legendary?: { name: string; cost: number };
  /** The action of its stat block it's of, when that recharges or has so many uses a day. */
  of?: string;
  pay?: boolean;
  /** Its condition lasts while the monster concentrates (Hold Person): ends with it. */
  concentrate: boolean;
}
const blankSave = (): SaveForm => ({ name: "", ability: "dex", dc: "13", dice: "", bonus: "0", type: "", onSuccess: "half", condition: "", rounds: "", magical: false, concentrate: false });

/**
 * C3: the monster acts on the players: an attack against their AC (with their reactions asked), its damage on a hit,
 * a save with damage and a condition on a failure. What's under way shows below, as the players answer.
 */
export function MonsterActs({ e, m, def, ma, patch, only }: { e: Encounter; m: EncounterEntry; def: CreatureDef | undefined; ma: MonsterAsks; patch?: (p: Record<string, unknown>) => Promise<void>; /** P1: these of its asks alone (its hits, in the DM's alerts). */ only?: Ask[] }) {
  const pcs = e.order.filter((x) => x.kind === "pc" && x.characterId);
  const [targets, setTargets] = useState<string[]>([]);
  const [otherAc, setOtherAc] = useState("");
  const [mode, setMode] = useState<Mode>("normal");
  const [saidHere, setSaidHere] = useState("");
  const said = saidHere;
  // In the alerts the line goes once answered: what came of it is said on its own.
  const setSaid = only ? ma.say : setSaidHere;
  const [own, setOwn] = useState<{ name: string; toHit: string; dice: string; bonus: string; type: string; kind: "melee" | "ranged" }>({ name: "Attack", toHit: "4", dice: "1d6", bonus: "2", type: "slashing", kind: "melee" });
  const [save, setSave] = useState<SaveForm | null>(null);
  const attacks = attacksOf(def);
  /** E6: how far each is from it, on the map. */
  const near = useNear(only ? undefined : m.key);
  /** What the distances say of an attack on those picked. */
  const farOf = (at: MonsterAttack): string[] => {
    const close = beside(near, pcs.map((p) => ({ id: p.characterId!, name: p.name })), at.reach);
    return [
      ...targets.flatMap((id) => {
        const d = near[id];
        const far = d && farther(d.feet, at.reach);
        return far ? [`${pcs.find((p) => p.characterId === id)?.name ?? "They"}: ${d.feet} ft, ${far}`] : [];
      }),
      ...(close && targets.length ? [`${close.name} is beside it: disadvantage`] : []),
    ];
  };
  const saves = useMemo(() => (only ? [] : statSaves(def, registry.list("spell"))), [def, !only]);
  const magic = useMemo(() => magicOf(registry, only ? undefined : def), [def, !only]);
  /** Its spells with an attack roll, and the one in hand: at what level, and how many of its rays are made. */
  const zaps = useMemo(() => (only ? [] : spellAttacks(magic, def, registry.list("spell"))), [magic, def, !only]);
  const [zap, setZap] = useState<{ id: string; level: number; pay: boolean; made: number } | null>(null);
  const zapping = zap && zaps.find((x) => x.spell.id === zap.id);
  const caster = casterLevel(def);
  /** Its to hit without the proficiency its challenge gives. */
  const zapOf = (x: (typeof zaps)[number], level: number) => spellAttack(x, level, caster, x.toHit - (2 + Math.floor((Math.max(1, def?.cr ?? 1) - 1) / 4)));
  const castZap = async () => {
    if (!zap || !zapping) return;
    const cost = zap.pay && zap.made === 0 ? costOf(magic, m, zapping.spell, zap.level) : undefined;
    const taken = { ...(cost && cost.left > 0 ? { spent: { [cost.key]: (m.spent?.[cost.key] ?? 0) + 1 } } : {}), ...(zapping.spell.concentration && zap.made === 0 && !m.concentration ? { concentration: zapping.spell.name } : {}) };
    if (patch && Object.keys(taken).length) await patch(taken);
    const rays = raysOf(zapping.spell, zap.level, caster);
    const n = zap.made + (targets.length || 1);
    setZap(n < rays ? { ...zap, made: n } : null);
    void attack(zapOf(zapping, zap.level));
  };
  /** Who stands in what it's about to do, by the map: picked, as they come and go, till the DM picks otherwise. */
  const caught = useCaught(save?.aimed ? m.key : undefined, save?.name ?? "");
  const byHand = useRef(false);
  /** Others that save: monsters, by their key, and those beside a character. */
  const [creatures, setCreatures] = useState<string[]>([]);
  const inIt = save?.aimed ? caught?.inside : undefined;
  /** Everyone else in the combat who may have to save: a steed of somebody's too, when it stands in it. */
  const around = [
    ...e.order.flatMap((x): { id: string; name: string }[] => (x.kind === "monster" && x.key !== m.key && (x.hp ?? 0) > 0 ? [{ id: x.key, name: trueName(x) }] : x.kind === "summon" && x.summoner ? (x.members ?? []).map((y) => ({ id: besideId(x.summoner!, y.ref), name: y.name })) : [])),
  ];
  for (const id of inIt ?? []) if (besideRef(id) && !isThing(id) && !around.some((x) => x.id === id)) around.push({ id, name: `a creature of ${pcs.find((p) => p.characterId === ownerOf(id))?.name ?? "a player"}'s` });
  useEffect(() => {
    if (!inIt || byHand.current) return;
    setTargets(pcs.filter((p) => inIt.includes(p.characterId!)).map((p) => p.characterId!));
    setCreatures(inIt.filter((id) => around.some((x) => x.id === id) && !(save?.choosy && id.startsWith("m:"))));
  }, [inIt?.join()]);
  /** Not after all: off the map. */
  const unaim = () => void (save?.aimed && table.aim(m.key, save.name, undefined, true));
  // One on another monster is settled at the top, as any on it.
  const mine = ma.asks.filter((a) => a.fromId === m.key && !a.targetId.startsWith("m:"));
  const now = Date.now() + ma.skew;
  // The seconds left count down while someone has to answer.
  const [, tick] = useState(0);
  const counting = mine.some((a) => !a.answer && a.turn !== "done");
  useEffect(() => {
    if (!counting) return;
    const every = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(every);
  }, [counting]);

  // L3: its attacks this round, against what its Multiattack allows: past that, asked once more (warned, not stopped).
  const roundKey = `${e.id}:${m.key}:${e.round}`;
  const [, bump] = useState(0);
  const made = attacksMade.get(roundKey) ?? 0;
  const allowed = multiattackCount(def?.actions);
  const [overAsk, setOverAsk] = useState<MonsterAttack | null>(null);
  const tryAttack = (at: MonsterAttack) => {
    const n = targets.length || 1;
    if (made + n > allowed && overAsk?.name !== at.name) return setOverAsk(at);
    setOverAsk(null);
    attacksMade.set(roundKey, made + n);
    bump((x) => x + 1);
    void attack(at);
  };

  /** Whether it strikes from within 5 feet: by the map, else as such an attack is made. */
  const close = (id: string, at: MonsterAttack) => (near[id] ? near[id]!.feet <= 5 : at.kind === "melee");
  const attack = async (at: MonsterAttack) => {
    // L3: no one picked: rolled against someone not in the app (the DM reads it), and said so.
    const picked = targets.length ? targets : [OTHER];
    setSaid(targets.length ? `${at.name}…` : "");
    const lines: string[] = targets.length ? [] : ["No one picked: rolled against someone not in the app (pick a character to ask them)."];
    // What its next attack spends (Vicious Mockery) is on the first of these alone.
    let now = m;
    const fxOf = () => {
      const fx = effectRoll(now, "attack");
      const left = spent(now.effects, "by");
      if (left.length !== (now.effects?.length ?? 0)) {
        now = { ...now, effects: left };
        void patch?.({ effects: left });
      }
      return fx;
    };
    for (const id of picked) {
      if (id === OTHER) {
        // Someone not in the app: the roll against the AC given (or for the DM to read), and the damage on a hit.
        const fx = fxOf();
        const md = combineModes(mode, ...fx.modes);
        const r = rollAttack(at.toHit, md, await thrownRng(md === "normal" ? [20] : [20, 20]), undefined, rollTerms(fx.terms));
        const ac = otherAc.trim() ? Math.trunc(Number(otherAc)) : undefined;
        const hit = ac === undefined ? r.roll.crit : attackHits(r.roll, ac);
        // Its damage (thrown too) when it may land: a hit, or no AC given.
        const parts = [{ dice: at.dice, bonus: at.bonus, type: at.type }, ...(at.extra ?? [])];
        const drng = ac === undefined || hit ? await thrownRng(parts.flatMap((p) => diceOf(p.dice, r.roll.crit))) : Math.random;
        const rolls = parts.map((p) => ({ ...rollDice(p.dice, p.bonus, r.roll.crit, drng), type: p.type }));
        const dmg = rolls.map((x) => `${x.text} = ${x.amount}${x.type ? ` ${x.type}` : ""}`).join("; ");
        const total = rolls.reduce((n, x) => n + x.amount, 0);
        const verdict = ac === undefined ? (r.roll.crit ? "a critical hit" : r.roll.natural === 1 ? "a natural 1: a miss" : "") : hit ? (r.roll.crit ? "a critical hit" : "it hits") : "it misses";
        lines.push(`Someone else: ${at.name} ${r.text}${ac !== undefined ? ` vs AC ${ac}` : ""}${verdict ? `: ${verdict}` : ""}.${ac === undefined || hit ? ` Damage${ac === undefined && !r.roll.crit ? " if it hits" : ""}: ${dmg}${rolls.length > 1 ? ` (${total} in all)` : ""}.` : ""}`);
        void ma.log(m.key, { kind: "attack", text: `${m.name}: ${at.name} against someone else${verdict ? `: ${verdict}` : ""}.`, dmText: `${r.text}${ac !== undefined ? ` vs AC ${ac}` : ""}${ac === undefined || hit ? ` · damage ${total}` : ""}`, data: { from: m.key, fromName: m.name, ...(r.roll.crit ? { crit: true } : {}), ...(r.roll.natural === 1 ? { nat1: true } : {}) } });
        continue;
      }
      const name = pcs.find((p) => p.characterId === id)?.name ?? "them";
      const sheet = await ma.sheetOf(id, true);
      if (!sheet) {
        lines.push(`${name}: their character couldn't be read (no connection?).`);
        continue;
      }
      const body = attackBody(at, sheet);
      // Before the roll: a party member nearby may step in (Protection: disadvantage).
      const hb = await ma.helpers(m.key, "before", id, name, { what: at.name, by: m.name }, (w) => setSaid(w ?? ""));
      const firstMoves = beforeMoves(hb);
      const first: Omit<Move, "at">[] = firstMoves.map((x) => ({ side: "from", ...x }));
      if (exchangeOptions(sheet, probe(body, first), "target").length) {
        // Something of their own for before the roll: they answer first; the roll comes once they have.
        const made = await ma.create(m.key, id, body, firstMoves.length ? firstMoves : undefined);
        if (typeof made === "string") lines.push(`${name}: not asked (${made}).`);
        else ma.keep(made.id, { attack: at, mode, near: close(id, at), fx: (({ terms, modes }) => ({ terms, modes }))(fxOf()) });
        continue;
      }
      const modeNow: Mode = hb?.use.disadvantage ? (mode === "advantage" ? "normal" : "disadvantage") : mode;
      // M2: its effects and conditions (Bless +1d4, Bane −1d4; poisoned or prone: disadvantage).
      const fx = fxOf();
      // The target's own doing: reckless (advantage), dodging (disadvantage).
      const md = combineModes(modeNow, ...fx.modes, ...targetModes(sheet, close(id, at)));
      const r = rollAttack(at.toHit, md, await thrownRng(hb?.use.portent !== undefined ? [] : md === "normal" ? [20] : [20, 20]), hb?.use.portent, rollTerms(fx.terms));
      ma.spendOn(id, sheet);
      // It would hit: a party member may still step in (Glorious Defense, Cutting Words, Sentinel at Death's Door).
      const plain = rollMove(r.roll, sheet);
      const acNow = sheet.ac.total + (plain.cover ?? 0);
      const ha = attackHits(r.roll, acNow) ? await ma.helpers(m.key, "after", id, name, { what: at.name, total: r.roll.total, ac: acNow, crit: r.roll.crit, by: m.name }, (w) => setSaid(w ?? "")) : undefined;
      const rm: Omit<Move, "side" | "at"> = ha
        ? {
            ...plain,
            ...(ha.use.acBonus ? { acBonus: [{ name: `${ha.helperName}'s ${ha.use.name}`, value: ha.use.acBonus }] } : {}),
            ...(ha.use.minus ? { minus: [{ name: `${ha.helperName}'s ${ha.use.name}`, value: ha.use.minus }] } : {}),
            ...(ha.use.noCrit ? { noCrit: true } : {}),
            used: [{ id: ha.use.id, name: `${ha.helperName}'s ${ha.use.name}`, said: ha.use.said }],
          }
        : plain;
      const helped = [hb, ha].filter(Boolean).map((h) => `${h!.helperName}'s ${h!.use.name} (${h!.use.said})`);
      const rollText = `${r.text}${helped.length ? `; ${helped.join(", ")}` : ""}`;
      if (exchangeOptions(sheet, probe(body, [...first, { side: "from", ...rm }]), "target").length) {
        const made = await ma.create(m.key, id, body, [...firstMoves, rm]);
        if (typeof made === "string") lines.push(`${name}: not asked (${made}).`);
        else ma.keep(made.id, { attack: at, mode, rollText });
        continue;
      }
      // Nothing they could use: read against their AC now; they're told how it went.
      const made = await ma.create(m.key, id, body, [...firstMoves, rm], "from");
      if (typeof made === "string") {
        lines.push(`${name}: not sent (${made}).`);
        continue;
      }
      ma.keep(made.id, { attack: at, mode, rollText });
      await ma.move(made, { kind: "pass" }, "done", attackAnswer(withMove(made, "from", { kind: "pass" })));
    }
    setSaid(lines.join(" "));
  };

  const damage = async (a: Ask) => {
    const k = ma.kept[a.id];
    if (!k?.attack) return;
    const o = attackOutcome(a);
    // Each part its own type (a bite's piercing, and its poison); a critical hit rolls all their dice twice.
    const dparts = [{ dice: k.attack.dice, bonus: k.attack.bonus, type: k.attack.type }, ...(k.attack.extra ?? [])];
    // L3: thrown as 3D dice (this phone's setting).
    const drng = await thrownRng(dparts.flatMap((p) => diceOf(p.dice, o.crit)));
    const rolls = dparts.map((p) => ({ ...rollDice(p.dice, p.bonus, o.crit, drng), type: p.type }));
    let parts: { amount: number; type?: string }[] = rolls.map((r) => ({ amount: r.amount, ...(r.type ? { type: r.type } : {}) }));
    // R1: its effects on its weapon damage (Enlarge +1d4, Reduce −1d4: at least 1).
    const fxTerms = (m.effects ?? []).flatMap((x) => (x.mods?.damage ? [{ name: x.name, value: x.mods.damage }] : []));
    const fxDamage = rollTerms(fxTerms);
    if (fxTerms.length && parts[0]) parts[0] = { ...parts[0], amount: Math.max(1, parts[0].amount + fxDamage.total) };
    const raw = parts.reduce((n, p) => n + p.amount, 0);
    if (o.halve) parts = attackDamage(parts, true);
    const total = parts.reduce((n, p) => n + p.amount, 0);
    const text = `${rolls.map((r) => `${r.text} = ${r.amount}${r.type ? ` ${r.type}` : ""}`).join("; ")}${fxDamage.text ? `; ${fxDamage.text}` : ""}${o.halve ? `; halved: ${total} of ${raw}` : ""}`;
    ma.keep(a.id, { damageText: text, damaged: true });
    // A spell's own after-effect (a priest's Guiding Bolt), on the sheet of whoever it hit.
    const cast = registry.list("spell").find((s) => s.name.toLowerCase() === k.attack!.name.toLowerCase());
    const leaves = cast && riderOf(cast) ? registry.find(cast.id.replace(/^spell:/, "effect:"), "effect") : undefined;
    if (leaves) void ma.send(a.targetId, [{ type: "addEffect", payload: { instanceId: crypto.randomUUID(), effect: leaves.id, from: `${m.name}'s ${cast!.name}` } }]);
    const sheet = await ma.sheetOf(a.targetId, true);
    const kind = k.attack.kind;
    // A melee hit on someone whose magic hits back (Armor of Agathys, Fire Shield): its damage comes to the DM to settle.
    const backs = sheet && kind === "melee" ? hitsBack(sheet as never) : [];
    let backSaid = "";
    for (const r of backs) {
      const made = await ma.create(a.targetId, m.key, { kind: "damage", what: `${r.name} (${r.how})`, parts: [{ amount: r.amount, type: r.type }], magical: true, fromSpell: true });
      backSaid += typeof made === "string" ? ` ${r.name}: not sent (${made}).` : ` ${a.targetName}'s ${r.name} hits back: ${r.amount} ${r.type}, to settle above.`;
    }
    // A party member nearby may step in first (Interception, Projected Ward, Aura of the Guardian): the first one counts.
    const hd = await ma.helpers(m.key, "damage", a.targetId, a.targetName, { what: (a.body as { what: string }).what, parts, ...(kind === "melee" ? { melee: true } : { ranged: true }), by: m.name }, (w) => setSaid(w ?? ""));
    if (hd?.use.take) {
      // All of it to the helper instead (Protective Bond: with resistance, so half; Aura of the Guardian: unreduced).
      const to = hd.use.take === "half" ? damageAfter(parts, { halve: "all" }) : parts;
      const r = await ma.send(hd.helperId, to.filter((p) => p.amount > 0).map((p) => ({ type: "damage", payload: { amount: p.amount, ...(p.type ? { damageType: p.type } : {}), ...(hd.use.take === "all" ? { unreduced: true } : {}) } })));
      const took = to.reduce((n, p) => n + p.amount, 0);
      setSaid(`${r || `${hd.helperName}'s ${hd.use.name}: ${took} damage to ${hd.helperName} instead of ${a.targetName}.`}${backSaid}`.trim());
      if (!r) void ma.log(m.key, { kind: "damage", text: `${m.name}'s ${(a.body as { what: string }).what}: ${hd.helperName}'s ${hd.use.name} takes it for ${a.targetName}: ${took} damage.`, dmText: `Damage: ${text}`, data: { from: m.key, fromName: m.name, to: hd.helperId, toName: hd.helperName, amount: took } });
      await ma.clear(a.id);
      return;
    }
    if (hd?.use.reduce || hd?.use.minus) {
      parts = damageAfter(parts, { off: (hd.use.reduce ?? 0) + (hd.use.minus ?? 0) });
      backSaid = ` ${hd.helperName}'s ${hd.use.name}: ${hd.use.said}.${backSaid}`;
      if (!parts.length) {
        setSaid(`No damage lands on ${a.targetName}.${backSaid}`);
        await ma.clear(a.id);
        return;
      }
    }
    const total2 = parts.reduce((n, p) => n + p.amount, 0);
    if (sheet && damageAsks(sheet, parts, kind)) {
      const body: AskDamage = { kind: "damage", what: (a.body as { what: string }).what, parts, ...(k.attack.spell ? { magical: true, fromSpell: true, spell: k.attack.spell } : {}), ...(kind === "melee" ? { melee: true } : { ranged: true }), ...(o.crit ? { crit: true } : {}) };
      const made = await ma.create(m.key, a.targetId, body);
      if (typeof made === "string") return setSaid(`Not sent: ${made}`);
      ma.keep(made.id, { damageText: text });
      setSaid(backSaid.trim());
    } else {
      const r = await ma.send(a.targetId, damageOps(parts, !!k.attack.spell, m.key));
      setSaid(`${r}${backSaid}`.trim());
      if (!r) void ma.log(m.key, { kind: "damage", text: `${m.name}'s ${(a.body as { what: string }).what}: ${a.targetName} takes ${total2} damage.`, dmText: `Damage: ${text}`, data: { from: m.key, fromName: m.name, to: a.targetId, toName: a.targetName, amount: total2 } });
    }
    await ma.clear(a.id);
  };

  const sendSaves = async () => {
    if (!save) return;
    // L3: no one picked: for someone not in the app (the DM tells them).
    const picked = targets.length ? targets : creatures.length ? [] : [OTHER];
    const dc = Math.trunc(Number(save.dc));
    if (!Number.isFinite(dc) || dc < 1) return setSaid("The DC is a number.");
    const rolled = save.dice.trim() ? rollDice(save.dice, Math.trunc(Number(save.bonus)) || 0) : undefined;
    const extra = rolled ? (save.more ?? []).map((x) => ({ ...rollDice(x.dice, 0), type: x.type })) : [];
    const total = (rolled?.amount ?? 0) + extra.reduce((n, x) => n + x.amount, 0);
    const rolledText = rolled && [`${rolled.text} = ${rolled.amount}`, ...extra.map((x) => `${x.text} = ${x.amount} ${x.type}`)].join("; ");
    const lines: string[] = [];
    // Held by its concentration: the spell it concentrates on (started now, named as the save, when it isn't yet).
    const spell = save.concentrate && (save.condition || save.effect) ? (m.concentration ?? (save.name.trim() || "its spell")) : undefined;
    const cost = save.pay && save.spell ? costOf(magic, m, { name: save.spell.name, level: registry.find(save.spell.id, "spell")?.level ?? save.spell.level }, save.spell.level) : undefined;
    const limit = save.pay && save.of ? useOf(save.of) : undefined;
    const day = limit && "uses" in limit ? dayKey(plainName(save.of!)) : undefined;
    const taken = {
      ...(limit && "recharge" in limit ? { recharge: [...new Set([...(m.recharge ?? []), save.of!])] } : {}),
      ...(day ? { spent: { [day]: Math.min(20, (m.spent?.[day] ?? 0) + 1) } } : {}), ...(spell && !m.concentration ? { concentration: spell } : {}), ...(save.pay && save.legendary ? { laLeft: Math.max(0, (m.laLeft ?? 0) - save.legendary.cost) } : {}), ...(cost && cost.left > 0 ? { spent: { [cost.key]: (m.spent?.[cost.key] ?? 0) + 1 } } : {}) };
    if (patch && Object.keys(taken).length) await patch(taken);
    if (save.legendary) void ma.log(m.key, { kind: "legendary", text: `${m.name} takes a legendary action: ${save.name}.` });
    /** The ask, made anew for each: every effect has an id of its own. */
    const ask = (): AskSave => {
      const rounds = Math.trunc(Number(save.rounds));
      return {
        kind: "save",
        what: save.name.trim() || "its ability",
        ability: save.ability,
        dc,
        ...(rolled && rolled.amount > 0 ? { damage: [{ amount: rolled.amount, ...(save.type ? { type: save.type } : {}) }, ...extra.map((x) => ({ amount: x.amount, type: x.type }))], onSuccess: save.onSuccess } : { onSuccess: "none" as const }),
        ...(save.magical ? { magical: true } : {}),
        ...(save.spell ? { spell: save.spell } : {}),
        ...(save.effect
          ? { effect: { instanceId: crypto.randomUUID(), effect: save.effect.id, name: save.effect.name, from: m.name, ...(rounds > 0 ? { rounds } : save.effect.rounds ? { rounds: save.effect.rounds } : {}) } }
          : save.condition
          ? { ...(save.also ? { also: [{ instanceId: crypto.randomUUID(), effect: `condition:${save.also}`, name: save.also[0]!.toUpperCase() + save.also.slice(1), from: m.name, ...(rounds > 0 ? { rounds } : {}) }] } : {}), effect: { instanceId: crypto.randomUUID(), effect: `condition:${save.condition}`, name: save.condition[0]!.toUpperCase() + save.condition.slice(1), from: m.name, ...(rounds > 0 ? { rounds } : {}) } }
          : {}),
      };
    };
    for (const id of picked) {
      if (id === OTHER) {
        lines.push(`Someone else: a DC ${dc} ${ABILITY_NAMES[save.ability]} save, they roll it${rolled ? `; on a failure ${rolled.amount}${save.type ? ` ${save.type}` : ""} damage${save.onSuccess === "half" ? `, on a success ${Math.floor(rolled.amount / 2)}` : ", none on a success"}` : ""}${save.condition ? `; ${save.condition} on a failure` : ""}.`);
        continue;
      }
      const name = pcs.find((p) => p.characterId === id)?.name ?? "them";
      const body = ask();
      const made = await ma.create(m.key, id, body);
      if (typeof made === "string") lines.push(`${name}: not asked (${made}).`);
      else
        ma.keep(made.id, {
          ...(rolled ? { saveText: rolledText! } : {}),
          ...(spell && body.effect ? { held: { monster: m.key, spell, instanceId: body.effect.instanceId, ...(body.also ? { also: body.also.map((x) => x.instanceId) } : {}), target: id, targetName: name, effectName: body.effect.name } } : {}),
        });
    }
    for (const id of creatures) {
      const name = around.find((x) => x.id === id)?.name ?? "A creature";
      const body = ask();
      if (id.startsWith("m:")) {
        const made = await ma.create(m.key, id, { ...body, ...(spell && body.effect ? { effect: { ...body.effect, concentration: true } } : {}) });
        if (typeof made === "string") lines.push(`${name}: not asked (${made}).`);
        else if (rolled) ma.keep(made.id, { saveText: rolledText! });
      } else {
        const why = await ma.askBeside(m.key, id, body, rolledText, pcs.map((p) => ({ id: p.characterId!, name: p.name })));
        if (why) lines.push(why);
      }
    }
    if (creatures.some((id) => id.startsWith("m:"))) lines.push("The monsters' saves are under \"To settle\".");
    // The map hears of a save asked of a character or a monster; with none, its area is taken off here.
    if (save.aimed && !targets.length && !creatures.some((id) => id.startsWith("m:"))) unaim();
    setCreatures([]);
    // Picked by the map for this one, not for the next.
    if (save.aimed && inIt && !byHand.current) setTargets([]);
    setSaid([...lines, rolled ? `Damage on a failure: ${rolledText}${save.onSuccess === "half" ? ` (half on a success: ${Math.floor(total / 2)})` : ""}.` : ""].filter(Boolean).join(" "));
    setSave(null);
  };

  /** One of its own: filled in from the stat block or the spell; one with an area is given its place on the map. */
  const begin = (x: StatSave) => {
    unaim();
    byHand.current = false;
    setCreatures([]);
    const aimed = coversGround(x);
    const more = { aimed, ...(x.of && useOf(x.of) ? { of: x.of, pay: true } : {}), ...(choosy(x) ? { choosy: true } : {}), ...(x.legendary ? { legendary: { name: bareName(x.legendary.name), cost: costNow(x.legendary, m.hp ?? 0) }, pay: !legendaryPaid(e, m.key, x.legendary.name) } : {}) };
    if (x.spell) {
      const s = x.spell;
      const level = levelsFor(magic, m, s).now;
      const caster = casterLevel(def);
      const fx = registry.find(s.id.replace(/^spell:/, "effect:"), "effect");
      const time = durationTimer(s.duration);
      const rounds = time && ("rounds" in time && time.rounds ? time.rounds : "minutes" in time && time.minutes ? time.minutes * 10 : undefined);
      const ready = (d: string) => (/^[\dd+ ]+$/.test(d) ? d : "");
      setSave({
        ...blankSave(),
        name: s.name,
        ability: s.save!.ability,
        dc: String(x.dc ?? 13),
        onSuccess: s.save!.onSuccess === "half" ? "half" : "none",
        dice: ready(diceAt(s.damage, level, caster)),
        type: s.damage?.type ?? s.damage?.typeOptions?.[0] ?? "",
        magical: true,
        spell: { id: s.id, name: s.name, level },
        pay: true,
        ...(fx ? { effect: { id: fx.id, name: fx.name, ...(rounds && rounds <= 1000 ? { rounds } : {}) } } : {}),
        ...(s.damage?.also?.length ? { more: s.damage.also.flatMap((a) => ((d) => (d ? [{ dice: d, type: a.type }] : []))(ready(diceAt(a, level, caster)))) } : {}),
        concentrate: s.concentration,
        ...more,
      });
    } else fromText(plainName(x.name), x.text, more);
    if (aimed) void table.aim(m.key, plainName(x.name), x.text || undefined);
  };
  /** The same spell with another slot: its dice go up. */
  const atLevel = (level: number) => {
    const s = save?.spell && registry.find(save.spell.id, "spell");
    if (!save || !s) return;
    const caster = casterLevel(def);
    const ready = (d: string) => (/^[\dd+ ]+$/.test(d) ? d : "");
    setSave({ ...save, spell: { ...save.spell!, level }, dice: ready(diceAt(s.damage, level, caster)), ...(save.more ? { more: (s.damage?.also ?? []).flatMap((a) => ((d) => (d ? [{ dice: d, type: a.type }] : []))(ready(diceAt(a, level, caster)))) } : {}) });
  };
  const fromText = (name: string, text: string, more: Partial<SaveForm>) => {
    const s = saveInText(text)!;
    const [one, two] = conditionsInText(text);
    const dmg = damageInText(text);
    setSave({
      ...blankSave(),
      name,
      ability: s.ability,
      dc: String(s.dc),
      onSuccess: s.onSuccess,
      dice: dmg.map((x) => x.dice).join("+"),
      bonus: String(dmg.reduce((n, x) => n + x.bonus, 0)),
      type: dmg[0]?.type ?? "",
      condition: one ?? "",
      ...(two ? { also: two } : {}),
      ...more,
    });
  };

  /** Those it has so many times a day. */
  const days = [...saves.flatMap((x) => ((u) => (u && "uses" in u ? [[plainName(x.of!).toLowerCase(), u.uses] as const] : []))(x.of ? useOf(x.of) : undefined)), ...Object.entries(magic.spells).flatMap(([name, x]) => (x.day ? [[name, x.day] as const] : []))].filter(([n], i, all) => all.findIndex(([k]) => k === n) === i);
  const leftOf = (s: { name: string; level: number }): string => {
    const l = levelsFor(magic, m, s);
    const c = costOf(magic, m, s, l.now);
    if (!c) return "";
    if (c.key.startsWith("day:")) return ` · ${c.left} of ${c.of} today`;
    return c.left ? "" : " · no slot left";
  };
  /** Waiting for its d6, or no uses left. */
  const spentUp = (of: string): boolean => {
    const u = useOf(of);
    return !u ? false : "recharge" in u ? !!m.recharge?.includes(of) : (m.spent?.[dayKey(plainName(of))] ?? 0) >= u.uses;
  };
  const limited = save?.of ? useOf(save.of) : undefined;
  const casting = save?.spell && registry.find(save.spell.id, "spell");
  const price = casting ? costOf(magic, m, casting, save!.spell!.level) : undefined;
  const levels = casting ? levelsFor(magic, m, casting).all : [];
  if (only)
    return (
      <ul className="asks-under-way">
        {only.map((a) => (
          <AskLine key={a.id} a={a} k={ma.kept[a.id]} now={now} by={trueName(m)} onRoll={() => void ma.rollBeside(a, "target")} onDamage={() => void damage(a)} onClear={() => void ma.clear(a.id)} />
        ))}
      </ul>
    );
  return (
    <div className="monster-acts">
      <p className="sub-head">{trueName(m)} acts</p>
      <div className="act-counter" role="status">
        <span className={made >= allowed ? "act-count full" : "act-count"}>
          Attacks this round: <b>{made}</b> of {allowed}
          {allowed > 1 ? " (Multiattack)" : ""}
        </span>
        <span className={m.reactionUsed ? "act-count full" : "act-count"}>Reaction: {m.reactionUsed ? "used" : "ready"}</span>
        {(m.laMax ?? 0) > 0 && (
          <span className="act-count">
            Legendary: {m.laLeft ?? 0} of {m.laMax}
          </span>
        )}
        {made > 0 && (
          <button
            className="link"
            onClick={() => {
              attacksMade.delete(roundKey);
              setOverAsk(null);
              bump((x) => x + 1);
            }}
          >
            Reset
          </button>
        )}
      </div>
      {!targets.length && <small className="note">No one picked: an attack is rolled against someone not in the app.</small>}
      <div className="chips" role="group" aria-label="Targets">
        {pcs.map((p) => {
          const on = targets.includes(p.characterId!);
          return (
            <button key={p.key} className={`chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => ((byHand.current = true), setTargets(on ? targets.filter((x) => x !== p.characterId) : [...targets, p.characterId!]))}>
              {p.name}
              <Distance of={near[p.characterId!]} />
            </button>
          );
        })}
        {/* M1: a target not in the app: rolled here, told to the table. */}
        <button className={`chip${targets.includes(OTHER) ? " on" : ""}`} aria-pressed={targets.includes(OTHER)} onClick={() => setTargets(targets.includes(OTHER) ? targets.filter((x) => x !== OTHER) : [...targets, OTHER])}>
          Someone else
        </button>
      </div>
      {targets.includes(OTHER) && (
        <div className="row-gap">
          <label>
            Their AC <input type="number" inputMode="numeric" aria-label="Their AC" placeholder="—" value={otherAc} onChange={(ev) => setOtherAc(ev.target.value)} />
          </label>
          <small className="note">Not in the app: you tell them how it goes.</small>
        </div>
      )}
      <div className="segmented act-mode" role="radiogroup" aria-label="Attack roll">
        {(["disadvantage", "normal", "advantage"] as Mode[]).map((x) => (
          <button key={x} role="radio" aria-checked={mode === x} onClick={() => setMode(x)}>
            {x === "normal" ? "Normal" : x === "advantage" ? "Advantage" : "Disadvantage"}
          </button>
        ))}
      </div>
      {overAsk && (
        <div className="lr-ask" role="group" aria-label="More attacks than its Multiattack">
          <p>
            <b>
              {(targets.length || 1) > 1
                ? `${targets.length} targets are ${targets.length} attacks: ${trueName(m)} has ${Math.max(0, allowed - made)} of ${allowed} left this round.`
                : `${trueName(m)} has made ${made} of ${allowed} attack${allowed === 1 ? "" : "s"} this round.`}
            </b>{" "}
            {overAsk.name} anyway? (A legendary action, a reaction, or something of your own.)
          </p>
          <div className="enc-actions">
            <button className="big primary" onClick={() => tryAttack(overAsk)}>
              {overAsk.name} anyway
            </button>
            <button className="big" onClick={() => setOverAsk(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {attacks.map((at) => (
        <button key={at.name} className={`big wide act-btn${made >= allowed ? " over" : ""}`} onClick={() => tryAttack(at)}>
          ⚔ {at.name} <small>{at.toHit >= 0 ? "+" : ""}{at.toHit} · {at.dice}{at.bonus ? `${at.bonus > 0 ? "+" : "−"}${Math.abs(at.bonus)}` : ""} {at.type}</small>
          {farOf(at).map((x) => (
            <small className="act-far" key={x}>⚠ {x}</small>
          ))}
        </button>
      ))}
      {!def && (
        <div className="own-attack">
          <input className="search" aria-label="Attack name" value={own.name} onChange={(ev) => setOwn({ ...own, name: ev.target.value })} />
          <label>
            To hit <input type="number" inputMode="numeric" aria-label="To hit" value={own.toHit} onChange={(ev) => setOwn({ ...own, toHit: ev.target.value })} />
          </label>
          <label>
            Damage <input aria-label="Damage dice" value={own.dice} onChange={(ev) => setOwn({ ...own, dice: ev.target.value })} />
          </label>
          <label>
            + <input type="number" inputMode="numeric" aria-label="Damage bonus" value={own.bonus} onChange={(ev) => setOwn({ ...own, bonus: ev.target.value })} />
          </label>
          <input aria-label="Damage type" value={own.type} onChange={(ev) => setOwn({ ...own, type: ev.target.value })} />
          <select aria-label="Melee or ranged" value={own.kind} onChange={(ev) => setOwn({ ...own, kind: ev.target.value as "melee" | "ranged" })}>
            <option value="melee">Melee</option>
            <option value="ranged">Ranged</option>
          </select>
          <button
            className="big wide act-btn"
            disabled={!/^\s*\d*d\d+/.test(own.dice)}
            onClick={() => tryAttack({ name: own.name.trim() || "Attack", kind: own.kind, toHit: Math.trunc(Number(own.toHit)) || 0, dice: own.dice, bonus: Math.trunc(Number(own.bonus)) || 0, ...(own.type.trim() ? { type: own.type.trim().toLowerCase() } : {}) })}
          >
            ⚔ Attack
          </button>
        </div>
      )}
      {zaps.map((x) => {
        const l = levelsFor(magic, m, x.spell);
        const at = zapOf(x, l.now);
        return (
          <button key={x.spell.id} className="big wide act-btn" onClick={() => setZap(zap?.id === x.spell.id ? null : { id: x.spell.id, level: l.now, pay: true, made: 0 })}>
            ⚔ {x.spell.name} <small>{x.toHit >= 0 ? "+" : ""}{x.toHit}{at.dice ? ` · ${at.dice}${at.bonus ? `+${at.bonus}` : ""} ${at.type ?? ""}` : ""} · spell{x.spell.level ? `, level ${l.now}` : ""}{leftOf(x.spell)}</small>
          </button>
        );
      })}
      {zap && zapping && (
        <div className="save-form group" role="group" aria-label={`Cast ${zapping.spell.name}`}>
          <p className="sub-head small">{zapping.spell.name}{raysOf(zapping.spell, zap.level, caster) > 1 ? `: attack ${zap.made + 1} of ${raysOf(zapping.spell, zap.level, caster)}` : ""}</p>
          {zap.made === 0 && levelsFor(magic, m, zapping.spell).all.length > 0 && (
            <label>
              Cast at level{" "}
              <select aria-label="Cast at level" value={zap.level} onChange={(ev) => setZap({ ...zap, level: Number(ev.target.value) })}>
                {levelsFor(magic, m, zapping.spell).all.map((l) => (
                  <option key={l} value={l}>
                    {l} ({slotsLeft(magic, m, l)} of {magic.slots[l]} left)
                  </option>
                ))}
              </select>
            </label>
          )}
          {zap.made === 0 &&
            ((c) =>
              c && (
                <label className="check">
                  <input type="checkbox" checked={zap.pay && c.left > 0} disabled={c.left <= 0} onChange={(ev) => setZap({ ...zap, pay: ev.target.checked })} /> {c.left <= 0 ? "It has none left of these: you can still cast it" : c.key.startsWith("day:") ? `Counts as one of its ${c.left} left today` : `Takes a slot of level ${zap.level} (${c.left} left)`}
                </label>
              ))(costOf(magic, m, zapping.spell, zap.level))}
          {farOf(zapOf(zapping, zap.level)).map((t) => (
            <small className="act-far" key={t}>⚠ {t}</small>
          ))}
          {!zapOf(zapping, zap.level).dice && <p className="note">No damage of its own: what a hit does is in the spell's text.</p>}
          <div className="enc-actions">
            <button className="big" onClick={() => setZap(null)}>
              {zap.made ? "No more" : "Cancel"}
            </button>
            <button className="big primary" onClick={() => void castZap()}>
              Attack {targets.length > 1 ? `${targets.length} of them` : targets.length ? (pcs.find((p) => p.characterId === targets[0])?.name ?? "") : "someone else"}
            </button>
          </div>
        </div>
      )}
      {saves.map((s) => (
        <button key={`${s.legendary ? "legendary " : s.lair ? "lair " : ""}${s.name}`} className="big wide act-btn" onClick={() => begin(s)}>
          ◎ {plainName(s.name)} <small>DC {s.dc ?? saveInText(s.text)!.dc} {ABILITY_SHORT(s.spell?.save?.ability ?? saveInText(s.text)!.ability)}{s.spell ? ` · spell${s.spell.level ? `, level ${s.spell.level}` : ""}${leftOf(s.spell)}` : s.legendary ? ` · legendary, ${costNow(s.legendary, m.hp ?? 0)} of ${m.laLeft ?? 0} left` : s.lair ? " · lair action" : s.of && spentUp(s.of) ? " · used" : ""}</small>
        </button>
      ))}
      {(Object.keys(magic.slots).length > 0 || days.length > 0) && (
        <div className="group monster-slots" role="group" aria-label="Its spells">
          <p className="sub-head small">Spell slots and uses a day</p>
          <div className="chips">
            {Object.entries(magic.slots).map(([l, of]) => (
              <Uses key={l} name={`Level ${l}`} left={slotsLeft(magic, m, Number(l))} of={of} set={(left) => void patch?.({ spent: { [slotKey(Number(l))]: of - left } })} />
            ))}
            {days.map(([name, of]) => (
              <Uses key={name} name={name[0]!.toUpperCase() + name.slice(1)} left={Math.max(0, of - (m.spent?.[dayKey(name)] ?? 0))} of={of} set={(left) => void patch?.({ spent: { [dayKey(name)]: of - left } })} />
            ))}
          </div>
          {Object.keys(m.spent ?? {}).length > 0 && (
            <button className="link" onClick={() => void patch?.({ spent: null })}>
              All back
            </button>
          )}
        </div>
      )}
      {!save && (
        <button className="link" onClick={() => setSave(blankSave())}>
          + A save (anything else)
        </button>
      )}
      {save && (
        <div className="save-form group">
          {save.aimed && caught && (
            <p className="note">
              {inIt ? `On the map: ${targets.length ? "those who stand in it are picked" : "none of the characters stands in it"}.` : "Place it on the map, and those who stand in it are picked by themselves."}
              {save.choosy ? " It takes only whom it chooses: its own side isn't picked." : ""}
            </p>
          )}
          <input className="search" placeholder="What (Fire Breath)" aria-label="What" value={save.name} onChange={(ev) => setSave({ ...save, name: ev.target.value })} />
          <div className="row-gap">
            <select aria-label="Ability" value={save.ability} onChange={(ev) => setSave({ ...save, ability: ev.target.value as Ability })}>
              {ABILITIES.map((a) => (
                <option key={a} value={a}>
                  {ABILITY_NAMES[a]}
                </option>
              ))}
            </select>
            <label>
              DC <input type="number" inputMode="numeric" aria-label="DC" value={save.dc} onChange={(ev) => setSave({ ...save, dc: ev.target.value })} />
            </label>
          </div>
          <div className="row-gap">
            <label>
              Damage <input aria-label="Damage dice" placeholder="none" value={save.dice} onChange={(ev) => setSave({ ...save, dice: ev.target.value })} />
            </label>
            <label>
              + <input type="number" inputMode="numeric" aria-label="Damage bonus" value={save.bonus} onChange={(ev) => setSave({ ...save, bonus: ev.target.value })} />
            </label>
            <input aria-label="Damage type" placeholder="type" value={save.type} onChange={(ev) => setSave({ ...save, type: ev.target.value })} />
          </div>
          <div className="row-gap">
            <select aria-label="On a success" value={save.onSuccess} onChange={(ev) => setSave({ ...save, onSuccess: ev.target.value as "half" | "none" })}>
              <option value="half">Half damage on a success</option>
              <option value="none">No damage on a success</option>
            </select>
          </div>
          {save.more?.length ? <p className="note">And {save.more.map((x) => `${x.dice} ${x.type}`).join(", ")}.</p> : null}
          {save.effect && (
            <p className="note">
              On a failure: {save.effect.name}.{" "}
              <button className="link" onClick={() => setSave((({ effect: _, ...rest }) => rest)(save))}>
                Not that
              </button>
            </p>
          )}
          {!save.effect && <div className="row-gap">
            <select aria-label="Condition on a failure" value={save.condition} onChange={(ev) => setSave({ ...(({ also: _, ...rest }) => rest)(save), condition: ev.target.value })}>
              <option value="">No condition</option>
              {CONDITION_IDS.filter((c) => c !== "exhaustion").map((c) => (
                <option key={c} value={c}>
                  {c[0]!.toUpperCase() + c.slice(1)} on a failure
                </option>
              ))}
            </select>
            {save.condition && (
              <label>
                for <input type="number" inputMode="numeric" aria-label="Rounds" placeholder="—" value={save.rounds} onChange={(ev) => setSave({ ...save, rounds: ev.target.value })} /> rounds (empty: until removed)
              </label>
            )}
            {save.condition && save.also && <span className="note">and {save.also}</span>}
          </div>}
          <label className="check">
            <input type="checkbox" checked={save.magical} onChange={(ev) => setSave({ ...save, magical: ev.target.checked })} /> Magical (a spell or a magical effect)
          </label>
          {(save.condition || save.effect) && (
            <label className="check">
              <input type="checkbox" checked={save.concentrate} onChange={(ev) => setSave({ ...save, concentrate: ev.target.checked })} />{" "}
              {m.concentration ? `Held by its concentration on ${m.concentration}: ends with it` : "Needs its concentration (it starts concentrating on this): ends with it"}
            </label>
          )}
          {levels.length > 0 && (
            <label>
              Cast at level{" "}
              <select aria-label="Cast at level" value={save.spell!.level} onChange={(ev) => atLevel(Number(ev.target.value))}>
                {levels.map((l) => (
                  <option key={l} value={l}>
                    {l} ({slotsLeft(magic, m, l)} of {magic.slots[l]} left)
                  </option>
                ))}
              </select>
            </label>
          )}
          {price && (
            <label className="check">
              <input type="checkbox" checked={!!save.pay && price.left > 0} disabled={price.left <= 0} onChange={(ev) => setSave({ ...save, pay: ev.target.checked })} /> {price.left > 0 ? (price.key.startsWith("day:") ? `Counts as one of its ${price.left} left today` : `Takes a slot of level ${save.spell!.level} (${price.left} left)`) : "It has none left of these: you can still ask"}
            </label>
          )}
          {limited && (
            <label className="check">
              <input type="checkbox" checked={!!save.pay} onChange={(ev) => setSave({ ...save, pay: ev.target.checked })} /> {"recharge" in limited ? `Used: it recharges on ${limited.recharge}` : limited.rest ? "Used, till it rests" : `Counts as one of its ${limited.uses} a day`}
              {spentUp(save.of!) ? ": it's used up already, you can still ask" : ""}
            </label>
          )}
          {save.legendary && (
            <label className="check">
              <input type="checkbox" checked={!!save.pay} onChange={(ev) => setSave({ ...save, pay: ev.target.checked })} /> Takes {save.legendary.cost} of its {m.laLeft ?? 0} legendary action{(m.laLeft ?? 0) === 1 ? "" : "s"} left
              {save.pay && save.legendary.cost > (m.laLeft ?? 0) ? ": it hasn't that many" : ""}
            </label>
          )}
          {around.length > 0 && (
            <>
              <p className="sub-head small">Other creatures that save</p>
              <div className="chips" role="group" aria-label="Other creatures that save">
                {around.map((x) => {
                  const on = creatures.includes(x.id);
                  return (
                    <button key={x.id} className={`chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => ((byHand.current = true), setCreatures(on ? creatures.filter((y) => y !== x.id) : [...creatures, x.id]))}>
                      {x.name}
                      <Distance of={near[x.id]} />
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <div className="enc-actions">
            <button className="big" onClick={() => (unaim(), setCreatures([]), setSave(null))}>
              Cancel
            </button>
            <button className="big primary" onClick={() => void sendSaves()}>
              Ask {targets.length + creatures.length > 1 ? `${targets.length + creatures.length} saves` : "the save"}
            </button>
          </div>
        </div>
      )}
      {said && <p className="note gold-text">{said}</p>}
      {mine.length > 0 && (
        <>
          <p className="sub-head">Under way</p>
          <ul className="asks-under-way">
            {mine.map((a) => (
              <AskLine key={a.id} a={a} k={ma.kept[a.id]} now={now} onRoll={() => void ma.rollBeside(a, "target")} onDamage={() => void damage(a)} onClear={() => void ma.clear(a.id)} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** One of the monster's asks: waiting on the player (and for how long), or how it came out, with the damage to roll on a hit. */
function AskLine({ a, k, now, by: whose, onDamage, onClear, onRoll }: { /** A summoned creature's save, rolled by the DM. */ onRoll?: () => void; a: Ask; k: Kept | undefined; now: number; /** Said when it isn't on its own page. */ by?: string; onDamage: () => void; onClear: () => void }) {
  const b = a.body;
  const done = !!a.answer || a.turn === "done";
  const left = Math.max(0, Math.ceil((a.deadline - now) / 1000));
  const waiting = !done ? ((a.turn ?? "target") === "target" ? `waiting for ${a.targetName} (${left} s)` : "rolling…") : "";
  let result = "";
  let hit = false;
  if (done && b.kind === "attack") {
    const o = attackOutcome(a);
    hit = o.hit;
    const used = (a.moves ?? []).filter((x) => x.side === "target").flatMap((x) => x.used ?? []).map((u) => (u.said ? `${u.name} (${u.said})` : u.name));
    result = `${o.total} vs AC ${o.ac}: ${o.hit ? (o.crit ? "critical hit" : "hit") : "miss"}${o.halve ? " (damage halved)" : ""}${used.length ? `. ${a.targetName} used ${used.join(", ")}` : ""}`;
  } else if (done) result = describeAnswer(a, (ab) => ABILITY_NAMES[ab]);
  const by = a.answeredBy === "from" && (a.answer as { auto?: boolean } | undefined)?.auto ? " (rolled by your app: they didn't answer)" : "";
  return (
    <li className={`ask-line${done ? " done" : ""}`}>
      <div>
        {whose && (
          <>
            <b>{whose}</b> →{" "}
          </>
        )}
        <b>{b.kind === "boon" ? b.forName : a.targetName}</b> · {(b as { what: string }).what}
      </div>
      {!done && b.kind === "boon" && onRoll && (
        <button className="link" onClick={onRoll}>
          Roll it here
        </button>
      )}
      {k?.rollText && b.kind === "attack" && <small className="note">Roll: {k.rollText}</small>}
      {k?.saveText && <small className="note">Damage on a failure: {k.saveText}</small>}
      {b.kind === "damage" && k?.damageText && <small className="note">Damage: {k.damageText}</small>}
      {waiting && <small className="note">{waiting}</small>}
      {result && (
        <small className={hit ? "pass" : "note"}>
          {result}
          {by}
        </small>
      )}
      {done && (
        <div className="enc-actions">
          {b.kind === "attack" && hit && k?.attack && !k.damaged ? (
            <button className="big primary" onClick={onDamage}>
              Roll damage
            </button>
          ) : null}
          <button className="big" onClick={onClear}>
            {b.kind === "attack" && hit && k?.attack && !k.damaged ? "No damage" : "Done"}
          </button>
        </div>
      )}
    </li>
  );
}


const admin = new AdminApi();

/** P1: the monsters' hits whose damage waits to be rolled, each with its buttons. */
export function MonsterHits({ encounters, ma, asks }: { encounters: Encounter[]; ma: MonsterAsks; asks: Ask[] }) {
  return (
    <>
      {[...new Set(asks.map((a) => a.fromId))].map((key) => {
        const e = encounters.find((x) => x.order.some((o) => o.key === key));
        const m = e?.order.find((o) => o.key === key);
        return e && m ? <MonsterActs key={key} e={e} m={m} def={undefined} ma={ma} only={asks.filter((a) => a.fromId === key)} /> : null;
      })}
    </>
  );
}

/**
 * P1: the dice rolled for a monster when an ask came (its save, its concentration save), by ask: the same on the
 * alerts at the top and on the Combat page, however often each is opened.
 */
const rolledFor = new Map<string, unknown>();
function useRolled<T>(key: string, roll: () => T): [T, (v: T) => void] {
  const [v, set] = useState<T>(() => {
    if (!rolledFor.has(key)) rolledFor.set(key, roll());
    return rolledFor.get(key) as T;
  });
  return [v, (x) => (rolledFor.set(key, x), set(x))];
}

/**
 * C4: what players ask of the monsters, for the DM to settle: an attack roll (hit or miss: the app says what its AC
 * makes it), damage (with its resistances, immunities and vulnerabilities worked out), a save (rolled from its stat
 * block, Magic Resistance included). Settling it puts the damage and a condition on the monster; the player hears
 * hit or miss, saved or not, and how hurt it is now.
 */
export function MonsterIncoming({ encounters, ma, reload }: { encounters: Encounter[]; ma: MonsterAsks; reload: () => Promise<void> }) {
  const list = ma.asks.filter((a) => a.targetId.startsWith("m:") && !a.answer);
  if (!list.length && !ma.note) return null;
  return (
    <section className="monster-incoming" aria-label="To settle">
      {ma.note && (
        <p className="warn dm-note">
          {ma.note}{" "}
          <button className="link" onClick={() => ma.say("")}>
            OK
          </button>
        </p>
      )}
      {list.length > 0 && <p className="sub-head">To settle ({list.length})</p>}
      <ul className="asks-under-way">
        {list.map((a) => {
          const e = encounters.find((x) => x.order.some((o) => o.key === a.targetId));
          const m = e?.order.find((o) => o.key === a.targetId);
          return e && m ? <Incoming key={a.id} a={a} e={e} m={m} ma={ma} reload={reload} /> : null;
        })}
      </ul>
    </section>
  );
}

function Incoming({ a, e, m, ma, reload }: { a: Ask; e: Encounter; m: EncounterEntry; ma: MonsterAsks; reload: () => Promise<void> }) {
  const def = m.creature ? registry.find(m.creature, "creature") : undefined;
  const ms = monsterSheet(m as never, def as never);
  const b = a.body;
  /** How far whoever attacks it is, by the map. */
  const away = useNear(b.kind === "attack" ? m.key : undefined)[a.fromId];
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // Careful Spell: it succeeds, no roll. Heightened Spell: disadvantage on the roll.
  const rollSave = () => (b.kind !== "save" ? undefined : b.careful ? { total: 0, natural: 0, d20s: [], success: true, text: "Careful Spell: succeeds automatically" } : monsterSave(ms, b.ability, b.dc, { magical: !!b.magical, spell: !!b.spell, disadvantage: !!b.heightened || !!b.hindered }, m.conditions ?? [], Math.random, m.effects ?? []));
  const [save, setSave] = useRolled(`${a.id}:save`, rollSave);
  const dmgOf = (parts: { amount: number; type?: string }[]) => damageOnMonster(parts, ms, { magical: !!(b as { magical?: boolean }).magical, fromSpell: !!(b as { fromSpell?: boolean; spell?: unknown }).fromSpell || !!(b as { spell?: unknown }).spell });
  const dmg = b.kind === "damage" ? dmgOf(b.parts) : undefined;
  const [typed, setTyped] = useState(dmg ? String(dmg.total) : "");
  // C5: its reaction on an attack (Parry, Shield), picked before settling.
  const [react, setReact] = useState<{ name: string; ac?: number } | null>(null);
  // C5: its concentration save's d20, rolled once; the DC follows the damage as it stands.
  const [concD20] = useRolled(`${a.id}:conc`, () => 1 + Math.floor(Math.random() * 20));
  // L1: Legendary Resistance on a failed save: asked before the failure lands; on a failed concentration save, a tick.
  const [lrAsk, setLrAsk] = useState(false);
  const [concLr, setConcLr] = useState(false);
  const rawConc = (amount: number) => (m.concentration && amount > 0 ? concentrationSave(ms, amount, concD20, m.conditions ?? [], m.effects ?? []) : undefined);
  /** Its concentration save as it stands: kept by Legendary Resistance when the DM ticked it. */
  const conc = (amount: number) => {
    const c = rawConc(amount);
    return c && !c.holds && concLr ? { ...c, holds: true, text: `${c.text}; Legendary Resistance: it holds` } : c;
  };
  /** Legendary Resistance spent on its concentration save (it failed, it didn't drop to 0, the DM ticked it). */
  const concLrSpent = (amount: number) => concLr && !!rawConc(amount) && !rawConc(amount)!.holds && !monsterDamage(m, amount).down;

  /**
   * Damage (and a condition) on the monster, with what else changes on it (its reaction used, Legendary Resistance,
   * its concentration lost), then the answer with how hurt it is now.
   */
  const settle = async (amount: number, answer: Record<string, unknown>, chips: string[] = [], extra: Record<string, unknown> = {}, line: { dmText: string; data?: Record<string, unknown> } = { dmText: "" }) => {
    setBusy(true);
    setErr("");
    const hp0 = m.hp ?? 0;
    const after = monsterDamage(m, Math.max(0, amount));
    const more = chips.filter((c) => !(m.conditions ?? []).includes(c));
    const conditions = more.length ? [...(m.conditions ?? []), ...more] : undefined;
    // Concentration: lost on a failed save, or at 0 hit points.
    const c = conc(amount);
    const lost = m.concentration && amount > 0 && (after.down || (c && !c.holds)) ? m.concentration : undefined;
    // Legendary Resistance: on the save (in `extra`) and on the concentration save, each one use.
    const lrUsed = concLrSpent(amount) ? Math.min(m.lrMax ?? 0, Number(extra.lrUsed ?? m.lrUsed ?? 0) + 1) : undefined;
    const patch = { ...(amount > 0 ? { hp: after.hp, temp: after.temp, ...(after.over !== undefined ? { over: after.over } : {}) } : {}), ...(conditions ? { conditions } : {}), ...(lost ? { concentration: null } : {}), ...extra, ...(lrUsed !== undefined ? { lrUsed } : {}) };
    if (Object.keys(patch).length) {
      const r = await admin.combatDo(e.id, "monster", { key: m.key, ...patch });
      if ("error" in r) {
        setBusy(false);
        return setErr(r.error);
      }
    }
    const health = after.over !== undefined ? healthOf(Math.max(0, (m.form!.was.hp ?? 0) - after.over), m.form!.was.maxHp ?? 1) : healthOf(amount > 0 ? after.hp : hp0, m.maxHp ?? hp0);
    // Written below: not once more as what its breath came to.
    if (a.fromId.startsWith("m:")) ma.keep(a.id, { logged: true });
    const done = await ma.move(a, { kind: "pass" }, "done", { used: [], ...answer, health }, "target");
    setBusy(false);
    if (!done) return setErr("Not settled (the connection?). Try again.");
    if (lost) {
      const freed = await ma.release(m.key, lost, m.name);
      ma.say(`${trueName(m)} loses concentration on ${lost}${after.down ? " (down)" : c ? ` (${c.text})` : ""}. ${freed || "Nothing of it was on a character here: end it by hand if it was."}`);
    }
    // C5b: in the combat log: what the players hear, and the DM's numbers.
    void ma.log(m.key, {
      kind: b.kind,
      text: `${a.fromName}: ${describeAnswer(done, (ab) => ABILITY_NAMES[ab])}`,
      dmText: [line.dmText, amount > 0 ? `HP ${hp0} → ${after.text}` : "", lost ? `concentration on ${lost} lost` : ""].filter(Boolean).join(" · "),
      data: { from: a.fromId, fromName: a.fromName, to: m.key, toName: m.name, ...(amount > 0 ? { amount } : {}), ...(amount > 0 && hp0 > 0 && after.down ? { kill: true } : {}), ...line.data },
    });
    if (a.fromId.startsWith("m:")) await ma.clear(a.id);
    else ma.forget(a.id);
    await reload();
  };

  const head = (
    <div>
      <b>{a.fromName}</b> → <b>{trueName(m)}</b>
      {m.trueName && <span className="alias-tag">🎭 {m.name}</span>} · {b.what}
    </div>
  );
  /** Its concentration, as this damage would test it. */
  const concLine = (amount: number) => {
    const c = conc(amount);
    if (!m.concentration || amount <= 0) return null;
    const { down } = monsterDamage(m, amount);
    const raw = rawConc(amount);
    return (
      <>
        <small className={c?.holds && !down ? "note" : "warn"}>
          Concentration ({m.concentration}): {down ? "it drops to 0, concentration ends" : c!.text}.
        </small>
        {!down && raw && !raw.holds && lrLeftOf(m) > 0 && (
          <label className="check lr-conc">
            <input type="checkbox" checked={concLr} onChange={() => setConcLr(!concLr)} /> Legendary Resistance: keep concentration ({lrLeftOf(m)} of {m.lrMax} left)
          </label>
        )}
      </>
    );
  };
  if (b.kind === "attack") {
    const st = attackState(a);
    // Its cover (and anything else on the roll's AC), on top of its own: the ask's AC is 0 (the player doesn't know it).
    const cover = st.ac - b.ac;
    // M2: its effects on its AC (Slow −2, Shield of Faith +2), and what attacks against it have (Faerie Fire, prone).
    const def2 = effectDefense(m);
    const should = attackShouldHave(m, away ? away.feet <= 5 : !!b.melee);
    const ac = ms.ac + cover + def2.ac + (react?.ac ?? 0);
    const hits = (with_: number) => attackHits(st, with_);
    const suggests = hits(ac);
    const reactions = monsterReactions(def as never);
    const used = (react ? [{ id: "monster-reaction", name: react.name }] : []) as { id: string; name: string }[];
    // What this attack spends of what was on it (Guiding Bolt's advantage), and what it leaves there as it hits.
    const cast = b.spell ? registry.find(b.spell.id, "spell") : undefined;
    const left = b.spell ? leftBy(cast ?? { id: b.spell.id, name: b.spell.name }, a.fromId, m.key, `${a.fromName}'s ${b.spell.name}`) : undefined;
    const kept = spent(m.effects, "against");
    const extraFor = (hit: boolean) => {
      const effects = hit && left ? [...kept.filter((x) => x.id !== left.effect.id), left.effect] : kept;
      return { ...(react || (hit && left?.reaction) ? { reactionUsed: true } : {}), ...(effects.length !== (m.effects?.length ?? 0) || (hit && left) ? { effects } : {}) };
    };
    const line = (hit: boolean) => ({ dmText: `Roll ${st.total} vs AC ${ac}${react ? ` (${react.name})` : ""}: ${hit ? "hit" : "miss"}`, data: { ...(hit && st.crit ? { crit: true } : {}), ...(st.natural === 1 ? { nat1: true } : {}) } });
    return (
      <li className="ask-line incoming">
        {head}
        <small className="note">
          Roll {st.total}
          {st.crit ? " (a natural 20: a critical hit)" : st.natural === 1 ? " (a natural 1: a miss)" : ""} vs AC {ms.ac}
          {cover ? ` +${cover} cover` : ""}
          {def2.acWhy.length ? ` ${def2.acWhy.join(" ")}` : ""}
          {react?.ac ? ` +${react.ac} ${react.name}` : ""}
          {cover || react?.ac || def2.ac ? ` = ${ac}` : ""}: {suggests ? "it hits" : "it misses"}.
        </small>
        {should && <small className="note">{should}</small>}
        {left && <small className="note">If it hits: {left.effect.mods?.note}</small>}
        {reactions.length > 0 && (
          <div className="chips react-chips" role="group" aria-label="Its reaction">
            {reactions.map((r) => {
              const on = react?.name === r.name;
              // Worth it only where it turns the hit (not a critical one) into a miss; others are still there to mark.
              const turns = r.ac !== undefined && !st.crit && hits(ms.ac + cover) && !hits(ms.ac + cover + r.ac);
              return (
                <button key={r.name} className={`chip${on ? " on" : ""}${turns ? " gold" : ""}`} aria-pressed={on} disabled={busy || (!!m.reactionUsed && !on)} title={r.text} onClick={() => setReact(on ? null : { name: r.name, ...(r.ac !== undefined ? { ac: r.ac } : {}) })}>
                  {r.name}
                  {r.ac !== undefined ? ` +${r.ac} AC` : ""}
                  {m.reactionUsed ? " · used this round" : turns ? " · turns it into a miss" : ""}
                </button>
              );
            })}
          </div>
        )}
        {err && <small className="warn">{err}</small>}
        <div className="enc-actions">
          <button className={`big${suggests ? " primary" : ""}`} disabled={busy} onClick={() => void settle(0, { hit: true, ...(used.length ? { used } : {}) }, undefined, extraFor(true), line(true))}>
            Hit
          </button>
          <button className={`big${suggests ? "" : " primary"}`} disabled={busy} onClick={() => void settle(0, { hit: false, ...(used.length ? { used } : {}) }, undefined, extraFor(false), line(false))}>
            Miss
          </button>
        </div>
      </li>
    );
  }
  if (b.kind === "damage" && dmg) {
    const n = Math.max(0, Math.floor(Number(typed)));
    const ok = typed.trim() !== "" && Number.isFinite(n);
    return (
      <li className="ask-line incoming">
        {head}
        {dmg.parts.map((p, i) => (
          <small key={i} className="note">
            {p.amount}
            {p.type ? ` ${p.type}` : ""}
            {p.why ? ` → ${p.lands}: ${p.why}` : ""}
          </small>
        ))}
        {b.crit && <small className="note">A critical hit (the dice are already doubled).</small>}
        <small className="note">
          HP {m.hp}/{m.maxHp}
          {m.temp ? ` (+${m.temp} temp)` : ""} → {ok ? monsterDamage(m, n).text : "?"}
        </small>
        {ok && concLine(n)}
        {err && <small className="warn">{err}</small>}
        <div className="enc-actions">
          <input type="number" inputMode="numeric" min={0} aria-label="Damage to apply" value={typed} onChange={(ev) => setTyped(ev.target.value)} />
          <button className="big primary" disabled={busy || !ok} onClick={() => void settle(n, { taken: [{ amount: n }] }, undefined, {}, { dmText: dmg.parts.map((p) => `${p.amount}${p.type ? ` ${p.type}` : ""}${p.why ? ` → ${p.lands} (${p.why})` : ""}`).join(" + ") + (n !== dmg.total ? `; applied ${n}` : "") })}>
            Apply {ok ? n : ""}
          </button>
          <button className="big" disabled={busy} onClick={() => void settle(0, { taken: [{ amount: 0 }] })}>
            None
          </button>
        </div>
      </li>
    );
  }
  if (b.kind === "save" && save) {
    const land = (success: boolean) => (b.damage?.length ? dmgOf(saveDamage(b, success)).total : 0);
    // R1: any effect the app knows goes on as an effect, with its rounds, its condition and what it changes; a
    // condition alone, as its chip; a spell known only by name, by its name and time. Its form too, when picked.
    const bfx = b.effect;
    const isCondition = !!bfx?.effect.startsWith("condition:");
    const fxDef = bfx && !isCondition ? registry.find(bfx.effect, "effect") : undefined;
    const rounds = bfx?.rounds ?? (bfx?.minutes ? bfx.minutes * 10 : undefined);
    const how = { from: bfx?.from ?? a.fromName, by: a.fromId, ...(bfx?.concentration ? { concentration: true } : {}), ...(rounds ? { rounds } : {}) };
    const plain = isCondition ? conditionFrom(bfx, ms).chip : undefined;
    const whole: MonsterEffect | undefined = !bfx || isCondition
      ? // A bare condition that a spell holds (Web's restrained): kept with its spell, so that it goes when that ends.
        plain && bfx?.concentration
        ? { id: `named:${b.what.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`.slice(0, 60), name: b.what.slice(0, 60), from: how.from.slice(0, 60), by: a.fromId, concentration: true, condition: plain, ...(rounds && rounds <= 1000 ? { rounds } : {}) }
        : undefined
      : fxDef
        ? effectOnMonster(fxDef, { ...how, ...(bfx.choice ? { choice: bfx.choice } : {}), ac: m.ac ?? 10, ...(def ? { creature: def } : {}) })
        : { id: `named:${bfx.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`.slice(0, 60), name: bfx.name, from: how.from.slice(0, 60), by: a.fromId, ...(bfx.concentration ? { concentration: true } : {}), ...(rounds && rounds <= 1000 ? { rounds } : {}), ...(bfx.custom?.text ? { mods: { note: bfx.custom.text.slice(0, 300) } } : {}) };
    // One that lasts a moment (Vicious Mockery, Mind Sliver): till its own time, not by rounds.
    const brief = b.spell ? leftBy(registry.find(b.spell.id, "spell") ?? { id: b.spell.id, name: b.spell.name }, a.fromId, m.key, `${a.fromName}'s ${b.spell.name}`) : undefined;
    // This save was its next one.
    const before = spent(m.effects, "save");
    // What it's immune to isn't put on it; asleep, or laughing helplessly, it falls as well.
    const fit = whole && !isCondition ? without(whole, ms.conditionImmune) : { effect: whole, immune: [] as string[] };
    const made = fit.effect;
    const bare = isCondition ? conditionFrom(bfx, ms) : {};
    const falls = (isCondition ? bare.chip === "unconscious" : !!fxDef && !!made && givenBy(made).length > 0 && conditionsOf(fxDef, bfx!.choice).falls) && !ms.conditionImmune.includes("prone");
    const chips = [...new Set([...(bare.chip ? [bare.chip] : made && !isCondition ? givenBy(made) : []), ...(falls ? ["prone"] : [])])];
    const immune = bare.immune ? [bare.immune] : fit.immune;
    const turned = made && bfx?.form ? registry.find(bfx.form.creature, "creature") : undefined;
    const landsOn = brief && !made?.condition ? brief.effect : made;
    const was = before.length !== (m.effects?.length ?? 0) ? { effects: before } : {};
    const fxOn = landsOn ? { effects: [...before.filter((x) => x.id !== landsOn.id), landsOn], ...(brief?.reaction ? { reactionUsed: true } : {}), ...(turned && made ? { form: formOf(turned, made.id) } : {}) } : was;
    const fxName = landsOn ? `${landsOn.name}${turned ? `: ${turned.name}` : ""}` : "";
    const label = (success: boolean) => {
      const n = land(success);
      return `${success ? "Saved" : "Failed"}${b.damage?.length ? `: ${n} damage` : ""}${!success && chips.length ? `, ${chips.join(", ")}` : ""}${!success && fxName ? `, ${fxName}` : ""}`;
    };
    // C5, L1: Legendary Resistance turns a failure into a success: asked whenever it fails (the roll, a changed roll, the DM's say).
    const lrLeft = lrLeftOf(m);
    const fail = () => void settle(land(false), { success: false }, chips, fxOn, { dmText: `${save.text}: failed` });
    const resist = () => void settle(land(true), { success: true, used: [{ id: "legendary-resistance", name: "Legendary Resistance" }] }, undefined, { ...was, lrUsed: (m.lrUsed ?? 0) + 1 }, { dmText: `${save.text}: failed; Legendary Resistance (${lrLeft - 1} of ${m.lrMax} left)` });
    return (
      <li className="ask-line incoming">
        {head}
        <small className="note">
          DC {b.dc} {b.ability.toUpperCase()} save: {save.text}: {save.success ? "saved" : "failed"}.
        </small>
        {b.heightened && !b.careful && <small className="note">Heightened Spell: disadvantage on this save.</small>}
        {b.hindered && !b.careful && <small className="note">{b.hindered}: disadvantage on this save.</small>}
        {b.damage?.length ? <small className="note">Damage {b.damage.map((p) => `${p.amount}${p.type ? ` ${p.type}` : ""}`).join(" + ")}{b.onSuccess === "half" ? ", half on a success" : ", none on a success"}.</small> : null}
        {fxDef?.transform && !turned && (
          <small className="note">{bfx?.form ? `${bfx.form.name} isn't in this device's creatures. ` : ""}Its form: choose it on the monster's page, under Effects, once the save fails.</small>
        )}
        {immune.length > 0 && <small className="note">Immune to {immune.join(", ")}: {chips.length ? "not that one" : "no condition"}.</small>}
        {concLine(land(save.success))}
        {err && <small className="warn">{err}</small>}
        {lrAsk ? (
          <div className="lr-ask" role="group" aria-label="Legendary Resistance">
            <p>
              <b>{trueName(m)} fails the save.</b> Use Legendary Resistance to succeed instead? ({lrLeft} of {m.lrMax} left today)
            </p>
            <div className="enc-actions wrap">
              <button className="big gold-btn" disabled={busy} onClick={resist}>
                Yes: {label(true)}
              </button>
              <button className="big" disabled={busy} onClick={fail}>
                No: {label(false)}
              </button>
            </div>
            <button className="link" disabled={busy} onClick={() => setLrAsk(false)}>
              Back
            </button>
          </div>
        ) : (
          <>
            {!b.careful && <SaveChange onChange={(c) => setSave(changeSave(save, b.dc, c))} />}
            <div className="enc-actions wrap">
              <button className={`big${save.success ? "" : " primary"}`} disabled={busy} onClick={() => (lrLeft > 0 ? setLrAsk(true) : fail())}>
                {label(false)}
              </button>
              <button className={`big${save.success ? " primary" : ""}`} disabled={busy} onClick={() => void settle(land(true), { success: true }, undefined, was, { dmText: `${save.text}: saved` })}>
                {label(true)}
              </button>
              <button className="link" disabled={busy} onClick={() => setSave(rollSave())}>
                Roll again
              </button>
            </div>
            {lrLeft > 0 && !save.success && <small className="note">It failed: tap "{label(false)}" and you'll be asked about Legendary Resistance ({lrLeft} of {m.lrMax} left).</small>}
          </>
        )}
      </li>
    );
  }
  return null;
}

import { useRef, useState } from "react";
import { ownerOf, settled, type CharacterOp, type Fighter, type MonsterChange } from "@dnd/vtt-contract";
import { api, ApiError } from "./api";
import type { FightHand } from "./FightDm";
import type { Change } from "./shared/numbers";
import type { CharacterHand } from "./useNumbers";
import { KIND_NAMES } from "./shared/turns";
import { asError } from "./useLoaded";

/** What's done to one: a character, by the companion's rules; or a monster of its combat. */
export type Target = { name: string; character: string; change: Change } | { name: string; monster: Fighter; change: MonsterChange };
/** The last thing sent, as the DM reads it. */
export interface Sent {
  /** Whose panel says it: a character's or a monster's, or "many". */
  on: string;
  lines: { text: string; notes: string[] }[];
  undone?: boolean;
  /** Nothing to undo (nobody changed). */
  empty?: boolean;
}
const hp = (g: { hp?: number | undefined; temp?: number | undefined }) => `${g.hp ?? 0}${g.temp ? ` + ${g.temp}` : ""}`;
const what = (c: Change | MonsterChange) => {
  switch (c.do) {
    case "damage":
      return `${c.amount}${c.type ? ` ${c.type}` : ""} damage`;
    case "hurt":
      return `${c.amount} damage`;
    case "heal":
      return `${c.amount} healing`;
    case "temp":
      return `${c.amount} temporary hit points`;
    case "endEffect":
      return `${c.name} ends`;
    case "condition":
      return c.on ? c.name : `no longer ${c.name}`;
    case "conditions":
      return c.conditions.join(", ") || "no conditions";
    case "use":
    case "used": {
      const kind = c.do === "use" ? c.kind : c.what;
      return `${KIND_NAMES[kind].toLowerCase()} ${c.used ? "used" : "back"}`;
    }
    case "walk":
      return `${c.moved} ft moved`;
    case "set":
      return "undone";
  }
};
const lineOf = (name: string, c: Change | MonsterChange, before: string, after: string, notes: string[]) => ({ text: `${name}: ${what(c)}.${before === after ? "" : ` ${before} → ${after} HP.`}`, notes });
/** An answer lost on the way: the same changes again, which count once. */
async function firmly(go: () => Promise<{ version: number }>): Promise<{ version: number }> {
  for (let tries = 1; ; tries++) {
    try {
      return await go();
    } catch (e) {
      if (tries === 3 || !(e instanceof ApiError) || !["offline", "companion-down", "error"].includes(e.code)) throw e;
      await new Promise((r) => setTimeout(r, 600 * tries));
    }
  }
}

/**
 * What the DM does to those on the map. It shows at once, worked out here by the companion's own rules, and is sent
 * meanwhile; what doesn't go through goes back to what it was, and that's said.
 */
export function useChanges(campaign: string, people: CharacterHand, hand: FightHand, failed: (e: ApiError) => void) {
  const [sent, setSent] = useState<Sent>();
  /** Each character's changes go one after the other. */
  const lines = useRef(new Map<string, Promise<unknown>>());
  const back = useRef<() => Promise<void>>();
  const queue = (character: string, go: () => Promise<void>) => {
    const next = (lines.current.get(character) ?? Promise.resolve()).then(go);
    lines.current.set(character, next.catch(() => undefined));
    return next;
  };
  const deliver = async (jobs: { name: string; done: Promise<void> }[]) => {
    const lost: string[] = [];
    let why = "";
    await Promise.all(jobs.map((j) => j.done.catch((e) => (lost.push(j.name), (why = asError(e).message)))));
    if (lost.length) failed(new ApiError(`Not sent to ${lost.join(", ")}: ${why}`, "error"));
    return lost;
  };
  const act = async (on: string, targets: Target[]): Promise<boolean> => {
    const told: Sent["lines"] = [];
    const jobs: { name: string; done: Promise<void> }[] = [];
    const undo: (() => { name: string; done: Promise<void> })[] = [];
    const changes: MonsterChange[] = [];
    const undoing: MonsterChange[] = [];
    const works = await Promise.all(targets.map((t) => ("character" in t ? people.work(t.character, t.change) : undefined)));
    const unread = targets.filter((t, i) => "character" in t && !works[i]);
    if (unread.length) failed(new ApiError(`${unread.map((t) => t.name).join(", ")}: can't be read here, so nothing was sent to them. Change them in the Companion.`, "error"));
    targets.forEach((t, i) => {
      if ("monster" in t) {
        const to = settled(t.monster, t.change);
        if (!to) return;
        const after = { ...t.monster, ...to };
        const c = t.monster.concentration;
        const falls = t.change.do === "hurt" && (t.monster.hp ?? 0) > 0 && after.hp === 0;
        changes.push(t.change);
        undoing.push(t.change.do === "used" ? { ...t.change, used: !!t.monster.used?.[t.change.what] } : to.conditions ? { do: "conditions", key: t.monster.key, conditions: t.monster.conditions ?? [] } : { do: "set", key: t.monster.key, now: { hp: after.hp ?? 0, temp: after.temp ?? 0 }, to: { hp: t.monster.hp ?? 0, temp: t.monster.temp ?? 0 } });
        // Undone, it stands again as it did.
        if (falls) undoing.push({ do: "conditions", key: t.monster.key, conditions: t.monster.conditions ?? [] });
        told.push(lineOf(t.name, t.change, hp(t.monster), hp(after), [...(falls ? ["It drops prone, unconscious, and lets go of what it's holding."] : []), ...(t.change.do === "hurt" && c ? [after.hp === 0 ? `Its concentration on ${c} ends: end it in the Companion.` : `It's concentrating on ${c}: a Constitution save, DC ${Math.max(10, Math.floor(t.change.amount / 2))}. Settle it in the Companion.`] : [])]));
        return;
      }
      const w = works[i];
      if (!w) return;
      // Into a form or out of one, they're two creatures' hit points: each says whose.
      const whose = (g: typeof w.before) => (w.before.form === w.after.form ? hp(g) : `${hp(g)} (${g.form ?? "own form"})`);
      told.push(lineOf(t.name, t.change, whose(w.before), whose(w.after), w.notes));
      if (!w.ops.length) return;
      // What's done to one beside a character is kept on that character's sheet.
      const who = ownerOf(t.character);
      const ids = w.ops.map((o: CharacterOp) => o.id);
      people.lay(who, w.ops);
      jobs.push({
        name: t.name,
        done: queue(who, async () => {
          try {
            people.kept(who, ids, (await firmly(() => api.changeCharacter(campaign, who, w.ops))).version);
          } catch (e) {
            people.drop(who, ids);
            throw e;
          }
        }),
      });
      undo.push(() => {
        people.lift(who, ids);
        return {
          name: t.name,
          done: queue(who, async () => {
            try {
              people.kept(who, ids, (await firmly(() => api.takeBack(campaign, who, ids))).version);
            } catch (e) {
              people.drop(who, ids);
              throw e;
            }
          }),
        };
      });
    });
    if (changes.length) jobs.push({ name: "the monsters", done: hand.monsters(changes) });
    if (told.length) setSent({ on, lines: told, ...(jobs.length ? {} : { empty: true }) });
    back.current = async () => {
      setSent({ on, lines: told, undone: true });
      await deliver([...undo.map((u) => u()), ...(undoing.length ? [{ name: "the monsters", done: hand.monsters(undoing) }] : [])]);
    };
    void deliver(jobs).then((lost) => lost.length && lost.length === jobs.length && setSent((s) => (s?.lines === told ? undefined : s)));
    return told.length > 0;
  };
  /** Done by itself (the feet of a token that moved): nothing said, and the last thing to undo stays as it was. */
  const quietly = async (character: string, name: string, change: Change) => {
    const w = await people.work(character, change);
    if (!w?.ops.length) return;
    const ids = w.ops.map((o) => o.id);
    people.lay(character, w.ops);
    await deliver([
      {
        name,
        done: queue(character, async () => {
          try {
            people.kept(character, ids, (await firmly(() => api.changeCharacter(campaign, character, w.ops))).version);
          } catch (e) {
            people.drop(character, ids);
            throw e;
          }
        }),
      },
    ]);
  };
  const undo = () => {
    const go = back.current;
    back.current = undefined;
    void go?.();
  };
  return { act, quietly, undo, sent };
}
export type Changes = ReturnType<typeof useChanges>;

/** Characters as kept, opened by what's new in them since the last time. */
import { referencesOf, type ContentRegistry } from "@dnd/engine";
import { Character, type Operation } from "@dnd/schema";
import { applyOperation } from "./apply.js";
import { isUndone, parseOps, type Undone } from "./log.js";

/** A character as the account has it. */
export interface Saved {
  id: string;
  data: { snapshot?: unknown; ops: unknown[]; undone?: unknown };
}
/** Where one stood after so many operations: kept between two openings of the app, to go on from there. */
export interface Stood {
  snapshot: string;
  ids: string[];
  character: Character;
}
/** Given what a character refers to, before it's opened. */
type Lend = (refs: ReturnType<typeof referencesOf>) => void;
interface Kept {
  snapshot: string;
  base: Character;
  /** Operations read before: they never change. */
  read: Map<string, Operation>;
  /** Those in force the last time, in order, and the character after so many of them. */
  ids: string[];
  states: Map<number, Character>;
}
/** The character after each of the last so many operations is kept, and after every so many before those. */
const LAST = 16;
const EVERY = 200;

/**
 * Characters, opened. A campaign's log grows by the thousand, and replaying it all takes seconds: a character opened
 * before goes on from where it was, by the operations that are new. The result is CharacterLog's own, step by step.
 */
export class OpenCharacters {
  private readonly kept = new Map<string, Kept>();
  constructor(
    protected readonly registry: ContentRegistry,
    private readonly lend: Lend = () => undefined,
    /** Where one stood when the app was last open. It counts only if its operations are the same, one by one. */
    private readonly stood: (id: string) => Stood | undefined = () => undefined,
  ) {}

  open(c: Saved): { ops: Operation[]; character: Character; at: string | undefined } {
    const snapshot = JSON.stringify(c.data.snapshot);
    let k = this.kept.get(c.id);
    if (k?.snapshot !== snapshot) {
      this.kept.set(c.id, (k = { snapshot, base: Character.parse(c.data.snapshot), read: new Map(), ids: [], states: new Map() }));
      const before = this.stood(c.id);
      if (before?.snapshot === snapshot) {
        k.ids = before.ids;
        k.states.set(before.ids.length, before.character);
      }
    }
    const kept = k;
    const ops = c.data.ops.flatMap((raw) => {
      const id = (raw as { id?: unknown } | null)?.id;
      const had = typeof id === "string" ? kept.read.get(id) : undefined;
      if (had) return [had];
      const now = parseOps([raw]);
      if (now[0]) kept.read.set(now[0].id, now[0]);
      return now;
    });
    this.lend(referencesOf(k.base, ops));
    // What's in force, and in what order: as CharacterLog has it.
    const undone = c.data.undone as Undone | undefined;
    const on = ops.filter((o) => !isUndone(undone, o.id)).sort((a, b) => a.at.localeCompare(b.at));
    let same = 0;
    while (same < on.length && on[same]!.id === k.ids[same]) same++;
    for (const n of k.states.keys()) if (n > same) k.states.delete(n);
    let n = Math.max(0, ...k.states.keys());
    let character = k.states.get(n) ?? k.base;
    for (; n < on.length; ) {
      character = applyOperation(character, on[n]!, this.registry).character;
      n++;
      if (n % EVERY === 0 || on.length - n < LAST) k.states.set(n, character);
    }
    for (const m of k.states.keys()) if (m % EVERY && on.length - m >= LAST) k.states.delete(m);
    k.ids = on.map((o) => o.id);
    return { ops, character, at: on.at(-1)?.at };
  }
  /** Where one stands now, to be kept. */
  standing(id: string): Stood | undefined {
    const k = this.kept.get(id);
    const character = k?.states.get(k.ids.length);
    return k && character ? { snapshot: k.snapshot, ids: k.ids, character } : undefined;
  }
}

/** Changes to a player's private writing: the rest of the party's copy is without them. */
const PRIVATE = new Set(["addNote", "updateNote", "removeNote", "setStory"]);
export const isPrivate = (type: unknown) => PRIVATE.has(String(type));
/**
 * A whole copy as the party's reading has it (the server's forParty), to the letter: the DM's is then the same
 * character already opened, not another to be worked out from its start.
 */
export function asParty(data: Saved["data"]): Saved["data"] {
  const snapshot = { ...((data.snapshot ?? {}) as Record<string, unknown>) };
  snapshot.notes = [];
  const story = (snapshot.story ?? {}) as Record<string, unknown>;
  snapshot.story = story.calendar ? { calendar: story.calendar } : {};
  return { ...data, snapshot, ops: data.ops.filter((o) => !isPrivate((o as { type?: unknown } | null)?.type)) };
}

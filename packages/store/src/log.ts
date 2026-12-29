import { Operation as OperationSchema, type Character, type Operation, type OperationType } from "@dnd/schema";
import type { ContentRegistry } from "@dnd/engine";
import { applyOperation, type Prompt } from "./apply.js";
import { HybridClock } from "./clock.js";

export interface HistoryEntry {
  op: Operation;
  notes: string[];
  /** What it asks of the player (a concentration save, instant death), wherever it was recorded. */
  prompts?: Prompt[];
  /** Hit points before and after, when the change moved them (current or temporary): for the end-of-combat summary. */
  hp?: { before: number; after: number; tempBefore: number; tempAfter: number };
}

/** The hit points a change moved, if it did. */
function hpMoved(a: Character, b: Character): HistoryEntry["hp"] {
  if (a.hp.current === b.hp.current && a.hp.temp === b.hp.temp) return undefined;
  return { before: a.hp.current, after: b.hp.current, tempBefore: a.hp.temp, tempAfter: b.hp.temp };
}
/** One history entry: the change, its notes, what it asks, and the hit points it moved. */
function entry(op: Operation, r: { notes: string[]; prompts: Prompt[]; character: Character }, before: Character): HistoryEntry {
  const hp = hpMoved(before, r.character);
  return { op, notes: r.notes, prompts: r.prompts, ...(hp ? { hp } : {}) };
}

/**
 * A character as a starting snapshot plus an ordered log of operations.
 * The current character is always the snapshot with the log replayed, so
 * undo is just "replay without the last operation". Undone operations stay
 * available for redo until a new operation is recorded.
 */
const CHECKPOINT = 25;

/**
 * 0.5b: what was undone, by operation id, so that joining two copies doesn't bring it back. The number counts each
 * undo and redo of it: odd, it's undone; even, it's back. Of two copies the higher number is the later one.
 */
export type Undone = Record<string, number>;
export const isUndone = (undone: Undone | undefined, id: string): boolean => ((undone && Object.hasOwn(undone, id) ? undone[id]! : 0) & 1) === 1;
/** Both copies' undone operations, the later word on each. */
export function mergeUndone(a: Undone | undefined, b: Undone | undefined): Undone {
  const out: Undone = {};
  for (const [id, n] of [...Object.entries(a ?? {}), ...Object.entries(b ?? {})]) if (Number.isInteger(n) && n > (Object.hasOwn(out, id) ? out[id]! : 0)) out[id] = n;
  return out;
}

export class CharacterLog {
  private ops: Operation[] = [];
  private redoStack: Operation[] = [];
  private undoneIds: Undone;
  private cache?: { character: Character; history: HistoryEntry[] };
  /**
   * The state after every CHECKPOINT operations (index k: after k × CHECKPOINT; 0 is the snapshot), so an
   * undo replays a few operations, not the whole log (each one derives the sheet; a session has hundreds).
   */
  private checkpoints: Character[] = [];
  /** Follow-ups the last recorded operation asks for (a concentration check). */
  lastPrompts: Prompt[] = [];

  constructor(
    private readonly snapshot: Character,
    private readonly reg: ContentRegistry,
    private readonly clock: HybridClock,
    private readonly author: string,
    ops: Operation[] = [],
    undone?: Undone,
  ) {
    this.undoneIds = mergeUndone(undone, undefined);
    this.ops = ops.filter((o) => !isUndone(this.undoneIds, o.id)).sort((a, b) => a.at.localeCompare(b.at));
    for (const op of this.ops) clock.observe(op.at);
  }

  /** The current character, with every logged operation applied. */
  get character(): Character {
    return this.replay().character;
  }

  /** Every applied operation with the notes it produced, oldest first. */
  get history(): readonly HistoryEntry[] {
    return this.replay().history;
  }

  /** The starting snapshot the log is replayed on. */
  get base(): Character {
    return this.snapshot;
  }

  get operations(): readonly Operation[] {
    return this.ops;
  }

  /** What was undone here or on another device (saved with the character). */
  get undone(): Undone {
    return { ...this.undoneIds };
  }

  get canUndo(): boolean {
    return this.ops.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Records a new operation and returns the notes it produced. Clears redo. */
  record<T extends OperationType>(type: T, payload: unknown): string[] {
    const op = OperationSchema.parse({
      id: crypto.randomUUID(),
      characterId: this.snapshot.id,
      author: this.author,
      at: this.clock.tick(),
      type,
      payload,
    });
    // Validate against the current state first, so a bad edit never enters the log.
    const before = this.replay();
    const result = applyOperation(before.character, op, this.reg);
    this.ops.push(op);
    this.redoStack = [];
    // The new operation is the latest by clock, so the state is the one just worked out: no replay of the whole
    // log on the next read (a long session's log made every tap replay hundreds of operations).
    this.cache = { character: result.character, history: [...before.history, entry(op, result, before.character)] };
    this.keep(this.ops.length, result.character);
    this.lastPrompts = result.prompts;
    return result.notes;
  }

  /** Removes the last operation. Returns it, or undefined when there is nothing to undo. */
  undo(): Operation | undefined {
    const before = this.cache;
    const op = this.ops.pop();
    if (op) {
      this.redoStack.push(op);
      this.undoneIds[op.id] = (this.undoneIds[op.id] ?? 0) + 1;
      const n = this.ops.length;
      // Checkpoints past the new end no longer hold.
      this.checkpoints.length = Math.min(this.checkpoints.length, Math.floor(n / CHECKPOINT) + 1);
      const k = this.checkpoints.length - 1;
      if (before && k >= 0) {
        // From the nearest checkpoint: at most CHECKPOINT - 1 operations again.
        let character = this.checkpoints[k]!;
        for (let i = k * CHECKPOINT; i < n; i++) character = applyOperation(character, this.ops[i]!, this.reg).character;
        this.cache = { character, history: before.history.slice(0, n) };
      } else this.invalidate();
    }
    return op;
  }

  /** Re-applies the most recently undone operation. */
  redo(): Operation | undefined {
    const op = this.redoStack.pop();
    if (op) {
      const before = this.cache;
      this.ops.push(op);
      this.undoneIds[op.id] = (this.undoneIds[op.id] ?? 0) + 1;
      // It was the latest when it was undone, and nothing was recorded since (recording clears redo).
      if (before) {
        const r = applyOperation(before.character, op, this.reg);
        this.cache = { character: r.character, history: [...before.history, entry(op, r, before.character)] };
        this.keep(this.ops.length, r.character);
      } else this.invalidate();
    }
    return op;
  }

  /**
   * Merges operations from another device. Unknown ones are added and the
   * whole log is re-sorted by clock, so both devices end at the same state.
   * What either device undid stays undone. Returns how many changes came in or went.
   */
  merge(remote: Operation[], undone?: Undone): number {
    this.undoneIds = mergeUndone(this.undoneIds, undone);
    const known = new Set(this.ops.map((o) => o.id));
    const fresh = remote.filter((o) => !known.has(o.id) && !isUndone(this.undoneIds, o.id));
    for (const op of fresh) this.clock.observe(op.at);
    const kept = this.ops.filter((o) => !isUndone(this.undoneIds, o.id));
    const changed = fresh.length + (this.ops.length - kept.length);
    if (!changed) return 0;
    const was = this.ops;
    this.ops = [...kept, ...fresh].sort((a, b) => a.at.localeCompare(b.at));
    // One that's back already (redone on the other device) isn't there to redo here too.
    const now = new Set(this.ops.map((o) => o.id));
    this.redoStack = this.redoStack.filter((o) => !now.has(o.id));
    this.goOn(was);
    return changed;
  }

  /**
   * This copy takes another's place (the account's newer one, in place of the one here): what that one has already
   * worked out of the same changes isn't worked out again.
   */
  after(was: CharacterLog): this {
    if (was.cache && JSON.stringify(was.snapshot) === JSON.stringify(this.snapshot)) {
      this.cache = was.cache;
      this.checkpoints = [...was.checkpoints];
      this.goOn(was.ops);
    }
    return this;
  }

  /**
   * After the log changed somewhere: worked out again from the last state before that, not from the start (a long
   * log takes seconds, and something comes in with every hit).
   */
  private goOn(was: readonly Operation[]) {
    const before = this.cache;
    if (!before || !this.checkpoints.length) return this.invalidate();
    let same = 0;
    while (same < was.length && same < this.ops.length && was[same]!.id === this.ops[same]!.id) same++;
    this.checkpoints.length = Math.min(this.checkpoints.length, Math.floor(same / CHECKPOINT) + 1);
    // All that was there still is, and the rest comes after it: on from where it stood.
    const from = same === was.length ? same : (this.checkpoints.length - 1) * CHECKPOINT;
    let character = same === was.length ? before.character : this.checkpoints.at(-1)!;
    const history = before.history.slice(0, from);
    for (const op of this.ops.slice(from)) {
      const result = applyOperation(character, op, this.reg);
      history.push(entry(op, result, character));
      character = result.character;
      this.keep(history.length, character);
    }
    this.cache = { character, history };
  }

  private invalidate() {
    this.cache = undefined;
    this.checkpoints = [];
  }

  /** Keeps the state after `n` operations when n is a checkpoint. */
  private keep(n: number, character: Character) {
    if (n % CHECKPOINT === 0 && this.checkpoints.length === n / CHECKPOINT) this.checkpoints.push(character);
  }

  private replay() {
    if (this.cache) return this.cache;
    let character = this.snapshot;
    const history: HistoryEntry[] = [];
    this.checkpoints = [character];
    for (const op of this.ops) {
      const result = applyOperation(character, op, this.reg);
      history.push(entry(op, result, character));
      character = result.character;
      this.keep(history.length, character);
    }
    this.cache = { character, history };
    return this.cache;
  }
}

/**
 * Recorded changes as saved: one that can't be read (from a newer version of the app, or sent by someone
 * else and damaged) is left out rather than stopping the character from opening.
 */
export function parseOps(ops: readonly unknown[]): Operation[] {
  return ops.flatMap((o) => {
    const r = OperationSchema.safeParse(o);
    return r.success ? [r.data] : [];
  });
}

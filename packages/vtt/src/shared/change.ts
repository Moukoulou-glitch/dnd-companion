/** Characters as the companion keeps them, opened with its own log and rules, and what the DM does to them from the map. */
import { derive, glance, referencesOf, type ContentRegistry } from "@dnd/engine";
import { Character, type Operation } from "@dnd/schema";
import { applyOperation, CharacterLog, HybridClock, isUndone, parseOps, type Undone } from "@dnd/store";
import { CharacterOp } from "@dnd/vtt-contract";
import type { Change, SavedCharacter, Worked } from "./numbers";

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
 * before goes on from where it was, by the operations that are new. The result is the companion's own (CharacterLog's), step by step.
 */
export class Opened {
  private readonly kept = new Map<string, Kept>();
  constructor(
    private readonly registry: ContentRegistry,
    private readonly lend: Lend = () => undefined,
  ) {}

  open(c: SavedCharacter): { ops: Operation[]; character: Character; at: string | undefined } {
    const snapshot = JSON.stringify(c.data.snapshot);
    let k = this.kept.get(c.id);
    if (k?.snapshot !== snapshot) this.kept.set(c.id, (k = { snapshot, base: Character.parse(c.data.snapshot), read: new Map(), ids: [], states: new Map() }));
    const ops = c.data.ops.flatMap((raw) => {
      const id = (raw as { id?: unknown } | null)?.id;
      const had = typeof id === "string" ? k.read.get(id) : undefined;
      if (had) return [had];
      const now = parseOps([raw]);
      if (now[0]) k.read.set(now[0].id, now[0]);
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

  /** What the DM does to a character, recorded on it as the companion's app would: what to send, and what its rules say of it. */
  work(c: SavedCharacter, what: Change): Worked {
    const { character, at } = this.open(c);
    const clock = new HybridClock("tabletop");
    if (at) clock.observe(at);
    const log = new CharacterLog(character, this.registry, clock, "dm");
    const sheet = () => derive(log.character, this.registry);
    const look = () => {
      const s = sheet();
      return { ...glance(log.character, s, this.registry), ...(s.shape ? { form: s.shape.name } : {}) };
    };
    const before = look();
    const notes: string[] = [];
    const say = (n: string[]) => notes.push(...n);
    if (what.do === "damage") {
      say(log.record("damage", { amount: what.amount, ...(what.type ? { damageType: what.type } : {}), ...(what.magical ? { magical: true } : {}) }));
      for (const p of log.lastPrompts) {
        if (p.kind === "concentration") notes.push(`Concentration save, DC ${p.dc} (${p.spell}): the player is asked for it.`);
        if (p.kind === "grave") notes.push(`Strength of the Grave: a Charisma save, DC ${p.dc}, to be at 1 instead.`);
        if (p.kind === "rage") notes.push(`Relentless Rage: a Constitution save, DC ${p.dc}, to be at 1 instead.`);
      }
      // The phone asks for these before it records the damage; from here, they're said.
      if (before.hp > 0 && look().hp === 0) for (const r of sheet().resources) if (["relentless-endurance", "undying-sentinel"].includes(r.id) && r.remaining > 0) notes.push(`${r.name} isn't used yet: they may be at 1 instead.`);
    } else if (what.do === "heal") say(log.record("heal", { amount: what.amount }));
    else if (what.do === "temp") say(log.record("setTempHp", { amount: what.amount }));
    else if (what.do === "use") {
      const cb = log.character.combat;
      if (!cb) notes.push("It isn't in the combat in the Companion: its player joins it there.");
      // Given back in the middle of an Attack action: its attacks with it, as on the phone.
      else if (what.kind === "action" && !what.used && cb.attacks > 0) say(log.record("useEconomy", { kind: "attack", amount: -cb.attacks }));
      else say(log.record("useEconomy", { kind: what.kind, amount: what.used ? 1 : -1 }));
    } else if (what.do === "walk") {
      const cb = log.character.combat;
      // Not its turn there (yet): these feet would go on another one.
      if (cb?.myTurn) {
        for (let n = cb.dashes; n !== what.dashes; n += Math.sign(what.dashes - n)) say(log.record("useEconomy", { kind: "action", amount: Math.sign(what.dashes - n), dash: true }));
        if (what.moved !== cb.moved) say(log.record("useEconomy", { kind: "move", amount: what.moved - cb.moved }));
      }
    } else if (what.on) say(log.record("addEffect", { instanceId: crypto.randomUUID(), effect: `condition:${what.name}`, from: "your DM" }));
    else for (const e of log.character.effects.filter((e) => e.effect !== "custom" && this.registry.effectId(e.effect) === `condition:${what.name}`)) say(log.record("removeEffect", { instanceId: e.id }));
    return { ops: log.operations.map(({ id, at, type, payload }) => CharacterOp.parse({ id, at, type, payload })), before, after: look(), notes };
  }
}

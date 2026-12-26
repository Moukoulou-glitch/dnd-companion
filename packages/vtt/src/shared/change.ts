/** What the DM does to a character from the map, by the companion's own log and rules. */
import { derive, glance, referencesOf, type ContentRegistry } from "@dnd/engine";
import { Character } from "@dnd/schema";
import { CharacterLog, HybridClock, parseOps, type Undone } from "@dnd/store";
import { CharacterOp } from "@dnd/vtt-contract";
import type { Change, SavedCharacter, Worked } from "./numbers";

/** Given what a character refers to, before it's opened. */
type Lend = (refs: ReturnType<typeof referencesOf>) => void;

/** A character as saved, opened with the companion's own log. */
export function open(c: SavedCharacter, registry: ContentRegistry, lend: Lend = () => undefined) {
  const snapshot = Character.parse(c.data.snapshot);
  const ops = parseOps(c.data.ops);
  const refs = referencesOf(snapshot, ops);
  lend(refs);
  return { ops, log: new CharacterLog(snapshot, registry, new HybridClock("tabletop"), "dm", ops, c.data.undone as Undone | undefined) };
}
const look = (log: CharacterLog, registry: ContentRegistry) => glance(log.character, derive(log.character, registry), registry);

/** What the DM does to a character, recorded on a copy of it as the companion's app would: what to send, and what its rules say of it. */
export function work(c: SavedCharacter, what: Change, registry: ContentRegistry, lend?: Lend): Worked {
  const { log } = open(c, registry, lend);
  const before = look(log, registry);
  const had = log.operations.length;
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
    if (before.hp > 0 && look(log, registry).hp === 0) for (const r of derive(log.character, registry).resources) if (["relentless-endurance", "undying-sentinel"].includes(r.id) && r.remaining > 0) notes.push(`${r.name} isn't used yet: they may be at 1 instead.`);
  } else if (what.do === "heal") say(log.record("heal", { amount: what.amount }));
  else if (what.do === "temp") say(log.record("setTempHp", { amount: what.amount }));
  else if (what.on) say(log.record("addEffect", { instanceId: crypto.randomUUID(), effect: `condition:${what.name}`, from: "your DM" }));
  else for (const e of log.character.effects.filter((e) => e.effect !== "custom" && registry.effectId(e.effect) === `condition:${what.name}`)) say(log.record("removeEffect", { instanceId: e.id }));
  return { ops: log.operations.slice(had).map(({ id, at, type, payload }) => CharacterOp.parse({ id, at, type, payload })), before, after: look(log, registry), notes };
}


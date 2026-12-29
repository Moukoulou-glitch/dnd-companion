/** Characters as the companion keeps them, opened with its own log and rules, and what the DM does to them from the map. */
import { derive, glance } from "@dnd/engine";
import { CharacterLog, HybridClock, OpenCharacters } from "@dnd/store";
import { CharacterOp } from "@dnd/vtt-contract";
import type { Change, SavedCharacter, Worked } from "./numbers";

/** Characters opened, and changed. */
export class Opened extends OpenCharacters {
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

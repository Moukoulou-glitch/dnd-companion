/** Characters as the companion keeps them, opened with its own log and rules, and what the DM does to them from the map. */
import { besideOf, derive, glance, type DerivedSheet } from "@dnd/engine";
import { CharacterLog, HybridClock, OpenCharacters } from "@dnd/store";
import { CharacterOp } from "@dnd/vtt-contract";
import type { Change, SavedCharacter, Worked } from "./numbers";

/** Characters opened, and changed. */
export class Opened extends OpenCharacters {
  /** What the DM does to a character, recorded on it as the companion's app would: what to send, and what its rules say of it. */
  work(c: SavedCharacter, what: Change, beside?: string): Worked {
    const { character, at } = this.open(c);
    const clock = new HybridClock("tabletop");
    if (at) clock.observe(at);
    const log = new CharacterLog(character, this.registry, clock, "dm");
    const sheet = () => derive(log.character, this.registry);
    const its = () => {
      const b = besideOf(log.character, sheet(), this.registry).find((x) => x.ref === beside);
      return { hp: b?.hp ?? 0, max: b?.max ?? 0, temp: b?.temp ?? 0, ac: b?.ac ?? 0, conditions: [] };
    };
    const look = () => {
      if (beside) return its();
      const s = sheet();
      return { ...glance(log.character, s, this.registry), ...(s.shape ? { form: s.shape.name } : {}) };
    };
    const before = look();
    const notes: string[] = [];
    const say = (n: string[]) => notes.push(...n);
    if (beside) say(this.besides(log, beside, what, sheet));
    else if (what.do === "damage") {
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
    else if (what.do === "endEffect") say(log.record("removeEffect", { instanceId: what.id }));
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
    } else if (what.on) say(log.record("addEffect", { instanceId: crypto.randomUUID(), effect: `condition:${what.name}`, from: what.from ?? "your DM" }));
    else for (const e of log.character.effects.filter((e) => e.effect !== "custom" && this.registry.effectId(e.effect) === `condition:${what.name}` && (!what.from || e.from === what.from))) say(log.record("removeEffect", { instanceId: e.id }));
    return { ops: log.operations.map(({ id, at, type, payload }) => CharacterOp.parse({ id, at, type, payload })), before, after: look(), notes };
  }
  /** S1: the same to one beside it: a summoned creature or a companion, with the companion app's own operations. */
  private besides(log: CharacterLog, ref: string, what: Change, sheet: () => DerivedSheet): string[] {
    const b = besideOf(log.character, sheet(), this.registry).find((x) => x.ref === ref);
    if (!b) return ["It isn't there any more."];
    const id = ref.slice(2);
    const summoned = ref.startsWith("s.");
    const typed = what.do === "damage" ? { ...(what.type ? { type: what.type } : {}), ...(what.magical ? { magical: true as const } : {}) } : {};
    switch (what.do) {
      case "damage": {
        const said = summoned ? log.record("summonHp", { id, damage: what.amount, ...typed }) : log.record("damage", { companion: id, amount: what.amount, ...(what.type ? { damageType: what.type } : {}), ...(what.magical ? { magical: true } : {}) });
        return said;
      }
      case "heal":
        return summoned ? log.record("summonHp", { id, hp: Math.min(b.max, b.hp + what.amount) }) : log.record("heal", { companion: id, amount: what.amount });
      case "temp":
        return summoned ? log.record("summonHp", { id, temp: what.amount }) : log.record("setTempHp", { companion: id, amount: what.amount });
      case "condition": {
        const effect = `condition:${what.name}`;
        const on = b.effects.filter((e) => e.id === effect);
        if (what.on) return on.length ? [] : summoned ? log.record("summonEffect", { id, effect, add: true }) : log.record("companionEffect", { companion: id, effect, add: true });
        return on.flatMap((e) => (summoned ? log.record("summonEffect", { id, effect, add: false, instance: e.instance }) : log.record("companionEffect", { companion: id, effect, add: false, instance: e.instance })));
      }
      // Its turn is its player's to keep, on the phone.
      default:
        return [];
    }
  }
}

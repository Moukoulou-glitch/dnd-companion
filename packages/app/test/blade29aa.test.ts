import { describe, expect, it } from "vitest";
import { derive, newCharacter } from "@dnd/engine";
import { CharacterLog, HybridClock } from "@dnd/store";
import { tableRegistry } from "../../engine/test/helpers.js";

const reg = tableRegistry();
let t = 1_900_000_000_000;

describe("29aa: Booming Blade's extra damage is the spell's own attack's", () => {
  it("cast: the tag's extra thunder is marked for the spell's attack only; its 'target moved' roll is on the tag", () => {
    const c = newCharacter({ id: "b", name: "Bladesinger", race: "race:human", class: "class:wizard", abilities: { str: 10, dex: 16, con: 14, int: 16, wis: 10, cha: 10 } }, reg);
    c.classes = [{ class: "class:wizard", level: 5 }];
    c.spells = [{ spell: "spell:booming-blade", list: "wizard", prepared: true }];
    c.inventory.push({ id: "r1", item: "item:rapier", quantity: 1, equipped: true, attuned: false } as never, { id: "d1", item: "item:dagger", quantity: 1, equipped: true, attuned: false } as never);
    const l = new CharacterLog(c, reg, new HybridClock("t", () => (t += 1000)), "player");
    l.record("castSpell", { spell: "spell:booming-blade", list: "wizard", level: 0, using: "none", selfEffect: true });
    const sh = derive(l.character, reg);
    const rapier = sh.attacks.find((a) => a.name === "Rapier")!;
    const bb = rapier.damage.bonus.suggestions.find((s) => s.label === "Booming Blade")!;
    expect(bb).toMatchObject({ spellAttack: "spell:booming-blade", apply: { dice: ["1d8"], damageType: "thunder" } });
    const tag = sh.effects.find((e) => e.name === "Booming Blade")!;
    const moved = sh.actions.find((a) => a.effectInstanceId === tag.instanceId)!;
    expect(moved).toMatchObject({ name: "Booming Blade: the target moved", roll: { dice: ["2d8"] } });
  });
});

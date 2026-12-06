import type { ActionResult } from "@dnd/engine";

const TYPES = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];

/**
 * A feature's or a tag's roll that is damage of one known type (Booming Blade: the target moved, 2d8 thunder;
 * a Breath Weapon; Wrath of the Storm once lightning or thunder is picked): rolled in the roll window, so the total
 * shows there and the dice take the damage type's look. Undefined for anything else (healing, "damage prevented",
 * a table, a pick first, damage of a weapon's type): those keep their own way.
 */
export function featureDamage(a: Pick<ActionResult, "roll" | "heal" | "healEntered" | "spendAmount" | "choose">, choice?: string): { dice: string; type: string } | undefined {
  const r = a.roll;
  if (!r || a.heal || a.healEntered || a.spendAmount || r.table || r.times || r.afterChoice) return undefined;
  if (a.choose && !r.types?.length) return undefined;
  const type = r.types?.length
    ? choice && r.types.includes(choice) ? choice : r.types.length === 1 ? r.types[0] : undefined
    : new RegExp(`^(${TYPES.join("|")}) damage\\b`, "i").exec(r.label.trim())?.[1]?.toLowerCase();
  if (!type || !r.dice.length) return undefined;
  return { dice: diceText(r.dice, r.flat), type };
}

/** "2d8", ["1d8"] and 3 → "1d8+3"; several dice → "2d8+1d6". */
export function diceText(dice: string[], flat: number): string {
  return `${dice.join("+")}${flat ? `${flat > 0 ? "+" : ""}${flat}` : ""}`;
}

import type { Character } from "@dnd/schema";
import type { DerivedSheet } from "./derive.js";
import type { ContentRegistry } from "./registry.js";

/** A character in a few numbers, as the DM's bar in the companion and its token on the tabletop show it. */
export interface Glance {
  /** Those of its form, in one. */
  hp: number;
  max: number;
  temp: number;
  ac: number;
  conditions: string[];
  concentration?: string;
}
export function glance(ch: Character, sheet: DerivedSheet, registry: ContentRegistry): Glance {
  return {
    hp: sheet.shape ? sheet.shape.hp.current : ch.hp.current,
    max: sheet.shape ? sheet.shape.hp.max : sheet.hpMax.total,
    temp: ch.hp.temp,
    ac: sheet.shape ? sheet.shape.ac : sheet.ac.total,
    conditions: ch.effects.flatMap((e) => (e.effect.startsWith("condition:") ? [(registry.find(e.effect, "effect")?.name ?? e.effect.slice(10)).toLowerCase()] : [])),
    ...(ch.concentration ? { concentration: ch.concentration.name } : {}),
  };
}

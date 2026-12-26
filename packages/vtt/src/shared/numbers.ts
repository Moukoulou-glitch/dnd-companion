import type { Glance } from "@dnd/engine";
import { hpTier, type HpTier } from "../../../app/src/hp";

/** A character's numbers as its token shows them. Worked out here from the companion's data, never kept or changed. */
export interface Numbers extends Glance {
  /** The saved version they're from. */
  version: number;
  classes: string;
  /** How many squares across it is now, and what made it so. */
  size: number;
  sizeWhy: string[];
  /** Darkvision and the like: how far, in feet. */
  senses: Record<string, number>;
  /** What it uses that isn't on this device (book content): the numbers may be off. */
  missing: string[];
}
export interface SavedCharacter {
  id: string;
  version: number;
  data: { snapshot?: unknown; ops: unknown[]; undone?: unknown };
}
export interface BookFile {
  name: string;
  text: string;
}
export type ToRules = { do: "books"; files: BookFile[] } | { do: "numbers"; characters: SavedCharacter[] } | { do: "sizes"; creatures: string[] };
export type FromRules = { is: "books"; files: number; entries: number; error?: string } | { is: "numbers"; id: string; numbers: Numbers } | { is: "numbers"; id: string; failed: true } | { is: "sizes"; of: Record<string, number> };

/** Squares across, by the size's name ("Medium or Small" in a stat block: its larger). */
export const across = (size: string) => ([["gargantuan", 4], ["huge", 3], ["large", 2], ["medium", 1], ["small", 1], ["tiny", 0.5]] as const).find(([n]) => size.toLowerCase().includes(n))?.[1] ?? 1;

/** The bar's colour by how much is left: the companion's own steps (packages/app/src/hp.ts) and its night colours. */
const COLOURS: Record<HpTier, number> = { healthy: 0x46b866, wounded: 0xd8b23a, bloodied: 0xe3873a, danger: 0xe0505c, critical: 0xb0101e, unknown: 0x9aa4b8 };
export const hpColour = (hp: number, max: number): number => COLOURS[hpTier(hp, max)];

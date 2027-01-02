import type { SaveOf } from "@dnd/vtt-contract";
import type { SpellArea } from "./areas";
import type { Orbit } from "./circling";
import type { Aura } from "./auras";
import type { Rule } from "./hazards";
import type { Shove } from "./pushes";
import type { Kind, Turn } from "./turns";
import type { Beside, CombatLine, Glance } from "@dnd/engine";
import type { CharacterOp, Landed } from "@dnd/vtt-contract";
import { hpTier, type HpTier } from "../../../app/src/hp";

/** A character's numbers as its token shows them. Worked out here from the companion's data, never kept or changed. */
export interface Numbers extends Glance {
  /** The saved version they're from. */
  version: number;
  classes: string;
  /** How many squares across it is now, and what made it so. */
  size: number;
  sizeWhy: string[];
  invisible: boolean;
  /** Darkvision and the like: how far, in feet. */
  senses: Record<string, number>;
  /** Its speeds now, in feet: walk, fly, swim, climb. */
  speeds: Record<string, number>;
  /** In a combat: what's left of its turn. */
  turn?: Turn;
  /** It may end its turn where others are, by its form or a feature. */
  shares?: boolean;
  /** Its conditions as its token shows them: those a spell brings too, exhaustion with its level. */
  signs: string[];
  auras: Aura[];
  /** What goes round it: a dancing sword, an animated shield, ioun stones. */
  orbits?: Orbit[];
  /** What its eldritch blast does to those it hits. */
  blasts?: { what: string; shove: Shove }[];
  /** What's on it now, by name: effects, stances, how hurt it is. For the DM's page (which picture it wears), told to nobody. */
  active: string[];
  /** The stat block it has turned into. */
  form?: string;
  /** S1: of a character: who is beside it, and their lines in a turn order. */
  beside?: { all: (Pick<Beside, "ref" | "name" | "group" | "turn" | "hp"> & { size: number })[]; lines: CombatLine[] };
  /** S1: of one beside a character: whose it is and its name; its stat block, for its picture. */
  of?: { owner: string; name: string; creature?: string };
  /** E7: its bonus to each save; a stat block's Magic Resistance; a character's passive Perception and best spell save DC. */
  saves?: Record<string, number>;
  /** A paladin's Aura of Protection, while it's there: what it adds. */
  guard?: number;
  /** Of one beside a character: what else goes with each save (Bless's d4, advantage). */
  saveMore?: Record<string, SaveOf>;
  resistsMagic?: true;
  perception?: number;
  dc?: number;
  /** The spell it concentrates on, and what that does to those in its area. */
  keeps?: { name: string; rule?: Rule; /** Cast but held, to be released (Ready). */ held?: true };
  /** Twilight Sanctuary, while it lasts: the temporary hit points it gives ("1d6 + 7"). */
  dusk?: string;
  /** What charms or frightens it, by its own id on the sheet (none: a condition by its name). */
  spooked?: { id?: string; name: string }[];
  /** What restrains it, by its effect: it ends as what holds it is gone. */
  netted?: { id: string; name: string }[];
  /** Conditions something gave it, and what. */
  given?: { name: string; from: string }[];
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
/** Of a stat block in the content here: squares across, and what it resists, in its own words. */
export interface CreatureFacts {
  size: number;
  resist: string[];
  immune: string[];
  vulnerable: string[];
  /** In feet. */
  senses: Record<string, number>;
  speeds: Record<string, number>;
  saves: Record<string, number>;
  resistsMagic?: true;
  /** The trait by which it may be where others are. */
  shares?: string;
}
/** What the DM does to a character from its token. */
export type Change = { do: "damage"; amount: number; type?: string; magical?: boolean } | { do: "heal"; amount: number } | { do: "temp"; amount: number } | { do: "endEffect"; id: string; name: string } | { do: "condition"; name: string; /** What gave it. */ from?: string; on: boolean } | { do: "use"; kind: Kind; used: boolean } | /** So many feet and Dashes this turn, all in all. */ { do: "walk"; moved: number; dashes: number };
/** A change as the companion's rules take it: what to send, and what comes of it, in words. */
export interface Worked {
  ops: CharacterOp[];
  /** `form`: the one its hit points are, when it's in one. */
  before: Glance & { form?: string };
  after: Glance & { form?: string };
  notes: string[];
}
export type ToRules = { do: "books"; files: BookFile[] } | { do: "numbers"; characters: SavedCharacter[] } | { do: "creatures"; creatures: string[] } | { do: "areas" } | /** Whether what landed pushes; `creature`: the stat block of the monster it came from. */ { do: "shove"; landed: Landed; creature?: string } | { do: "change"; character: SavedCharacter; change: Change; /** To one beside it (`ref`). */ beside?: string };
export type FromRules = { is: "books"; files: number; entries: number; error?: string } | { is: "numbers"; id: string; numbers: Numbers; /** Those beside it, by `besideId`. */ beside: Record<string, Numbers> } | { is: "numbers"; id: string; failed: true } | { is: "creatures"; of: Record<string, CreatureFacts> } | { is: "change"; worked?: Worked } | { is: "areas"; spells: SpellArea[] } | { is: "shove"; shove?: Shove };

/** How hurt it is, by the words a picture may wait for. */
export const hurt = (hp: number, max: number) => (hp <= 0 ? ["Down"] : hp <= max / 2 ? ["Bloodied"] : []);
/** A monster in the combat that can't be seen: by the condition, or a spell on it that brings it. */
export const unseen = (f: { conditions?: string[] | undefined; effects?: string[] | undefined } | undefined): boolean => !!f && (!!f.conditions?.some((c) => c.toLowerCase() === "invisible") || !!f.effects?.some((e) => /^(greater )?invisibility\b/i.test(e)));
/** Squares across, by the size's name ("Medium or Small" in a stat block: its larger). */
export const across = (size: string) => ([["gargantuan", 4], ["huge", 3], ["large", 2], ["medium", 1], ["small", 1], ["tiny", 0.5]] as const).find(([n]) => size.toLowerCase().includes(n))?.[1] ?? 1;

/** The bar's colour by how much is left: the companion's own steps (packages/app/src/hp.ts) and its night colours. */
const COLOURS: Record<HpTier, number> = { healthy: 0x46b866, wounded: 0xd8b23a, bloodied: 0xe3873a, danger: 0xe0505c, critical: 0xb0101e, unknown: 0x9aa4b8 };
export const hpColour = (hp: number, max: number): number => COLOURS[hpTier(hp, max)];

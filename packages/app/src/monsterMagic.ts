import { creatureSpells, type ContentRegistry } from "@dnd/engine";
import type { CreatureDef, SpellDef } from "@dnd/schema";
import type { EncounterEntry } from "./cloud";
import type { MonsterAttack } from "./monsterAsks";
import { reachIn } from "./near";

/** How a monster's spell is paid for: a slot of a level, so many times a day, or nothing. */
export interface Magic {
  /** Slots a day, by their level. */
  slots: Record<number, number>;
  /** Each of its spells, by name in small letters. `level`: one always cast at that level (a warlock's, "(5th-level version)"). */
  spells: Record<string, { level?: number; day?: number }>;
}
/** Its spells and what each costs, by its stat block's words: "3rd level (3 slots): …", "1/day each: …", "At will: …". */
export function magicOf(reg: ContentRegistry, def: CreatureDef | undefined): Magic {
  const out: Magic = { slots: {}, spells: {} };
  if (!def) return out;
  for (const g of creatureSpells(reg, { traits: [...def.traits, ...def.actions] }).flatMap((c) => c.groups)) {
    if (g.slots && g.level) out.slots[g.level] = g.slots;
    for (const s of g.spells) {
      const level = g.pact ? g.level : s.level;
      out.spells[s.name.toLowerCase().replace(/’/g, "'")] = { ...(level ? { level } : {}), ...(g.perDay ? { day: g.perDay } : {}) };
    }
  }
  return out;
}
export const slotKey = (level: number) => `slot:${level}`;
export const dayKey = (spell: string) => `day:${spell.toLowerCase().slice(0, 60)}`;
type Spent = Pick<EncounterEntry, "spent">;
export const slotsLeft = (g: Magic, m: Spent, level: number) => Math.max(0, (g.slots[level] ?? 0) - (m.spent?.[slotKey(level)] ?? 0));
/** At what levels it may cast a spell with its slots (none: it isn't by slots), and the lowest it has one left for. */
export function levelsFor(g: Magic, m: Spent, s: Pick<SpellDef, "name" | "level">): { all: number[]; now: number } {
  const own = g.spells[s.name.toLowerCase()];
  if (s.level === 0) return { all: [], now: 0 };
  if (own?.day !== undefined || !Object.keys(g.slots).length || !own) return { all: [], now: own?.level ?? s.level };
  const all = own.level ? [own.level] : Object.keys(g.slots).map(Number).filter((l) => l >= s.level).sort((a, b) => a - b);
  return { all, now: all.find((l) => slotsLeft(g, m, l) > 0) ?? all[0] ?? s.level };
}
/** What casting it at this level takes (none: nothing counted), and how many it had left before. */
export function costOf(g: Magic, m: Spent, s: Pick<SpellDef, "name" | "level">, level: number): { key: string; left: number; of: number } | undefined {
  const own = g.spells[s.name.toLowerCase()];
  if (own?.day !== undefined) return { key: dayKey(s.name), left: Math.max(0, own.day - (m.spent?.[dayKey(s.name)] ?? 0)), of: own.day };
  return s.level > 0 && g.slots[level] ? { key: slotKey(level), left: slotsLeft(g, m, level), of: g.slots[level]! } : undefined;
}
/** Dice at a slot's level: its own, or of the highest level below it that says. */
export function diceAt(d: { atSlot?: Record<string, string> | undefined; atCharacterLevel?: Record<string, string> | undefined } | undefined, level: number, caster = 1): string {
  const upTo = (t: Record<string, string> | undefined, n: number) => Object.entries(t ?? {}).filter(([l]) => Number(l) <= n).sort((a, b) => Number(b[0]) - Number(a[0]))[0]?.[1];
  return upTo(d?.atSlot, level) ?? upTo(d?.atCharacterLevel, caster) ?? Object.values(d?.atCharacterLevel ?? {})[0] ?? "";
}
/** Its spells that need an attack roll, and with what it makes it ("+9 to hit with spell attacks"). */
export function spellAttacks(g: Magic, def: CreatureDef | undefined, spells: readonly SpellDef[]): { spell: SpellDef; toHit: number }[] {
  const said = /([+−-]\s*\d+)\s+to hit with spell attacks/i.exec([...(def?.traits ?? []), ...(def?.actions ?? [])].map((t) => t.text).join(" "))?.[1];
  if (!said) return [];
  const toHit = Number(said.replace(/\s/g, "").replace("−", "-"));
  return spells.filter((s) => s.attack && g.spells[s.name.toLowerCase()]).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)).map((spell) => ({ spell, toHit }));
}
/** How many attack rolls one casting makes: Scorching Ray's rays, Eldritch Blast's beams. */
export function raysOf(s: Pick<SpellDef, "id" | "level">, level: number, caster: number): number {
  if (s.id === "spell:scorching-ray") return 3 + Math.max(0, level - s.level);
  if (s.id === "spell:eldritch-blast") return 1 + [5, 11, 17].filter((l) => caster >= l).length;
  return 1;
}
/** Such an attack at a level. `mod`: its spellcasting modifier, for what adds it to its damage (Spiritual Weapon). */
export function spellAttack(x: { spell: SpellDef; toHit: number }, level: number, caster: number, mod: number): MonsterAttack {
  const s = x.spell;
  const terms = diceAt(s.damage, level, caster).replace(/\s/g, "").split("+").filter(Boolean);
  const dice = terms.filter((t) => /^\d+d\d+$/.test(t));
  return {
    name: s.name,
    kind: s.attack === "melee" ? "melee" : "ranged",
    toHit: x.toHit,
    dice: dice.join("+"),
    bonus: terms.reduce((n, t) => n + (t === "MOD" ? mod : /^\d+$/.test(t) ? Number(t) : 0), 0),
    ...(s.damage?.type ?? s.damage?.typeOptions?.[0] ? { type: s.damage?.type ?? s.damage!.typeOptions![0]! } : {}),
    // What's sent from where it floats isn't measured from its caster.
    ...(s.attack === "melee" && !/touch|self/i.test(s.range) ? {} : ((r) => (r ? { reach: r } : {}))(reachIn(s.range, s.attack === "ranged"))),
    spell: { id: s.id, name: s.name, level },
  };
}
/** "The lich is an 18th-level spellcaster": for its cantrips. */
export const casterLevel = (def: CreatureDef | undefined) => Number(/(\d+)(?:st|nd|rd|th)[- ]level spellcaster/i.exec([...(def?.traits ?? []), ...(def?.actions ?? [])].map((t) => t.text).join(" "))?.[1] ?? def?.cr ?? 1) || 1;

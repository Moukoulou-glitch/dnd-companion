import { ABILITIES, type Ability, type Character } from "@dnd/schema";
import type { RollBreakdown } from "./breakdown.js";
import type { DerivedSheet } from "./derive.js";
import type { ContentRegistry } from "./registry.js";
import { creatureBlock, summonBlock } from "./shapes.js";

/** When one that fights beside a character acts: at its own initiative, right after them, or with them (a steed under its rider). */
export type BesideTurn = "own" | "after" | "with";
/** One that fights beside a character: summoned by a spell, or a companion. Its hit points are on the character's sheet, nowhere else. */
export interface Beside {
  /** `s.<id>` of a summoned one, `c.<id>` of a companion: the same as long as it's there. */
  ref: string;
  name: string;
  /** Those that act together: one line of the turn order. */
  group: string;
  turn: BesideTurn;
  initiative?: number;
  hp: number;
  max: number;
  temp: number;
  ac: number;
  /** "Large". */
  size: string;
  speeds: Record<string, number>;
  /** Darkvision and the like, in feet. */
  senses: Record<string, number>;
  /** What's on it, by the content's ids. */
  effects: { id: string; instance: string; name: string }[];
  concentration?: string;
  /** Its stat block, when it has one in the content. */
  creature?: string;
}
const RIDDEN = /^spell:find-(?:greater-)?steed$/;
const sensesIn = (text: string | undefined) => Object.fromEntries([...(text ?? "").matchAll(/\b(blindsight|darkvision|tremorsense|truesight)\s+(\d+)/gi)].map((m) => [m[1]!.toLowerCase(), Number(m[2])]));

/** Everyone beside a character now, those at 0 hit points too, in the order they came. */
export function besideOf(ch: Character, sheet: DerivedSheet, reg: ContentRegistry): Beside[] {
  const out: Beside[] = [];
  for (const c of sheet.companions) {
    const f = c.form;
    if (!f || c.away || (c.summonedBy && !c.summonedBy.out)) continue;
    out.push({
      ref: `c.${c.id}`,
      name: c.name,
      group: `c.${c.id}`,
      turn: c.turn === "own" ? "own" : c.turn === "after" ? "after" : "with",
      ...(c.turn === "own" && c.initiative !== undefined ? { initiative: c.initiative } : {}),
      hp: f.hp.current,
      max: f.hpMax.total,
      temp: f.hp.temp,
      ac: f.ac.total,
      size: f.size,
      speeds: { ...f.speeds },
      senses: sensesIn(f.senses),
      effects: c.effects.map((e) => ({ id: reg.effectId(e.effect), instance: e.id, name: e.name })),
    });
  }
  const names = new Map<string, number>();
  const nameOf = (m: Character["summons"][number]) => m.name ?? reg.find(m.creature, "creature")?.name ?? "Creature";
  for (const m of ch.summons) names.set(nameOf(m), (names.get(nameOf(m)) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const m of ch.summons) {
    const b = summonBlock(reg, m) ?? creatureBlock(reg, m.creature, m.hp);
    const name = nameOf(m);
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    const how = reg.list("summon").find((x) => (x.spell ?? x.id) === m.spell)?.initiative ?? "shared";
    out.push({
      ref: `s.${m.id}`,
      name: names.get(name)! > 1 ? `${name} ${n}` : name,
      group: how === "own" ? `s.${m.id}` : `g.${m.group}`,
      turn: how !== "yours" ? "own" : RIDDEN.test(m.spell) ? "with" : "after",
      ...(how !== "yours" && m.initiative !== undefined ? { initiative: m.initiative } : {}),
      hp: m.hp,
      max: b?.hp.max ?? m.hp,
      temp: m.temp ?? 0,
      ac: b?.ac ?? 10,
      size: b?.size ?? "Medium",
      speeds: b ? { ...b.speeds } : { walk: 30 },
      senses: { ...(b?.senseRanges ?? {}) },
      effects: (m.effects ?? []).map((e) => ({ id: reg.effectId(e.effect), instance: e.id, name: reg.find(reg.effectId(e.effect), "effect")?.name ?? e.effect })),
      ...(m.concentrating ? { concentration: m.concentrating } : {}),
      creature: m.creature,
    });
  }
  return out;
}

/** A save of one beside a character, with all that's on it: what's added, dice that go with it (Bless), what gives it another d20. */
export interface BesideSave {
  bonus: number;
  dice?: { name: string; value: string }[];
  up?: string[];
  down?: string[];
  fails?: string;
}
export function besideSaves(ch: Character, sheet: DerivedSheet, reg: ContentRegistry, ref: string): Partial<Record<Ability, BesideSave>> & { resistsMagic?: boolean } {
  const id = ref.slice(2);
  const form = ref.startsWith("c.") ? sheet.companions.find((c) => c.id === id)?.form : undefined;
  const m = ref.startsWith("s.") ? ch.summons.find((x) => x.id === id) : undefined;
  const block = m && summonBlock(reg, m);
  const of = (r: RollBreakdown): BesideSave => ({
    bonus: r.total,
    ...(r.dice.length ? { dice: r.dice.map((d) => ({ name: d.label, value: d.dice })) } : {}),
    ...(r.advantage.length ? { up: [...new Set(r.advantage)] } : {}),
    ...(r.disadvantage.length ? { down: [...new Set(r.disadvantage)] } : {}),
    ...(r.autoFail?.length ? { fails: r.autoFail[0]! } : {}),
  });
  const traits = form?.traits ?? (m && reg.find(m.creature, "creature")?.traits) ?? [];
  return {
    ...(form || block ? Object.fromEntries(ABILITIES.map((a) => [a, of(form ? form.abilities[a].save : block!.saves[a])])) : {}),
    ...(traits.some((t) => /^magic resistance/i.test(t.name)) ? { resistsMagic: true } : {}),
  };
}

/** A line of the DM's turn order for those beside a character. */
export interface BesideLine {
  group: string;
  name: string;
  turn: BesideTurn;
  init: number | null;
  members: { ref: string; name: string }[];
}
/** A line as a combat is told it: only those with a turn of their own (a steed moves on its rider's). */
export interface CombatLine {
  group: string;
  name: string;
  init: number | null;
  after?: boolean;
  members: { ref: string; name: string }[];
}
export const combatLines = (all: readonly Beside[]): CombatLine[] =>
  besideLines(all).flatMap((l) => (l.turn === "with" ? [] : [{ group: l.group, name: l.name, init: l.init, ...(l.turn === "after" ? { after: true } : {}), members: l.members }]));
/** Those still standing, as lines of the turn order: a pack that acts together is one. */
export function besideLines(all: readonly Beside[]): BesideLine[] {
  const lines = new Map<string, BesideLine>();
  for (const b of all) {
    if (b.hp <= 0) continue;
    const l = lines.get(b.group) ?? { group: b.group, name: "", turn: b.turn, init: b.initiative ?? null, members: [] };
    l.members.push({ ref: b.ref, name: b.name });
    lines.set(b.group, l);
  }
  for (const l of lines.values()) {
    const kinds = new Map<string, number>();
    for (const m of l.members) {
      const k = l.members.length > 1 ? m.name.replace(/ \d+$/, "") : m.name;
      kinds.set(k, (kinds.get(k) ?? 0) + 1);
    }
    l.name = [...kinds].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join(", ").slice(0, 60);
  }
  return [...lines.values()];
}

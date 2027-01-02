import type { SaveDie } from "@dnd/vtt-contract";
import { awake, onNews } from "./frame";
import type { ShapeKind } from "@dnd/engine";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Ability } from "@dnd/schema";
import { Cloud, type PartyAsk } from "./cloud";
import type { RollRecord } from "./rolls";

/** How long the target's player has to answer, in seconds (the server holds the same). */
export const ASK_SECONDS = 20;
/** After the time is up, the caster's app waits this long more before rolling, so the target's own app goes first. */
export const ASK_GRACE_MS = 4000;
/** A helper's moment to step in (Interception, Protection), in seconds (the server holds the same). */
export const HELP_SECONDS = 12;

/** A spell behind an ask: Counterspell needs its level. */
export interface AskSpell {
  id: string;
  name: string;
  level: number;
}

/** A save a party member is asked to make: what happens on a failure and on a success. */
export interface AskSave {
  kind: "save";
  /** "Sacred Flame". */
  what: string;
  ability: Ability;
  dc: number;
  spell?: AskSpell;
  /** Damage on a failure, as rolled by the caster; on a success, half or none. */
  damage?: { amount: number; type?: string }[];
  onSuccess?: "half" | "none" | "other";
  magical?: boolean;
  /** Careful Spell: this creature succeeds on the save automatically (its damage on a success still lands). */
  careful?: boolean;
  /** Heightened Spell: disadvantage on this, its first save against the spell. */
  heightened?: boolean;
  /** Something else gives disadvantage on it: what (a Hound of Ill Omen beside its target). */
  hindered?: string;
  /** Its damage can't take them below this many hit points (Harm: 1). */
  floor?: number;
  /** On a failure, their hit point maximum drops by the damage taken, for a time (Harm: an hour, a disease). */
  maxHpCut?: { name: string; minutes: number; disease?: boolean; from?: string };
  /** An effect on a failure (Hold Person), with the caster's concentration when it has one. */
  effect?: {
    instanceId: string;
    effect: string;
    name: string;
    from: string;
    castLevel?: number;
    choice?: string;
    concentration?: boolean;
    /** A spell the app has no effect for: its own (its name, what it does) for the spell's time. */
    custom?: { name: string; text?: string };
    rounds?: number;
    minutes?: number;
    /** R1: the form the caster picked (Polymorph): it comes with the effect. */
    form?: { creature: string; name: string; kind: ShapeKind };
  };
  /** More conditions on the same failure, from a stat block ("blinded and deafened"). */
  also?: { instanceId: string; effect: string; name: string; from: string; rounds?: number }[];
}

/** An attack on a party member: it hits as rolled unless a reaction changes that (Shield), and its damage can be halved (Uncanny Dodge). */
export interface AskAttack {
  kind: "attack";
  what: string;
  /** 29c asks: the roll came with the ask. From 29e it comes in a "roll" move. */
  total?: number;
  crit?: boolean;
  natural?: number;
  ac: number;
  spell?: AskSpell;
  /** A melee attack (a weapon's, or a melee spell attack: Defensive Duelist), or a ranged weapon attack (Deflect Missiles). */
  melee?: boolean;
  ranged?: boolean;
  /** Magic Missile: no roll, its darts hit unless Shield stops them (or it's countered); the damage is in the ask. */
  missile?: boolean;
  darts?: number;
  damage?: { amount: number; type?: string }[];
}

/** Damage about to land on a party member (an attack that hit): their reactions to taking it (Stone's Endurance, Hellish Rebuke). */
export interface AskDamage {
  kind: "damage";
  what: string;
  /** Sneak Attack or a smite is in it: the tabletop shows it. */
  flair?: "sneak" | "smite";
  parts: { amount: number; type?: string }[];
  magical?: boolean;
  fromSpell?: boolean;
  melee?: boolean;
  ranged?: boolean;
  crit?: boolean;
  spell?: AskSpell;
}

/** Only to tell the caster (a repeat save against their spell). */
export interface AskNotice {
  kind: "notice";
  what: string;
  text: string;
  spell?: AskSpell;
}

/**
 * Another party member's moment to step in for the one attacked (Protection, Interception, Glorious Defense,
 * Cutting Words): asked of everyone with something for it at once; the first one used counts.
 */
export interface AskHelp {
  kind: "help";
  group: string;
  stage: "before" | "after" | "damage";
  what: string;
  /** Whose attack or spell it is, when that's not who asks (a save's damage, asked by the target's own app). */
  by?: string;
  /** Who's attacked (the helper protects them). */
  forId: string;
  forName: string;
  /** What the helper could use, by id. */
  options: string[];
  /** After the roll: where it stands. Damage: what's about to land. */
  total?: number;
  ac?: number;
  crit?: boolean;
  parts?: { amount: number; type?: string }[];
  melee?: boolean;
  ranged?: boolean;
}

/** A helper's answer when it uses something: what it does, worked out on its own phone. */
export interface HelpUse {
  id: string;
  name: string;
  said: string;
  disadvantage?: boolean;
  /** In place of the attack's d20. */
  portent?: number;
  acBonus?: number;
  noCrit?: boolean;
  minus?: number;
  /** Damage: less of it, or all of it to the helper (with its resistance: half). */
  reduce?: number;
  take?: "all" | "half";
}

/** A creature ended its turn in this character's Twilight Sanctuary (the map saw it): what it's granted is theirs to pick. */
export interface AskBoon {
  kind: "boon";
  what: string;
  forName: string;
  /** "1d6 + 7": temporary hit points. */
  dice: string;
  /** What charms or frightens it, by name. */
  ends: string[];
  /** Whose sphere it is, when it's the one who stood in it that's asked: theirs to roll as well. */
  by?: string;
  /** A save instead, by a creature of theirs that has no sheet of its own (a summoned wolf in a Web). */
  save?: { ability: Ability; dc: number; bonus: number; mode?: "advantage" | "disadvantage"; why?: string; /** Bless's and the like. */ dice?: SaveDie[]; /** What's in the bonus from someone else (Aura of Protection). */ note?: string };
}

export type AskBody = AskSave | AskAttack | AskDamage | AskNotice | AskHelp | AskBoon;

/** A reaction or feature used on an ask. */
export interface AskUsed {
  id: string;
  name: string;
  /** What it did, in a few words ("AC 23", "halves the damage", "the spell fails"). */
  said?: string;
}

export interface AskAnswer {
  /** What was granted (Twilight Sanctuary): temporary hit points, or the charm or fright that ends. */
  boon?: { temp?: number; end?: string; saved?: boolean; text?: string };
  /** Rolled by the app (the time ran out). */
  auto?: boolean;
  /** The save, as rolled. */
  roll?: RollRecord;
  success?: boolean;
  /** The target has Evasion (a Dexterity save for half damage: none on a success, half on a failure). */
  evasion?: boolean;
  /** Damage: what the target took after its reactions. */
  taken?: { amount: number; type?: string }[];
  /** A helper used this (the first one counts). */
  use?: HelpUse;
  late?: boolean;
  /** Your DM let the target skip it: nothing happens. */
  skipped?: boolean;
  /** Counterspell worked: nothing happens. */
  countered?: boolean;
  /** An attack: its AC after reactions, whether it hits, and whether the damage is halved. */
  ac?: number;
  hit?: boolean;
  halve?: boolean;
  /** C4: a DM's monster: how hurt it is now (its numbers stay the DM's). */
  health?: string;
  used: AskUsed[];
}

export interface Ask extends PartyAsk {
  body: AskBody;
  answer?: AskAnswer;
  moves?: Move[];
}

/** A spell cast in a move (Shield, Counterspell): the other side's Counterspell can stop it. */
export interface MoveSpell {
  id: string;
  name: string;
  level: number;
}

/**
 * One step of the exchange. The attacker or caster ("from") locks the target and rolls; the target answers
 * before the roll (Warding Flare, Portent, Counterspell) and after it (Shield, Lucky, Cutting Words, Uncanny
 * Dodge); each side can answer the other's (Counterspell on Shield, Homing Strikes) until one passes.
 */
export interface Move {
  side: "target" | "from";
  at?: number;
  /** Made by the other side's app once the time was up. */
  auto?: boolean;
  kind: "before" | "roll" | "after" | "answer" | "counter" | "pass" | "skip" | "save";
  /** A spell this move casts. */
  spell?: MoveSpell;
  /** Counterspell: on which move's spell (its index; -1 the asked spell itself), at which level, and whether it works. */
  counter?: { on: number; level: number; ok: boolean; check?: number; dc?: number };
  used?: AskUsed[];
  /** Before the roll: disadvantage on it (Warding Flare), or a foretold d20 instead (Portent). */
  disadvantage?: string;
  portent?: number;
  /** The attack roll as it stands now (the attacker's own changes included: Homing Strikes, Precision Attack). */
  roll?: { total: number; natural: number; d20s: number[]; crit: boolean; critAt: number };
  /** After the roll: Shield (+5 AC), Lucky (a d20 and which one counts), Cutting Words (minus a die), Uncanny Dodge (half). */
  shield?: boolean;
  lucky?: { d20: number; chosen: number };
  cutting?: { die: string; value: number };
  halve?: boolean;
  /** After the roll: more AC against it (Arcane Deflection +2, Defensive Duelist), less on the roll (Cosmic Omen), a sure miss (Illusory Self, Armor of Hexes), a critical made a normal hit (Sentinel at Death's Door). */
  acBonus?: { name: string; value: number }[];
  /** The attacker's roll: cover it saw on the target, over what the target's sheet already has (AC +2 or +5). */
  cover?: number;
  minus?: { name: string; value: number }[];
  miss?: string;
  noCrit?: boolean;
}

/** Spells stopped by a Counterspell that stood (-1: the asked spell). Read from the last move back, so a Counterspell countered doesn't count. */
export function negated(moves: Move[]): Set<number> {
  const out = new Set<number>();
  for (let i = moves.length - 1; i >= 0; i--) {
    const c = moves[i]!.counter;
    if (c?.ok && !out.has(i)) out.add(c.on);
  }
  return out;
}

/** Where an attack stands after every move: the roll, the AC, hit or miss, halved, skipped by the DM, countered. */
export interface AttackState {
  rolled: boolean;
  disadvantage?: string;
  portent?: number;
  total: number;
  natural?: number;
  crit: boolean;
  ac: number;
  hit: boolean;
  halve: boolean;
  skipped: boolean;
  countered: boolean;
  shield: boolean;
  notes: string[];
}
export function attackState(a: Ask): AttackState {
  const b = a.body as AskAttack;
  const moves = a.moves ?? [];
  const neg = negated(moves);
  const notes: string[] = [];
  const skipped = moves.some((m) => m.kind === "skip");
  const countered = neg.has(-1);
  const before = moves.filter((m) => m.kind === "before");
  const disadvantage = before.find((m) => m.disadvantage)?.disadvantage;
  const portent = before.find((m) => m.portent !== undefined)?.portent;
  const rolls = moves.filter((m) => m.roll);
  const roll = rolls.at(-1)?.roll;
  let total = roll?.total ?? b.total ?? 0;
  let natural = roll?.natural ?? b.natural;
  let crit = roll?.crit ?? b.crit ?? false;
  const lucky = moves.filter((m) => m.lucky).at(-1)?.lucky;
  if (lucky && natural !== undefined) {
    total = total - natural + lucky.chosen;
    natural = lucky.chosen;
    crit = lucky.chosen >= (roll?.critAt ?? 20);
    notes.push(`Lucky: the d20 that counts is ${lucky.chosen}`);
  }
  for (const m of moves)
    if (m.cutting) {
      total -= m.cutting.value;
      notes.push(`Cutting Words: −${m.cutting.value}`);
    }
  for (const m of moves) for (const x of m.minus ?? []) {
    total -= x.value;
    notes.push(`${x.name}: −${x.value}`);
  }
  const shieldIdx = moves.findIndex((m) => m.shield);
  const shield = shieldIdx >= 0 && !neg.has(shieldIdx);
  if (shieldIdx >= 0) notes.push(shield ? "Shield: +5 AC" : "Shield was countered");
  const coverAdd = moves.filter((m) => m.cover !== undefined).at(-1)?.cover ?? 0;
  if (coverAdd) notes.push(`Cover: +${coverAdd} AC`);
  let ac = b.ac + (shield ? 5 : 0) + coverAdd;
  moves.forEach((m, i) => {
    if (neg.has(i)) return;
    for (const x of m.acBonus ?? []) {
      ac += x.value;
      notes.push(`${x.name}: +${x.value} AC`);
    }
  });
  if (crit && moves.some((m) => m.noCrit)) {
    crit = false;
    notes.push("A normal hit, not a critical one");
  }
  const miss = moves.find((m) => m.miss)?.miss;
  const halve = moves.some((m) => m.halve);
  const rolled = !!roll || b.total !== undefined || !!b.missile;
  // Magic Missile hits unless Shield stopped it.
  const lands = b.missile ? !shield : !miss && attackHits({ total, crit, ...(natural !== undefined ? { natural } : {}) }, ac);
  return { rolled, ...(disadvantage ? { disadvantage } : {}), ...(portent !== undefined ? { portent } : {}), total, ...(natural !== undefined ? { natural } : {}), crit, ac, hit: rolled && !skipped && !countered && lands, halve, skipped, countered, shield, notes: miss ? [...notes, miss] : notes };
}

/** The answer an attack's exchange ends with. */
export function attackAnswer(a: Ask, extra: Partial<AskAnswer> = {}): AskAnswer {
  const st = attackState(a);
  const used = (a.moves ?? []).flatMap((m) => m.used ?? []);
  return { ac: st.ac, hit: st.hit, ...(st.halve ? { halve: true } : {}), ...(st.countered ? { countered: true } : {}), ...(st.skipped ? { skipped: true } : {}), used, ...extra };
}

/** What a sheet can use in an exchange (only what applies decides whether a window opens). */
export interface SheetLike {
  spells: { id: string; name: string; level: number; castingTime: string; ready: string; stores?: boolean; cast: { slotLevels: number[]; pact?: { level: number; remaining: number }; free?: { remaining: number; level?: number; name?: string }; atWill?: boolean; scroll?: { level: number; stored?: boolean; onList?: boolean; from?: string } }; list: { id: string } }[];
  spellSlots: { level: number; total: number; used: number }[];
  actions: { id: string; name: string; economy: string; cost?: { remaining: number; amount: number } }[];
  resources: { id: string; name: string; remaining: number; die?: string; pool?: { values: number[] } }[];
}
/** One way to cast a spell now: at this level, with this (the spell list or object it comes from: `list`). */
export interface CastWay {
  level: number;
  using: "slot" | "pact" | "none" | "free" | "scroll";
  /** The list it's cast from: the class's, or the object's or scroll's own (Thinking Stone: Shield). */
  list: string;
  label: string;
}
/**
 * The ways a spell can be cast now: a free use, slots left (each level), a pact slot; cantrips and at-will at their
 * own level; then each object or scroll holding it (a Thinking Stone object, a spell scroll you can read).
 * A list that only stores the spell in an object (Thinking Stone's own) isn't a way to cast it now.
 */
export function castLevels(sheet: SheetLike, id: string): CastWay[] {
  const all = sheet.spells.filter((x) => x.id === id);
  const sp = all.find((x) => x.ready !== "not prepared" && !x.stores && !x.cast.scroll);
  const out: CastWay[] = [];
  if (sp) {
    const list = sp.list.id;
    if (sp.level === 0 || sp.cast.atWill) out.push({ level: sp.level, using: "none", list, label: "Cast" });
    else {
      if (sp.cast.free && sp.cast.free.remaining > 0) out.push({ level: sp.cast.free.level ?? sp.level, using: "free", list, label: sp.cast.free.name ?? "Free" });
      for (const sl of sheet.spellSlots) if (sl.level >= sp.level && sl.total - sl.used > 0 && sp.cast.slotLevels.includes(sl.level)) out.push({ level: sl.level, using: "slot", list, label: `Level ${sl.level} slot` });
      if (sp.cast.pact && sp.cast.pact.remaining > 0) out.push({ level: sp.cast.pact.level, using: "pact", list, label: `Pact slot (level ${sp.cast.pact.level})` });
    }
  }
  for (const x of all)
    if (x.cast.scroll && (x.cast.scroll.stored || x.cast.scroll.onList)) out.push({ level: x.cast.scroll.level, using: "scroll", list: x.list.id, label: x.cast.scroll.from ?? (x.cast.scroll.stored ? "From the Thinking Stone object" : "From the scroll") });
  return out;
}
const hasAction = (sheet: SheetLike, id: string) => sheet.actions.some((x) => x.id === id && (!x.cost || x.cost.remaining >= x.cost.amount));

/** A spell the other side cast in its last move and that still stands: what this side's Counterspell could stop. */
export function counterable(a: Ask, side: "target" | "from"): { on: number; spell: MoveSpell } | undefined {
  const moves = a.moves ?? [];
  const neg = negated(moves);
  const other = side === "target" ? "from" : "target";
  // The asked spell itself, while it's being cast (before any roll or save).
  const missile = a.body.kind === "attack" && !!a.body.missile;
  if (side === "target" && (a.body.kind === "save" || a.body.kind === "attack") && a.body.spell && a.body.spell.level >= 0 && !neg.has(-1) && !moves.some((m) => (m.kind === "roll" && !missile) || m.kind === "save" || m.kind === "pass" || m.kind === "after") && !moves.some((m) => m.side === "target" && m.counter?.on === -1))
    return { on: -1, spell: a.body.spell };
  const i = moves.length - 1;
  const last = moves[i];
  if (last && last.side === other && last.spell && !neg.has(i)) return { on: i, spell: last.spell };
  return undefined;
}

/** Before an attack roll against you: disadvantage on it. */
export const BEFORE_DISADVANTAGE = ["warding-flare", "entropic-ward", "feathertide-grace", "shadowy-dodge"];
/** After it hits: more AC against it ("pb" proficiency bonus, "cha" Charisma modifier, "roll" the feature's dice). */
export const AFTER_AC: Record<string, number | "pb" | "cha" | "roll"> = { "arcane-deflection": 2, "defensive-duelist": "pb", "gift-protective-wings": "pb", "glorious-defense": "cha", "warding-maneuver": "roll" };
/** After it hits: it misses (Illusory Self always; Armor of Hexes on 4 or more on its die). */
export const AFTER_MISS: Record<string, number> = { "illusory-self": 0, "armor-of-hexes": 4 };
/** After the roll: its die off the attack roll (Cosmic Omen's Woe). */
export const AFTER_MINUS = ["cosmic-omen"];
/** After a failed save: +4 (Arcane Deflection), or a success (Ring of Evasion, Dexterity saves). */
export const SAVE_RESCUE: Record<string, { plus?: number; succeed?: boolean; ability?: string }> = { "arcane-deflection": { plus: 4 }, "ring-of-evasion": { succeed: true, ability: "dex" } };
/**
 * Taking damage: less of it. "roll": its dice off the total; "halve": resistance to it (only these types, when listed);
 * "none": none of it; "slot": five times a spell slot's level; "die": a resource's die (Cutting Words: Bardic Inspiration);
 * "ranged": only a ranged weapon attack.
 */
export const DAMAGE_REDUCE: Record<string, { how: "roll" | "halve" | "none" | "slot" | "die"; types?: string[]; ranged?: boolean }> = {
  // Cutting Words: your Bardic Inspiration die off the damage roll.
  "cutting-words": { how: "die" },
  "stones-endurance": { how: "roll" },
  "guardian-coil": { how: "roll" },
  "protective-field": { how: "roll" },
  "deflect-missiles": { how: "roll", ranged: true },
  "deflect-energy": { how: "roll", types: ["acid", "cold", "fire", "force", "lightning", "thunder"] },
  "spectral-defense": { how: "halve" },
  "swarming-dispersal": { how: "halve" },
  "reflexive-resistance": { how: "halve" },
  "dampen-elements": { how: "halve", types: ["acid", "cold", "fire", "lightning", "thunder"] },
  "gift-reactive-resistance": { how: "halve", types: ["acid", "cold", "fire", "lightning", "poison"] },
  "one-with-the-word": { how: "none" },
  "song-of-defense": { how: "slot" },
};
/** Taking damage from someone: hitting back (a save for them). */
export const HIT_BACK = ["hellish-rebuke", "wrath-of-the-storm", "sun-shield"];
/** Taking damage: something else to do with it, named to the attacker (Misty Escape, Fade Away, Retaliation). */
export const ON_DAMAGE_OTHER = ["misty-escape", "fade-away", "fey-step-reaction", "retaliation", "gift-telekinetic-reprisal", "storms-fury", "absorbing-tattoo"];

/** What a sheet could do on taking this damage (an empty list: it lands at once). */
export function damageOptions(sheet: SheetLike, d: { parts: { amount: number; type?: string }[]; ranged?: boolean; melee?: boolean; fromCreature?: boolean }): string[] {
  const types = new Set(d.parts.map((p) => p.type ?? ""));
  const out: string[] = [];
  for (const [id, r] of Object.entries(DAMAGE_REDUCE)) {
    if (!hasAction(sheet, id)) continue;
    if (r.ranged && !d.ranged) continue;
    if (r.types && !r.types.some((t) => types.has(t))) continue;
    out.push(id);
  }
  if (d.fromCreature !== false) {
    if (castLevels(sheet, "spell:hellish-rebuke").length || hasAction(sheet, "hellish-rebuke")) out.push("hellish-rebuke");
    if (hasAction(sheet, "wrath-of-the-storm")) out.push("wrath-of-the-storm");
    // Sun Shield: while glowing, a melee attacker that hits you takes its radiant damage (your reaction).
    if (d.melee && hasAction(sheet, "sun-shield")) out.push("sun-shield");
  }
  for (const id of ON_DAMAGE_OTHER) if (hasAction(sheet, id)) out.push(id);
  // Absorb Elements: against acid, cold, fire, lightning or thunder, from a slot or an object holding it.
  if (d.parts.some((p) => p.type && ELEMENTS.includes(p.type)) && castLevels(sheet, "spell:absorb-elements").length) out.push("absorb-elements");
  return out;
}
/** The damage types Absorb Elements answers. */
export const ELEMENTS = ["acid", "cold", "fire", "lightning", "thunder"];

/** Damage after reactions: resistance-like halvings (on their types, or all), then amounts off the total, none below 0. */
export function damageAfter(parts: { amount: number; type?: string }[], cut: { halve?: string[] | "all"; off?: number; none?: boolean }): { amount: number; type?: string }[] {
  if (cut.none) return [];
  let out = parts.map((p) => ({ ...p, amount: cut.halve === "all" || (cut.halve && p.type && cut.halve.includes(p.type)) ? Math.floor(p.amount / 2) : p.amount }));
  let off = cut.off ?? 0;
  out = out.map((p) => {
    const n = Math.min(off, p.amount);
    off -= n;
    return { ...p, amount: p.amount - n };
  });
  return out.filter((p) => p.amount > 0);
}

/** Rolls a feature's amount (its dice and a flat number): the total and how it came. */
export function rollAmount(a: { dice: string[]; flat: number }, rng: () => number = Math.random): { total: number; text: string } {
  let total = a.flat;
  const bits: string[] = [];
  for (const d of a.dice) {
    const m = /^(\d*)d(\d+)$/.exec(d.trim());
    if (!m) continue;
    const faces = Array.from({ length: Number(m[1] || 1) }, () => 1 + Math.floor(rng() * Number(m[2])));
    total += faces.reduce((x, y) => x + y, 0);
    bits.push(`${d} [${faces.join(", ")}]`);
  }
  if (a.flat) bits.push(String(a.flat));
  return { total: Math.max(0, total), text: bits.join(" + ") };
}

/** What one side could use now. Empty: its window doesn't open (the app passes for it at once). */
export function exchangeOptions(sheet: SheetLike, a: Ask, side: "target" | "from"): string[] {
  const out: string[] = [];
  const c = counterable(a, side);
  if (c && castLevels(sheet, "spell:counterspell").length) out.push("counterspell");
  if (side === "from" || a.body.kind !== "attack") return out;
  const st = attackState(a);
  const moves = a.moves ?? [];
  const usedIds = new Set(moves.filter((m) => m.side === "target").flatMap((m) => (m.used ?? []).map((u) => u.id)));
  if (!st.rolled) {
    if (!moves.some((m) => m.kind === "before" && m.side === "target")) {
      for (const id of BEFORE_DISADVANTAGE) if (hasAction(sheet, id)) out.push(id);
      // One foretold roll takes the d20's place: with a friend's there already, there's nothing for another to do.
      if (st.portent === undefined && foretold(sheet).length) out.push("portent");
    }
    return out;
  }
  if (!st.hit) return out;
  if (!usedIds.has("spell:shield") && castLevels(sheet, "spell:shield").length) out.push("shield");
  // Magic Missile: only Shield (and Counterspell, above) does anything against it.
  if ((a.body as AskAttack).missile) return out;
  for (const id of [...Object.keys(AFTER_AC), ...Object.keys(AFTER_MISS), ...AFTER_MINUS, "sentinel-at-deaths-door"]) if (!usedIds.has(id) && hasAction(sheet, id)) out.push(id);
  if (!usedIds.has("lucky") && hasAction(sheet, "lucky")) out.push("lucky");
  if (!usedIds.has("cutting-words") && hasAction(sheet, "cutting-words")) out.push("cutting-words");
  if (!usedIds.has("uncanny-dodge") && sheet.actions.some((x) => x.id === "uncanny-dodge")) out.push("uncanny-dodge");
  return out;
}

/** The parts of the damage that land: all on a failure, half (rounded down) on a success that halves, none otherwise. */
export function saveDamage(body: AskSave, success: boolean, evasion = false): { amount: number; type?: string }[] {
  if (!body.damage) return [];
  // Evasion: a Dexterity save for half damage takes none on a success and half on a failure.
  const evades = evasion && body.ability === "dex" && body.onSuccess === "half";
  if (evades && success) return [];
  if (!success && !evades) return body.damage.filter((d) => d.amount > 0);
  if (!evades && body.onSuccess !== "half") return [];
  // Halved as one total, shared back over the types: each its half, the odd point to the first.
  const parts = body.damage.filter((d) => d.amount > 0);
  const half = Math.floor(parts.reduce((n, d) => n + d.amount, 0) / 2);
  const out = parts.map((d) => ({ amount: Math.floor(d.amount / 2), ...(d.type ? { type: d.type } : {}) }));
  if (out.length) out[0]!.amount += half - out.reduce((n, d) => n + d.amount, 0);
  return out.filter((d) => d.amount > 0);
}

/** An attack's damage after the target's reactions: halved as one total when it says so. */
export function attackDamage(parts: { amount: number; type?: string }[], halve: boolean): { amount: number; type?: string }[] {
  if (!halve) return parts;
  return saveDamage({ kind: "save", what: "", ability: "dex", dc: 0, damage: parts, onSuccess: "half" }, true);
}

/** Evasion on this sheet (a rogue's or monk's, or a ranger's Superior Hunter's Defense): its note on Dexterity saves. */
export function hasEvasion(sheet: { saves: { dex: { notes?: string[] } } }): boolean {
  return (sheet.saves.dex.notes ?? []).some((n) => /^Evasion\b/.test(n));
}

/** Whether an attack hits against this AC: a 20 on the die always does, a 1 never; a critical on a 19 (Improved Critical) still has to reach it. */
export function attackHits(a: { total?: number; crit?: boolean; natural?: number }, ac: number): boolean {
  if (a.natural === 20 || (a.crit && !a.natural)) return true;
  if (a.natural === 1) return false;
  return (a.total ?? 0) >= ac;
}

/** A save rolled by the app: a d20 (two with advantage or disadvantage) plus the bonus and its dice (Bless). */
export function autoSave(
  base: { total: number; dice: { label: string; dice: string }[]; advantage: string[]; disadvantage: string[]; autoFail?: string[] },
  title: string,
  dc: number,
  rng: () => number = Math.random,
): { record: RollRecord; success: boolean } {
  const d = (sides: number) => 1 + Math.floor(rng() * sides);
  const adv = base.advantage.length > 0;
  const dis = base.disadvantage.length > 0;
  const a = d(20);
  const b = adv !== dis ? d(20) : undefined;
  const nat = b === undefined ? a : adv ? Math.max(a, b) : Math.min(a, b);
  const lines: RollRecord["lines"] = [{ source: b === undefined ? "d20" : adv ? "d20 with advantage" : "d20 with disadvantage", detail: b === undefined ? String(a) : `${a}, ${b}`, total: nat }];
  if (base.total) lines.push({ source: "Save bonus", detail: "", total: base.total });
  let total = nat + base.total;
  for (const p of base.dice) {
    const m = /^(\d*)d(\d+)$/.exec(p.dice.trim());
    if (!m) continue;
    const faces = Array.from({ length: Number(m[1] || 1) }, () => d(Number(m[2])));
    const n = faces.reduce((x, y) => x + y, 0);
    total += n;
    lines.push({ source: p.label, detail: faces.join(", "), total: n });
  }
  const failsAnyway = (base.autoFail ?? []).length > 0;
  if (failsAnyway) lines.push({ source: `Fails anyway: ${base.autoFail!.join(", ")}`, detail: "", total: 0 });
  const record: RollRecord = {
    id: crypto.randomUUID(),
    at: Date.now(),
    title: `${title} (DC ${dc}), rolled by the app`,
    kind: "d20",
    total,
    natural: nat,
    d20s: b === undefined ? [a] : [a, b],
    crit: false,
    fumble: false,
    physical: false,
    lines,
  };
  return { record, success: !failsAnyway && total >= dc };
}

/** "Sacred Flame: Dexterity save 9 vs DC 13, failed: 7 radiant damage." */
export function describeAnswer(a: Ask, abilityName: (ab: Ability) => string): string {
  const ans = a.answer;
  if (!ans) return `${a.targetName} hasn't answered yet.`;
  const evaded = ans.evasion && a.body.kind === "save" && a.body.ability === "dex" && a.body.onSuccess === "half" ? " (Evasion)" : "";
  const fmt = (list: AskUsed[]) => list.map((u) => (u.said ? `${u.name} (${u.said})` : u.name)).join(", ");
  // Who used what, from the moves (29e); older answers list only the target's.
  const bySide = (side: "target" | "from") => (a.moves ?? []).filter((m) => m.side === side).flatMap((m) => (m.used ?? []).filter((u) => u.id !== "dm-skip"));
  const used = a.moves?.length
    ? [
        bySide("target").length ? ` ${a.targetName} used ${fmt(bySide("target"))}.` : "",
        // A helper's reaction, carried in the attacker's move, is named as theirs ("Lyra's Cutting Words").
        bySide("from").filter((u) => !u.name.includes("'s ")).length ? ` ${a.fromName} used ${fmt(bySide("from").filter((u) => !u.name.includes("'s ")))}.` : "",
        bySide("from").filter((u) => u.name.includes("'s ")).length ? ` ${fmt(bySide("from").filter((u) => u.name.includes("'s ")))}.` : "",
      ].join("")
    : ans.used.length
      ? ` ${a.targetName} used ${fmt(ans.used)}.`
      : "";
  if (a.body.kind === "notice") return a.body.text;
  if (a.body.kind === "boon") return `${a.body.what}: ${a.body.forName}${ans.boon?.saved === undefined ? "" : ans.boon.saved ? " saves" : " fails its save"}.`;
  // C4: on a DM's monster: hit or miss, saved or not, and how hurt it is; never its AC, its save or its hit points.
  if (a.targetId.startsWith("m:")) {
    const now = ans.health ? ` ${a.targetName} is ${ans.health}.` : "";
    // C5: its reaction (Parry, Shield) or Legendary Resistance, by name.
    const by = ans.used?.length ? ` (${a.targetName} used ${ans.used.map((u) => u.name).join(", ")})` : "";
    if (ans.skipped) return `${a.body.what} on ${a.targetName}: your DM says nothing happens.`;
    if (a.body.kind === "attack") return `${a.body.what} against ${a.targetName}: ${ans.hit ? (a.body.crit || attackState(a).crit ? "a critical hit" : "it hits") : "it misses"}${by}.${ans.hit ? "" : now}`;
    if (a.body.kind === "damage") {
      const n = (ans.taken ?? a.body.parts).reduce((x, p) => x + p.amount, 0);
      const full = a.body.parts.reduce((x, p) => x + p.amount, 0);
      return `${a.body.what}: ${n === 0 ? `it has no effect on ${a.targetName}` : n < full ? `${a.targetName} seems to shrug some of it off` : n > full ? `${a.targetName} takes it badly` : "it lands"}.${now}`;
    }
    if (a.body.kind === "save") {
      const eff = a.body.effect && ans.success === false ? ` ${a.body.effect.name} takes hold.` : "";
      return `${a.body.what}: ${a.targetName} ${ans.success ? "succeeds on" : "fails"} the ${abilityName(a.body.ability)} save${by}.${eff}${now}`;
    }
  }
  if (a.body.kind === "help") return ans.use ? `${a.targetName}: ${ans.use.name} for ${a.body.forName} (${ans.use.said}).` : ans.late ? `${a.targetName} was too late: someone else stepped in.` : `${a.targetName} didn't step in.`;
  if (a.body.kind === "damage") {
    const t = ans.taken ?? a.body.parts;
    const n = t.reduce((x, p) => x + p.amount, 0);
    const full = a.body.parts.reduce((x, p) => x + p.amount, 0);
    return `${a.body.what}: ${a.targetName} takes ${n} damage${n !== full ? ` (of ${full})` : ""}.${used}`;
  }
  if (ans.skipped) return `${a.body.what} on ${a.targetName}: skipped, as your DM allows. Nothing happens.`;
  if (ans.countered) return `${a.body.what}: countered by ${a.targetName}. Nothing happens.`;
  if (a.body.kind === "attack" && a.body.missile) {
    const n = (a.body.damage ?? []).reduce((x, d) => x + d.amount, 0);
    return `${a.body.what}: ${a.body.darts ?? 1} dart${(a.body.darts ?? 1) === 1 ? "" : "s"} at ${a.targetName}, ${ans.hit ? `${n} force damage` : "stopped"}.${used}`;
  }
  if (a.body.kind === "attack") {
    const hit = ans.hit ?? attackHits(a.body, ans.ac ?? a.body.ac);
    return `${a.body.what} against ${a.targetName}: ${hit ? (a.body.crit ? "a critical hit" : "hits") : "misses"} (AC ${ans.ac ?? a.body.ac}).${used}${hit && ans.halve ? " The damage is halved." : ""}`;
  }
  const b = a.body;
  const dmg = ans.success !== undefined ? saveDamage(b, ans.success, ans.evasion) : [];
  const dmgText = dmg.length ? `: ${dmg.map((d) => `${d.amount}${d.type ? ` ${d.type}` : ""}`).join(" + ")} damage` : b.damage && ans.success ? ": no damage" : "";
  const eff = b.effect && ans.success === false ? b.also?.length ? `, ${[b.effect, ...b.also].map((x) => x.name).join(" and ")} take hold` : `, ${b.effect.name} takes hold` : "";
  const roll = ans.roll ? ` ${ans.roll.total}` : "";
  return `${b.what}: ${a.targetName}'s ${abilityName(b.ability)} save${roll} vs DC ${b.dc}, ${ans.success ? "succeeded" : "failed"}${ans.auto ? " (rolled by the app)" : ""}${dmgText}${evaded}${eff}.${used}`;
}

const api = new Cloud();

export interface PartyAsks {
  asks: Ask[];
  /** The server's clock minus this device's, so countdowns agree across phones. */
  skew: number;
  create: (from: string, target: string, body: AskBody, moves?: Omit<Move, "side" | "at">[], turn?: "from" | "target") => Promise<Ask | string>;
  answer: (id: string, side: "target" | "from", answer: AskAnswer) => Promise<{ ask: Ask; accepted: boolean } | string>;
  seen: (id: string, side: "target" | "from") => Promise<void>;
  /** A move in the exchange, made from the ask as this phone has it. */
  move: (a: Ask, side: "target" | "from", move: Omit<Move, "side" | "at">, next: "target" | "from" | "done", answer?: AskAnswer) => Promise<{ ask: Ask; accepted: boolean } | string>;
  /** A helper's prompt has appeared: their seconds start now. */
  start: (id: string) => Promise<Ask | string>;
  refresh: () => Promise<void>;
  /** The server's version of each of my characters and my party's (as of the last fetch). */
  versions: Record<string, number>;
}

/**
 * Asks between party members: fetched every 3 seconds while the app is open and one of this device's
 * characters is in a campaign with someone else (and when the app comes back to the front).
 */
export function usePartyAsks(on: boolean): PartyAsks {
  const [asks, setAsks] = useState<Ask[]>([]);
  const [skew, setSkew] = useState(0);
  const [versions, setVersions] = useState<Record<string, number>>({});
  const busy = useRef(false);
  /** Asked for again while it was asking: once more, for what came meanwhile. */
  const again = useRef(false);
  /** An exchange is open on this phone: someone's waiting for someone. */
  const live = asks.some((a) => !a.answer && a.turn !== "done");
  const refresh = useCallback(async (): Promise<void> => {
    if (!on) return;
    if (busy.current) return void (again.current = true);
    busy.current = true;
    try {
      const r = await api.asks();
      if (typeof r === "object") {
        // Only when something changed: a new list each time would redraw the whole app every few seconds.
        const next = r.asks as Ask[];
        setAsks((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
        const sk = r.now - Date.now();
        setSkew((was) => (Math.abs(was - sk) < 250 ? was : sk));
        const v = r.versions ?? {};
        setVersions((was) => (JSON.stringify(was) === JSON.stringify(v) ? was : v));
      }
    } finally {
      busy.current = false;
      if (again.current) {
        again.current = false;
        void refresh();
      }
    }
  }, [on]);
  useEffect(() => {
    if (!on) {
      setAsks([]);
      return;
    }
    void refresh();
    return onNews("asks", () => void refresh());
  }, [on, refresh]);
  useEffect(() => {
    if (!on) return;
    const every = setInterval(() => awake() && void refresh(), live ? 1500 : 3000);
    const visible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [on, refresh, live]);
  const merge = (a: Ask) => setAsks((list) => (list.some((x) => x.id === a.id) ? list.map((x) => (x.id === a.id ? a : x)) : [...list, a]));
  const create = useCallback(async (from: string, target: string, body: AskBody, moves?: Omit<Move, "side" | "at">[], turn?: "from" | "target") => {
    const r = await api.ask(from, target, body.kind, body, moves, turn);
    if ("error" in r) return r.error;
    merge(r.ask as Ask);
    return r.ask as Ask;
  }, []);
  const answer = useCallback(async (id: string, side: "target" | "from", ans: AskAnswer) => {
    const r = await api.answerAsk(id, side, ans);
    if ("error" in r) return r.error;
    merge(r.ask as Ask);
    return { ask: r.ask as Ask, accepted: r.accepted };
  }, []);
  const seen = useCallback(async (id: string, side: "target" | "from") => {
    setAsks((list) => list.map((x) => (x.id === id ? { ...x, ...(side === "target" ? { targetSeen: true } : { fromSeen: true }) } : x)));
    await api.askSeen(id, side);
  }, []);
  const move = useCallback(async (a: Ask, side: "target" | "from", m: Omit<Move, "side" | "at">, next: "target" | "from" | "done", ans?: AskAnswer) => {
    const r = await api.moveAsk(a.id, side, a.seq ?? 0, m, next, ans);
    if ("error" in r) return r.error;
    merge(r.ask as Ask);
    return { ask: r.ask as Ask, accepted: r.accepted };
  }, []);
  const start = useCallback(async (id: string) => {
    const r = await api.startAsk(id);
    if ("error" in r) return r.error;
    merge(r.ask as Ask);
    return r.ask as Ask;
  }, []);
  return { asks, skew, create, answer, seen, move, start, refresh, versions };
}

/** The ask with one more move, as it will stand once the move is made. */
export function withMove(a: Ask, side: "target" | "from", m: Omit<Move, "side" | "at">): Ask {
  return { ...a, moves: [...(a.moves ?? []), { ...m, side }] };
}

/**
 * Whose turn follows a move (already added to `a`): the other side only when it has something that applies,
 * or when it still has to act (the attacker rolls; the target saves); otherwise the exchange is over.
 */
export function decideNext(a: Ask, sheets: { target?: SheetLike; from?: SheetLike }): "target" | "from" | "done" {
  const moves = a.moves ?? [];
  const m = moves.at(-1);
  if (!m) return "target";
  if (m.kind === "skip" || m.kind === "save" || a.body.kind === "damage") return "done";
  const can = (side: "target" | "from") => {
    const sh = sheets[side];
    return !!sh && exchangeOptions(sh, a, side).length > 0;
  };
  const neg = negated(moves);
  if (a.body.kind === "save") {
    // The target still has to save, unless the spell was countered and stays so.
    if (m.side === "target" && m.kind === "counter") return m.counter?.ok ? (can("from") ? "from" : "done") : "target";
    if (m.side === "from") return neg.has(-1) ? (m.kind === "counter" && can("target") ? "target" : "done") : "target";
    return "target";
  }
  const st = attackState(a);
  if (m.side === "target") {
    // Before the roll: the attacker rolls next (or answers a Counterspell on its spell attack).
    if (!st.rolled) return st.countered && !can("from") ? "done" : "from";
    if (m.kind === "pass") return "done";
    // The attacker answers when it can (Counterspell), or when it now misses (it may raise its roll: Homing Strikes, Precision Attack).
    // A DM's monster (C3) has nothing to answer with here: it ends once the target has answered.
    if (a.fromId.startsWith("m:")) return "done";
    return can("from") || (m.kind === "after" && !st.hit) ? "from" : "done";
  }
  if (!st.rolled) {
    // Before the attacker's roll: letting the target's Counterspell stand ends it; otherwise the attacker rolls next.
    if (st.countered || st.skipped) return "done";
    return m.kind === "counter" && can("target") ? "target" : "from";
  }
  if (m.kind === "pass") return "done";
  if (st.countered || st.skipped) return m.kind === "counter" && can("target") ? "target" : "done";
  return can("target") ? "target" : "done";
}

/** An effect that ends (or may end) when you take damage, as its text says: Sleep, Hypnotic Pattern, Turn Undead, Abjure Enemy. */
export function endsOnDamage(e: { summary?: string; reminders: string[] }): boolean {
  const t = [e.summary ?? "", ...e.reminders].join(" ");
  return /\b(ends?|end) (early )?if (it|you) takes? (any )?damage|\bends if damaged|\buntil damaged|\buntil (it|you) takes? damage|\beach time you take damage, a \w+ save ends|\bends early if it takes damage|\bor until damaged/i.test(t);
}


/** The cover on a sheet (its own Half or Three-quarters cover effect): 2, 5, or 0. */
export function coverOn(sheet: { effects: { id: string }[] }): number {
  return sheet.effects.some((e) => e.id === "other:three-quarters-cover") ? 5 : sheet.effects.some((e) => e.id === "other:half-cover") ? 2 : 0;
}


/**
 * What hits back by itself when you hit this creature with a melee attack: Armor of Agathys (5 cold per slot
 * level, while its temporary hit points last), Fire Shield (2d8 fire from the warm shield, cold from the chill one),
 * the Tale of the Avenger (its die of force). The attacker takes it.
 */
export function passiveReturns(
  sheet: { effects: { id: string; name: string; choice?: { value?: string }; upcast?: { castLevel: number } }[] },
  tempHp: number,
): { name: string; dice?: string; amount?: number; type: string }[] {
  const out: { name: string; dice?: string; amount?: number; type: string }[] = [];
  for (const e of sheet.effects) {
    if (e.id === "effect:armor-of-agathys" && tempHp > 0) out.push({ name: e.name, amount: 5 * (e.upcast?.castLevel ?? 1), type: "cold" });
    // The warm shield resists cold and burns (fire); the chill shield resists fire and freezes (cold).
    if (e.id === "effect:fire-shield") out.push({ name: e.name, dice: "2d8", type: e.choice?.value === "fire" ? "cold" : "fire" });
    if (e.id === "other:spirit-tale-avenger" && e.choice?.value) out.push({ name: e.name, dice: `1${e.choice.value}`, type: "force" });
  }
  return out;
}


/** Reactions another party member can use for the one attacked: when, from how far, and what they do. */
export const HELPERS: Record<string, { stages: ("before" | "after" | "damage")[]; feet: number; how: "disadvantage" | "portent" | "ac-pb" | "ac-cha" | "nocrit" | "minus-die" | "reduce-roll" | "absorb" | "take" | "take-half" | "rebuke"; melee?: boolean }> = {
  protection: { stages: ["before"], feet: 5, how: "disadvantage" },
  // A diviner's foretold d20, in place of any attack roll by a creature they see (PHB p. 116): no reaction, no distance.
  portent: { stages: ["before"], feet: 0, how: "portent" },
  "glorious-defense": { stages: ["after"], feet: 10, how: "ac-cha" },
  "gift-protective-wings": { stages: ["after"], feet: 5, how: "ac-pb" },
  "sentinel-at-deaths-door": { stages: ["after"], feet: 30, how: "nocrit" },
  "cutting-words": { stages: ["after", "damage"], feet: 60, how: "minus-die" },
  interception: { stages: ["damage"], feet: 5, how: "reduce-roll" },
  "protective-field": { stages: ["damage"], feet: 30, how: "reduce-roll" },
  "spirit-shield": { stages: ["damage"], feet: 30, how: "reduce-roll" },
  "projected-ward": { stages: ["damage"], feet: 30, how: "absorb" },
  "aura-of-the-guardian": { stages: ["damage"], feet: 10, how: "take" },
  "protective-bond": { stages: ["damage"], feet: 60, how: "take-half" },
  // Asked on its own (never among the others: it changes nothing about the damage), of the warlock whose talisman
  // the one hit wears.
  "rebuke-of-the-talisman": { stages: [], feet: 30, how: "rebuke" },
};

/** Rolls kept in advance (Portent). */
export const foretold = (sheet: SheetLike) => sheet.resources.flatMap((r) => (r.pool ? r.pool.values.map((value, index) => ({ resource: r.id, value, index })) : []));
/** What a party member could use for someone attacked, at this stage (Sentinel at Death's Door only on a critical hit). */
/** A helper's word from before the roll, as the attack carries it. */
export function beforeMoves(h: { use: HelpUse; helperName: string } | undefined): Omit<Move, "side" | "at">[] {
  if (!h || (!h.use.disadvantage && h.use.portent === undefined)) return [];
  const name = `${h.helperName}'s ${h.use.name}`;
  return [{ kind: "before", ...(h.use.portent !== undefined ? { portent: h.use.portent } : { disadvantage: name }), used: [{ id: h.use.id, name, said: h.use.said }] }];
}
export function helperOptions(sheet: SheetLike, stage: "before" | "after" | "damage", ctx: { crit?: boolean; toggles?: string[] } = {}): string[] {
  return Object.entries(HELPERS)
    // Spirit Shield only while raging (when their toggles are known).
    .filter(([id, h]) => h.stages.includes(stage) && (id === "portent" ? foretold(sheet).length > 0 : hasAction(sheet, id)) && (id !== "sentinel-at-deaths-door" || !!ctx.crit) && (id !== "spirit-shield" || !ctx.toggles || ctx.toggles.includes("raging")))
    .map(([id]) => id);
}


/** A party member's aura you may be inside: what it does for you there, and its reach. */
export interface PartyAura {
  key: string;
  fromName: string;
  name: string;
  feet: number;
  /** A bonus to your saves (Aura of Protection). */
  bonus?: number;
  /** Advantage on your saves: all of them (Holy Aura), or against some conditions (Aura of Purity). */
  advSaves?: "all" | string[];
  /** Resistance to these damage types ("spells": damage from spells, Aura of Warding). */
  resist?: string[];
  /** Your weapon hits deal more (Crusader's Mantle). */
  weaponDamage?: { dice: string; type: string };
  /** A condition you can't have there (Aura of Courage: frightened). */
  blocks?: string;
  /** Its advantage on saves only for these abilities (Watcher's Will: Intelligence, Wisdom, Charisma). */
  advAbilities?: string[];
  /** Advantage on your attack rolls (Zealous Presence). */
  advAttacks?: boolean;
  /** A die added to your saves and attacks (Emboldening Bond: 1d4, once per turn). */
  die?: string;
  /** Only for those its user picked (Zealous Presence, Watcher's Will, Emboldening Bond). */
  picked?: boolean;
  /** At 0 hit points at the start of your turn, you regain 1 (Aura of Life). */
  regain1?: boolean;
  note?: string;
}

const PURITY = ["blinded", "charmed", "deafened", "frightened", "paralyzed", "poisoned", "stunned"];

/**
 * The auras of the others in the party: a paladin's own (while conscious: Aura of Protection, their Charisma
 * modifier, at least +1, 10 ft or 30 ft from paladin 18; Courage; Devotion; Warding), and spells active on them
 * (Aura of Life, Aura of Purity, Holy Aura, Crusader's Mantle: 30 ft).
 */
export function partyAuras(mates: { name: string; hp: number; paladinLevel: number; cha: number; features: string[]; effects?: string[]; toggles?: string[] }[]): PartyAura[] {
  const out: PartyAura[] = [];
  for (const m of mates) {
    const feet = m.paladinLevel >= 18 ? 30 : 10;
    const has = (id: string) => m.features.some((f) => f === `feature:${id}` || f.endsWith(`-${id}`));
    const on = (id: string) => (m.effects ?? []).includes(id);
    if (m.hp > 0) {
      if (has("aura-of-protection")) out.push({ key: `${m.name}:protection`, fromName: m.name, name: "Aura of Protection", feet, bonus: Math.max(1, m.cha) });
      if (has("aura-of-courage")) out.push({ key: `${m.name}:courage`, fromName: m.name, name: "Aura of Courage", feet, blocks: "frightened", note: "you can't be frightened" });
      if (has("aura-of-devotion")) out.push({ key: `${m.name}:devotion`, fromName: m.name, name: "Aura of Devotion", feet, blocks: "charmed", note: "you can't be charmed" });
      if (has("aura-of-warding")) out.push({ key: `${m.name}:warding`, fromName: m.name, name: "Aura of Warding", feet, resist: ["spells"], note: "resistance to damage from spells" });
    }
    // What they've switched on for those around them (on their own sheet as a toggle): Countercharm, Zealous
    // Presence, Watcher's Will, Emboldening Bond.
    const tog = (id: string) => (m.toggles ?? []).includes(id);
    if (m.hp > 0) {
      if (tog("countercharm")) out.push({ key: `${m.name}:countercharm`, fromName: m.name, name: "Countercharm", feet: 30, advSaves: ["charmed", "frightened"], note: "advantage on saves against being charmed or frightened, if you can hear them" });
      if (tog("zealous-presence")) out.push({ key: `${m.name}:zealous`, fromName: m.name, name: "Zealous Presence", feet: 60, advSaves: "all", advAttacks: true, picked: true, note: "if they picked you: advantage on attack rolls and saves until the start of their next turn" });
      if (tog("watchers-will")) out.push({ key: `${m.name}:watchers`, fromName: m.name, name: "Watcher's Will", feet: 30, advSaves: "all", advAbilities: ["int", "wis", "cha"], picked: true, note: "if they picked you: advantage on Intelligence, Wisdom and Charisma saves" });
      if (tog("emboldening-bond")) out.push({ key: `${m.name}:bond`, fromName: m.name, name: "Emboldening Bond", feet: 30, die: "1d4", picked: true, note: "if you're bonded and within 30 ft of another bonded creature: +1d4 to an attack roll, ability check or save, once per turn" });
    }
    // Spells: they last while the caster keeps them (concentration ends them on the caster's sheet).
    if (on("effect:aura-of-life")) out.push({ key: `${m.name}:life`, fromName: m.name, name: "Aura of Life", feet: 30, resist: ["necrotic"], regain1: true, note: "resistance to necrotic damage; at 0 HP you regain 1 at the start of your turn" });
    if (on("effect:aura-of-purity")) out.push({ key: `${m.name}:purity`, fromName: m.name, name: "Aura of Purity", feet: 30, resist: ["poison"], advSaves: PURITY, note: "resistance to poison; advantage on saves against being blinded, charmed, deafened, frightened, paralyzed, poisoned or stunned" });
    if (on("effect:holy-aura")) out.push({ key: `${m.name}:holy`, fromName: m.name, name: "Holy Aura", feet: 30, advSaves: "all", note: "advantage on all saves; attacks against you have disadvantage" });
    if (on("effect:crusaders-mantle")) out.push({ key: `${m.name}:mantle`, fromName: m.name, name: "Crusader's Mantle", feet: 30, weaponDamage: { dice: "1d4", type: "radiant" }, note: "your weapon hits deal 1d4 radiant more" });
  }
  return out;
}

/** Party auras as options on your own roll (ticked if you're within them): a save, or a weapon's damage. */
export function auraSuggestions(auras: PartyAura[], on: "save" | "damage" | "attack"): { label: string; effect: string; reason: string; apply: { flat: number; dice: string[]; mode?: "advantage"; damageType?: string } }[] {
  const out: { label: string; effect: string; reason: string; apply: { flat: number; dice: string[]; mode?: "advantage"; damageType?: string } }[] = [];
  for (const x of auras) {
    const reason = `only if you're within ${x.feet} ft of ${x.fromName}${x.picked ? " and they picked you" : ""}`;
    if (on === "attack" && x.advAttacks) out.push({ label: `${x.fromName}'s ${x.name}`, effect: "advantage", reason, apply: { flat: 0, dice: [], mode: "advantage" } });
    if ((on === "attack" || on === "save") && x.die) out.push({ label: `${x.fromName}'s ${x.name}`, effect: `+${x.die}`, reason: `${reason}; once per turn`, apply: { flat: 0, dice: [x.die] } });
    const label = `${x.fromName}'s ${x.name}`;
    if (on === "save" && x.bonus) out.push({ label, effect: `+${x.bonus}`, reason, apply: { flat: x.bonus, dice: [] } });
    if (on === "save" && x.advSaves) out.push({ label, effect: "advantage", reason: x.advAbilities ? `${reason}, on Intelligence, Wisdom and Charisma saves` : x.advSaves === "all" ? reason : `${reason}, against being ${x.advSaves.join(", ")}`, apply: { flat: 0, dice: [], mode: "advantage" } });
    if (on === "damage" && x.weaponDamage) out.push({ label, effect: `+${x.weaponDamage.dice} ${x.weaponDamage.type}`, reason, apply: { flat: 0, dice: [x.weaponDamage.dice], damageType: x.weaponDamage.type } });
  }
  return out;
}

/** The damage op's extra rules for a save's damage: the floor always, the cut to the maximum only on a failure. */
export function saveDamageRules(b: AskSave, success: boolean): { floor?: number; maxHpCut?: NonNullable<AskSave["maxHpCut"]> } {
  return { ...(b.floor ? { floor: b.floor } : {}), ...(b.maxHpCut && !success ? { maxHpCut: b.maxHpCut } : {}) };
}
/** An ask's effect (Hold Person on a failed save) as the addEffect it becomes. */
export function effectPayload(e: NonNullable<AskSave["effect"]>) {
  return {
    instanceId: e.instanceId,
    effect: e.effect,
    from: e.from,
    ...(e.castLevel !== undefined ? { castLevel: e.castLevel } : {}),
    ...(e.choice ? { choice: e.choice } : {}),
    ...(e.custom ? { custom: { name: e.custom.name, modifiers: [], ...(e.custom.text ? { text: e.custom.text.slice(0, 2000) } : {}) } } : {}),
    ...(e.rounds ? { rounds: e.rounds } : e.minutes ? { minutes: e.minutes } : {}),
    // The caster's concentration keeps its time (their app sets what's left).
    ...(e.concentration ? { timedBy: e.from } : {}),
  };
}
/** A failed save's effect, and the caster's DC kept on it for its repeat saves. */
export function effectOps(b: AskSave): { type: "addEffect" | "updateEffect" | "transform"; payload: Record<string, unknown> }[] {
  if (!b.effect) return [];
  return [
    { type: "addEffect", payload: effectPayload(b.effect) },
    { type: "updateEffect", payload: { instanceId: b.effect.instanceId, dc: b.dc } },
    ...(b.also ?? []).map((x) => ({ type: "addEffect" as const, payload: effectPayload(x) })),
    ...(b.effect.form ? [{ type: "transform" as const, payload: { kind: b.effect.form.kind, creature: b.effect.form.creature, uses: 0, effect: b.effect.instanceId } }] : []),
  ];
}


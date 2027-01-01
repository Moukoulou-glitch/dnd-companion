/**
 * E7: areas that act by themselves. When someone comes into one, or starts or ends a turn there, the DM's page says it
 * and what the save is; a trap besides stays out of the players' sight till one of them notices it or sets it off.
 * Nothing's done to anyone without the companion's own rules, and a trap never goes off without the DM.
 */
import { z } from "zod";

export const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
export const SaveAbility = z.enum(ABILITIES);
export type SaveAbility = z.infer<typeof SaveAbility>;
export const ABILITY_WORDS: Record<SaveAbility, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
/** "8d6", "2d10+3", "5". */
const Dice = z.string().regex(/^(\d{1,2}d\d{1,3}|\d{1,3})(\s*\+\s*(\d{1,2}d\d{1,3}|\d{1,3})){0,5}$/);
export const readsAsDice = (s: string) => Dice.safeParse(s.trim()).success;
const Feet = z.number().int().min(5).max(500);
export const Trap = z.object({ /** The passive Perception that notices it, from so many feet. */ dc: z.number().int().min(1).max(40), feet: Feet, /** Goes off once. */ once: z.boolean().optional(), /** Everyone so near its middle is caught, not only who set it off. */ burst: Feet.optional(), sprung: z.boolean().optional(), /** The characters who've noticed it. */ found: z.array(z.string().max(100)).max(60).optional() }).strict();
export type Trap = z.infer<typeof Trap>;
export const Rule = z
  .object({
    enter: z.boolean().optional(),
    start: z.boolean().optional(),
    end: z.boolean().optional(),
    ability: SaveAbility.optional(),
    dc: z.number().int().min(1).max(40).optional(),
    dice: Dice.optional(),
    type: z.string().regex(/^[a-z]{1,20}$/).optional(),
    /** Half the damage on a success. */
    half: z.boolean().optional(),
    magical: z.boolean().optional(),
    /** On a failure (or always, with no save). */
    condition: z.string().regex(/^[a-z]{1,30}$/).optional(),
    /** What else happens, for the DM to read. */
    text: z.string().max(300).optional(),
    /** Whom it's for (none: anyone): the characters and those beside them, or the combat's monsters. */
    who: z.enum(["heroes", "foes"]).optional(),
    /** Players are asked for the save at once, on their phones. */
    auto: z.boolean().optional(),
    trap: Trap.optional(),
    /** It catches fire, a square of 5 feet at a time: what that does to who starts a turn there. */
    burns: Dice.optional(),
  })
  .strict();
export type Rule = z.infer<typeof Rule>;
export const acts = (r: Rule | undefined): r is Rule => !!r && !!(r.enter || r.start || r.end || r.trap);
/** Whether players may see an area: the DM shows it, or one of theirs noticed the trap. `whose`: none, the screen they share. */
export const seenBy = (a: { shown?: boolean | undefined; rule?: Rule | undefined }, whose: readonly string[] | undefined): boolean => !!a.shown || !!a.rule?.trap?.found?.some((c) => !whose || whose.includes(c));

/** What a rule does, in a few words: "DC 15 Constitution save, 5d8 poison (half on a success), poisoned". */
export function inWords(r: Rule): string {
  const save = r.ability ? `${r.dc ? `DC ${r.dc} ` : ""}${ABILITY_WORDS[r.ability]} save` : "";
  const hurt = r.dice ? `${r.dice}${r.type ? ` ${r.type}` : ""} damage${r.ability && r.half ? " (half on a success)" : ""}` : "";
  return [save, hurt, r.condition].filter(Boolean).join(", ");
}

// ---- Who comes into one ----

export interface Spot {
  x: number;
  y: number;
  size: number;
  height?: number | undefined;
}
/** A move, in steps no longer than a quarter of a square: whoever is dragged over a pit has crossed it. On the way it keeps as high over the ground (`land`, in feet) as it began. */
export function along(from: Spot, to: Spot, cell: number, land: (x: number, y: number, size: number) => number = () => 0): Spot[] {
  const over = (from.height ?? 0) - land(from.x, from.y, from.size);
  const n = Math.min(400, Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / (cell / 4))));
  return Array.from({ length: n }, (_, i) => {
    const [x, y] = [from.x + ((to.x - from.x) * (i + 1)) / n, from.y + ((to.y - from.y) * (i + 1)) / n];
    return { ...to, x, y, height: i + 1 === n ? to.height : land(x, y, to.size) + over };
  });
}
/** Whether a move brings it in: it began outside, and is inside somewhere on the way. */
export const entered = (isIn: (s: Spot) => boolean, from: Spot, to: Spot, cell: number, land?: (x: number, y: number, size: number) => number): boolean => !isIn(from) && along(from, to, cell, land).some(isIn);

/** From a point to the nearest of a shape on the map, in pixels (0: over it), and that point. */
export function nearest(l: { from: { x: number; y: number }; circle?: number | undefined; corners?: { x: number; y: number }[] | undefined }, p: { x: number; y: number }, isOver: boolean): { far: number; at: { x: number; y: number } } {
  if (isOver) return { far: 0, at: { x: p.x, y: p.y } };
  if (l.circle !== undefined) {
    const d = Math.hypot(p.x - l.from.x, p.y - l.from.y);
    const k = d ? Math.min(1, l.circle / d) : 0;
    return { far: Math.max(0, d - l.circle), at: { x: l.from.x + (p.x - l.from.x) * k, y: l.from.y + (p.y - l.from.y) * k } };
  }
  let best = { far: Infinity, at: l.from };
  const q = l.corners ?? [];
  q.forEach((a, i) => {
    const b = q[(i + 1) % q.length]!;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const at = { x: a.x + dx * t, y: a.y + dy * t };
    const far = Math.hypot(p.x - at.x, p.y - at.y);
    if (far < best.far) best = { far, at };
  });
  return best;
}

// ---- Dice ----

export type Rng = (sides: number) => number;
export const rng: Rng = (sides) => {
  // Even chances: what's past the last whole run of the sides is thrown again.
  const top = Math.floor(2 ** 32 / sides) * sides;
  for (;;) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0]!;
    if (n < top) return (n % sides) + 1;
  }
};
export function roll(dice: string, r: Rng = rng): { total: number; text: string } {
  const parts = dice.split("+").map((s) => {
    const m = /^(\d+)d(\d+)$/.exec(s.trim());
    if (!m) return [Number(s)];
    return Array.from({ length: Number(m[1]) }, () => r(Number(m[2])));
  });
  const all = parts.flat();
  return { total: all.reduce((a, b) => a + b, 0), text: all.length > 1 ? `${dice}: ${all.join(" + ")}` : dice };
}
export interface SaveRoll {
  success: boolean;
  text: string;
}
/** What gives one another d20 on a save, or fails it outright. */
export function saveMode(rule: Pick<Rule, "ability" | "magical">, who: { conditions?: readonly string[] | undefined; resistsMagic?: boolean | undefined }): { fails: true } | { mode?: "advantage" | "disadvantage"; why?: string } {
  const on = new Set((who.conditions ?? []).map((c) => c.toLowerCase()));
  if ((rule.ability === "str" || rule.ability === "dex") && ["paralyzed", "petrified", "stunned", "unconscious"].some((c) => on.has(c))) return { fails: true };
  const [up, down] = [!!rule.magical && !!who.resistsMagic, rule.ability === "dex" && on.has("restrained")];
  return up === down ? {} : up ? { mode: "advantage", why: "Magic Resistance" } : { mode: "disadvantage", why: "restrained" };
}
/** A save rolled for one: its bonus; what makes it fail or gives it another d20. */
export function save(rule: Pick<Rule, "ability" | "dc" | "magical">, who: { bonus: number; conditions?: readonly string[] | undefined; resistsMagic?: boolean | undefined }, r: Rng = rng): SaveRoll {
  const on = new Set((who.conditions ?? []).map((c) => c.toLowerCase()));
  const body = rule.ability === "str" || rule.ability === "dex";
  const out = body && ["paralyzed", "petrified", "stunned", "unconscious"].find((c) => on.has(c));
  if (out) return { success: false, text: `${out}: it fails` };
  const up = !!rule.magical && !!who.resistsMagic;
  const down = rule.ability === "dex" && on.has("restrained");
  const two = up !== down;
  const d = two ? [r(20), r(20)] : [r(20)];
  const kept = up && two ? Math.max(...d) : Math.min(...d);
  const total = kept + who.bonus;
  const bonus = who.bonus < 0 ? `− ${-who.bonus}` : `+ ${who.bonus}`;
  return { success: total >= (rule.dc ?? 10), text: `${two ? `${d.join(" and ")} (${up ? "advantage: Magic Resistance" : "disadvantage: restrained"}), ${kept}` : kept} ${bonus} = ${total}` };
}
/** The damage that lands (0: none). */
export const lands = (r: Pick<Rule, "ability" | "half">, rolled: number, success: boolean | undefined): number => (r.ability && success ? (r.half ? Math.floor(rolled / 2) : 0) : rolled);

// ---- From a spell's own words ----

const CONDITIONS = "blinded|charmed|deafened|frightened|grappled|incapacitated|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious";
const START = /\bstart(?:s|ing)? (?:its|their) turn (?:there|in\b|inside|within)|\bat the start of (?:its|their|each of its) turns?/i;
const END = /\bend(?:s|ing)? (?:its|their) turn (?:there|in\b|inside|within)/i;
const ENTER = /\benters?\b[^.]*\b(?:first time|during its turn)|\bfirst time\b[^.]*\benters?\b|\benters the area or\b|\bthat enters\b[^.]*\bfirst time/i;
/**
 * What a spell's area does to those in it, when it says when (Moonbeam, Web, Stinking Cloud). Without a DC: that's its
 * caster's. `more`: dice for each slot level above `from`.
 */
export function spellRule(s: { save?: { ability: string; onSuccess?: string | undefined } | undefined; text?: readonly string[] | undefined; higher?: readonly string[] | undefined }): { rule: Rule; more?: { dice: string; from: number } } | undefined {
  const words = (s.text ?? []).join(" ").replace(/\s+/g, " ").split(/(?<=[.!?])\s+/);
  const when = (r: RegExp) => words.findIndex((w) => r.test(w));
  const at = [START, END, ENTER].map(when);
  const first = Math.min(...at.filter((i) => i >= 0));
  if (!Number.isFinite(first)) return undefined;
  // "Must also make this saving throw": what it does was said before.
  const again = /\b(?:this|the|that) sav(?:e|ing throw)\b|same damage/i.test(words[first]!);
  const near = (again ? words.slice(0, first + 1) : words.slice(first, first + 4)).join(" ");
  const asks = /\bsav(?:e|ing throw)/i.test(near);
  const ability = asks ? ABILITIES.find((a) => a === s.save?.ability) ?? ABILITIES.find((a) => new RegExp(`${ABILITY_WORDS[a]} sav`, "i").test(near)) : undefined;
  const hurt = /(\d{1,2}d\d{1,2}(?: ?\+ ?\d+)?) (\w+)(?: or \w+)? damage/i.exec(near);
  const condition = new RegExp(`\\b(${CONDITIONS})\\b`, "i").exec(near)?.[1]?.toLowerCase();
  if (!ability && !hurt) return undefined;
  const rule: Rule = {
    ...(at[2]! >= 0 ? { enter: true } : {}),
    ...(at[0]! >= 0 ? { start: true } : {}),
    ...(at[1]! >= 0 ? { end: true } : {}),
    ...(ability ? { ability } : {}),
    ...(hurt ? { dice: hurt[1]!.replace(/\s/g, ""), type: hurt[2]!.toLowerCase() } : {}),
    ...(hurt && ability && s.save?.onSuccess === "half" ? { half: true } : {}),
    ...(condition ? { condition } : {}),
    ...((m) => (m ? { burns: m[1]! } : {}))(/\bburns away in 1 round, dealing (\d{1,2}d\d{1,2}) fire damage/i.exec(words.join(" "))),
    magical: true,
    auto: true,
  };
  const more = /(\d{1,2}d\d{1,2}) for each slot level above (\d)/i.exec((s.higher ?? []).join(" "));
  return { rule, ...(hurt && more ? { more: { dice: more[1]!, from: Number(more[2]) } } : {}) };
}
/** The same, cast with a higher slot: 3d8 and 1d8 for each of two levels is 5d8. */
export function stronger(rule: Rule, more: { dice: string; from: number } | undefined, level: number | undefined): Rule {
  const n = (level ?? 0) - (more?.from ?? 0);
  if (!more || n <= 0 || !rule.dice) return rule;
  const [a, b] = [/^(\d+)d(\d+)(.*)$/.exec(rule.dice), /^(\d+)d(\d+)$/.exec(more.dice)];
  if (!a || !b) return rule;
  const extra = Number(b[1]) * n;
  const dice = a[2] === b[2] ? `${Number(a[1]) + extra}d${a[2]}${a[3]}` : `${rule.dice}+${extra}d${b[2]}`;
  return readsAsDice(dice) ? { ...rule, dice } : rule;
}

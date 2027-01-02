/**
 * What surrounds a creature and goes with it: which there are, by the companion's word (the sheet's features, stances
 * and spells, a monster's effects), and who stands in them. It shows; what an aura does is the companion's to say.
 */
import { z } from "zod";
import { bare, ofWhom } from "./casts";
import { touched } from "./areas";
import { measure, type Diagonals } from "./measure";
import type { AuraTo, Grid } from "./table";

/** Whom it's for: those on its bearer's side, the others, or anyone. */
const For = z.enum(["allies", "foes", "all"]);
const Colour = z.string().regex(/^#[0-9a-f]{6}$/);
export const Aura = z.object({ name: z.string().max(200), feet: z.number().int().min(5).max(500), for: For, color: Colour, /** Always there (a paladin's): drawn so that it's no trouble. */ quiet: z.boolean().optional(), /** Its foes' speed is halved in it. */ halves: z.boolean().optional() });
export type Aura = z.infer<typeof Aura>;
export const Within = z.object({ name: z.string().max(200), color: Colour });
export type Within = z.infer<typeof Within>;
/** None said: a character's everyone, a monster's the DM alone. */
export const auraTo = (t: { character?: string | null | undefined; aura?: AuraTo | undefined }): AuraTo => t.aura ?? (t.character ? "all" : "dm");

type Kind = [name: string, feet: number, whom: Aura["for"], color: string];
/** Spells that stay centred on their caster and move along (not those that stay where they were cast: Globe of Invulnerability, Tiny Hut). */
const SPELLS: Record<string, Kind> = {
  "spirit-guardians": ["Spirit Guardians", 15, "foes", "#ffd873"],
  "aura-of-life": ["Aura of Life", 30, "allies", "#7ee0a1"],
  "aura-of-purity": ["Aura of Purity", 30, "allies", "#a8e6ff"],
  "aura-of-vitality": ["Aura of Vitality", 30, "allies", "#8df0b5"],
  "crusaders-mantle": ["Crusader's Mantle", 30, "allies", "#ffcf5c"],
  "holy-aura": ["Holy Aura", 30, "allies", "#fff0a8"],
  "circle-of-power": ["Circle of Power", 30, "allies", "#b9a7ff"],
  "pass-without-trace": ["Pass without Trace", 30, "allies", "#86a894"],
  "antilife-shell": ["Antilife Shell", 10, "all", "#9bd17a"],
  "antimagic-field": ["Antimagic Field", 10, "all", "#8fa3c8"],
  "spirit-shroud": ["Spirit Shroud", 10, "foes", "#b7c9ff"],
  "investiture-of-flame": ["Investiture of Flame", 5, "all", "#ff8a4c"],
  "investiture-of-ice": ["Investiture of Ice", 10, "all", "#9fdcff"],
  "warding-wind": ["Warding Wind", 10, "all", "#cfe8ee"],
};
/** What's switched on for a while. */
const TOGGLES: Record<string, Kind> = {
  "twilight-sanctuary": ["Twilight Sanctuary", 30, "allies", "#9c8bff"],
  "holy-nimbus": ["Holy Nimbus", 30, "foes", "#ffe9a0"],
  countercharm: ["Countercharm", 30, "allies", "#ff9ed8"],
};
/** Features on by themselves; their reach is in the companion's own words for them, which know the level. */
const FEATURES: Record<string, [whom: Aura["for"], color: string, feet?: number]> = {
  "feature:aura-of-protection": ["allies", "#f2c14e"],
  "feature:aura-of-courage": ["allies", "#f2c14e"],
  "feature:aura-of-devotion": ["allies", "#f2c14e"],
  "feature:oath-of-the-ancients-aura-of-warding": ["allies", "#f2c14e"],
  "feature:oath-of-the-watchers-aura-of-the-sentinel": ["allies", "#f2c14e"],
  "feature:oath-of-redemption-aura-of-the-guardian": ["allies", "#f2c14e"],
  "feature:oath-of-glory-aura-of-alacrity": ["allies", "#f2c14e", 5],
  "feature:oath-of-conquest-aura-of-conquest": ["foes", "#c98bff"],
  "feature:path-of-the-storm-herald-storm-aura": ["all", "#7fb8ff"],
  "feature:path-of-the-totem-warrior-totem-spirit-wolf": ["foes", "#c9b48f", 5],
  "feature:path-of-the-totem-warrior-attunement-bear": ["foes", "#c9b48f", 5],
};
const slug = (s: string) => s.replace(/^(spell|effect):/, "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** "An affected creature's speed is halved in the area." */
const HALVES = new Set(["Spirit Guardians"]);
const made = ([name, feet, whom, color]: Kind): Aura => ({ name, feet, for: whom, color, ...(HALVES.has(name) ? { halves: true } : {}) });

/** By the names (or ids) of the spells on it that are its own: a monster's effects, what it concentrates on. */
export function aurasOfSpells(spells: readonly (string | undefined)[]): Aura[] {
  return [...new Set(spells.flatMap((s) => (s ? [slug(s)] : [])))].flatMap((s) => (SPELLS[s] ? [made(SPELLS[s]!)] : []));
}
/** A character's. `effects`: those on its sheet, by id; one that needs concentration is its own only while it holds it (else it's a friend's, cast on it). */
export function aurasOf(c: { concentration?: string | undefined; effects: readonly { id: string; concentration: boolean }[]; toggles: readonly string[]; features: readonly { id: string; name: string; active: boolean; reminders: readonly string[] }[]; /** Its paladin level. */ paladin?: number }): Aura[] {
  const out: Aura[] = [];
  for (const f of c.features) {
    const is = FEATURES[f.id];
    if (!is || !f.active) continue;
    const [whom, color, own] = is;
    const said = own ? (f.id.endsWith("alacrity") && (c.paladin ?? 0) >= 18 ? 10 : own) : Number(/(\d+)[- ]ft/.exec(f.reminders.join(" "))?.[1]);
    if (!(said >= 5)) continue;
    // A paladin's go together: one circle, with all their names.
    const same = out.find((a) => a.feet === said && a.for === whom && a.color === color);
    if (same) same.name += ` · ${f.name}`;
    else out.push({ name: f.name, feet: said, for: whom, color, quiet: true });
  }
  return [...out, ...c.toggles.flatMap((t) => (TOGGLES[t] ? [made(TOGGLES[t]!)] : [])), ...aurasOfSpells([c.concentration, ...c.effects.flatMap((e) => (e.concentration || !e.id.startsWith("effect:") ? [] : [e.id]))])];
}

export interface Standing {
  id: string;
  name?: string | undefined;
  x: number;
  y: number;
  size: number;
  height?: number | undefined;
  side?: "hero" | "foe" | undefined;
  /** Dead or out: an aura is nothing to it. */
  down?: boolean | undefined;
  auras?: readonly Aura[] | undefined;
}
const concerns = (a: Aura, bearer: Standing, t: Standing) => t.id !== bearer.id && !t.down && (a.for === "all" || (!!t.side && !!bearer.side && (t.side === bearer.side) === (a.for === "allies")));
/** Those an aura is for who stand in it: at least half in its circle, or as near as that by the squares, however those are counted here. */
export function inAura(a: Aura, bearer: Standing, all: readonly Standing[], grid: Grid, how: Diagonals): string[] {
  const near = all.filter((t) => t.id === bearer.id || concerns(a, bearer, t));
  const spot = ({ x, y, size, height }: Standing) => ({ x, y, size, ...(height ? { height } : {}) });
  return touched({ shape: "sphere", size: a.feet, x: bearer.x, y: bearer.y, on: bearer.id }, near, grid.size).flatMap((t) => (!t.own && (t.how === "in" || (t.how === "edge" && grid.type !== "none" && measure(grid, how, [spot(bearer), spot(near.find((n) => n.id === t.id)!)]).whole <= a.feet)) ? [t.id] : []));
}
/** Those it's for who'd be in it if they weren't so high above or so far below: how many feet from its bearer. */
export function pastAura(a: Aura, bearer: Standing, all: readonly Standing[], cell: number): { id: string; up: number }[] {
  const near = all.filter((t) => t.id === bearer.id || concerns(a, bearer, t));
  return touched({ shape: "sphere", size: a.feet, x: bearer.x, y: bearer.y, on: bearer.id }, near, cell).flatMap((t) => (!t.own && t.how === "past" ? [{ id: t.id, up: (near.find((n) => n.id === t.id)!.height ?? 0) - (bearer.height ?? 0) }] : []));
}
/** By token: the auras it stands in that are for it, once each by name. */
export function within(all: readonly Standing[], grid: Grid, how: Diagonals): Record<string, Within[]> {
  const out: Record<string, Within[]> = {};
  for (const bearer of all)
    for (const a of bearer.auras ?? [])
      for (const id of inAura(a, bearer, all, grid, how)) if (!out[id]?.some((w) => bare(w.name) === a.name)) (out[id] ??= []).push({ name: ofWhom(a.name, bearer.name).slice(0, 200), color: a.color });
  return out;
}

/** The aura that halves a creature's speed at a place, by its name (none: it goes there as it would). */
export function halvedBy(all: readonly Standing[], who: string, grid: Grid, how: Diagonals): (at: { x: number; y: number; height?: number | undefined }) => boolean {
  const own = all.find((t) => t.id === who);
  const by = own ? all.flatMap((t) => (t.auras ?? []).flatMap((a) => (a.halves && concerns(a, t, own) ? [{ a, t }] : []))) : [];
  return ({ x, y, height }) => by.some(({ a, t }) => inAura(a, t, [t, { ...own!, x, y, height }], grid, how).length > 0);
}

/** Aura of Protection: what it adds to this one's saves, the best there is (several don't add up), and whose it is. */
export function guardOf(id: string, all: readonly Standing[], tokens: readonly { id: string; name: string; numbers?: { guard?: number } | undefined }[], grid: Grid, how: Diagonals): { bonus: number; name: string } | undefined {
  return all
    .flatMap((s) => {
      const t = tokens.find((x) => x.id === s.id);
      const aura = t?.numbers?.guard && s.auras?.find((a) => a.name.split(" · ").includes("Aura of Protection"));
      return aura && inAura(aura, s, all, grid, how).includes(id) ? [{ bonus: t!.numbers!.guard!, name: `${t!.name}'s Aura of Protection` }] : [];
    })
    .sort((a, b) => b.bonus - a.bonus)[0];
}

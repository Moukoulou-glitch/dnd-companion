/**
 * E8: what's seen on the map when something happens in the companion: an arrow, a fireball, a blade, a healing light.
 * Here: what each looks like, by its spell or its damage. Drawn by `FxLayer`; nothing here says a number.
 */
import { z } from "zod";

export const LOOKS = ["fire", "cold", "lightning", "thunder", "acid", "poison", "necrotic", "radiant", "force", "psychic", "nature", "dark", "heal", "ward", "magic", "arrow", "blade", "moon"] as const;
export const Look = z.enum(LOOKS);
export type Look = z.infer<typeof Look>;
/** Its main colour, and the brighter one at its heart. */
export const COLORS: Record<Look, [number, number]> = {
  fire: [0xff6a1f, 0xffe08a],
  cold: [0x6fc7ff, 0xf0fbff],
  lightning: [0x6f9dff, 0xf4f8ff],
  thunder: [0x9db4d8, 0xffffff],
  acid: [0x9be02f, 0xeaffa0],
  poison: [0x5fae3c, 0xc8f08a],
  necrotic: [0x5d8a5a, 0xc7ffd0],
  radiant: [0xffd45e, 0xfffbe0],
  force: [0xb07cff, 0xf4eaff],
  psychic: [0xff6fc4, 0xffe3f6],
  nature: [0x6f9b3f, 0xd8efa0],
  dark: [0x3b2a5c, 0x8a6bd0],
  heal: [0x7dffb0, 0xfaffd8],
  ward: [0x7fc4ff, 0xffffff],
  magic: [0x9a8cff, 0xffffff],
  arrow: [0xe9dcc0, 0xffffff],
  blade: [0xe8eef8, 0xffffff],
  moon: [0x9db8f2, 0xf2f6ff],
};

const Num = z.number().finite();
const Point = z.object({ x: Num, y: Num });
export const Mark = Point.extend({ size: Num, /** It missed, or its save was made. */ off: z.boolean().optional() });
export type Mark = z.infer<typeof Mark>;
/**
 * `bolt`: from one to another. `strike`: a blow beside it. `burst`: a spell goes off over some (or in `area`).
 * `land`: what came of a save, on one. `cast`: a spell cast, on its caster. `power`: a feature or an item used, on
 * who used it, in its `style`. `sneak`, `smite`: the damage of such a hit, as grand as its `tier`.
 */
export const Fx = z.object({
  /** Those of one spell share it: they're drawn as one. */
  group: z.string().max(300),
  act: z.enum(["bolt", "strike", "burst", "land", "cast", "power", "sneak", "smite"]),
  look: Look,
  from: Mark.optional(),
  to: Mark.optional(),
  shape: z.enum(["sphere", "cone", "line", "each"]).optional(),
  /** In map pixels: a sphere's radius, a cone's or a line's length. */
  reach: Num.optional(),
  place: Point.optional(),
  /** How many at once (darts). */
  many: z.number().int().min(1).max(12).optional(),
  style: z.enum(["speed", "rage", "wings", "ward", "holy", "shadow", "blade", "arcane"]).optional(),
  tier: z.number().int().min(1).max(7).optional(),
  /** A natural 20, a natural 1. */
  crit: z.boolean().optional(),
  fumble: z.boolean().optional(),
});
export type Fx = z.infer<typeof Fx>;

interface Known {
  look: Look;
  /** A burst's shape and its feet, when it has one. */
  shape?: "sphere" | "cone" | "line" | "each";
  feet?: number;
  /** Round its caster. */
  self?: boolean;
}
/** By a spell's id without "spell:", or a feature's name: whichever comes first. */
const KNOWN: [RegExp, Known][] = [
  [/^(delayed-blast-)?fireball/, { look: "fire", shape: "sphere", feet: 20 }],
  [/^flame-strike/, { look: "fire", shape: "sphere", feet: 10 }],
  [/^burning-hands/, { look: "fire", shape: "cone", feet: 15 }],
  [/^aganazzar/, { look: "fire", shape: "line", feet: 30 }],
  [/^meteor-swarm/, { look: "fire", shape: "sphere", feet: 40 }],
  [/^(ice-storm|snilloc)/, { look: "cold", shape: "sphere", feet: 20 }],
  [/^cone-of-cold/, { look: "cold", shape: "cone", feet: 60 }],
  [/^sleet-storm|^freezing-sphere/, { look: "cold", shape: "sphere", feet: 40 }],
  [/^lightning-bolt/, { look: "lightning", shape: "line", feet: 100 }],
  [/^(call-lightning|witch-bolt|chain-lightning|lightning-lure|shocking-grasp)/, { look: "lightning", shape: "each" }],
  [/^thunderwave/, { look: "thunder", shape: "sphere", feet: 15, self: true }],
  [/^thunderclap/, { look: "thunder", shape: "sphere", feet: 5, self: true }],
  [/^destructive-wave/, { look: "thunder", shape: "sphere", feet: 30, self: true }],
  [/^word-of-radiance/, { look: "radiant", shape: "sphere", feet: 5, self: true }],
  [/^shatter/, { look: "thunder", shape: "sphere", feet: 10 }],
  [/^(vitriolic|acid-splash)/, { look: "acid", shape: "sphere", feet: 10 }],
  [/^(cloudkill|stinking-cloud)/, { look: "poison", shape: "sphere", feet: 20 }],
  [/^(circle-of-death|blight|inflict|toll-the-dead|harm|finger-of-death|vampiric|chill-touch|hunger-of)/, { look: "necrotic" }],
  [/^moonbeam/, { look: "moon" }],
  [/^(sacred-flame|guiding-bolt|spirit-guardians|dawn|sunbeam|sunburst|divine-|turn-undead|channel-divinity)/, { look: "radiant" }],
  [/^(magic-missile|eldritch-blast|disintegrate|spiritual-weapon|bigby)/, { look: "force" }],
  [/^synaptic-static/, { look: "psychic", shape: "sphere", feet: 20 }],
  [/^(mind-sliver|dissonant|vicious-mockery|phantasmal|tasha|hideous-laughter|confusion|fear|command|hold-|charm|suggestion|sleep|bane|hypnotic|slow|dominate|hex)/, { look: "psychic" }],
  [/^(entangle|spike-growth|plant-growth|ensnaring|thorn-whip|web|grasping|black-tentacles|faerie-fire|goodberry|barkskin|call-)/, { look: "nature" }],
  [/^(darkness|shadow|maddening)/, { look: "dark" }],
  [/(^|-)(cure|heal|healing|revivify|raise-dead|resurrection|restoration|regenerate|aid|lay-on-hands|goodberry|spare-the-dying)(-|$)/, { look: "heal" }],
  [/^(shield|mage-armor|sanctuary|protection|ward|counterspell|absorb|stoneskin|armor-of|globe|warding|death-ward|bless|heroism|shield-of-faith|blur|mirror-image|blade-ward|resistance)/, { look: "ward" }],
  [/^(fire|flame|flaming|produce-flame|scorch|hellish|heat|immolation|green-flame)/, { look: "fire" }],
  [/^(ray-of-frost|frost|ice|chromatic)/, { look: "cold" }],
  [/^poison/, { look: "poison" }],
];
const OF_TYPE = new Set<string>(["fire", "cold", "lightning", "thunder", "acid", "poison", "necrotic", "radiant", "force", "psychic"]);
/** "Fire Breath (Recharge 5–6)" → "fire-breath-recharge-5-6". */
const slug = (s: string) => s.toLowerCase().replace(/^spell:/, "").replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");

/** What an attack, a save or a spell looks like. */
export function lookOf(s: { what?: string | undefined; spell?: string | undefined; types?: readonly string[] | undefined; ranged?: boolean | undefined; melee?: boolean | undefined }): Known {
  const names = [s.spell, s.what].flatMap((n) => (n ? [slug(n)] : []));
  const known = names.flatMap((n) => KNOWN.find(([r]) => r.test(n))?.[1] ?? [])[0];
  const type = s.types?.find((t) => OF_TYPE.has(t)) as Look | undefined;
  // A chromatic orb or a dragon's breath is what its damage says.
  const said = type ?? (names.some((n) => /breath/.test(n)) ? (names.flatMap((n) => [...OF_TYPE].filter((t) => n.includes(t)))[0] as Look | undefined) : undefined);
  const breath = names.some((n) => /breath/.test(n)) ? { shape: "cone" as const } : {};
  if (known || said) return { ...known, look: said ?? known!.look, ...breath };
  if (names.length && s.spell) return { look: "magic" };
  if (s.ranged) return { look: "arrow" };
  if (s.melee) return { look: "blade" };
  return { look: "magic", ...breath };
}

const POWERS: [RegExp, NonNullable<Fx["style"]>, Look][] = [
  [/speed|haste|swift|step-of-the-wind|feline|surge|dash|alacrity/, "speed", "magic"],
  [/^rage|raging|frenz|reckless|fighting-spirit|might|dread|lordly/, "rage", "fire"],
  [/flame-tongue/, "blade", "fire"],
  [/wing|flight|fly/, "wings", "ward"],
  [/shadow|hidden|hide|umbral|whisper|cloak|night|shroud|veil|misty|ghost|hexblade|escape/, "shadow", "dark"],
  [/sacred|holy|nimbus|corona|avenging|vow|radian|emissary|twilight|legend|divin|celestial|channel/, "holy", "radiant"],
  [/shield|ward|dodg|defen|armor|invulner|bulwark|parry|shell|warding|animated/, "ward", "ward"],
  [/blade|sword|maul|weapon|oathbow|kensei|arms-of|strike|smite/, "blade", "blade"],
];
/** How a feature or an item looks as it's used, by its id or name. */
export function powerOf(what: string): { style: NonNullable<Fx["style"]>; look: Look } {
  const s = slug(what);
  const hit = POWERS.find(([r]) => r.test(s));
  return hit ? { style: hit[1], look: hit[2] } : { style: "arcane", look: "magic" };
}

/** One being shown, from `at` on. */
export interface Playing extends Fx {
  at: number;
  /** All a burst goes over. */
  over: Mark[];
}
/** Those of one spell come one by one: so long it waits for the rest. */
export const GATHER_MS = 280;
/** So long the same spell's stragglers are part of what was shown. */
const LATE_MS = 2500;
/** At most this many at once: the oldest give way. */
export const PLAYING_MAX = 24;
/** With one more to show. */
export function gather(all: readonly Playing[], fx: Fx, now: number): Playing[] {
  if (fx.act === "burst") {
    const i = all.findIndex((p) => p.act === "burst" && p.group === fx.group && now - p.at < LATE_MS);
    const had = all[i];
    if (had) return now > had.at || !fx.to ? [...all] : all.map((p, j) => (j === i ? { ...p, over: [...p.over, fx.to!] } : p));
  }
  const next: Playing = { ...fx, at: now + (fx.act === "burst" ? GATHER_MS : 0), over: fx.act === "burst" && fx.to ? [fx.to] : [] };
  return [...all, next].slice(-PLAYING_MAX);
}
/** Where a burst goes off and how far: its own place, or the middle of those it's over, no wider than it is. */
export function spanOf(p: Pick<Playing, "over" | "reach" | "place">, cell: number): { x: number; y: number; r: number } {
  const n = p.over.length || 1;
  const { x, y } = p.place ?? { x: p.over.reduce((s, o) => s + o.x, 0) / n, y: p.over.reduce((s, o) => s + o.y, 0) / n };
  const r = p.place && p.reach ? p.reach : Math.min(p.reach ?? Infinity, Math.max(cell * 1.5, ...p.over.map((o) => Math.hypot(o.x - x, o.y - y) + (o.size * cell) / 2 + cell * 0.4)));
  return { x, y, r };
}

/** Longer ago than this, a page that slept only now hears of it: it's not shown. */
const FRESH_MS = 2 * 60_000;
/** What everyone does each turn is no news, but for these. */
const SEEN_COMMON = /^common-(dodge|dash|disengage|hide)/;
/** What's new in a sheet's log to be seen on the map: a spell cast, hit points back, a feature or an item used. */
export function deeds(was: readonly unknown[], is: readonly unknown[], now: number): { id: string; spell?: string; act?: string }[] {
  type Op = { id?: string; type?: string; at?: string; payload?: { spell?: string; amount?: number; companion?: string; failed?: boolean; action?: string; name?: string; on?: boolean } };
  const had = new Set((was as Op[]).map((o) => o.id));
  return (is as Op[]).flatMap((o) => {
    if (!o.id || had.has(o.id) || !(Math.abs(now - parseInt(o.at ?? "", 10)) < FRESH_MS)) return [];
    if (o.type === "castSpell" && o.payload?.spell && !o.payload.failed) return [{ id: o.id, spell: o.payload.spell }];
    if (o.type === "useAction" && o.payload?.action && (!o.payload.action.startsWith("common-") || SEEN_COMMON.test(o.payload.action))) return [{ id: o.id, act: o.payload.action.slice(0, 100) }];
    if (o.type === "toggle" && o.payload?.on && o.payload.name && !o.payload.name.endsWith("-off")) return [{ id: o.id, act: o.payload.name.slice(0, 100) }];
    if (o.type === "useItem") return [{ id: o.id, act: "item" }];
    return o.type === "heal" && o.payload?.amount && !o.payload.companion ? [{ id: o.id }] : [];
  });
}

// ---- What stays ----

/** How an aura with no way of its own stirs: gently, by its name. */
export type Stirs = "motes" | "stars" | "wind" | "mist" | "runes";
export function stirsAs(name: string): Stirs {
  const s = name.toLowerCase();
  if (/twilight|night|star/.test(s)) return "stars";
  if (/wind|storm|alacrity/.test(s)) return "wind";
  if (/trace|conquest|dread|shroud|wolf|bear/.test(s)) return "mist";
  return /antimagic|circle of power|antilife|warding|sentinel/.test(s) ? "runes" : "motes";
}

export const STAYS = ["cloud", "fire", "tentacles", "web", "storm", "spirits", "light", "murk", "growth", "blades"] as const;
export type Stays = (typeof STAYS)[number];
const LASTING: [RegExp, Stays, Look][] = [
  [/stinking|cloudkill|fog|poison.*(cloud|gas)|incendiary|smoke|mist/, "cloud", "poison"],
  [/tentacle|hunger of/, "tentacles", "dark"],
  [/\bweb/, "web", "ward"],
  [/spirit guardians|spirit shroud/, "spirits", "radiant"],
  [/sleet|ice storm|storm of vengeance|snow|blizzard/, "storm", "cold"],
  [/fire|flam|lava|burn|immolat/, "fire", "fire"],
  [/moonbeam/, "light", "moon"],
  [/dawn|sunbeam|daylight|consecrat|hallow|holy/, "light", "radiant"],
  [/darkness/, "murk", "dark"],
  [/cloud of daggers|blade barrier/, "blades", "blade"],
  [/entangle|spike growth|plant growth|thorn|vine/, "growth", "nature"],
];
/** How an area moves while it's there, by its name (none: it lies still, as it always has). */
export function staysAs(label: string | undefined): { as: Stays; look: Look } | undefined {
  const s = label?.toLowerCase();
  const hit = s && LASTING.find(([r]) => r.test(s));
  if (!hit) return undefined;
  const look = /fog|smoke|mist/.test(s) ? "thunder" : /incendiary/.test(s) ? "fire" : hit[2];
  return { as: hit[1], look };
}

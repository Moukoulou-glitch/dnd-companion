import { sentientOf } from "./sentient";
import type { Character } from "@dnd/schema";
import { CD_LOOKS, HERITAGE_LEVEL, HERITAGE_LOOKS } from "./divinity";
import type { RollRecord } from "../rolls";
import { CHARMED, DAMAGE_FX, FORM_FX, STATE_ONGOING, damageKey } from "./looks";
import { alignmentSide, spellFxOf, type SpellPhase } from "./spells";
import { genLook, type GenLook, type SpellInfo } from "./generated";
import { featureLook, type FeatureInfo } from "./features";
import type { MomentMotif } from "./Moments";
import { FEAT_LOOKS, featFor } from "./featureLooks";

/** The feature a recorded use belongs to (fx/features.ts featureFor, on the live sheet); undefined: no look. */
export type FeatureLookup = (type: string, payload: unknown) => FeatureInfo | undefined;

/** Looks a spell up for its generated effect (fx/generated.ts); undefined: the older generic circle. */
export type SpellLookup = (spell: string) => SpellInfo | undefined;

/**
 * Which flourish a confirmed change or roll earns. Pure: it only compares the
 * character before and after a recorded operation (or reads a saved roll), and
 * never changes anything. The app calls it from the "dnd-op" and "dnd-roll"
 * events, which fire once per live action, never on load, replay or redraw.
 */
export type FxEvent =
  | { kind: "crit" }
  | { kind: "fumble" }
  | { kind: "heal"; amount: number }
  /** Healing under Beacon of Hope: the maximum, in emerald and gold (on you, or on a companion or summoned creature: `other`). */
  | { kind: "beacon-heal"; amount: number; other?: string }
  | { kind: "temp"; amount: number }
  /** Damage that never reached you: "prevented" (none got through), "reduced" (less than dealt), "absorbed" (temporary HP took it). */
  | { kind: "defend"; how: "prevented" | "reduced" | "absorbed"; amount: number }
  | { kind: "cast"; school?: string }
  /** Sneak Attack on a damage roll: the hit's total damage picks the tier (1–10 up to 101 and more). */
  | { kind: "sneak"; total?: number }
  /** A sentient weapon's attack (Blackrazor, Whelm…): its look and its line, by outcome; "devour" for Blackrazor's soul. */
  | { kind: "sentient"; weapon: string; outcome: "hit" | "crit" | "miss" | "devour" }
  /** Tattoo of Last Hope: you'd have dropped to 0, and a phoenix rises. */
  | { kind: "last-hope"; hp: number }
  /** A weapon's natural 20 (Sword of Sharpness, Vicious, Life Stealing, Mace of Smiting), or its second 20 ("sever": a limb). */
  | { kind: "twenty"; motif: "sharp" | "vicious" | "drain" | "smite" | "edge" | "sever" | "tide"; label: string }
  /** Destructive Wrath: the storm answers (its lightning and thunder dice at their maximum). */
  | { kind: "wrath" }
  /** A natural 20 for a character who is mostly a Twilight cleric: the die becomes a starry shadow and vanishes. */
  | { kind: "twilight20" }
  /** Corpse Slayer's critical hit: the grave cracks open; with a Divine Smite on its damage, radiance burns the dead away. */
  | { kind: "corpse"; smite: boolean }
  /** The Battleaxe of Regina Lapsa's critical hit: the axe falls, its silver edge bites, black feathers burst. */
  | { kind: "lapsa" }
  /** A rest finished: a campfire and an hour's sand (short); night passing into dawn (long). `count`: short rests since the long one. */
  | { kind: "rest"; long: boolean; count?: number }
  /** Favored by the Gods: a failed save or a miss, and the gods add 2d4 (the amount). */
  | { kind: "favored"; amount: number }
  /** Floar (Circle of the Heammer): the Methic flame lights; with Zenith, a sun rises in it too. */
  | { kind: "floar"; radiant: boolean; zenith: boolean }
  /** Theros: a phenomenon over the land, for so many days. */
  | { kind: "theros"; phenomenon: string; days?: number }
  /** Zone of Truth cast (or put on you): a celestial voice speaks the table's words. */
  | { kind: "truth" }
  /** Channel Divinity: Preserve Life, a waterfall rising upward. */
  | { kind: "preserve-life" }
  /** Fey Step, by the eladrin's season (Slumberfall, Nocter, Titanspring, Heammer). */
  | { kind: "fey-step"; season?: string; reaction?: boolean }
  /** A Channel Divinity option used (its own sigil, symbol and motion: fx/divinity.ts). */
  | { kind: "divinity"; action: string }
  /** A heritage feature (homebrew, 10th level): its look, its name, and the season for Unbridled Seasons. */
  | { kind: "heritage"; motif: "stone" | "ascend" | "seasons" | "adama"; label: string; season?: string }
  | { kind: "concentration"; kept: boolean }
  | { kind: "death-save"; result: "success" | "failure"; final: boolean }
  | { kind: "inspiration"; gained: boolean }
  | { kind: "level-up"; level: number }
  /** A phase of a spell with its own look (fx/spells.ts). */
  | { kind: "spell"; spell: string; phase: SpellPhase; mode?: string }
  /** Flurry of Blows used (its ki spent): the afterimages; each strike's own impact comes from its hit. */
  | { kind: "flurry" }
  /** Way of Mercy, when the feature is actually used (Hand of Healing's or Hand of Harm's ki spent). */
  | { kind: "mercy"; hand: "healing" | "harm" }
  /** Reckless Attack taken on an attack roll (a streak); "hit" when that attack is called a hit. */
  | { kind: "reckless"; hit: boolean }
  /** An unarmed strike the player marked as a hit, a critical hit or a miss. */
  | { kind: "unarmed"; result: "hit" | "crit" | "miss" }
  /** A damage roll's main damage type (the one with the most damage). */
  | { kind: "damage-type"; type: string }
  /** Typed damage that got through to you (none of it stopped). */
  | { kind: "hurt"; type: string; amount: number }
  /** The Charmed condition put on you. */
  | { kind: "charmed" }
  /** A transformation started (Necrotic Shroud, Form of Dread): by the state the feature turns on. */
  | { kind: "form"; form: string }
  /** A spell with no hand-made look: its generated one (fx/generated.ts), by level, school, damage and shape. */
  | { kind: "gen"; g: GenLook }
  /** Sending: the message's words, once it's sent. */
  | { kind: "sending"; words: string[]; incoming?: boolean }
  /** A class or subclass feature with a look of its own (fx/featureLooks.ts), grander the higher its level. */
  | { kind: "feat-look"; action: string; level?: number; from?: string }
  /** A class moment (fx/Moments.tsx): Portent foretold or used, Arcane Recovery, Second Wind, Action Surge, Divine Sense, Lay on Hands, Charm of Sunlight. */
  | { kind: "moment"; motif: MomentMotif; values?: number[]; amount?: number; joined?: boolean };

/** Features with a class moment of their own, by action id. */
export const MOMENT_ACTIONS: Record<string, MomentMotif> = {
  "second-wind": "second-wind",
  "action-surge": "action-surge",
  "arcane-recovery": "arcane-recovery",
  "divine-sense": "divine-sense",
  "lay-on-hands": "lay-on-hands",
  "charm-of-sunlight": "sunlight",
  "charm-of-sunlight-join": "sunlight",
};

const CORPSE = /Corpse Slayer/i;
const LAPSA = /Regina Lapsa/i;

/** A saved roll: crit and natural 1 on attack rolls only; Sneak Attack when its dice are in the damage. */
/** Most of the character's levels are Twilight cleric levels. */
export function mostlyTwilight(c: Character | undefined): boolean {
  if (!c?.classes?.length) return false;
  const total = c.classes.reduce((t, x) => t + x.level, 0);
  const tw = c.classes.find((x) => x.class === "class:cleric" && /twilight/.test(x.subclass ?? ""))?.level ?? 0;
  return tw * 2 > total;
}

export function rollFx(r: RollRecord, c?: Character, info?: SpellLookup): FxEvent[] {
  // Any natural 20 of a Twilight cleric: the starry shadow (before the crit's own look).
  const twilight: FxEvent[] = r.kind === "d20" && r.natural === 20 && mostlyTwilight(c) ? [{ kind: "twilight20" }] : [];
  if (twilight.length && !r.attack) return twilight;
  if (r.kind === "d20") {
    if (!r.attack) return [];
    const reckless: FxEvent[] = r.options?.includes(RECKLESS) ? [{ kind: "reckless", hit: false }] : [];
    // The roll's own crit flag: a natural 20, or the crit range a feature gives (Champion's 19).
    // Corpse Slayer has its own critical hit.
    if (r.crit) return [...twilight, ...reckless, CORPSE.test(r.title) ? { kind: "corpse", smite: false } : LAPSA.test(r.title) ? { kind: "lapsa" } : { kind: "crit" }];
    if (r.natural === 1) return [...reckless, { kind: "fumble" }];
    return reckless;
  }
  const out: FxEvent[] = r.lines.some((l) => /sneak attack/i.test(l.source) && l.detail !== "") ? [{ kind: "sneak", total: r.total }] : [];
  if (r.twenty) out.unshift({ kind: "twenty", motif: r.twenty.motif, label: r.twenty.label });
  if (r.options?.includes("Destructive Wrath")) out.unshift({ kind: "wrath" });
  // Corpse Slayer's critical damage with a Divine Smite on it.
  if (CORPSE.test(r.title) && /\(critical\)/.test(r.title) && (r.options ?? []).some((o) => /^Divine Smite/.test(o))) out.unshift({ kind: "corpse", smite: true });
  // A spell's damage: right after casting it resolves; from the concentration chip it's a later use.
  const phase: SpellPhase = r.again ? "again" : "resolve";
  // Its damage type changed (Transmuted Spell: Fireball as thunder): the spell's own look is for its own type, so the
  // generated one plays, in the colour of the type rolled.
  const own = r.spell ? info?.(r.spell)?.damage?.type : undefined;
  const retyped = !!own && !!r.byType && Object.keys(r.byType).length > 0 && !Object.keys(r.byType).some((k) => damageKey(k) === damageKey(own));
  const sdef = retyped ? undefined : spellFxOf(r.spell);
  if (r.spell && sdef?.[phase]) {
    const mode = sdef.byAlignment ? alignmentSide(c?.alignment) : undefined;
    out.push({ kind: "spell", spell: r.spell, phase, ...(mode ? { mode } : {}) });
    // The damage type the player picked (Spirit Guardians: radiant or necrotic) plays too.
    const type = sdef.withDamageType ? mainType(r) : undefined;
    if (type) out.push({ kind: "damage-type", type });
  }
  // A spell with no hand-made look at all: its generated impact, in the colour of the damage rolled (it says the type too).
  const gi = r.spell && !sdef ? info?.(r.spell) : undefined;
  if (gi) {
    const t = mainType(r);
    out.push({ kind: "gen", g: genLook(gi, phase, t ? { type: t } : {}) });
  }
  // The damage type's look, only when nothing else plays on this roll (a spell's own look or Sneak Attack say more).
  if (!out.length) {
    const type = mainType(r);
    if (type) out.push({ kind: "damage-type", type });
  }
  return out;
}

/** The damage type with the most damage in a roll (the first one on a tie); undefined when none has a look. */
export function mainType(r: RollRecord): string | undefined {
  let best: { key: string; n: number } | undefined;
  for (const [label, n] of Object.entries(r.byType ?? {})) {
    const key = damageKey(label);
    if (key && n > 0 && (!best || n > best.n)) best = { key, n };
  }
  // Your own dice entered as a total: no split by type, so the weapon's (first) type.
  return best?.key ?? (r.physical ? damageKey(r.mainType) : undefined);
}

const level = (c: Character) => c.classes.reduce((t, k) => t + k.level, 0);

/** A recorded operation: what actually changed. `school` looks a spell's school up (never guessed from its name). */
export function opFx(type: string, payload: unknown, before: Character, after: Character, school?: (spell: string) => string | undefined, info?: SpellLookup, feature?: FeatureLookup): FxEvent[] {
  const out: FxEvent[] = [];
  const p = (payload ?? {}) as Record<string, unknown>;
  // Circle of the Heammer: Floar's flame (and Zenith's sun from 14th level), Theros' phenomenon.
  if (type === "useAction" && p.action === "floar") {
    const druid = after.classes?.find((x) => x.class === "class:druid");
    out.push({ kind: "floar", radiant: p.choice === "Radiant", zenith: !!druid && druid.level >= 14 && druid.subclass === "subclass:circle-of-the-heammer" });
  }
  // Zone of Truth: cast by you, or its tag put on you (someone else's).
  if ((type === "castSpell" && p.spell === "spell:zone-of-truth") || (type === "addEffect" && p.effect === "other:zone-of-truth")) out.push({ kind: "truth" });
  if (type === "useAction" && p.action === "preserve-life") out.push({ kind: "preserve-life" });
  if (type === "rest") out.push(p.kind === "long" ? { kind: "rest", long: true } : { kind: "rest", long: false, count: after.shortRests ?? 1 });
  // Tattoo of Last Hope: its once-a-dawn use spent by damage.
  if (type === "damage" && (after.resourcesUsed?.["tattoo-last-hope"] ?? 0) > (before.resourcesUsed?.["tattoo-last-hope"] ?? 0)) out.push({ kind: "last-hope", hp: after.hp.current });
  // Blackrazor devours a soul.
  if (type === "useAction" && p.action === "blackrazor-devour" && !p.free) out.push({ kind: "sentient", weapon: "item:blackrazor", outcome: "devour" });
  const season = after.choices?.["race:eladrin"]?.season?.[0];
  if (type === "useAction" && (p.action === "fey-step" || p.action === "fey-step-reaction"))
    out.push({ kind: "fey-step", ...(typeof season === "string" ? { season } : {}), ...(p.action === "fey-step-reaction" ? { reaction: true } : {}) });
  // Channel Divinity: each option its own look.
  if (type === "useAction" && typeof p.action === "string" && CD_LOOKS[p.action] && !p.free) out.push({ kind: "divinity", action: p.action });
  // Heritage features: a stored Thinking Stone spell, a season's spell, Adama spent, and the features arriving at 10th level.
  if (type === "castSpell" && p.list === "thinking-stone") out.push({ kind: "heritage", motif: "stone", label: "Thinking Stone" });
  if (type === "castSpell" && p.list === "unbridled-seasons")
    out.push({ kind: "heritage", motif: "seasons", label: `Unbridled Seasons${typeof season === "string" ? ` · ${season}` : ""}`, ...(typeof season === "string" ? { season } : {}) });
  if (type === "spendResource" && p.resource === "adama") out.push({ kind: "heritage", motif: "adama", label: "Adama · two wholes" });
  const heritage = HERITAGE_LOOKS[after.race];
  const lvl = (ch: Character) => (ch.classes ?? []).reduce((t, x) => t + x.level, 0);
  if (type === "levelUp" && heritage && lvl(before) < HERITAGE_LEVEL && lvl(after) >= HERITAGE_LEVEL)
    out.push({ kind: "heritage", motif: heritage.motif, label: `Heritage: ${heritage.name}`, ...(heritage.motif === "seasons" && typeof season === "string" ? { season } : {}) });
  // Class moments: their own looks (the feature's generic one is left out: fx/features.ts).
  if (type === "useAction" && typeof p.action === "string" && MOMENT_ACTIONS[p.action] && !p.free) {
    const motif = MOMENT_ACTIONS[p.action]!;
    const slots = Array.isArray(p.slots) ? (p.slots as number[]) : undefined;
    out.push({ kind: "moment", motif, ...(slots?.length ? { values: slots } : {}), ...(typeof p.amount === "number" ? { amount: p.amount } : {}), ...(p.action === "charm-of-sunlight-join" ? { joined: true } : {}) });
  }
  // Class and subclass features with their own look (17th–20th level first: fx/featureLooks.ts).
  if (type === "useAction" && typeof p.action === "string" && FEAT_LOOKS[p.action] && !p.free) out.push({ kind: "feat-look", action: p.action, ...featFor(FEAT_LOOKS[p.action]!, after.classes) });
  // Twilight Domain: the sanctuary (with Twilight Shroud from 17th level, the grand one) and Steps of Night.
  if (type === "useAction" && p.action === "twilight-sanctuary" && !p.free) {
    const cl = after.classes?.find((x) => x.class === "class:cleric");
    out.push({ kind: "moment", motif: cl && cl.level >= 17 && /twilight/.test(cl.subclass ?? "") ? "twilight-shroud" : "twilight-sanctuary" });
  }
  if (type === "useAction" && p.action === "steps-of-night" && !p.free) out.push({ kind: "moment", motif: "steps-of-night" });
  // Exhaustion: each level its own look as it comes on; a breath of relief as it lifts.
  {
    const lv = (ch: Character) => ch.effects?.find((e) => e.effect === "condition:exhaustion")?.level ?? 0;
    const b = lv(before), a = lv(after);
    if (a > b) out.push({ kind: "moment", motif: "exhaustion", values: [Math.min(6, a)] });
    else if (a < b) out.push({ kind: "moment", motif: "exhaustion-eases", values: [a] });
  }
  // Divine Intervention: answered (rolled at most your cleric level, or the 20th-level sure one), or not.
  if (type === "useAction" && (p.action === "divine-intervention" || p.action === "divine-intervention-sure") && !p.free) {
    const cleric = after.classes?.find((x) => x.class === "class:cleric")?.level ?? 0;
    const rolled = typeof p.rolled === "number" ? p.rolled : undefined;
    const answered = p.action === "divine-intervention-sure" || (rolled !== undefined && rolled <= cleric);
    out.push({ kind: "moment", motif: answered ? "divine-intervention" : "divine-silence", ...(rolled !== undefined ? { values: [rolled] } : {}) });
  }
  // Portent: the d20s foretold after a long rest, and one of them used in place of a roll.
  if (type === "setPool" && p.resource === "portent" && Array.isArray(p.values) && p.values.length) out.push({ kind: "moment", motif: "portent-roll", values: p.values as number[] });
  if (type === "usePool" && p.resource === "portent" && typeof p.index === "number") {
    const n = before.pools?.portent?.[p.index];
    if (n !== undefined) out.push({ kind: "moment", motif: "portent-use", values: [n] });
  }
  if (type === "useAction" && p.action === "theros" && typeof p.choice === "string") out.push({ kind: "theros", phenomenon: p.choice, ...(typeof p.rolled === "number" ? { days: p.rolled } : {}) });
  // Damage and healing on a summoned creature or companion aren't yours.
  const onYou = !p.companion && !p.summon;
  const hb = before.hp ?? { current: 0, temp: 0 };
  const ha = after.hp ?? { current: 0, temp: 0 };

  // Hit points that actually came back (capped at the maximum by the rules already); setting HP by hand and levelling aren't healing.
  const beaconOn = (effects: { effect: string }[] | undefined) => !!effects?.some((e) => e.effect === "effect:beacon-of-hope");
  if (onYou && type !== "levelUp" && type !== "levelDown" && type !== "setHp" && ha.current > hb.current)
    out.push(beaconOn(after.effects) ? { kind: "beacon-heal", amount: ha.current - hb.current } : { kind: "heal", amount: ha.current - hb.current });
  // A companion or a summoned creature under Beacon of Hope, healed.
  if (type === "heal" && typeof p.companion === "string") {
    const b = before.companions?.[p.companion]?.hp?.current;
    const a = after.companions?.[p.companion]?.hp?.current;
    if (beaconOn(after.companions?.[p.companion]?.effects) && a !== undefined && (b === undefined || a > b)) out.push({ kind: "beacon-heal", amount: b === undefined ? Number(p.amount) || 0 : a - b, other: p.companion });
  }
  if (type === "summonHp" && typeof p.id === "string") {
    const b = before.summons?.find((m) => m.id === p.id);
    const a = after.summons?.find((m) => m.id === p.id);
    if (a && b && a.hp > b.hp && beaconOn(a.effects)) out.push({ kind: "beacon-heal", amount: a.hp - b.hp, other: a.name ?? "summon" });
  }
  if (onYou && ha.temp > hb.temp) out.push({ kind: "temp", amount: ha.temp - hb.temp });

  if (type === "damage" && onYou && !before.shape && hb.current > 0) {
    const dealt = Number(p.amount) || 0;
    const tempLost = hb.temp - ha.temp;
    const hpLost = hb.current - ha.current;
    if (dealt > 0) {
      if (tempLost + hpLost === 0) out.push({ kind: "defend", how: tempLost > 0 ? "absorbed" : "prevented", amount: dealt });
      else if (tempLost > 0) out.push({ kind: "defend", how: "absorbed", amount: tempLost });
      else if (hpLost < dealt && ha.current > 0) out.push({ kind: "defend", how: "reduced", amount: dealt - hpLost });
      // All of it got through: the damage type's look on the HP box (untyped damage: nothing, as before).
      else {
        const type = damageKey(typeof p.damageType === "string" ? p.damageType : undefined);
        if (type && hpLost > 0) out.push({ kind: "hurt", type, amount: hpLost });
      }
    }
  }
  // Durable's Hit Die against damage: the reduction is the result.
  if (type === "spendHitDie" && p.reduce) out.push({ kind: "defend", how: "reduced", amount: Number(p.roll) || 0 });

  // A ritual or long casting takes effect when it's finished: its cast look plays then, never when it's started.
  const cast = type === "castSpell" ? p : type === "finishTimed" && before.timed?.cast ? (before.timed.cast as Record<string, unknown>) : undefined;
  // Zone of Truth has its own (the celestial words): no cast look on top.
  // Stored in an object (Thinking Stone): the stone's own look, not the spell's; that plays when the object is used.
  const storing = type === "castSpell" && p.list === "thinking-stone" && p.using === "extra";
  if (cast && typeof cast.spell === "string" && cast.spell !== "spell:zone-of-truth" && !storing) {
    // A spell with its own cast look plays that; any other gets the arcane circle in its school's colour.
    const def = spellFxOf(cast.spell);
    // The mode picked when casting (Control Water: Whirlpool), or the casting time picked (Plant Growth: 8 hours);
    // a mode the effects don't know is left out, so the neutral look plays.
    const picked = [cast.choice, cast.castingTime].find((m): m is string => typeof m === "string" && !!def?.modes?.[m.toLowerCase()]);
    // Spirit Guardians: by the caster's alignment.
    const mode = def?.byAlignment ? alignmentSide(after.alignment) : picked?.toLowerCase();
    const gi = def?.cast ? undefined : info?.(cast.spell);
    if (def?.cast) out.push({ kind: "spell", spell: cast.spell, phase: "cast", ...(mode ? { mode } : {}) });
    // Its generated look, bigger with the spell's level; a higher slot adds rings and sparks.
    else if (gi) out.push({ kind: "gen", g: genLook(gi, "cast", typeof cast.level === "number" ? { slot: cast.level } : {}) });
    else {
      const s = school?.(cast.spell)?.toLowerCase();
      out.push(s ? { kind: "cast", school: s } : { kind: "cast" });
    }
  }

  if (type === "deathSave" && p.result !== "critSuccess") {
    const ds = (c: Character) => c.deathSaves ?? { successes: 0, failures: 0 };
    const sb = ds(before), sa = ds(after);
    // The third success makes you stable and clears the saves: that's the final success.
    const nowStable = !before.effects.some((e) => e.effect === "other:stable") && after.effects.some((e) => e.effect === "other:stable");
    if (nowStable) out.push({ kind: "death-save", result: "success", final: true });
    else if (sa.successes > sb.successes) out.push({ kind: "death-save", result: "success", final: sa.successes >= 3 });
    else if (sa.failures > sb.failures) out.push({ kind: "death-save", result: "failure", final: sa.failures >= 3 });
  }

  // A feature used (its action, resource or state): its class's look, bigger the later the class gives it.
  const used = feature && ["useAction", "spendResource", "usePool", "toggle"].includes(type) ? feature(type, payload) : undefined;
  if (used) out.push({ kind: "gen", g: featureLook(used) });

  if (type === "useAction") {
    if (p.action === "flurry-of-blows") out.push({ kind: "flurry" });
    if (p.action === "hand-of-healing") out.push({ kind: "mercy", hand: "healing" });
    if (p.action === "hand-of-harm") out.push({ kind: "mercy", hand: "harm" });
  }

  // The Charmed condition, only when it's new on you (not on a summoned creature, not when it was already there).
  const charmed = (c: Character) => c.effects.some((e) => e.effect === CHARMED);
  if (!charmed(before) && charmed(after)) out.push({ kind: "charmed" });

  // A transformation's state turned on (Necrotic Shroud, Form of Dread), whatever turned it on.
  for (const t of after.toggles ?? []) if (FORM_FX[t] && !(before.toggles ?? []).includes(t)) out.push({ kind: "form", form: t });

  const ib = before.inspirations ?? (before.inspiration ? 1 : 0);
  const ia = after.inspirations ?? (after.inspiration ? 1 : 0);
  if (ia !== ib) out.push({ kind: "inspiration", gained: ia > ib });

  if (type === "levelUp" && level(after) > level(before)) out.push({ kind: "level-up", level: level(after) });
  return out;
}

/** Unarmed strikes, by their attack ids in the content (Martial Arts, Tavern Brawler, Unarmed Fighting). */
export const isUnarmed = (attackId: string) => attackId.startsWith("martial-arts") || attackId === "tavern-unarmed" || attackId.startsWith("unarmed-");

/** The player's call on an attack (Hit, Critical damage or Miss): an unarmed strike gets its impact or its air-slice. */
export function strikeFx(attackId: string, outcome: "hit" | "crit" | "miss", options: string[] = []): FxEvent[] {
  const out: FxEvent[] = isUnarmed(attackId) ? [{ kind: "unarmed", result: outcome }] : [];
  // A sentient weapon answers in its own way.
  if (sentientOf(attackId)) out.push({ kind: "sentient", weapon: attackId, outcome });
  // Reckless Attack: an impact only when the attack is a hit (advantage isn't a hit, and it adds no damage).
  if (outcome !== "miss" && options.includes(RECKLESS)) out.push({ kind: "reckless", hit: true });
  return out;
}

/** The option's label on attack rolls, from the barbarian content. */
const RECKLESS = "Reckless Attack";

/** The quiet loop to show now: only while the engine says you're concentrating on a spell that has one. */
export function ongoingFx(c: Character | undefined): { spell: string; look: string } | undefined {
  const spell = c?.concentration?.spell;
  const def = spellFxOf(spell);
  if (!spell || !def) return undefined;
  // The mode picked for it, from its effect's choice (Control Weather: Rain).
  const choice = def.byAlignment ? alignmentSide(c?.alignment) : c?.effects.find((e) => e.effect === spell.replace(/^spell:/, "effect:"))?.choice?.toLowerCase();
  const look = (choice && def.modes?.[choice]?.ongoing) || def.ongoing;
  return look ? { spell, look } : undefined;
}

/** The transformation loops to show now: one per feature state that's on and has a look. */
export function formFx(c: Character | undefined): { form: string; look: string }[] {
  // Floar in its radiant form: the light instead of the fire.
  const radiant = (c?.effects ?? []).some((e) => e.effect === "other:floar" && /radiant/i.test(e.choice ?? ""));
  return (c?.toggles ?? [])
    .filter((t) => FORM_FX[t] || STATE_ONGOING[t])
    .map((t) => ({
      form: t,
      look:
        FORM_FX[t]?.ongoing ??
        `${STATE_ONGOING[t]!}${t === "floar" && radiant ? " sfx-floar-radiant" : ""}${t === "giants-might" && c?.toggles?.includes("giants-might-huge") ? " sfx-giant-huge" : ""}`,
    }));
}

/**
 * Loops while a state lasts (22k), by slot: Twilight Sanctuary's sphere (with the shroud from 17th level),
 * Steps of Night's flight, and exhaustion (heavier with each level).
 */
export const STATE_LOOP_KEYS = ["twilight", "steps", "exhaustion", "invisible", "gale", "aleriasa", "mind"] as const;

/** Aleriasa while it's active (not suppressed): its own exhaustion level, from the sheet's effects. */
export function aleriasaLevel(effects: { id: string; suppressed?: boolean; exhaustion?: number }[] | undefined): number | undefined {
  const e = effects?.find((x) => x.id === "other:aleriasa" && !x.suppressed);
  return e ? Math.min(5, e.exhaustion ?? 0) : undefined;
}

/** Effects that make you invisible (they include the condition), and the switches that do (Hidden Step). */
const INVISIBLE_EFFECTS = new Set(["condition:invisible", "effect:invisibility", "effect:greater-invisibility", "other:potion-invisibility", "effect:mislead", "other:spirit-tale-phantom"]);
export const isInvisible = (c: Character | undefined) =>
  !!c && ((c.effects ?? []).some((e) => INVISIBLE_EFFECTS.has(e.effect) || /invisib/.test(e.effect)) || (c.toggles ?? []).some((t) => t === "hidden-step" || /invisib/.test(t)));
export function stateLoops(c: Character | undefined, effects?: { id: string; suppressed?: boolean; exhaustion?: number }[]): Partial<Record<(typeof STATE_LOOP_KEYS)[number], string>> {
  if (!c) return {};
  const out: Partial<Record<(typeof STATE_LOOP_KEYS)[number], string>> = {};
  if (c.toggles?.includes("twilight-sanctuary")) {
    const cl = c.classes?.find((x) => x.class === "class:cleric");
    out.twilight = cl && cl.level >= 17 && /twilight/.test(cl.subclass ?? "") ? "sfx-ongoing-twilight sfx-ongoing-shroud17" : "sfx-ongoing-twilight";
  }
  if (c.toggles?.includes("steps-of-night")) out.steps = "sfx-ongoing-steps";
  const ex = c.effects?.find((e) => e.effect === "condition:exhaustion")?.level ?? 0;
  if (ex > 0) out.exhaustion = `sfx-ongoing-exh sfx-ongoing-exh-${Math.min(6, ex)}`;
  if (isInvisible(c)) out.invisible = "sfx-ongoing-invis";
  // The Whistle of the Ashen Gale's whispering wind.
  if (c.effects?.some((e) => e.effect === "effect:whistle-ashen-gale")) out.gale = "sfx-st sfx-ongoing-gale";
  // Aleriasa: a bleeding heart that weakens, and worse with each of its exhaustion levels; blindness at 5.
  // Manifest Mind (Order of Scribes): the spellbook's spectral mind, hovering at the edge while it's out.
  if (c.toggles?.includes("manifest-mind")) out.mind = "sfx-st sfx-ongoing-mind";
  const al = aleriasaLevel(effects);
  if (al !== undefined) out.aleriasa = `sfx-st sfx-ongoing-aler sfx-aler-${al}`;
  return out;
}

/** Known damage types (for tests and the effects list). */
export const DAMAGE_TYPES = Object.keys(DAMAGE_FX);

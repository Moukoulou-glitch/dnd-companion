import { METAMAGIC, METAMAGIC_POOLS, type MetamagicId } from "./metamagic.js";
import { expandedFromSources, onClassList } from "./expanded.js";
import { pickedFeats, maxSpellLevel, spellPicks } from "./build.js";
import {
  ABILITIES,
  ABILITY_NAMES,
  SKILLS,
  SKILL_ABILITY,
  SKILL_NAMES,
  type Ability,
  type AttackDef,
  type Character,
  type Condition,
  type Modifier,
  type Proficiency,
  type Skill,
  type SpellcastingDef,
  type ValueExpr,
  type ChoiceDef,
  type WeaponStats,
} from "@dnd/schema";
import { sum, signed, signedDice, type Breakdown, type DicePart, type Part, type RollBreakdown, type Suggestion } from "./breakdown.js";
import { evalExpr, evalFlat, type ExprContext } from "./expr.js";
type ExprTerm = ReturnType<typeof evalExpr>[number];
import { ACTION_DCS, FEATURE_DCS, type DcSpec } from "./dcs.js";
import { FEATURE_TAGS, TOGGLE_LABELS, TOGGLE_REMINDERS } from "./tags.js";
import { customActionDc, customFeatureId, withCustom } from "./custom.js";
import { NO_PICK } from "./backgroundChoices.js";
import { maneuverGrant } from "./maneuvers.js";
import type { ContentRegistry } from "./registry.js";
import { activeFeatures, collectSources, type Source } from "./sources.js";
import { companionOwnerResist, customCompanionId, deriveCompanion, deriveCustomCompanion, withCompanionState, withCreatureRiders, type CompanionResult } from "./companions.js";
import { spellSlots } from "./spellSlots.js";
import { materialNeed } from "./materials.js";
import { deriveShape, wildShapeLimits, type ShapeResult, type WildShapeLimits } from "./shapes.js";

export interface AbilityResult {
  score: Breakdown;
  modifier: number;
  /** The highest the score may normally go: 20, or more from a permanent change (Manual of Gainful Exercise: 22). */
  max: number;
  /** Ability Score Improvements took the score above 20, which they can't do. */
  asiOver?: boolean;
}

export interface SaveResult extends RollBreakdown {
  proficient: boolean;
}

/** A tool or instrument check: the player picks the ability each time (Smith's tools with Strength, a lute with Charisma). */
export interface ToolResult {
  name: string;
  /** 0 not proficient, 1 proficient, 2 doubled (expertise, the Fire Rune). */
  proficiency: 0 | 1 | 2;
  /** Why it's doubled. */
  doubledBy?: string;
  checks: Record<Ability, RollBreakdown>;
}

export interface SkillResult extends RollBreakdown {
  ability: Ability;
  /** 0 none, 1 proficient, 2 expertise. */
  proficiency: 0 | 1 | 2;
}

const KENSEI = "feature:way-of-the-kensei-path-of-the-kensei";
export interface WeaponAttack {
  /** Item definition id or feature attack id; selectors "attack.<id>" target it. */
  attackId: string;
  /** Inventory instance, when the attack comes from an item. */
  itemInstanceId?: string;
  name: string;
  /** "thrown" is a melee weapon thrown at range. */
  mode: "melee" | "ranged" | "thrown";
  /** How far a companion's attack goes, as its stat block says ("60 ft."). */
  reach?: string;
  action: "attack" | "bonus";
  ability: Ability;
  proficient: boolean;
  attack: RollBreakdown;
  damage: {
    dice: string;
    versatileDice?: string;
    type: string;
    bonus: RollBreakdown;
    /** Flat damage only on a natural 20 (the d20 shows 20), e.g. Vicious +7; with its own type when it has one (Life Stealing: necrotic). */
    onCrit: (Part & { damageType?: string })[];
    /** Extra weapon dice rolled on a critical hit, e.g. Brutal Critical. */
    critExtraDice: Part[];
    /** What else a critical hit does (Sword of Life Stealing's temporary HP), or a second d20 to roll (Sword of Sharpness: on a 20, a limb). */
    critRiders?: { label: string; text: string; d20?: boolean; tempHp?: number; halfMax?: string; anyCrit?: boolean }[];
    /** Added on any critical hit, never doubled: a number already rolled, or dice rolled then (Battleaxe of Regina Lapsa: its d4 and another 1d4). Set by the app for one attack. */
    critAnyAdd?: { label: string; flat?: number; dice?: { count: number; sides: number } }[];
  };
  properties: string[];
  range?: [number, number];
  /** A monk's weapon, held as Martial Arts asks (no armor, no shield): the bonus unarmed strike can follow it. */
  monkWeapon?: boolean;
  /** The second weapon of two-weapon fighting, attacked with a bonus action. */
  offHand?: boolean;
  /** Only after attacking with another attack this turn (the second Psychic Blade). */
  requires?: { attack: string; text: string };
  /** Shown with the attack (Shillelagh on a weapon that isn't a club or quarterstaff). */
  note?: string;
  /** A weapon that needs ammunition: the kinds you carry for it (empty: none). */
  ammo?: { instanceId: string; name: string; quantity: number }[];
  /** Other damage types it can deal, picked on the roll (Draconic Strike: acid, cold, fire, lightning or poison). */
  typeChoices?: { label: string; options: string[] }[];
}

/**
 * Which ammunition a weapon shoots: what the ammunition says it's for (item ids or weapon groups), or,
 * when it doesn't say, by its name: arrows for bows, bolts for crossbows, bullets for slings, needles for blowguns.
 */
function ammoFor(weaponId: string, group: string | undefined): (ammo: { id: string; name: string; ammoFor?: string[] }) => boolean {
  const g = (group ?? weaponId).toLowerCase();
  return (a) => {
    if (a.ammoFor?.length) return a.ammoFor.some((x) => x === weaponId || x.toLowerCase() === g);
    const n = `${a.id} ${a.name}`.toLowerCase();
    if (/arrow/.test(n)) return /bow/.test(g) && !/crossbow/.test(g);
    if (/bolt/.test(n)) return /crossbow/.test(g);
    if (/bullet/.test(n)) return /sling/.test(g);
    if (/needle/.test(n)) return /blowgun/.test(g);
    return false;
  };
}

/** Spell scroll save DC and attack bonus by the scroll's level (DMG p. 200). */
const SCROLL_DC: Record<number, [number, number]> = { 0: [13, 5], 1: [13, 5], 2: [13, 5], 3: [15, 7], 4: [15, 7], 5: [17, 9], 6: [17, 9], 7: [18, 10], 8: [18, 10], 9: [19, 11] };

export interface SpellcastingResult {
  id: string;
  label: string;
  ability: Ability;
  saveDc: Breakdown;
  attack: Breakdown;
  /** Prepared casters: how many spells are prepared and the most allowed. */
  prepared?: { count: number; max: number };
  /** Its spells have a list of their own on the Spells page, by this name (Thinking Stone spells). */
  tab?: string;
  /** No spellcasting ability: the DC is 8 + proficiency and the attack the proficiency bonus (Thinking Stone). */
  noAbility?: boolean;
}

/** A spell this character can cast, with every number already worked out. */
/**
 * Spells that make an ability check with your spellcasting ability against a spell of a higher level than
 * the slot (DC 10 + that spell's level): what the check is for.
 */
const SPELL_CHECKS: Record<string, string> = {
  "spell:counterspell": "The spell you're countering is of a higher level than your slot: on a success it fails anyway.",
  "spell:dispel-magic": "A spell of a higher level than your slot: on a success it ends. One check for each such spell.",
};

export interface SpellResult {
  /** A wizard's spell prepared today without being in the spellbook. */
  notInBook?: boolean;
  id: string;
  name: string;
  level: number;
  school: string;
  castingTime: string;
  range: string;
  components: string[];
  material?: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  text: string[];
  higherLevels: string[];
  summary?: string;
  /** The pack has only its numbers, not its text yet. */
  placeholder: boolean;
  source: string;
  list: { id: string; label: string };
  /** Other casting times a feature gives it (Untamed Flame: 1 bonus action), up to a slot level, with what follows. */
  altCasts?: { label: string; time: string; maxLevel?: number; keepSlotOn?: number; effect?: string }[];
  /** An ability check against a higher-level spell (Counterspell, Dispel Magic): DC 10 + its level; Improved Abjuration adds. */
  check?: { ability: Ability; roll: RollBreakdown; text: string };
  /** Feature, feat or race it comes from, when not a class list (Infernal Legacy, Fey Touched). */
  fromFeature?: string;
  /**
   * Ways to change its damage type: the spell's own choice (Chromatic Orb),
   * Transmuted Spell (1 sorcery point), Awakened Spellbook (a type from
   * another spellbook spell of the slot's level, so options by slot level).
   */
  typeChoices?: { kind: "spell" | "transmuted" | "awakened"; label: string; options: string[]; byLevel?: Record<number, string[]>; cost?: { resource: string; amount: number } }[];
  /** Separate attacks per cast (Eldritch Blast beams by character level, Scorching Ray rays by slot). */
  beams?: { byLevel: Record<number, number>; what: string };
  /** Its own critical range and extra dice on a critical hit, besides doubling (Blade of Disaster: 18–20, +4d12 → 12d12). */
  crit?: { at: number; extraDice: number; label: string };
  /** Cast only to store it in an object (Thinking Stone): nothing happens now, the object holds the spell. */
  stores?: boolean;
  /** One damage roll that every dart deals (Magic Missile, as the table rules it): one dart's dice, and the darts per slot level. */
  darts?: { dice: string; byLevel: Record<number, number>; what: string };
  /** The spell's duration as a timer: rounds up to 1 minute, minutes beyond. */
  timer?: { rounds?: number; minutes?: number };
  /** "always": cantrips, known casters and granted spells; otherwise whether it is prepared today. */
  ready: "always" | "prepared" | "not prepared";
  attack?: RollBreakdown;
  /** A melee spell attack (Shocking Grasp, Inflict Wounds) or a ranged one (Fire Bolt). */
  attackKind?: "melee" | "ranged";
  save?: { ability: Ability; dc: number; onSuccess: "half" | "none" | "other" };
  /** Damage or healing dice by the slot level it's cast at (cantrips: key 0). */
  /** `also`: more damage of other types in the same hit (Ice Storm's cold), each rolled as its own dice. */
  damage?: { type?: string; byLevel: Record<number, string>; also?: { type: string; byLevel: Record<number, string> }[]; label?: string; alt?: { label: string; byLevel: Record<number, string> } };
  /**
   * Healing dice by slot level; `bonus`: flat healing added to each creature at that level (Disciple of Life: 2 + the spell's level);
   * `selfIfOthers`: what you regain when it heals someone else (Blessed Healer).
   */
  heal?: { byLevel: Record<number, string>; bonus?: Record<number, { label: string; value: number; dice?: string }[]>; selfIfOthers?: Record<number, { label: string; value: number }[]> };
  damageBonus?: RollBreakdown;
  /** How it can be cast right now. */
  /** Can be cast at just one creature (for War Caster). */
  singleTarget?: boolean;
  cast: {
    slotLevels: number[];
    pact?: { level: number; remaining: number };
    /** `level`: cast at this level with it (Call to the Wave: create or destroy water as a 2nd-level spell). */
    free?: { resource: string; name: string; remaining: number; level?: number; noConcentration?: boolean };
    /** A ritual cast at its normal casting time instead of 10 minutes longer (Awakened Spellbook, once per long rest). */
    fastRitual?: { resource: string; name: string; remaining: number };
    /** Cast by spending points instead of a slot (Eyes of the Dark: Darkness for 2 sorcery points). */
    points?: { resource: string; name: string; amount: number; remaining: number };
    /** Cast without a slot whenever you like (an invocation's at-will spell). */
    atWill?: boolean;
    /** Given by the table beyond the rules: castable without a slot, with how often it's been cast since each rest. */
    extra?: { tag: string; sinceShort: number; sinceLong: number; perLong?: number };
    /**
     * Read from a spell scroll (used up): its level, the save DC and attack bonus the scroll sets,
     * whether the spell is on one of your class lists, and the check to cast one above your level.
     */
    scroll?: { instanceId: string; level: number; dc: number; attack: number; onList: boolean; check?: { dc: number; ability: Ability; bonus: number }; stored?: boolean; by?: string; entry?: string; from?: string };
    /** Cast with an item's charges (Wand of Magic Missiles: 1 at 1st, one more a level): the levels it can be cast at, and what each costs. */
    charges?: { instanceId: string; item: string; remaining: number; options: { level: number; cost: number; label?: string; effect?: string }[] };
  };
}

/** A rolled amount resolved for this character: dice plus a flat number, e.g. 1d10 + 1. */
export interface Amount {
  dice: string[];
  flat: number;
  text: string;
}

export interface ActionResult {
  id: string;
  name: string;
  economy: "action" | "bonus" | "reaction" | "free";
  source: string;
  note?: string;
  cost?: { resource: string; name: string; amount: number; remaining: number };
  toggles: string[];
  /** The feature or feat this comes from, for showing its text. */
  featureId?: string;
  /** Dice rolled when used and what the number means (Spirit Shield: damage prevented). */
  roll?: Amount & { label: string; table?: string[]; times?: number; types?: string[]; afterChoice?: boolean; anyOnDouble?: boolean; maxWith?: { label: string; spends?: { resource: string; amount: number } } };
  /** Writes a spellbook spell onto a scroll (Master Scrivener): the pick is the spell, written `higher` levels up. */
  scribesScroll?: { list: string; maxLevel: number; higher: number };
  duration?: { rounds?: number; minutes?: number; fromRoll?: "rounds" | "minutes" | "hours" | "days" };
  /** The effect it puts on you, the pick as its choice (Chromatic Infusion). */
  selfEffect?: string;
  /** Rolls this spell's attack and damage (Spiritual Weapon), at the level of the effect it comes from. */
  rollsSpell?: string;
  /** The spell attack it makes (Tentacle of the Deeps): its roll is the damage on a hit. */
  attack?: { kind: "melee" | "ranged"; damageType: string; list: string; ability: Ability; roll: RollBreakdown };
  /** The effect it comes from, when it does (Spiritual Weapon's effect). */
  effectInstanceId?: string;
  notAfterMoving?: boolean;
  stopsMovement?: boolean;
  restores?: { resource: string; amount: number; or?: string[] };
  restoresPactSlots?: boolean | number;
  holdsRoll?: boolean;
  /** Using it ends the effect it comes from (and concentration on that spell). */
  endsSource?: boolean;
  /** Opens the falling panel (the common Fall action). */
  fall?: boolean;
  releases?: string[];
  /** Effects it ends ("prefix*"): a new tale ends the last one's. */
  endsEffects?: string[];
  /** Once every this many days: a Backstory note when used (only when the roll is at most `everyDaysIfRollAtMost`, if set). */
  everyDays?: number;
  /** Spent for as many long rests as its roll (Limited Wish: 1d4). */
  restsAway?: boolean;
  consumesItem?: boolean;
  /** Gives you your pact item (the talisman, the Book of Shadows, the pact weapon picked). */
  pactItem?: { kind: "talisman" | "tome" | "blade"; item?: string };
  everyDaysIfRollAtMost?: number;
  endsConditions?: string[];
  endsAllConditions?: boolean;
  /** Healing typed in rather than rolled, and what the number is (Keeper of Souls). */
  healEntered?: string;
  /** Then a summon's picker (Theros: Heammer Wisps), on this pick or always. */
  opensSummon?: { summon: string; onChoice?: string };
  /** Spells this use casts for free (Haunted: Invisibility): using it opens the spell. */
  spells?: { id: string; list: string }[];
  tempHp?: Amount;
  heal?: Amount;
  /** Its healing or effect can go to another creature (Healing Hands): the player says whether it's on them. */
  others?: boolean;
  /** No once-a-turn limit (Twilight Sanctuary's end of a turn). */
  anyTimes?: boolean;
  /** The effect it gives (Bardic Inspiration's die): "Put its effect on me" tracks it on you, with a warning when the rules say someone else. */
  gives?: { effect: string; selfWarning?: string };
  /** One of the actions anyone can take (Dash, Dodge, Grapple): listed in their own section. */
  common?: boolean;
  check?: { skills: string[]; dc?: number };
  choose?: { label: string; options: string[] };
  extraAction?: boolean;
  /** Its own extra action once per turn (Haste), not your action. */
  limited?: boolean;
  spendAmount?: { label: string; heals?: boolean; tempHp?: boolean; cures?: { each: number; label: string } };
  /** Its toggles last only while you have temporary hit points (Blackrazor's devoured soul). */
  whileTempHp?: boolean;
  /** The item it comes from (its instance), when an item gives it. */
  itemInstanceId?: string;
  /** Charges of that item it spends, and how many are left (Ring of the Great Pine Cone). */
  charges?: { amount: number; item: string; remaining: number };
  /** Healing added to what it restores (Tome of Wound Forbidding: your proficiency bonus): for one that asks how much (Lay on Hands). */
  healBonus?: { label: string; value: number };
  flexibleCasting?: "toSlot" | "toPoints";
  asAttack?: boolean;
  /** Part of the Attack action, on top of its attacks (Shield Master's shove). */
  withAttackAction?: boolean;
  dash?: boolean;
  untilTurnStart?: boolean;
  /** Using it takes your concentration for this many rounds (Favored Foe). */
  concentration?: { rounds?: number | undefined; minutes?: number | undefined };
  endsConcentration?: boolean;
  infoOnly?: boolean;
  /** Brings out this companion with these temporary HP (Hound of Ill Omen). */
  summons?: { companion: string; tempHp: number };
  /** The DC a creature saves against (Stunning Strike: your ki save DC). */
  dc?: FeatureDc;
  /** Arcane Recovery, Natural Recovery: slot levels adding up to `budget`, none above `maxLevel`. */
  recoversSlots?: { budget: number; maxLevel: number; count?: number };
  /** Combat Wild Shape: spend a slot, heal this die per slot level. */
  slotHeal?: { die: string };
  /** Temporary HP for each creature the pick names (Call the Hunt). */
  choiceTempHp?: number;
  /** The pick names a spell slot that using it spends (Song of Defense). */
  choiceSpendsSlot?: boolean;
  /** That slot's level comes back as its item's charges (Tithanonas' Spell Shard). */
  choiceRefillsCharges?: boolean;
  /** Starry Form: the pick's switches. */
  choiceToggles?: Record<string, string[]>;
  /** Done with it by itself at this level, as this pick (Blessing of the Raven Queen from 3rd: "ghostly"): nothing to ask. */
  autoChoice?: string;
  /** Done before your first attack with its item on your turn (Defender). */
  beforeFirstAttack?: boolean;
  /** Only below half your hit points (Unearthly Recovery). */
  belowHalfHp?: boolean;
}

export interface SpeedResult {
  mode: "fly" | "swim" | "climb";
  total: Breakdown;
  hover?: boolean;
}

/** A feature that's on by itself, shown as a tag. */
export interface FeatureTag {
  id: string;
  name: string;
  active: boolean;
  /** A cursed item's tag: the item it's on. */
  curse?: { instanceId: string; item: string };
  /** Why it's off right now. */
  why?: string;
  reminders: string[];
}

/** A feature's save DC, worked out, with what the save is. */
export interface FeatureDc {
  value: number;
  save: string;
  name: string;
  breakdown: Breakdown;
}

/** A trait, feature, feat or rule on the character, for reading. */
export interface FeatureEntry {
  id: string;
  name: string;
  kind: "race" | "background" | "feature" | "feat";
  summary?: string;
  text?: string[];
  source: string;
  /** One of the actions anyone can take: shown in the Actions tab's own section, not with the features. */
  common?: boolean;
  dc?: FeatureDc;
  /** Where it comes from and when: "Fighter 3", "Battle Master (Fighter 3)", "Race", "Background", "Feat", or the feature it was picked in. */
  origin?: string;
  /**
   * The Sheet's section it's listed in: each class (its subclass's features in it too), race, background, feats,
   * beyond the rules, other; with the class level it comes at, the subclass, or the feature it was picked in.
   */
  group?: FeatureGroup;
}

export interface FeatureGroup {
  key: string;
  label: string;
  /** Sections in this order: race; each class, then its subclass (more levels first); background, feats, beyond the rules, other. */
  order: number;
  level?: number;
  subclass?: string;
  pickedIn?: string;
}

/** An active effect or condition, for the status strip. */
export interface EffectResult {
  instanceId: string;
  id: string;
  name: string;
  category: "condition" | "spell" | "other";
  summary?: string;
  rounds?: number;
  /** Minutes left on a long effect (Mage Armor). */
  minutes?: number;
  /** Ends at the next short rest (any rest) or long rest. */
  untilRest?: "short" | "long";
  level?: number;
  maxLevel?: number;
  concentration: boolean;
  reminders: string[];
  from?: string;
  /** What can be chosen for it (Hex: an ability) and what was. */
  choice?: { label: string; options: string[]; value?: string };
  /** Upcast effects: the lowest level and the level it was cast at. */
  upcast?: { baseLevel: number; castLevel: number };
  /** What each level does (Exhaustion). */
  levelNotes?: string[];
  /** Conditions it brings with it (Hold Person: Paralyzed; Invisibility: Invisible). */
  includes: { id: string; name: string }[];
  /** A disease (a custom one tagged so, or Contagion): what cures diseases ends it. */
  disease?: boolean;
  /** What it asks on your turn (a save, damage), its dice worked out at the cast level, and the caster's DC if typed. */
  turn?: {
    when: "start" | "end" | "caster";
    save?: { ability: Ability; ends?: boolean; check?: boolean; note?: string; tally?: { need: number; failChoice?: string; failPick?: string[]; failText?: string } };
    damage?: { dice: string; type: string; onFail?: boolean; half?: boolean; note?: string };
    dc?: number;
    /** Its saves counted so far (Contagion, Flesh to Stone). */
    saves?: { ok: number; fail: number };
    once?: boolean;
  };
  /** A button that gives a rest when its time is up (Catnap). */
  restAfter?: { kind: "short" | "long"; minutes: number; label: string };
  /** A custom effect's exhaustion levels, or a disease's own (they add to your own). */
  exhaustion?: number;
  /** Ordinary cures only suppress it (Aleriasa); `suppressed`: it's held back now (a cure's days, or immunity to disease). */
  resistsCures?: boolean;
  suppressed?: boolean;
  /** A custom effect: the changes it makes (shown on its card in plain words). */
  changes?: Modifier[];
  /** Ends when you attack or cast a spell (Invisibility). */
  endsOn?: ("attack" | "cast")[];
  /** Gone once its bonus is used in a roll (Bardic Inspiration): the label to look for. */
  usedUp?: string;
  /** Kept when the roll it's added to still fails (Unfailing Inspiration): the feature's name. */
  keepIfFails?: string;
  /** Something readied with the Ready action, taken with your reaction; a spell when it's a readied spell. */
  release?: { spell?: { id: string; list: string; level: number } };
  /** Lasts until your next turn starts (Dodge, Ready): one round, no countdown to adjust. */
  untilTurnStart?: boolean;
  /** What it counts (Mirror Image's duplicates): how many are left, the d20 needed now and their AC. */
  counter?: { label: string; left: number; start: number; need?: number; ac?: number; endsAtZero: boolean; strike?: { amount: number; type: string; save: string; dc?: number }; use?: { label: string; heal: number; bonus?: { label: string; value: number }[] } };
}

export interface ResourceResult {
  id: string;
  name: string;
  max: number;
  used: number;
  remaining: number;
  reset: string;
  die?: string;
  source: string;
  /** Where it comes from: "race", "background", a class id ("class:cleric"), "feat", "extra", "item". */
  origin?: string;
  /** Rolls made in advance (Portent): the dice size and the values kept so far. */
  pool?: { sides: number; values: number[] };
  /** Used without limit, and by what (Archdruid): never runs out. */
  unlimited?: string;
  /** What one use rolls and does, from the feature that spends it (Second Wind: "heals 1d10 + 3"). */
  effect?: string;
  /** It counts uses rather than being spent (Relentless Rage): what it counts. */
  tally?: string;
  /** It casts a spell the app can't offer yet: not picked in Choices (Mystic Arcanum), or a book spell with no book file loaded (Evard's Black Tentacles). */
  spellMissing?: { why: "pick"; feature: string } | { why: "book"; spell: string };
}

/** Pools two classes share (the first id is the one kept). */
const SHARED_POOLS: string[][] = [["channel-divinity", "channel-divinity-paladin"]];

/**
 * Whether armor is made of metal: all heavy armor is; light armor (padded, leather, studded leather) isn't; of medium
 * armor, hide (and dragon scales) isn't, the chain, scale and plate kinds are. Anything else: unknown.
 */
export function armorMetal(id: string, name: string, category: string): boolean | undefined {
  const t = `${id} ${name}`.toLowerCase();
  if (/dragon.?scale|\bhide\b|hide-armor/.test(t)) return false;
  if (category === "heavy") return true;
  if (category === "light") return /chain|mail|plate|mithral|adamantine/.test(t) ? true : /padded|leather/.test(t) ? false : undefined;
  if (/chain|scale|breastplate|plate|mail|mithral|adamantine/.test(t)) return true;
  return undefined;
}

/** Shocking Grasp's option for a target in metal armor (the app ticks it for a party member who wears some). */
export const SHOCKING_METAL = "Target in metal armor";

export interface DerivedSheet {
  level: number;
  proficiencyBonus: number;
  abilities: Record<Ability, AbilityResult>;
  saves: Record<Ability, SaveResult>;
  /** Death saving throws: what gives them advantage or disadvantage (names). */
  deathSave: { advantage: string[]; disadvantage: string[] };
  /** The death saving throw as a roll: a d20, with what applies to all your saves (Bless, Aura of Protection) and advantage (Beacon of Hope). */
  deathSaveRoll: RollBreakdown;
  skills: Record<Skill, SkillResult>;
  /** Tools and instruments you're proficient with, and `anyTool` for one you aren't (no proficiency bonus). */
  tools: ToolResult[];
  anyTool: Record<Ability, RollBreakdown>;
  /** A plain ability check (no skill or tool): the ability's modifier, Jack of All Trades, what adds to its checks. */
  abilityChecks: Record<Ability, RollBreakdown>;
  passives: { perception: Breakdown; investigation: Breakdown; insight: Breakdown };
  ac: Breakdown;
  initiative: RollBreakdown;
  speed: Breakdown;
  /**
   * How far you can jump (PHB p. 182): long jump up to your Strength score in
   * feet with a run-up, high jump 3 + your Strength modifier; standing, half.
   * Features, spells and items change them (Jump ×3, Step of the Wind ×2,
   * Remarkable Athlete). Each foot costs a foot of movement.
   */
  jump: {
    long: { running: Breakdown; standing: Breakdown };
    high: { running: Breakdown; standing: Breakdown };
    /** Feet of movement on foot before a running jump (10; Athlete: 5). */
    runUp: number;
    /** Dice you can add when you jump (Bestial Soul: d10). */
    dice: { label: string; dice: string }[];
  };
  /** How the proficiency bonus adds up (level, and changes by hand). */
  proficiencyBreakdown: Breakdown;
  /** Where critical hits start on attack rolls (20 normally), and what widens it (Improved Critical, set by hand). */
  critRange: { at: number; from: { label: string; at: number }[] };
  /** Fly, swim and climb speeds the character has now. */
  speeds: SpeedResult[];
  hpMax: Breakdown;
  hitDice: { die: string; total: number; used: number }[];
  attacks: WeaponAttack[];
  /** Features the character can use (Rage, Form of Dread, Fey Step...). */
  actions: ActionResult[];
  /** Spells the character can cast, sorted by level then name. */
  spells: SpellResult[];
  /** The spell being concentrated on, if any. */
  concentration?: { spell: string; name: string; level?: number; rounds?: number; minutes?: number };
  /** Conditions and effects on the character, in the order they were added. */
  effects: EffectResult[];
  spellcasting: SpellcastingResult[];
  /** Tasha's optional class features within the character's levels, and whether each is in use. */
  /** `both`: on, and what it stands in for is kept too (beyond the rules). */
  optionalFeatures: { id: string; name: string; className: string; level: number; summary?: string; instead?: string[]; on: boolean; both: boolean }[];
  /**
   * Each class with optional features, for one switch that takes them all on
   * or off: `ids` are every level's (so later levels follow the choice).
   */
  optionalClasses: { className: string; ids: string[]; on: boolean; some: boolean }[];
  spellSlots: { level: number; total: number; used: number }[];
  pactSlots?: { count: number; level: number; used: number };
  resources: ResourceResult[];
  /** A resource id another class's actions use → the shared pool it spends (Channel Divinity). */
  resourceAliases?: Record<string, string>;
  proficiencies: { armor: string[]; weapons: string[]; tools: string[]; languages: string[]; removed: { kind: string; target: string; reason?: string }[] };
  defenses: { resist: string[]; immune: string[]; vulnerable: string[] };
  senses: Record<string, number>;
  /** Where each sense's range comes from, best first (race 60, Goggles of Night +60 → 120). */
  senseSources: Record<string, { label: string; value: number }[]>;
  /** On/off states some active feature reads (Rage, Mage Armor, a lit Flame Tongue), for the UI to offer as switches. */
  /** `inverted`: on by default; switching it off sets the state `name` (a rune you know: "rune-fire-off"). */
  toggles: { name: string; label: string; on: boolean; reminders?: string[]; inverted?: boolean }[];
  /** Features that are on by themselves (Aura of Protection), with what they do; off while unconscious and so on. */
  featureTags: FeatureTag[];
  /** Race traits, background, class and subclass features, feats and table rules, in sheet order, with their text when loaded. */
  features: FeatureEntry[];
  /** Companions from features (Primal Companion), with their stat blocks. */
  companions: CompanionResult[];
  /** A druid's Wild Shape limits (CR, flying and swimming, hours, bonus action). */
  wildShape?: WildShapeLimits;
  /** The stat block in use while in Wild Shape or polymorphed. */
  shape?: ShapeResult;
  /** What the table gave beyond the rules, with a readable name and why. */
  extras: { id: string; kind: Character["extras"][number]["kind"]; value: string; name: string; tag: string; reason: string }[];
  /**
   * Material components a focus can't replace, for the spells the character
   * has (known, prepared, in the spellbook or granted), and whether they have them.
   */
  components: { spell: string; spellName: string; material: string; costly: boolean; consumed: boolean; have: boolean; count: number }[];
  /** Attacks per Attack action: 2 with Extra Attack. */
  attacksPerAction: number;
  /** More of them now, on your first turn of the combat (Dread Ambusher), counted in attacksPerAction. */
  firstTurnAttacks?: { count: number; label: string };
  /** Carried weight and the encumbrance rule picked ("none": not tracked). */
  encumbrance: {
    rule: "standard" | "variant" | "none";
    carried: number;
    coins: number;
    capacity: number;
    /** Push, drag or lift: twice the capacity. */
    pushLift: number;
    /** The size it's worked out for, and the multiple of Strength × 15 it gives. */
    size: string;
    factor: number;
    encumberedAt?: number;
    heavyAt?: number;
    state: "fine" | "encumbered" | "heavy" | "over";
    note?: string;
  };
  /** Your size: your own (race or set by hand), and now, with what changed it (Giant's Might, Enlarge/Reduce). */
  size: { base: string; now: string; why: string[] };
  /** Uses that come back when you roll initiative with none left (Relentless, Perfect Self). */
  initiativeRegains: { resource: string; amount: number; from: string }[];
  /** Effects put on you when you finish a long rest (Tranquility: Sanctuary), with their save DC. */
  afterLongRest: { effect: string; minutes?: number; dc?: number; from: string }[];
  /** Reminders when you cast a spell of `minLevel` or higher (Voice of Authority). */
  castReminders: { text: string; minLevel: number; from: string; damageTypes?: string[]; spells?: string[]; time?: string; offers?: string }[];
  /**
   * Metamagic options known (a sorcerer's picks, Metamagic Adept's two), and the points that pay for them
   * (Metamagic Adept's first: they're only good for Metamagic). Absent: none known.
   */
  metamagic?: { options: { id: MetamagicId; name: string; from: string }[]; pools: { resource: string; name: string; remaining: number }[]; chaMod: number };
  /** Uses back at the end of a short rest (Sorcerous Restoration). */
  shortRestRegains: { resource: string; amount: number; from: string }[];
  /**
   * Holding your breath: how many rounds (1 + Constitution modifier minutes, at least 30 seconds; Lizardfolk: 15 minutes),
   * or none when you never need to (Unending Breath); `notes`: what else changes it (you breathe water).
   */
  breath: { rounds?: number; label: string; notes: string[] };
  /** Rounds you last once you run out of breath (your Constitution modifier, at least 1). */
  suffocationRounds: number;
  /** You can't be surprised, and why (Alert). */
  notSurprised?: string;
  /** A Hit Die heals this many times what it would (Periapt of Wound Closure: twice). */
  hitDieMultiplier?: { value: number; label: string };
  /** How long a long rest takes for you: 4 hours for a trance (elves) or a Reborn's deathless rest, else 8; and why. */
  longRest: { hours: number; why?: string };
  /** Healing dice you roll for yourself count as their maximum, and why (Gift of the Ever-Living Ones, with the familiar near). */
  selfMaxHealing?: string;
  /** Rule permissions: two-weapon fighting with non-light weapons (Dual Wielder), ability modifier on off-hand damage (the style). */
  rules: { twoWeaponNonLight: boolean; twoWeaponAbility: boolean; durable: boolean; heavyArmorMaster: boolean; warCaster: boolean };
  /** The armor worn, and whether it's made of metal (Shocking Grasp, Heat Metal): unknown for armor the app can't tell. */
  wornArmor?: { name: string; metal?: boolean };
  /** When you'd drop to 0 hit points, you drop to `hp` instead, once (its resource); `allies`: temporary HP for your allies then (Tattoo of Last Hope). */
  zeroInstead?: { label: string; hp: number; resource?: string; allies?: number };
  /** Data problems found while deriving (missing choices, too many attuned items). */
  warnings: string[];
}

interface ActiveMod {
  mod: Modifier;
  source: Source;
}

type WeaponLike = {
  category: "simple" | "martial";
  kind: "melee" | "ranged";
  group?: string;
  damage: string;
  damageType: string;
  versatileDamage?: string;
  properties: string[];
  range?: [number, number];
};

function proficiencyBonus(level: number): number {
  return 2 + Math.floor((level - 1) / 4);
}

/** "roll.attack.*" matches "roll.attack.weapon.ranged"; an exact selector matches only itself. */
export function selectorMatches(selector: string, key: string): boolean {
  if (selector === key) return true;
  if (selector.endsWith(".*")) return key.startsWith(selector.slice(0, -1));
  return false;
}

/**
 * Computes the full derived sheet. Pure: the same character and content
 * always give the same result, and nothing is stored back on the character.
 */
/** An inventory line's weight: the item's weight times how many, scaled by what's left of each when it's sold by length or count (a rope cut to 30 of its 50 feet). */
export function itemWeight(def: { weight?: number | undefined; measure?: { per: number } | undefined } | undefined, inst: { quantity: number; amount?: number | undefined }): number {
  const w = (def?.weight ?? 0) * inst.quantity;
  return def?.measure && inst.amount !== undefined ? (w * inst.amount) / def.measure.per : w;
}

/** Your own first turn of this combat, while it lasts. */
export const onFirstTurn = (c: Character): boolean => !!c.combat && c.combat.round === 1 && c.combat.myTurn;

export function derive(c: Character, baseReg: ContentRegistry): DerivedSheet {
  // The character's own actions and spells join the content for this character.
  const reg = withCustom(baseReg, c);
  const warnings: string[] = [];
  const duplicatePicks: { feature: string; pickedIn: string }[] = [];
  const sources = collectSources(c, reg, duplicatePicks);
  const level = c.classes.reduce((t, cl) => t + cl.level, 0);
  // Proficiency bonus: by level, then changed by hand (at least +1... or whatever the DM says: never below 0).
  const pbAdj = c.pbAdjust ?? { bonus: 0, penalty: 0 };
  const pbWhy = pbAdj.note ? ` (${pbAdj.note})` : "";
  const pbBreakdown = sum([
    { label: `Level ${level}`, value: proficiencyBonus(level) },
    ...(pbAdj.bonus ? [{ label: `Bonus by hand${pbWhy}`, value: pbAdj.bonus }] : []),
    ...(pbAdj.penalty ? [{ label: `Penalty by hand${pbWhy}`, value: -pbAdj.penalty }] : []),
    // An item that raises it (Ioun Stone of Mastery: +1).
    ...sources.flatMap((s) => (s.grant.modifiers ?? []).filter((m) => m.selector === "stat.pb" && m.op === "add" && typeof m.value === "number").map((m) => ({ label: m.label ?? s.label, value: m.value as number }))),
  ]);
  const pb = Math.max(0, pbBreakdown.total);
  const classLevels = Object.fromEntries(c.classes.map((cl) => [cl.class, cl.level]));
  // A companion out with you can give you something (Bond of Fang and Scale: resistance to the drake's essence).
  for (const s of [...sources]) {
    for (const d of s.grant.companions ?? []) {
      const res = companionOwnerResist(d, c.companions[d.id], classLevels);
      if (res.length)
        sources.push({ id: `${s.id}#${d.id}-owner`, label: res[0]!.label, grant: { modifiers: res.map((r) => ({ selector: `defense.resist.${r.type}`, op: "resist" as const, mode: "auto" as const, label: r.label })) }, choices: {} });
    }
  }

  /** An item as it is: one that can be several weapons or armors (Frost Brand: a greatsword) takes the picked one's stats. */
  const itemAs = (inst: Character["inventory"][number]) => {
    const def = reg.get(inst.item, "item");
    const b = inst.base ? reg.find(inst.base, "item") : undefined;
    if (!b) return { def, name: inst.name ?? def.name };
    return { def: { ...def, ...(b.weapon ? { weapon: b.weapon } : {}), ...(b.armor ? { armor: b.armor } : {}), ...(b.weight !== undefined ? { weight: b.weight } : {}) }, name: inst.name ?? `${def.name} (${b.name})` };
  };
  // Equipment state the conditions need.
  const equipped = c.inventory
    .filter((i) => i.equipped)
    .map((i) => ({ inst: i, def: itemAs(i).def }));
  const armorWorn = equipped.find((e) => e.def.category === "armor" && e.def.armor);
  const shieldHeld = equipped.find((e) => e.def.category === "shield");

  // An item that needs attunement is only its plain self until you attune to it: a +3 sword is a sword (DMG p. 136).
  const magicBonusOf = (e: { inst: Character["inventory"][number]; def: { requiresAttunement?: boolean; magic?: { bonus?: number | undefined } | undefined } }): number => (e.def.requiresAttunement && !e.inst.attuned ? 0 : e.def.magic?.bonus ?? 0);
  for (const e of equipped) if (e.def.magic?.bonus && !magicBonusOf(e)) warnings.push(`${e.inst.name ?? e.def.name}: not attuned, so its +${e.def.magic.bonus} doesn't apply. Attune to it in Items.`);
  // You can't attune to two copies of one item, and their effects don't add up (DMG p. 138).
  const copies = c.inventory.filter((i) => i.attuned && i.item !== "custom").map((i) => i.item);
  for (const id of new Set(copies.filter((x, k) => copies.indexOf(x) !== k))) warnings.push(`${reg.find(id, "item")?.name ?? id}: attuned to more than one; you can attune to only one copy of an item.`);
  const attunedCount = c.inventory.filter((i) => i.attuned).length;
  if (attunedCount > 3) warnings.push(`${attunedCount} items attuned; the limit is 3.`);
  {
    const bonded = (c.customCompanions ?? []).filter((x) => x.bond === "rangers-companion");
    if (bonded.length > 1) warnings.push(`${bonded.length} companions are bonded as your Ranger's Companion; the feature gives you one. Only one should be.`);
    if (bonded.length && !sources.some((s) => s.id === "feature:rangers-companion"))
      warnings.push(`${bonded.map((x) => x.name).join(", ")}: bonded as a Ranger's Companion, but that feature isn't in use (it needs the Beast Master's Ranger's Companion, not Primal Companion), so its bonuses are off.`);
  }

  // Ability scores: base, fixed bonuses, then bonuses to abilities the player picked.
  const choicesOf = (s: Source) => {
    const ch = s.grant.abilityChoice;
    return !ch ? [] : Array.isArray(ch) ? ch : [ch];
  };
  const chosenBonus = (s: Source, ab: Ability): number => choicesOf(s).reduce((n, ch) => n + ((s.choices[ch.choice] ?? []).includes(ab) ? ch.amount : 0), 0);
  for (const s of sources) {
    const list = choicesOf(s);
    if (!list.length) continue;
    const def = reg.has(s.id) ? (reg.find(s.id, "race") ?? reg.find(s.id, "feat") ?? reg.find(s.id, "feature")) : undefined;
    for (const ch of list) {
      const newOnly = (def as { choices?: { id: string; newOnly?: boolean }[] } | undefined)?.choices?.find((x) => x.id === ch.choice)?.newOnly;
      if (newOnly && !c.builtInApp) continue;
      if (!(s.choices[ch.choice]?.length)) warnings.push(`${s.label}: choice "${ch.choice}" has not been made.`);
    }
    // +2 to one and +1 to another: the same ability twice is beyond the rules (warned, kept).
    if (list.length > 1) {
      const picks = list.flatMap((ch) => s.choices[ch.choice] ?? []);
      if (new Set(picks).size < picks.length) warnings.push(`${s.label}: the same ability picked twice; the rule asks for different ones.`);
    }
  }
  // The race's increases, some put on other abilities (Customizing Your Origin).
  const raceLines = raceBonusLines(c, reg);
  {
    const landed = raceLines.map((l) => l.to);
    const twice = ABILITIES.filter((a) => landed.filter((x) => x === a).length > 1);
    if (raceLines.some((l) => l.to !== l.from) && twice.length)
      warnings.push(`Your race's increases: ${twice.map((a) => ABILITY_NAMES[a]).join(" and ")} ${twice.length > 1 ? "get" : "gets"} two of them. Each increase goes on a different ability: move one.`);
  }
  const abilities = {} as Record<Ability, AbilityResult>;
  for (const ab of ABILITIES) {
    const parts: Part[] = [{ label: "Base score", value: c.abilities[ab] ?? 10 }];
    for (const s of sources) {
      const isRace = s.id === c.race && raceLines.length > 0;
      const bonus = (isRace ? 0 : (s.grant.abilityBonuses?.[ab] ?? 0)) + chosenBonus(s, ab);
      if (bonus) parts.push({ label: s.label, value: bonus });
      if (isRace)
        for (const l of raceLines.filter((x) => x.to === ab)) parts.push({ label: l.to === l.from ? s.label : `${s.label} (its ${ABILITY_NAMES[l.from]} ${l.amount >= 0 ? "+" : ""}${l.amount}, moved here)`, value: l.amount });
    }
    let fromAsi = 0;
    for (const a of c.asi) {
      const n = a.abilities?.[ab];
      if (n) parts.push({ label: `Ability Score Improvement (${reg.find(a.class, "class")?.name ?? a.class} ${a.level})`, value: n });
      fromAsi += n ?? 0;
    }
    // "You can't increase an ability score above 20 using this feature" (PHB p. 15).
    // A bonus that comes with a higher maximum (Primal Champion's +4) isn't held to the ASI's 20.
    const pastCap = sources.reduce((t, s) => t + (s.grant.abilityMax?.[ab] ? (s.grant.abilityBonuses?.[ab] ?? 0) : 0), 0);
    const beforeHand = parts.reduce((t, p) => t + p.value, 0) - pastCap;
    const asiOver = fromAsi > 0 && beforeHand > 20;
    if (asiOver) warnings.push(`${ABILITY_NAMES[ab]} is ${beforeHand} from Ability Score Improvements, but they can't raise a score above 20. Take ${Math.min(fromAsi, beforeHand - 20)} back, or put it in another ability.`);
    // Permanent changes (Manual of Gainful Exercise: +2, and the maximum becomes 22; a curse: -1).
    const adj = c.abilityAdjust?.[ab];
    // A feature that raises the maximum (Primal Champion: 24).
    let max = Math.max(20, ...sources.map((s) => s.grant.abilityMax?.[ab] ?? 0));
    for (const p of adj?.permanent ?? []) {
      parts.push({ label: `${p.amount > 0 ? "Permanent bonus" : "Permanent penalty"}${p.from ? ` (${p.from})` : ""}`, value: p.amount });
      if (p.newMax) max = Math.max(max, p.newMax);
    }
    // Changed by hand: a bonus, a penalty (Strength drain), then "becomes N" (Amulet of Health) if that's higher.
    if (adj?.bonus) parts.push({ label: "Bonus (by hand)", value: adj.bonus });
    if (adj?.penalty) parts.push({ label: adj.penaltyEndsOnRest ? "Penalty (until a rest)" : "Penalty (by hand)", value: -adj.penalty });
    if (adj?.setTo !== undefined) {
      const now = parts.reduce((t, p) => t + p.value, 0);
      if (adj.setTo > now) parts.push({ label: `Becomes ${adj.setTo}${adj.setNote ? ` (${adj.setNote})` : ""}`, value: adj.setTo - now });
    }
    // An effect that sets the score while it lasts (Potion of Giant Strength): the highest one, if it's higher.
    let setMin: { label: string; value: number } | undefined;
    for (const s of sources)
      for (const m of s.grant.modifiers ?? []) {
        if (m.op !== "setMin" || m.selector !== `stat.ability.${ab}` || m.value === undefined) continue;
        const v = Number(typeof m.value === "string" ? m.value : m.value);
        if (Number.isFinite(v) && (!setMin || v > setMin.value)) setMin = { label: m.label ?? s.label, value: v };
      }
    if (setMin) {
      const now = parts.reduce((t, p) => t + p.value, 0);
      if (setMin.value > now) parts.push({ label: `Becomes ${setMin.value} (${setMin.label})`, value: setMin.value - now });
    }
    // An effect that holds the score down while it lasts (Wish's stress: Strength 3): the lowest one, if it's lower.
    let cap: { label: string; value: number } | undefined;
    for (const s of sources)
      for (const m of s.grant.modifiers ?? []) {
        if (m.op !== "set" || m.selector !== `stat.ability.${ab}` || typeof m.value !== "number") continue;
        if (!cap || m.value < cap.value) cap = { label: m.label ?? s.label, value: m.value };
      }
    if (cap) {
      const now = parts.reduce((t, p) => t + p.value, 0);
      if (cap.value < now) parts.push({ label: `At most ${cap.value} (${cap.label})`, value: cap.value - now });
    }
    const score = sum(parts);
    if (score.total <= 0) warnings.push(`${ABILITY_NAMES[ab]} is ${score.total}: at 0 the character dies (Strength drain) or worse. Check with your DM.`);
    if (score.total > max && adj?.setTo === undefined && !setMin && !asiOver) warnings.push(`${ABILITY_NAMES[ab]} is ${score.total}, above ${max === 20 ? "the usual maximum of 20" : `its maximum of ${max}`}.`);
    abilities[ab] = { score, modifier: Math.floor((score.total - 10) / 2), max, ...(asiOver ? { asiOver } : {}) };
  }
  const mods = Object.fromEntries(ABILITIES.map((a) => [a, abilities[a].modifier])) as Record<Ability, number>;
  // "spellmod": the best spellcasting ability modifier among your classes (Charisma, Wisdom or Intelligence otherwise).
  const castingAbilities = c.classes.map((cl) => reg.find(cl.class, "class")?.spellcasting?.ability).filter((a): a is Ability => typeof a === "string");
  const spellMod = castingAbilities.length ? Math.max(...castingAbilities.map((a) => mods[a])) : Math.max(mods.int, mods.wis, mods.cha);
  const ctx: ExprContext = { pb, mods, level, classLevels, spellMod };

  /** Expression context for one source: its level tables resolved at the character's class level. */
  const ctxCache = new Map<Source, ExprContext>();
  const ctxFor = (s: Source): ExprContext => {
    if (s.slotLevel !== undefined) return { ...ctx, slotLevel: s.slotLevel };
    if (!s.scaling) return ctx;
    const cached = ctxCache.get(s);
    if (cached) return cached;
    const scale: Record<string, ValueExpr> = {};
    for (const [name, sc] of Object.entries(s.scaling)) {
      const lvl = sc.class ? (classLevels[sc.class] ?? 0) : ctx.level;
      const row = [...sc.table].sort((a, b) => a[0] - b[0]).filter(([at]) => at <= lvl).at(-1);
      scale[name] = row ? row[1] : 0;
    }
    const result = { ...ctx, scale };
    ctxCache.set(s, result);
    return result;
  };

  // Proficiencies.
  const profs: Record<Exclude<Proficiency["kind"], "skillOrExpertise">, Set<string>> = {
    save: new Set(),
    skill: new Set(),
    expertise: new Set(),
    armor: new Set(),
    weapon: new Set(),
    tool: new Set(),
    language: new Set(),
  };
  const resolveTargets = (p: Proficiency, s: Source): string[] => {
    if (typeof p.target === "string") return [p.target];
    const chosen = s.choices[p.target.choice];
    // A custom background with both picks as languages has no tools to choose (or none as languages): nothing missing.
    if (s.id === "background:custom" && !chosen?.length) {
      const langs = c.customBackground?.languages ?? 1;
      if ((p.target.choice === "tools" && langs === 2) || (p.target.choice === "languages" && langs === 0)) return [];
    }
    if (!chosen || chosen.length === 0) {
      warnings.push(`${s.label}: choice "${p.target.choice}" has not been made.`);
      return [];
    }
    // "No skill" / "No language": picked on purpose, gives nothing.
    return chosen.filter((v) => v !== NO_PICK);
  };
  const upgrades: string[] = [];
  // Who gave each skill, tool, language or expertise first, to catch a pick of something you already have.
  const givenBy = new Map<string, { label: string; picked: boolean }>();
  const dupeNames: Record<string, string> = { skill: "skill", expertise: "expertise", tool: "tool", language: "language" };
  for (const s of sources) {
    for (const p of s.grant.proficiencies ?? []) {
      for (const t of resolveTargets(p, s)) {
        if (p.kind === "skillOrExpertise") upgrades.push(t);
        else profs[p.kind].add(t);
        if (!(p.kind in dupeNames)) continue;
        const key = `${p.kind}|${t.toLowerCase()}`;
        const picked = typeof p.target !== "string";
        const first = givenBy.get(key);
        if (!first) givenBy.set(key, { label: s.label, picked });
        else if ((picked || first.picked) && first.label !== s.label) {
          const name = p.kind === "skill" || p.kind === "expertise" ? SKILL_NAMES[t as Skill] ?? t : t;
          warnings.push(`${name}: you have this ${dupeNames[p.kind]} from ${first.label} and from ${s.label}; it counts once. Pick something else where you chose it.`);
        }
      }
    }
  }
  // The same feat twice (one the rules don't let you repeat).
  {
    const seen = new Set<string>(pickedFeats(c, reg, sources).keys());
    for (const f of c.feats) {
      if (seen.has(f.feat) && f.feat !== "feat:elemental-adept") warnings.push(`${reg.find(f.feat, "feat")?.name ?? f.feat} is taken twice; it counts once. Pick another feat for ${f.from ?? "one of them"}.`);
      seen.add(f.feat);
    }
  }
  for (const d of duplicatePicks) {
    const f = reg.find(d.feature, "feature");
    const where = (reg.find(d.pickedIn, "feature") ?? reg.find(d.pickedIn, "feat"))?.name ?? d.pickedIn;
    warnings.push(`${f?.name ?? d.feature} is picked again in ${where}, but you already have it; it counts once. Pick something else there.`);
  }
  // Proficiency, or expertise when another source already gives proficiency.
  for (const t of upgrades) {
    if (profs.skill.has(t)) profs.expertise.add(t);
    else profs.skill.add(t);
  }
  // Taken away by the table (a DM ruling), whatever gives them. No skill proficiency means no expertise either.
  for (const r of c.profRemoved ?? []) {
    profs[r.kind].delete(r.target);
    if (r.kind === "skill") profs.expertise.delete(r.target);
  }

  // Modifiers.
  // Maneuvers: each known maneuver shows up where it's used, spending a die from its pool.
  {
    const pools = [
      { src: "feature:battle-master-combat-superiority", choice: "maneuvers", resource: "superiority-dice", die: "scale.die" },
      { src: "feat:martial-adept", choice: "maneuvers", resource: "martial-adept-superiority", die: "1d6" },
      { src: "feature:style-superior-technique", choice: "maneuver", resource: "superiority-dice-technique", die: "1d6" },
    ];
    const done = new Set<string>();
    const dc = 8 + pb + Math.max(mods.str, mods.dex);
    for (const p of pools) {
      const s = sources.find((x) => x.id === p.src);
      if (!s) continue;
      const names = (s.choices[p.choice] ?? []).filter((n) => !done.has(n));
      names.forEach((n) => done.add(n));
      if (!names.length) continue;
      const g = maneuverGrant(names, p.die, p.resource, dc);
      sources.push({ id: `${s.id}#maneuvers`, label: s.label, grant: g, choices: {}, ...(s.scaling ? { scaling: s.scaling } : {}) });
    }
  }
  const active: ActiveMod[] = sources.flatMap((source) => (source.grant.modifiers ?? []).map((mod) => ({ mod, source })));

  // Carried weight: items (equipped or not) and coins (50 to the pound). Encumbrance, by the rule the player picked.
  const strScore = abilities.str.score.total;
  const itemsWeight = c.inventory.reduce((w, i) => w + itemWeight(reg.find(i.item, "item"), i), 0);
  const coins = Object.values(c.currency ?? {}).reduce((n: number, v) => n + (v ?? 0), 0);
  const carried = Math.round((itemsWeight + coins / 50) * 10) / 10;
  // Carrying capacity by size (PHB p. 176): Tiny ×½, Small and Medium ×1, then ×2 for each size above Medium.
  // Powerful Build counts you one size larger; Enlarge/Reduce on you, one up or down.
  const SIZES = ["tiny", "small", "medium", "large", "huge", "gargantuan"] as const;
  const baseSize = (c.size ?? reg.find(c.race, "race")?.size ?? "medium").toLowerCase();
  const sizeWhy: string[] = [];
  let sizeStep = Math.max(0, SIZES.indexOf(baseSize as (typeof SIZES)[number]));
  const build = sources.find((s) => /powerful-build/.test(s.id));
  if (build) {
    sizeStep += 1;
    sizeWhy.push(`${build.label}: one size larger`);
  }
  // Your size now (Giant's Might: Large, or Huge with Runic Juggernaut; Enlarge/Reduce: one up or down), shown on the sheet.
  // A "stat.size" set (to the size's index, 0 = Tiny) makes you that size when you're smaller; on a switch it holds while it's on.
  const baseStep = Math.max(0, SIZES.indexOf(baseSize as (typeof SIZES)[number]));
  let nowStep = baseStep;
  const nowWhy: string[] = [];
  for (const a of active) {
    if (a.mod.selector !== "stat.size" || a.mod.op !== "set" || a.mod.mode === "suggested") continue;
    const w = a.mod.when;
    if (w && (w.text || (w.toggle && !c.toggles.includes(w.toggle)) || (w.toggleOff && c.toggles.includes(w.toggleOff)))) continue;
    const v = Math.max(0, Math.min(SIZES.length - 1, evalFlat(a.mod.value ?? 0, ctxFor(a.source))));
    if (v > nowStep) {
      nowStep = v;
      nowWhy.push(`${a.mod.label ?? a.source.label}: ${SIZES[v]}`);
    }
  }
  const enlarge = c.effects.find((e) => e.effect === "effect:enlarge-reduce" && e.choice);
  if (enlarge) {
    nowStep = Math.max(0, Math.min(SIZES.length - 1, nowStep + (enlarge.choice === "Enlarge" ? 1 : -1)));
    nowWhy.push(`${enlarge.choice === "Enlarge" ? "Enlarged" : "Reduced"}: one size ${enlarge.choice === "Enlarge" ? "larger" : "smaller"}`);
  }
  const sizeNow = { base: SIZES[baseStep]!, now: SIZES[nowStep]!, why: nowWhy };
  // Carrying: your size now, and Powerful Build one larger.
  sizeStep = nowStep + (build ? 1 : 0);
  sizeWhy.push(...nowWhy);
  sizeStep = Math.max(0, Math.min(SIZES.length - 1, sizeStep));
  const bigger = sizeStep === 0 ? 0.5 : sizeStep <= 2 ? 1 : 2 ** (sizeStep - 2);
  const sizeName = SIZES[sizeStep]!;
  const encRule = c.settings.encumbrance;
  const encumbrance: DerivedSheet["encumbrance"] = { rule: encRule ?? "none", carried, coins, capacity: strScore * 15 * bigger, pushLift: strScore * 30 * bigger, size: sizeName, factor: bigger, state: "fine" };
  if (sizeWhy.length) encumbrance.note = `${sizeWhy.join("; ")}: counted as ${sizeName}.`;
  if (encRule === "variant") {
    encumbrance.encumberedAt = strScore * 5 * bigger;
    encumbrance.heavyAt = strScore * 10 * bigger;
    encumbrance.state = carried > encumbrance.capacity ? "over" : carried > encumbrance.heavyAt ? "heavy" : carried > encumbrance.encumberedAt ? "encumbered" : "fine";
  } else if (encRule === "standard") encumbrance.state = carried > encumbrance.capacity ? "over" : "fine";
  if (encRule && encumbrance.state === "over") warnings.push(`Carrying ${carried} lb., over your carrying capacity of ${encumbrance.capacity} lb.: beyond that you can only push, drag or lift (up to twice the capacity).`);
  // Variant: heavily encumbered (and over): disadvantage on checks, attacks and saves with Strength, Dexterity or Constitution.
  if (encRule === "variant" && (encumbrance.state === "heavy" || encumbrance.state === "over")) {
    const source: Source = { id: "rule:encumbrance", label: "Heavily encumbered", grant: {}, choices: {} };
    for (const ab of ["str", "dex", "con"] as const)
      for (const sel of [`roll.check.${ab}`, `roll.save.${ab}`]) active.push({ mod: { selector: sel, op: "disadvantage", mode: "auto", label: "Heavily encumbered" } as Modifier, source });
    active.push({ mod: { selector: "roll.attack.weapon.*", op: "disadvantage", mode: "auto", label: "Heavily encumbered" } as Modifier, source });
    active.push({ mod: { selector: "roll.initiative", op: "disadvantage", mode: "auto", label: "Heavily encumbered" } as Modifier, source });
  }

  // Conditions on you, with what they include (Paralyzed includes Incapacitated); 0 HP counts as unconscious.
  const onYou = new Set<string>();
  const addCond = (id: string) => {
    if (onYou.has(id)) return;
    onYou.add(id);
    for (const inc of reg.find(id, "effect")?.includes ?? []) addCond(inc);
  };
  for (const e of c.effects) {
    addCond(e.effect);
    // Blindness/Deafness: the condition picked.
    if (e.choice) for (const inc of reg.find(reg.effectId(e.effect), "effect")?.includesByChoice?.[e.choice] ?? []) addCond(inc);
    for (const inc of e.custom?.includes ?? []) addCond(inc);
    if (e.custom?.exhaustion) addCond("condition:exhaustion");
    // A disease's own exhaustion and what it brings at a level (Aleriasa), unless it's suppressed (no source then).
    const ed = e.effect === "custom" ? undefined : reg.find(reg.effectId(e.effect), "effect");
    if (ed?.givesExhaustion && (e.exhaustion ?? 0) > 0 && sources.some((s) => s.effectInstanceId === e.id)) {
      addCond("condition:exhaustion");
      if (ed.includesAtExhaustion && (e.exhaustion ?? 0) >= ed.includesAtExhaustion.at) for (const inc of ed.includesAtExhaustion.includes) addCond(inc);
    }
  }
  // Rage Beyond Death: at 0 hit points while raging you keep fighting.
  const beyondDeath = c.toggles.includes("raging") && sources.some((s) => s.id === "feature:path-of-the-zealot-rage-beyond-death");
  const unconscious = onYou.has("condition:unconscious") || (c.hp.current <= 0 && !c.shape && !beyondDeath);
  const incapacitated = unconscious || onYou.has("condition:incapacitated");
  const paladinLevel = classLevels["class:paladin"] ?? 0;
  const fillTag = (t: string) =>
    t
      .replace(/\{cha\}/g, String(Math.max(1, mods.cha)))
      .replace(/\{wis\}/g, String(Math.max(1, mods.wis)))
      .replace(/\{pb\}/g, String(pb))
      .replace(/\{cleric\}/g, String(classLevels["class:cleric"] ?? 0))
      .replace(/\{druidHalf\}/g, String(Math.floor((classLevels["class:druid"] ?? 0) / 2)))
      .replace(/\{range\}/g, paladinLevel >= 18 ? "30 ft" : "10 ft");

  const conditionState = (when: Condition | undefined): "pass" | "fail" | "unknown" => {
    if (!when) return "pass";
    if (when.conscious && unconscious) return "fail";
    if (when.notIncapacitated && incapacitated) return "fail";
    if (when.noArmor && armorWorn) return "fail";
    if (when.withArmor && !armorWorn) return "fail";
    if (when.noHeavyArmor && armorWorn?.def.armor?.category === "heavy") return "fail";
    if (when.noShield && shieldHeld) return "fail";
    if (when.withShield && !shieldHeld) return "fail";
    for (const [ab, min] of Object.entries(when.minScore ?? {})) {
      if (abilities[ab as Ability].score.total < (min ?? 0)) return "fail";
    }
    if (when.classLevel && (c.classes.find((k) => k.class === when.classLevel!.class)?.level ?? 0) < when.classLevel.min) return "fail";
    if (when.toggle && !c.toggles.includes(when.toggle)) return "fail";
    if (when.notFeature && sources.some((x) => x.id === when.notFeature)) return "fail";
    if (when.toggleOff && c.toggles.includes(when.toggleOff)) return "fail";
    if (when.attackAction && !(c.combat && c.combat.attacks > 0)) return "fail";
    // Your first turn: known in a combat; with none tracked, a benefit you tick yourself is offered, others stay off.
    if (when.firstTurn && (c.combat ? !onFirstTurn(c) : !when.text)) return "fail";
    if (when.text || when.hands) return "unknown";
    return "pass";
  };

  const labelOf = (a: ActiveMod) => a.mod.label ?? a.source.label;
  const flatOf = (a: ActiveMod) => (a.mod.value === undefined ? 0 : evalFlat(a.mod.value, ctxFor(a.source)));

  /** Modifiers that touch any of `keys`. Item-scoped selectors only count for that item. */
  const modsFor = (keys: string[], itemInstanceId?: string): ActiveMod[] => {
    const found = active.filter((a) => {
      if (a.mod.selector.startsWith("item.")) {
        if (!itemInstanceId || a.source.itemInstanceId !== itemInstanceId) return false;
      }
      return keys.some((k) => selectorMatches(a.mod.selector, k));
    });
    // Same stacking key: keep the strongest flat value, else the first.
    const best = new Map<string, ActiveMod>();
    const rest: ActiveMod[] = [];
    const strength = (m: ActiveMod) => {
      try {
        return flatOf(m);
      } catch {
        return 0;
      }
    };
    for (const a of found) {
      const key = a.mod.stackingKey;
      if (!key) {
        rest.push(a);
        continue;
      }
      const current = best.get(key);
      if (!current || strength(a) > strength(current)) best.set(key, a);
    }
    return [...rest, ...best.values()];
  };

  const describeEffect = (a: ActiveMod): string => {
    const m = a.mod;
    if (m.op === "advantage" || m.op === "disadvantage") return m.op;
    if (m.value === undefined) return m.op;
    // Nothing added, something done (Stunning Strike: 1 ki on a hit).
    if (m.value === 0) return "on a hit";
    return evalExpr(m.value, ctxFor(a.source))
      .map((t) => (t.kind === "dice" ? signedDice(t.dice) : signed(t.value)))
      .join(" ");
  };

  // Your spell save DC, for reminders like a smite's save (the best one if you cast with several abilities).
  const spellDcText = (() => {
    const abs = c.classes.map((cl) => reg.find(cl.class, "class")?.spellcasting?.ability).filter((a): a is Ability => typeof a === "string");
    return abs.length ? `DC ${8 + pb + Math.max(...abs.map((a) => mods[a]))}` : "your spell save DC";
  })();
  /** Builds a d20-roll (or damage) breakdown from base parts plus every matching modifier. */
  const roll = (keys: string[], base: Part[], itemInstanceId?: string, noWhenText = false): RollBreakdown => {
    const parts = [...base];
    const dice: DicePart[] = [];
    const advantage: string[] = [];
    const disadvantage: string[] = [];
    const suggestions: Suggestion[] = [];

    let critAt: number | undefined;
    let minD20: number | undefined;
    const autoFail: string[] = [];
    const notes: string[] = [];
    const typedNotes: { text: string; types: string[] }[] = [];
    let minTotal: { value: number; label: string } | undefined;
    let rerollOne: RollBreakdown["rerollOne"];
    for (const a of modsFor(keys, itemInstanceId)) {
      const { mod } = a;
      // A death save is against nothing: an option for saves "against being charmed" or "against poison" isn't one.
      if (noWhenText && mod.when?.text && mod.op !== "sumD20") continue;
      // Piercer: after the damage roll, one die rolled again.
      if (mod.op === "rerollOneDie") {
        if (conditionState(mod.when) !== "fail") {
          // Empowered Spell: up to your Charisma modifier (at least one), for a sorcery point.
          const count = mod.value !== undefined ? Math.max(1, flatOf(a)) : 1;
          rerollOne = { label: labelOf(a), ...(mod.oncePerTurn ? { oncePerTurn: true } : {}), ...(count > 1 ? { count } : {}), ...(mod.spends ? { spends: mod.spends } : {}) };
        }
        continue;
      }
      if (mod.op === "autoFail") {
        if (conditionState(mod.when) === "pass") autoFail.push(labelOf(a));
        continue;
      }
      // A crit range for one target only (Hexblade's Curse): a tick-box on the roll.
      if (mod.op === "critRange" && mod.value !== undefined && conditionState(mod.when) !== "fail" && (mod.mode === "suggested" || conditionState(mod.when) === "unknown")) {
        const v = flatOf(a);
        const s: Suggestion = { label: labelOf(a), effect: `crit on ${v}–20`, apply: { flat: 0, dice: [], critAt: v } };
        if (mod.when?.text) s.reason = mod.when.text;
        suggestions.push(s);
        continue;
      }
      // Stroke of Luck: the d20 counts as a 20 when ticked (and its use is spent).
      if (mod.op === "minD20" && mod.value !== undefined && conditionState(mod.when) !== "fail" && mod.mode === "suggested") {
        const v = flatOf(a);
        const s: Suggestion = { label: labelOf(a), effect: `d20 counts as ${v}`, apply: { flat: 0, dice: [], minD20: v } };
        if (mod.when?.text) s.reason = mod.when.text;
        if (mod.spends) s.spends = mod.spends;
        suggestions.push(s);
        continue;
      }
      if ((mod.op === "critRange" || mod.op === "minD20") && mod.value !== undefined && conditionState(mod.when) === "pass") {
        const v = flatOf(a);
        if (mod.op === "critRange") critAt = Math.min(critAt ?? 20, v);
        else minD20 = Math.max(minD20 ?? 1, v);
        continue;
      }
      if (mod.op === "note") {
        if (conditionState(mod.when) !== "fail" && mod.label) {
          if (mod.forTypes) typedNotes.push({ text: mod.label, types: mod.forTypes });
          else notes.push(mod.label);
        }
        continue;
      }
      // Indomitable Might: a total below your Strength score counts as the score.
      if (mod.op === "atLeastScore" && typeof mod.value === "string" && conditionState(mod.when) === "pass") {
        const ab = mod.value as Ability;
        const v = abilities[ab]?.score.total;
        if (v !== undefined && (!minTotal || v > minTotal.value)) minTotal = { value: v, label: labelOf(a) };
        continue;
      }
      // Overchannel: a tick-box that makes the damage dice deal their maximum.
      if (mod.op === "maximize" && conditionState(mod.when) !== "fail") {
        const s: Suggestion = { label: labelOf(a), effect: mod.forTypes ? `maximum ${mod.forTypes.join(" and ")} damage` : "maximum damage", apply: { flat: 0, dice: [], maximize: true } };
        if (mod.when?.text) s.reason = mod.when.text;
        if (mod.spends) s.spends = mod.spends;
        if (mod.forTypes) s.forTypes = mod.forTypes;
        suggestions.push(s);
        continue;
      }
      // Adama: with advantage or disadvantage, both d20s added together (a total of exactly 20 is a natural 20), then the roll's modifiers.
      if (mod.op === "sumD20" && conditionState(mod.when) !== "fail") {
        const s: Suggestion = { label: labelOf(a), effect: "2d20 added, + modifiers", apply: { flat: 0, dice: [], sumD20: flatOf(a) || 20 } };
        if (mod.when?.text) s.reason = mod.when.text;
        if (mod.spends) s.spends = mod.spends;
        suggestions.push(s);
        continue;
      }
      // Great Weapon Fighting: a tick-box on the damage roll (the player knows whether the weapon is held in two hands).
      if (mod.op === "reroll" && mod.value !== undefined && conditionState(mod.when) !== "fail") {
        const v = flatOf(a);
        const s: Suggestion = { label: labelOf(a), effect: `reroll ${v === 1 ? "1s" : `1–${v}`} once`, apply: { flat: 0, dice: [], rerollAtOrBelow: v } };
        if (mod.when?.text) s.reason = mod.when.text;
        if (mod.when?.hands) s.hands = mod.when.hands;
        if (mod.preset) s.preset = mod.preset;
        suggestions.push(s);
        continue;
      }
      if (!["add", "advantage", "disadvantage"].includes(mod.op)) continue;
      const state = conditionState(mod.when);
      if (state === "fail") continue;
      // For some damage types only, or by the slot it's cast with (Floar's 1d10, Zenith's d10 per level): an option on the
      // roll, ticked by default, so the roll can tell the type and the level.
      // (Only with no level of its own: an effect cast at a level, Spirit Shroud, already knows it.)
      const bySlot = typeof mod.value === "string" && /slotLevel/.test(mod.value) && ctxFor(a.source).slotLevel === undefined;
      const asOption = mod.mode !== "suggested" && state === "pass" && (!!mod.forTypes || bySlot);
      if (state === "unknown" || mod.mode === "suggested" || asOption) {
        const apply: Suggestion["apply"] = { flat: 0, dice: [] };
        if (mod.op === "advantage" || mod.op === "disadvantage") apply.mode = mod.op;
        else if (mod.value !== undefined && bySlot) {
          // Worked out for each slot level; the roll picks its own (1st level until then).
          const at = (l: number) => evalExpr(mod.value!, { ...ctxFor(a.source), slotLevel: l });
          apply.diceBySlot = {};
          for (let l = 1; l <= 9; l++) apply.diceBySlot[l] = at(l).flatMap((t) => (t.kind === "dice" ? [t.dice] : []));
          for (const term of at(1)) {
            if (term.kind === "dice") apply.dice.push(term.dice);
            else apply.flat += term.value;
          }
        } else if (mod.value !== undefined) {
          for (const term of evalExpr(mod.value, ctxFor(a.source))) {
            if (term.kind === "dice") apply.dice.push(term.dice);
            else apply.flat += term.value;
          }
        }
        if (mod.damageType) apply.damageType = mod.damageType;
        const s: Suggestion = { label: labelOf(a), effect: bySlot ? `+${String(mod.value).replace(/slotLevel/, "N")} (N: the spell's level)` : describeEffect(a), apply };
        if (asOption) s.preset = "always";
        // "{spelldc}", and "{dc:con}" for 8 + proficiency + that ability (a rune's save).
        if (mod.when?.text) s.reason = mod.when.text.replace(/\{spelldc\}/g, spellDcText).replace(/\{dc:(str|dex|con|int|wis|cha)\}/g, (_, ab: Ability) => `DC ${8 + pb + mods[ab]}`);
        if (mod.oncePerTurn) s.oncePerTurn = true;
        if (mod.spellAttack) s.spellAttack = mod.spellAttack;
        if (mod.when?.hands) s.hands = mod.when.hands;
        if (mod.spends) s.spends = mod.spends;
        if (mod.forTypes) s.forTypes = mod.forTypes;
        if (mod.group) s.group = mod.group;
        if (mod.preset) s.preset = mod.preset;
        if (a.source.effectInstanceId && mod.preset === "always" && !reg.find(a.source.id, "effect")?.optionsLast) s.endsEffect = a.source.effectInstanceId;
        suggestions.push(s);
        continue;
      }
      if (mod.op === "advantage") advantage.push(labelOf(a));
      else if (mod.op === "disadvantage") disadvantage.push(labelOf(a));
      else if (mod.value !== undefined) {
        for (const term of evalExpr(mod.value, ctxFor(a.source))) {
          if (term.kind === "dice") {
            const d: DicePart = { label: labelOf(a), dice: term.dice };
            if (mod.damageType) d.damageType = mod.damageType;
            dice.push(d);
          } else parts.push({ label: term.label ? `${labelOf(a)} (${term.label})` : labelOf(a), value: term.value });
        }
      }
    }
    // Inspiration: advantage on an attack roll, saving throw or ability check, spent when used.
    if ((c.inspirations ?? 0) > 0 && keys.some((k) => /^roll\.(attack|save|check|initiative)/.test(k)) && !keys.some((k) => /^roll\.damage/.test(k)))
      suggestions.push({ label: "Inspiration", effect: "advantage", reason: `${c.inspirations} on hand; one is spent`, apply: { flat: 0, dice: [], mode: "advantage" } });
    const result: RollBreakdown = { ...sum(parts), dice, advantage, disadvantage, suggestions };
    // Critical range set by hand (Sheet): on every attack roll, unless a feature already gives more.
    const handCrit = c.critAdjust?.at;
    if (handCrit !== undefined && handCrit < 20 && keys.some((k) => k.startsWith("roll.attack.")) && handCrit < (critAt ?? 20)) {
      critAt = handCrit;
      notes.push(`Critical hit on ${handCrit}–20, set by hand${c.critAdjust?.note ? ` (${c.critAdjust.note})` : ""}.`);
    }
    if (critAt !== undefined && critAt < 20) result.critAt = critAt;
    if (rerollOne) result.rerollOne = rerollOne;
    if (minD20 !== undefined && minD20 > 1) result.minD20 = minD20;
    if (autoFail.length) result.autoFail = autoFail;
    if (notes.length) result.notes = notes;
    if (typedNotes.length) result.typedNotes = typedNotes;
    if (minTotal) {
      result.minTotal = minTotal;
      notes.push(`${minTotal.label}: a total below ${minTotal.value} counts as ${minTotal.value}.`);
      result.notes = notes;
    }
    return result;
  };

  /** Flat additions to a stat (AC, speed, HP max); dice are not allowed here. */
  const statAdds = (key: string | string[], ownOnly = false): Part[] => {
    const parts: Part[] = [];
    for (const a of modsFor(typeof key === "string" ? [key] : key)) {
      if (a.mod.op !== "add" || a.mod.value === undefined) continue;
      if (ownOnly && a.mod.selector.endsWith("*")) continue;
      if (conditionState(a.mod.when) !== "pass" || a.mod.mode === "suggested") continue;
      parts.push({ label: labelOf(a), value: flatOf(a) });
    }
    return parts;
  };

  /**
   * A stat with every rule applied in order: base parts and additions, then
   * multipliers (rounded down), then caps ("set": the value becomes at most N).
   * Each step shows up as a line, so "Exhaustion 2: speed halved" reads as -20.
   */
  /** `ownOnly`: only what changes this stat itself, not every speed (a flying speed equal to your walking one already has those). */
  const statWith = (key: string, base: Part[], ownOnly = false): Breakdown => {
    const parts = [...base, ...statAdds(key, ownOnly)];
    const applicable = modsFor([key]).filter((a) => a.mod.value !== undefined && a.mod.mode !== "suggested" && conditionState(a.mod.when) === "pass" && !(ownOnly && a.mod.selector.endsWith("*") && a.mod.op !== "set"));
    for (const a of applicable.filter((x) => x.mod.op === "multiply")) {
      const before = sum(parts).total;
      const factor = Number(a.mod.value);
      const after = Math.floor(before * factor);
      parts.push({ label: `${labelOf(a)} (×${factor})`, value: after - before });
    }
    for (const a of applicable.filter((x) => x.mod.op === "set")) {
      const before = sum(parts).total;
      const cap = flatOf(a);
      if (before > cap) parts.push({ label: `${labelOf(a)} (${cap})`, value: cap - before });
    }
    return sum(parts);
  };

  const abilityPart = (ab: Ability): Part => ({ label: `${ABILITY_NAMES[ab]} modifier`, value: mods[ab] });
  const pbPart = (times = 1): Part =>
    times === 2 ? { label: "Expertise (2 × proficiency)", value: pb * 2 } : { label: "Proficiency bonus", value: pb };

  /** Bonuses and penalties by hand ("save.all", "skill.stealth"), as breakdown lines. */
  const handParts = (key: string, what: string): Part[] => {
    const a = c.rollAdjust?.[key];
    if (!a) return [];
    const why = a.note ? ` (${a.note})` : "";
    return [...(a.bonus ? [{ label: `Bonus by hand, ${what}${why}`, value: a.bonus }] : []), ...(a.penalty ? [{ label: `Penalty by hand, ${what}${why}`, value: -a.penalty }] : [])];
  };

  // Saving throws.
  const saves = {} as Record<Ability, SaveResult>;
  for (const ab of ABILITIES) {
    const proficient = profs.save.has(ab);
    const base = [abilityPart(ab), ...(proficient ? [pbPart()] : []), ...handParts("save.all", "all saves"), ...handParts(`save.${ab}`, "this save")];
    saves[ab] = { ...roll([`roll.save.${ab}`], base), proficient };
  }
  // Cover on a Dexterity save (half +2, three-quarters +5): offered on every one, your call; only the best counts,
  // so with cover already on the sheet only the better one is left, for the difference.
  {
    const dex = saves.dex;
    const has = dex.parts.some((p) => p.label === "Three-quarters cover") ? 5 : dex.parts.some((p) => p.label === "Half cover") ? 2 : 0;
    if (has < 2) dex.suggestions.push({ label: "Half cover", effect: "+2", reason: "something blocks at least half of you from the source", group: "cover", apply: { flat: 2, dice: [] } });
    if (has < 5) dex.suggestions.push({ label: "Three-quarters cover", effect: `+${5 - has}`, reason: has ? "about three-quarters of you is blocked (better than the half cover on your sheet)" : "about three-quarters of you is blocked from the source", group: "cover", apply: { flat: 5 - has, dice: [] } });
  }
  // Death saves: advantage or disadvantage from what covers them (Beacon of Hope; Holy Aura's "all saving throws").
  const deathRoll = roll(["roll.save.death"], [], undefined, true);
  const deathSave = { advantage: deathRoll.advantage, disadvantage: deathRoll.disadvantage };

  // Jack of All Trades (bard 2nd): half the proficiency bonus, rounded down, on ability checks without proficiency.
  const jack = sources.find((s) => s.id === "feature:jack-of-all-trades");
  // Remarkable Athlete (champion 7th): half, rounded up, on Strength, Dexterity and Constitution checks without proficiency.
  // Both are a part of the proficiency bonus, so they don't stack: the better one counts.
  const athlete = sources.find((s) => s.id === "feature:remarkable-athlete");
  const jackPart = (ab?: Ability): Part[] => {
    const options: Part[] = [];
    if (jack) options.push({ label: "Jack of All Trades", value: Math.floor(pb / 2) });
    if (athlete && ab && (ab === "str" || ab === "dex" || ab === "con")) options.push({ label: "Remarkable Athlete", value: Math.ceil(pb / 2) });
    const best = options.sort((a, b) => b.value - a.value)[0];
    return best ? [best] : [];
  };

  // Reliable Talent (Rogue 11th): on an ability check that adds your proficiency bonus (a proficient skill or tool),
  // a d20 of 9 or lower counts as a 10. Automatic, not an option.
  const reliable = sources.find((s) => s.id === "feature:reliable-talent");
  const reliableOn = (r: RollBreakdown) => {
    if (!reliable) return;
    r.minD20 = Math.max(r.minD20 ?? 0, 10);
    (r.notes ??= []).push("Reliable Talent: a d20 of 9 or lower counts as a 10.");
  };

  // Skills.
  const skills = {} as Record<Skill, SkillResult>;
  for (const sk of SKILLS) {
    const ab = SKILL_ABILITY[sk];
    const proficiency: 0 | 1 | 2 = profs.expertise.has(sk) ? 2 : profs.skill.has(sk) ? 1 : 0;
    if (profs.expertise.has(sk) && !profs.skill.has(sk)) {
      warnings.push(`${SKILL_NAMES[sk]}: expertise without proficiency.`);
    }
    const base = [abilityPart(ab), ...(proficiency > 0 ? [pbPart(proficiency)] : jackPart(ab)), ...handParts("skill.all", "all skills"), ...handParts(`skill.${sk}`, "this skill")];
    skills[sk] = { ...roll([`roll.check.skill.${sk}`, `roll.check.${ab}`], base), ability: ab, proficiency };
    if (proficiency > 0) reliableOn(skills[sk]);
  }

  // Armor that hampers stealth (Medium Armor Master: not medium armor).
  const armorDef = armorWorn?.def.armor;
  if (armorWorn && armorDef?.stealthDisadvantage && !(armorDef.category === "medium" && sources.some((s) => s.id === "feat:medium-armor-master")))
    skills.stealth.disadvantage.push(armorWorn.inst.name ?? armorWorn.def.name);
  // Stonecunning and Artificer's Lore: History checks on stonework or on magic items, alchemy and tech add twice the proficiency bonus.
  // Only for those subjects, so they're offered; the bonus brings the total to double, whatever proficiency you already have.
  for (const [id, about] of [
    ["feature:trait-stonecunning", "about the origin of stonework"],
    ["feature:trait-artificers-lore", "about magic items, alchemical objects or technological devices"],
  ] as const) {
    const src = sources.find((s) => s.id === id);
    if (!src) continue;
    const h = skills.history;
    const extra = h.proficiency >= 2 ? 0 : h.proficiency === 1 ? pb : 2 * pb;
    if (extra > 0) h.suggestions.push({ label: src.label, effect: `+${extra}`, reason: `History check ${about}: double proficiency bonus`, apply: { flat: extra, dice: [] } });
  }

  // Tools and instruments: any ability, the player's pick. Expertise in a tool, or "rule.toolExpertise" (Fire Rune), doubles the bonus.
  const toolSlug = (n: string) => n.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const toolDoubler = modsFor(["rule.toolExpertise"]).find((m) => m.mod.op === "allow" && conditionState(m.mod.when) === "pass");
  const toolChecks = (name: string | undefined, proficiency: 0 | 1 | 2) =>
    Object.fromEntries(
      ABILITIES.map((ab) => {
        const r = roll([`roll.check.${ab}`, "roll.check.tool", ...(name ? [`roll.check.tool.${toolSlug(name)}`] : [])], [abilityPart(ab), ...(proficiency > 0 ? [pbPart(proficiency)] : jackPart(ab))]);
        if (proficiency > 0) reliableOn(r);
        return [ab, r];
      }),
    ) as Record<Ability, RollBreakdown>;
  const tools: ToolResult[] = [...profs.tool].sort((a, b) => a.localeCompare(b)).map((name) => {
    const expert = [...profs.expertise].some((e) => toolSlug(e) === toolSlug(name));
    const proficiency: 1 | 2 = expert || toolDoubler ? 2 : 1;
    const r: ToolResult = { name, proficiency, checks: toolChecks(name, proficiency) };
    if (proficiency === 2) r.doubledBy = expert ? "Expertise" : labelOf(toolDoubler!);
    return r;
  });
  const anyTool = toolChecks(undefined, 0);
  const abilityChecks = Object.fromEntries(ABILITIES.map((ab) => [ab, roll([`roll.check.${ab}`], [abilityPart(ab), ...jackPart(ab)])])) as Record<Ability, RollBreakdown>;

  const passive = (sk: Skill): Breakdown => {
    const s = skills[sk];
    const parts: Part[] = [{ label: "Base", value: 10 }, ...s.parts, ...statAdds(`stat.passive.${sk}`), ...handParts("passive.all", "all passives"), ...handParts(`passive.${sk}`, "this passive")];
    if (s.advantage.length && !s.disadvantage.length) parts.push({ label: `Advantage (${s.advantage.join(", ")})`, value: 5 });
    if (s.disadvantage.length && !s.advantage.length) parts.push({ label: `Disadvantage (${s.disadvantage.join(", ")})`, value: -5 });
    return sum(parts);
  };

  // Armor Class: the best base formula, then shield and flat bonuses.
  const acCandidates: Part[][] = [];
  if (armorWorn?.def.armor) {
    const a = armorWorn.def.armor;
    const parts: Part[] = [{ label: armorWorn.inst.name ?? armorWorn.def.name, value: a.base }];
    if (magicBonusOf(armorWorn)) parts.push({ label: "Magic armor", value: magicBonusOf(armorWorn) });
    if (a.category === "light") parts.push(abilityPart("dex"));
    if (a.category === "medium") {
      const caps = modsFor(["stat.ac"]).filter(
        (m) => m.mod.op === "mediumArmorDexCap" && m.mod.value !== undefined && conditionState(m.mod.when) === "pass",
      );
      const cap = Math.max(2, ...caps.map(flatOf));
      parts.push(mods.dex > cap ? { label: `Dexterity modifier (max ${cap})`, value: cap } : abilityPart("dex"));
    }
    acCandidates.push(parts);
  } else {
    acCandidates.push([{ label: "Unarmored", value: 10 }, abilityPart("dex")]);
  }
  for (const a of modsFor(["stat.ac"])) {
    if (a.mod.op !== "acBase" || a.mod.value === undefined) continue;
    if (conditionState(a.mod.when) !== "pass" || a.mod.mode === "suggested") continue;
    acCandidates.push(
      evalExpr(a.mod.value, ctxFor(a.source)).map((t) => {
        if (t.kind === "dice") throw new Error(`AC formula cannot contain dice (${labelOf(a)})`);
        return { label: t.label ?? labelOf(a), value: t.value };
      }),
    );
  }
  const bestAc = acCandidates.reduce((best, cand) => (sum(cand).total > sum(best).total ? cand : best));
  const acParts = [...bestAc];
  if (shieldHeld) {
    acParts.push({ label: shieldHeld.inst.name ?? shieldHeld.def.name, value: shieldHeld.def.shieldBonus ?? 2 });
    if (magicBonusOf(shieldHeld)) acParts.push({ label: "Magic shield", value: magicBonusOf(shieldHeld) });
  }
  acParts.push(...statAdds("stat.ac"));
  const ac = sum(acParts);

  // Initiative is a Dexterity check, so check bonuses apply too.
  // Initiative is a Dexterity check: Jack of All Trades counts.
  const initiative = roll(["roll.initiative", "roll.check.dex"], [abilityPart("dex"), ...jackPart("dex")]);

  // Jumping (PHB p. 182). Selectors: stat.jump.* (both jumps, both ways: Athlete, Peerless Athlete, and the
  // multipliers: Jump, Step of the Wind, Boots of Striding and Springing), stat.jump.long.* / stat.jump.high.*,
  // and the running ones only (stat.jump.long.running: Remarkable Athlete, Second-Story Work).
  const jumpOf = (key: string, base: Part[]): Breakdown => {
    const b = statWith(key, base);
    return b.total < 0 ? { total: 0, parts: [...b.parts, { label: "Not less than 0", value: -b.total }] } : b;
  };
  const highBase = 3 + mods.str;
  const runUpSet = modsFor(["stat.jump.runup"]).filter((a) => a.mod.op === "set" && conditionState(a.mod.when) === "pass");
  const bestial = (c.choices["feature:path-of-the-beast-bestial-soul"]?.trait ?? []).includes("Jumping") && sources.some((s) => s.id === "feature:path-of-the-beast-bestial-soul");
  const jump: DerivedSheet["jump"] = {
    long: {
      running: jumpOf("stat.jump.long.running", [{ label: "Strength score", value: strScore }]),
      standing: jumpOf("stat.jump.long.standing", [{ label: "Half your Strength score (standing)", value: Math.floor(strScore / 2) }]),
    },
    high: {
      running: jumpOf("stat.jump.high.running", [{ label: "3 + Strength modifier", value: Math.max(0, highBase) }]),
      standing: jumpOf("stat.jump.high.standing", [{ label: "Half of 3 + Strength modifier (standing)", value: Math.floor(Math.max(0, highBase) / 2) }]),
    },
    runUp: runUpSet.length ? Math.min(...runUpSet.map((a) => flatOf(a))) : 10,
    dice: bestial ? [{ label: "Bestial Soul (Jumping)", dice: "1d10" }] : [],
  };

  // Speed.
  const race = reg.get(c.race, "race");
  const speedBase: Part[] = [{ label: race.name, value: race.speed }];
  // Heavy armor without its Strength: 10 ft slower (not for dwarves).
  const strNeed = armorWorn?.def.armor?.strengthRequired;
  if (armorWorn && strNeed && strScore < strNeed && !/dwarf/.test(c.race) && race.group !== "Dwarf") speedBase.push({ label: `${armorWorn.inst.name ?? armorWorn.def.name} (needs Strength ${strNeed})`, value: -10 });
  if (encumbrance.state === "encumbered") speedBase.push({ label: `Encumbered (over ${encumbrance.encumberedAt} lb.)`, value: -10 });
  if (encumbrance.state === "heavy" || (encRule === "variant" && encumbrance.state === "over")) speedBase.push({ label: `Heavily encumbered (over ${encumbrance.heavyAt} lb.)`, value: -20 });
  const speed = statWith("stat.speed.walk", speedBase);
  // Supreme Sneak (Thief 9th): advantage on Stealth if you've moved no more than half your speed this turn.
  // In combat on your turn the app knows how far you've moved: ticked when it holds, a warning when it doesn't.
  const sneak = skills.stealth.suggestions.find((x) => x.label === "Supreme Sneak");
  if (sneak && c.combat?.myTurn) {
    const half = Math.floor(speed.total / 2);
    const moved = c.combat.moved ?? 0;
    if (moved <= half) {
      sneak.preset = "always";
      sneak.reason = `you've moved ${moved} ft this turn, no more than half your speed (${half} ft)`;
    } else sneak.reason = `⚠ you've moved ${moved} ft this turn, more than half your speed (${half} ft): no advantage`;
  }
  /** Swim, fly and climb speeds from features and effects: the best of each kind, then the same changes as walking (Grappled: 0). */
  const otherSpeeds = (walk: Breakdown): SpeedResult[] => {
    const out: SpeedResult[] = [];
    for (const mode of ["fly", "swim", "climb"] as const) {
      let best: { value: number; label: string; hover: boolean; fromWalk: boolean } | undefined;
      for (const a of modsFor([`stat.speed.${mode}`])) {
        if (a.mod.op !== "grantSpeed" || conditionState(a.mod.when) !== "pass" || a.mod.mode === "suggested") continue;
        const v = a.mod.value === "walk" ? walk.total : flatOf(a);
        const label = `${labelOf(a)}${a.mod.value === "walk" ? " (equal to walking)" : ""}`;
        if (!best || v > best.value) best = { value: v, label, hover: !!a.mod.hover || !!best?.hover, fromWalk: a.mod.value === "walk" };
        else if (a.mod.hover) best.hover = true;
      }
      // Equal to walking: walking already has what changes every speed (Haste, the whispering wind); not twice.
      if (best) out.push({ mode, total: statWith(`stat.speed.${mode}`, [{ label: best.label, value: best.value }], best.fromWalk), ...(best.hover ? { hover: true } : {}) });
    }
    return out;
  };

  // Hit points.
  const hpParts: Part[] = [];
  const hitDice: DerivedSheet["hitDice"] = [];
  c.classes.forEach((cl, index) => {
    const def = reg.get(cl.class, "class");
    const avg = def.hitDie / 2 + 1;
    let levelsLeft = cl.level;
    if (index === 0) {
      hpParts.push({ label: `${def.name} level 1 (d${def.hitDie} maximum)`, value: def.hitDie });
      levelsLeft -= 1;
    }
    if (levelsLeft > 0) {
      const rolls = cl.hpRolls ?? [];
      const total = Array.from({ length: levelsLeft }, (_, i) => rolls[i] ?? avg).reduce((t, v) => t + v, 0);
      const how = rolls.length >= levelsLeft ? "rolled" : rolls.length === 0 ? `average ${avg} each` : "rolled and average";
      const more = index === 0 ? ` ${levelsLeft} more level${levelsLeft > 1 ? "s" : ""}` : ` ${levelsLeft} level${levelsLeft > 1 ? "s" : ""}`;
      hpParts.push({ label: `${def.name}${more} (${how})`, value: total });
    }
    const die = `d${def.hitDie}`;
    const existing = hitDice.find((h) => h.die === die);
    if (existing) existing.total += cl.level;
    else hitDice.push({ die, total: cl.level, used: c.hitDiceUsed[die] ?? 0 });
  });
  hpParts.push({ label: `Constitution modifier × ${level} levels`, value: mods.con * level });
  // Changed by hand (a vampire's bite); back to normal when both are 0.
  if (c.maxHpAdjust?.increase) hpParts.push({ label: "Increase (by hand)", value: c.maxHpAdjust.increase });
  if (c.maxHpAdjust?.reduce) hpParts.push({ label: "Reduction (by hand)", value: -c.maxHpAdjust.reduce });
  const hpMaxRaw = statWith("stat.hp.max", hpParts);
  const hpMax = hpMaxRaw.total >= 1 ? hpMaxRaw : { ...hpMaxRaw, parts: [...hpMaxRaw.parts, { label: "At least 1", value: 1 - hpMaxRaw.total }], total: 1 };

  // Rule permissions (Dual Wielder, Two-Weapon Fighting style).
  const allowed = (key: string) => modsFor([key]).some((a) => a.mod.op === "allow" && conditionState(a.mod.when) === "pass");
  // Underwater (DMG/PHB p. 198): melee weapons other than these have disadvantage unless you swim; ranged ones too unless these.
  const underwater = c.effects.some((e) => e.effect === "effect:underwater");
  const swims = modsFor(["stat.speed.swim"]).some((a) => a.mod.op === "grantSpeed" && conditionState(a.mod.when) === "pass");
  const UNDERWATER_MELEE = ["dagger", "javelin", "shortsword", "spear", "trident"];
  const UNDERWATER_RANGED = ["light crossbow", "hand crossbow", "heavy crossbow", "net", "javelin", "spear", "trident", "dart"];
  const rules = { twoWeaponNonLight: allowed("rule.twoWeapon.nonLight"), twoWeaponAbility: allowed("rule.twoWeapon.ability"), durable: allowed("rule.durable"), heavyArmorMaster: allowed("rule.heavyArmorMaster") && armorWorn?.def.armor?.category === "heavy", warCaster: sources.some((s) => s.id === "feat:war-caster") };

  // Elven Accuracy: with advantage on an attack that doesn't use Strength, three d20s.
  const elvenAccuracy = sources.some((s) => s.id === "feat:elven-accuracy");
  const hexWarrior = sources.some((s) => s.id === "feature:hexblade-hex-warrior");
  const pactBlade = sources.some((s) => s.id === "feature:pact-of-the-blade");
  // Pact of the Tome: its cantrips need the Book of Shadows on you (warned, never blocked).
  if (sources.some((s) => s.id === "feature:pact-of-the-tome") && !c.inventory.some((i) => i.pact?.kind === "tome" && i.pact.owner === c.id))
    warnings.push("Pact of the Tome: your Book of Shadows isn't in your Items, and its cantrips need it on you. Receive a Book of Shadows (on Play) for it to be there.");
  // Attacks: every weapon carried (switching weapons needs no edit), plus attacks features grant.
  const attacks: WeaponAttack[] = [];
  // Martial Arts' die at this level (1d4, 1d6 from 5th…), for monk weapons; and whether a shield is on.
  const martialArtsDie = (() => {
    const src = sources.find((x) => x.id === "feature:martial-arts");
    const a = src?.grant.attacks?.find((x) => x.id === "martial-arts");
    if (!src || !a) return undefined;
    const d = evalExpr(a.damage, ctxFor(src)).find((x) => x.kind === "dice");
    return d && d.kind === "dice" ? d.dice : undefined;
  })();
  const shieldWorn = equipped.some((e) => e.def.category === "shield");
  const kindOf = (x: string) => x.toLowerCase().replace(/[^a-z]/g, "");
  const kenseiWeapons = new Set(sources.some((x) => x.id === KENSEI) ? (c.choices[KENSEI]?.["kensei-weapons"] ?? []).map(kindOf) : []);
  const buildAttacks = (
    w: WeaponLike,
    o: {
      attackId: string;
      name: string;
      proficient: boolean;
      magicBonus?: number;
      itemInstanceId?: string;
      action: "attack" | "bonus";
      offHand?: boolean;
      requires?: { attack: string; text: string };
    },
  ) => {
    // Martial Arts: a monk weapon (a shortsword, or a simple melee weapon that isn't two-handed or heavy), with no
    // armor or shield: Dexterity if it's better, and the Martial Arts die if it's bigger.
    // The kensei's picks are monk weapons too, ranged ones as well.
    const kensei = kenseiWeapons.has(kindOf(w.group ?? ""));
    const monkWeapon =
      !!martialArtsDie &&
      !!o.itemInstanceId &&
      !armorWorn &&
      !shieldWorn &&
      (kensei || (w.kind === "melee" && (w.group === "shortsword" || (w.category === "simple" && !w.properties.includes("two-handed") && !w.properties.includes("heavy")))));
    if (monkWeapon) {
      const sides = (d: string) => Number(/^1d(\d+)$/.exec(d)?.[1] ?? 0);
      if (sides(martialArtsDie) > sides(w.damage)) w = { ...w, damage: martialArtsDie };
    }
    const ability: Ability = w.kind === "ranged" ? "dex" : (w.properties.includes("finesse") || monkWeapon) && mods.dex > mods.str ? "dex" : "str";
    // Shillelagh: an option on melee weapon attacks (tick it when the spell is on that weapon): the spellcasting
    // ability instead of Strength, and a d8 damage die. The table allows it on any weapon, flagged when not a club or quarterstaff.
    let shillelagh: { ability: Ability; diff: number; flag: string } | undefined;
    if (o.itemInstanceId && w.kind === "melee" && c.effects.some((e) => e.effect === "effect:shillelagh")) {
      const casting = c.classes
        .map((cl) => reg.find(cl.class, "class")?.spellcasting?.ability)
        .filter((a): a is Ability => typeof a === "string");
      const best = (casting.length ? casting : (["wis"] as Ability[])).reduce((b, a) => (mods[a] > mods[b] ? a : b));
      const plain = /club|quarterstaff/i.test(`${o.name} ${o.attackId}`);
      shillelagh = {
        ability: best,
        diff: Math.max(0, mods[best] - mods[ability]),
        flag: plain ? `${ABILITY_NAMES[best]} instead of ${ABILITY_NAMES[ability]}; magical` : `Not a club or quarterstaff: your DM's call. ${ABILITY_NAMES[best]} instead of ${ABILITY_NAMES[ability]}`,
      };
    }
    const magic = o.magicBonus ? [{ label: "Magic weapon", value: o.magicBonus }] : [];
    const modes: WeaponAttack["mode"][] = [w.kind];
    if (w.kind === "melee" && w.properties.includes("thrown")) modes.push("thrown");

    for (const mode of modes) {
      const thrown = mode === "thrown";
      // By the ability it uses too: "roll.attack.ability.str" (Contagion's Filth Fever: attacks that use Strength).
      const attackKeys = [`roll.attack.weapon.${mode}`, "item.attack", `attack.${o.attackId}`, `roll.attack.ability.${shillelagh?.ability ?? ability}`];
      // By damage type too: "roll.damage.weapon.type.piercing" (Piercer).
      const damageKeys = [`roll.damage.weapon.${mode}`, "item.damage", `damage.${o.attackId}`, ...(w.damageType ? [`roll.damage.weapon.type.${w.damageType}`] : [])];
      if (o.offHand) {
        attackKeys.push("roll.attack.weapon.offhand");
        damageKeys.push("roll.damage.weapon.offhand");
      }
      if (thrown) {
        attackKeys.push(`attack.${o.attackId}.thrown`);
        damageKeys.push(`damage.${o.attackId}.thrown`);
      }
      const attack = roll(attackKeys, [abilityPart(ability), ...(o.proficient ? [pbPart()] : []), ...magic], o.itemInstanceId);
      if (elvenAccuracy && ability !== "str") attack.tripleAdvantage = "Elven Accuracy";
      // Two-weapon fighting: no ability modifier on the off-hand damage unless it's negative, or with the Two-Weapon Fighting style.
      const offHandAbility = !o.offHand || mods[ability] < 0 || rules.twoWeaponAbility;
      const bonus = roll(damageKeys, [...(offHandAbility ? [abilityPart(ability)] : []), ...magic], o.itemInstanceId);
      const critMods = modsFor(damageKeys, o.itemInstanceId).filter((a) => conditionState(a.mod.when) === "pass");
      const onCrit = critMods.filter((a) => a.mod.op === "critBonusDamage").map((a) => ({ label: labelOf(a), value: flatOf(a), ...(a.mod.damageType ? { damageType: a.mod.damageType } : {}) }));
      const critExtraDice = critMods.filter((a) => a.mod.op === "extraCritDice").map((a) => ({ label: labelOf(a), value: flatOf(a) }));
      const critRiders: NonNullable<WeaponAttack["damage"]["critRiders"]> = critMods
        .filter((a) => (a.mod.op === "critNote" || a.mod.op === "critD20") && typeof a.mod.value === "string")
        .map((a) => ({ label: labelOf(a), text: a.mod.value as string, ...(a.mod.op === "critD20" ? { d20: true } : {}) }));
      // What any critical hit does (Cloak of Nightclaw: disadvantage on Dexterity saves).
      for (const a of critMods.filter((x) => x.mod.op === "critHitNote" && typeof x.mod.value === "string")) critRiders.push({ label: labelOf(a), text: a.mod.value as string, anyCrit: true });
      // On any critical hit, half the target's hit point maximum (Wave: necrotic): the roll asks for that maximum.
      for (const a of critMods.filter((x) => x.mod.op === "critHalfMax" && typeof x.mod.value === "string"))
        critRiders.push({ label: labelOf(a), text: `${a.mod.value} damage equal to half the target's hit point maximum.`, halfMax: a.mod.value as string, anyCrit: true });
      // Temporary hit points on a 20 (Sword of Life Stealing): given when the damage is rolled.
      for (const a of critMods.filter((x) => x.mod.op === "critTempHp")) {
        const n = flatOf(a);
        if (n > 0) critRiders.push({ label: labelOf(a), text: `You gain ${n} temporary hit points.`, tempHp: n });
      }

      const entry: WeaponAttack = {
        attackId: o.attackId,
        name: o.offHand ? `${o.name} (off-hand${thrown ? ", thrown" : ""})` : thrown ? `${o.name} (thrown)` : o.name,
        mode,
        action: o.action,
        ability,
        proficient: o.proficient,
        attack,
        damage: { dice: w.damage, type: w.damageType, bonus, onCrit, critExtraDice, ...(critRiders.length ? { critRiders } : {}) },
        properties: w.properties,
      };
      if (o.itemInstanceId) entry.itemInstanceId = o.itemInstanceId;
      if (monkWeapon) entry.monkWeapon = true;
      // Another damage type, picked on the roll (Draconic Strike).
      for (const a of modsFor(damageKeys, o.itemInstanceId))
        if (a.mod.op === "changeDamageType" && typeof a.mod.value === "string" && conditionState(a.mod.when) !== "fail")
          (entry.typeChoices ??= []).push({ label: labelOf(a), options: [w.damageType, ...a.mod.value.split("|").filter((t) => t !== w.damageType)] });
      // Two hands only for the main attack: an off-hand or thrown attack holds it in one.
      if (w.versatileDamage && !thrown && !o.offHand) entry.damage.versatileDice = w.versatileDamage;
      if (w.range && mode !== "melee") entry.range = w.range;
      if (o.offHand) entry.offHand = true;
      if (o.requires) entry.requires = o.requires;
      // Weapon properties (PHB p. 146) the app can show: Heavy for a Small creature, long range, Loading, Reach.
      const small = (c.size ?? reg.find(c.race, "race")?.size ?? "medium").toLowerCase();
      if (w.properties.includes("heavy") && (small === "small" || small === "tiny")) entry.attack.disadvantage.push("Heavy weapon, Small creature");
      if (underwater) {
        const g = "group" in w ? (w as { group: string }).group : "";
        if (mode === "melee" && !swims && !UNDERWATER_MELEE.includes(g)) entry.attack.disadvantage.push("Underwater (no swimming speed)");
        if (mode !== "melee") {
          if (!UNDERWATER_RANGED.includes(g)) entry.attack.disadvantage.push("Underwater");
          (entry.attack.notes ??= []).push("Underwater: a target beyond the normal range is missed automatically.");
        }
      }
      if (entry.range && entry.range[1] > entry.range[0]) {
        // Sharpshooter: long range imposes no disadvantage on ranged weapon attacks (shown struck through, not an option).
        const sharp = mode !== "melee" && sources.find((s) => s.id === "feat:sharpshooter");
        if (sharp) (entry.attack.cancelled ??= []).push({ label: "Long range", effect: "disadvantage", reason: `beyond ${entry.range[0]} ft, up to ${entry.range[1]} ft`, by: sharp.label });
        else entry.attack.suggestions.push({ label: "Long range", effect: "disadvantage", reason: `beyond ${entry.range[0]} ft, up to ${entry.range[1]} ft`, apply: { flat: 0, dice: [], mode: "disadvantage" } });
      }
      const notes: string[] = [];
      if (w.properties.includes("loading") && !sources.some((s) => s.id === "feat:crossbow-expert")) notes.push("Loading: one shot per action, bonus action or reaction");
      // Reach: 10 ft with the reach property, plus "stat.reach" bonuses that apply now (Runic Juggernaut while Huge).
      if (mode === "melee") {
        const longer = modsFor(["stat.reach"]).filter((x) => x.mod.op === "add" && x.mod.mode !== "suggested" && conditionState(x.mod.when) === "pass");
        const extra = longer.reduce((n, x) => n + flatOf(x), 0);
        if (w.properties.includes("reach") || extra) notes.push(`Reach: ${(w.properties.includes("reach") ? 10 : 5) + extra} ft${longer.length ? ` (${longer.map(labelOf).join(", ")})` : ""}`);
      }
      if (notes.length) entry.attack.notes = [...(entry.attack.notes ?? []), ...notes];
      // A weapon that shoots ammunition: each kind you carry for it is an option on the roll (one at a time), with its
      // bonus (+1 arrows) and its own changes; with ammunition tracked the first starts ticked, and the app asks after the roll.
      if (w.properties.includes("ammunition") && mode === "ranged") {
        const weaponId = o.attackId;
        const group = "group" in w ? (w as { group?: string }).group : undefined;
        const kinds = ammoFor(weaponId, group);
        entry.ammo = [];
        let first = true;
        for (const inst of c.inventory) {
          const ad = reg.find(inst.item, "item");
          if (!ad || ad.category !== "ammunition" || inst.quantity < 1 || !kinds(ad)) continue;
          const name = inst.name ?? ad.name;
          const bonus = ad.magic?.bonus ?? 0;
          const of = (sel: RegExp) => (ad.grant?.modifiers ?? []).filter((m) => m.op === "add" && sel.test(m.selector) && m.value !== undefined);
          const terms = (ms: Modifier[]) => ms.flatMap((m) => evalExpr(m.value!, ctxFor({ id: ad.id, label: name, grant: {}, choices: {} })));
          const atkTerms = terms(of(/^roll\.attack/));
          const dmgTerms = terms(of(/^roll\.damage/));
          const flat = (ts: ExprTerm[]) => ts.reduce((n, t) => n + (t.kind === "flat" ? t.value : 0), 0);
          const dice = (ts: ExprTerm[]) => ts.flatMap((t) => (t.kind === "dice" ? [t.dice] : []));
          entry.ammo.push({ instanceId: inst.id, name, quantity: inst.quantity });
          const atkFlat = bonus + flat(atkTerms);
          const dmgFlat = bonus + flat(dmgTerms);
          // Only worth a tick-box when it changes the roll, or when the app tracks what's shot.
          if (!c.settings.trackAmmo && !atkFlat && !dmgFlat && !dice(atkTerms).length && !dice(dmgTerms).length) continue;
          const sg = (f: number, ds: string[]): Suggestion => ({
            label: name,
            effect: [f ? signed(f) : "", ...ds].filter(Boolean).join(", ") || `${inst.quantity} left`,
            reason: `ammunition, one kind per shot${/silver/i.test(name) ? "; silvered" : ""}${f || ds.length ? `; ${inst.quantity} left` : ""}`,
            apply: { flat: f, dice: ds },
            group: "ammunition",
            ammo: inst.id,
            ...(first && c.settings.trackAmmo ? { preset: "always" as const } : {}),
          });
          entry.attack.suggestions.push(sg(atkFlat, dice(atkTerms)));
          entry.damage.bonus.suggestions.push(sg(dmgFlat, dice(dmgTerms)));
          first = false;
        }
      }
      if (shillelagh && !thrown) {
        const sh = shillelagh;
        const sg = (flat: number, weaponDice?: string) => ({
          label: "Shillelagh",
          effect: [flat ? signed(flat) : "", weaponDice ? weaponDice : ""].filter(Boolean).join(", ") || "magical",
          reason: sh.flag,
          apply: { flat, dice: [], ...(weaponDice ? { weaponDice } : {}) },
        });
        entry.attack.suggestions.push({ ...sg(sh.diff), ...(elvenAccuracy && sh.ability !== "str" && ability === "str" ? { apply: { ...sg(sh.diff).apply, tripleAdvantage: "Elven Accuracy" } } : {}) });
        entry.damage.bonus.suggestions.push(sg(offHandAbility || sh.diff === 0 ? sh.diff : 0, /^1d\d+$/.test(w.damage) ? "1d8" : undefined));
        entry.note = /^Not/.test(sh.flag) ? "Shillelagh: not a club or quarterstaff" : "Shillelagh: tick it on the roll";
      }
      // Hex Warrior: Charisma instead of Strength or Dexterity with the hex weapon (picked after a long rest,
      // one you're proficient with and not two-handed), or with a pact weapon (Pact of the Blade).
      if (hexWarrior && o.itemInstanceId && mods.cha > mods[ability] && (o.proficient || pactBlade) && (!w.properties.includes("two-handed") || pactBlade)) {
        const diff = mods.cha - mods[ability];
        const sg = (flat: number): Suggestion => ({
          label: "Hex Warrior",
          effect: signed(flat) || "Charisma",
          reason: `your hex weapon${pactBlade ? " or pact weapon" : ""}: Charisma instead of ${ABILITY_NAMES[ability]}${w.properties.includes("two-handed") ? " (two-handed: only as your pact weapon)" : ""}`,
          apply: { flat, dice: [] },
        });
        const atk = sg(diff);
        if (elvenAccuracy && ability === "str") atk.apply.tripleAdvantage = "Elven Accuracy";
        entry.attack.suggestions.push(atk);
        entry.damage.bonus.suggestions.push(sg(offHandAbility ? diff : 0));
      }
      attacks.push(entry);
    }
  };

  for (const inst of c.inventory) {
    const { def, name: itemName } = itemAs(inst);
    let w = def.weapon;
    if (!w) continue;
    // Properties it gains (a moonblade's runes: finesse; thrown, 20/60 ft).
    for (const a of modsFor(["item.weapon"], inst.id).filter((x) => x.mod.op === "addProperty" && typeof x.mod.value === "string")) {
      const p = a.mod.value as WeaponStats["properties"][number];
      if (w.properties.includes(p)) continue;
      w = { ...w, properties: [...w.properties, p], ...(p === "thrown" && !w.range ? { range: [20, 60] as [number, number] } : {}) };
    }
    // Your pact weapon (Pact of the Blade): proficient with it while you wield it; someone else's is just a weapon.
    const pactWeapon = inst.pact?.kind === "blade" && inst.pact.owner === c.id && pactBlade;
    const proficient = profs.weapon.has(w.category) || profs.weapon.has(w.group) || pactWeapon;
    if (!proficient) warnings.push(`${itemName}: not proficient, so no proficiency bonus on attacks.`);
    const o: Parameters<typeof buildAttacks>[1] = { attackId: def.id, name: pactWeapon && !itemName.includes("pact") ? `${itemName} (pact weapon)` : itemName, proficient, itemInstanceId: inst.id, action: "attack" };
    if (magicBonusOf({ inst, def })) o.magicBonus = magicBonusOf({ inst, def });
    buildAttacks(w, o);
    // Every one-handed melee weapon can be the off-hand weapon of two-weapon fighting (bonus action).
    if (w.kind === "melee" && !w.properties.includes("two-handed")) buildAttacks(w, { ...o, action: "bonus", offHand: true });
  }
  for (const s of sources) {
    for (const a of s.grant.attacks ?? []) {
      // Damage can grow with level (Martial Arts: "scale.die" is 1d4, then 1d6 at 5th...).
      // Or with the slot a spell was cast with (Shadow Blade: "bySlot[2:2d8;3:3d8;5:4d8;7:5d8]").
      const dice = a.damage.startsWith("scale.") || /slotLevel|bySlot|cantrip/.test(a.damage) ? evalExpr(a.damage, ctxFor(s)).find((x) => x.kind === "dice") : undefined;
      const w: AttackDef = dice && dice.kind === "dice" ? { ...a, damage: dice.dice } : a;
      const o: Parameters<typeof buildAttacks>[1] = { attackId: a.id, name: a.name, proficient: true, action: a.action };
      if (a.requires) o.requires = a.requires;
      buildAttacks(w, o);
    }
  }

  // Spellcasting: classes that have reached their casting level, plus feats and features.
  const casters: { id: string; label: string; ability: Ability; noAbility?: boolean; tab?: string; stores?: boolean }[] = [];
  const casterLevels: { progression: SpellcastingDef["progression"]; level: number }[] = [];
  const resolveAbility = (sc: SpellcastingDef, s?: Source): Ability | undefined => {
    if (typeof sc.ability === "string") return sc.ability;
    // Your own spellcasting's ability, from the first of these you have (Necklace of Prayer Beads: cleric, druid or paladin).
    if ("from" in sc.ability) {
      for (const id of sc.ability.from) {
        const cl = c.classes.map((x) => reg.find(x.class, "class")).find((d) => d?.spellcasting?.id === id);
        const a = cl?.spellcasting && typeof cl.spellcasting.ability === "string" ? cl.spellcasting.ability : undefined;
        if (a) return a;
      }
      return "wis";
    }
    const picked = s?.choices[sc.ability.choice]?.[0];
    if (!picked) warnings.push(`${s?.label ?? sc.label}: choose the spellcasting ability ("${sc.ability.choice}").`);
    // Ritual Caster: the class picked gives the ability.
    if (picked && "map" in sc.ability) return sc.ability.map[picked];
    return picked as Ability | undefined;
  };
  for (const cl of c.classes) {
    const def = reg.get(cl.class, "class");
    if (!def.spellcasting) continue;
    casterLevels.push({ progression: def.spellcasting.progression, level: cl.level });
    const ability = resolveAbility(def.spellcasting);
    if (ability && cl.level >= (def.spellcastingFromLevel ?? 1)) casters.push({ ...def.spellcasting, ability });
  }
  for (const s of sources) {
    const sc = s.grant.spellcasting;
    if (!sc || casters.some((x) => x.id === sc.id)) continue;
    const ability = sc.noAbility ? "int" : resolveAbility(sc, s);
    if (ability) casters.push({ id: sc.id, label: sc.label, ability, ...(sc.noAbility ? { noAbility: true } : {}), ...(sc.tab ? { tab: sc.tab } : {}), ...(sc.stores ? { stores: true } : {}) });
    // A subclass caster (Eldritch Knight, Arcane Trickster): slots from its class's levels.
    const lvl = sc.levelsOf ? c.classes.find((x) => x.class === sc.levelsOf)?.level : undefined;
    if (lvl) casterLevels.push({ progression: sc.progression, level: lvl });
  }
  // No spellcasting ability (Thinking Stone): nothing added for one.
  const noAbilityLists = new Set(casters.filter((x) => x.noAbility).map((x) => x.id));
  const castingPart = (sc: { id: string; ability: Ability }): Part => (noAbilityLists.has(sc.id) ? { label: "No spellcasting ability", value: 0 } : abilityPart(sc.ability));
  const spellcasting: SpellcastingResult[] = casters.map((sc) => ({
    id: sc.id,
    label: sc.label,
    ability: sc.ability,
    saveDc: sum([{ label: "Base", value: 8 }, pbPart(), castingPart(sc), ...statAdds(["stat.spell.dc", `stat.spell.dc.${sc.id}`])]),
    // A focus for one class's spells (Rod of the Pact Keeper: "stat.spell.attack.warlock").
    attack: sum([pbPart(), castingPart(sc), ...statAdds(["stat.spell.attack", `stat.spell.attack.${sc.id}`])]),
    ...(sc.tab ? { tab: sc.tab } : {}),
    ...(sc.noAbility ? { noAbility: true } : {}),
  }));
  const slots = spellSlots(casterLevels);
  /** A custom action's DC, by its feature id. */
  const customDc = (featureId: string): DcSpec | undefined => {
    const a = c.customActions?.find((x) => customFeatureId(x.id) === featureId);
    return a ? customActionDc(a) : undefined;
  };
  /** A feature's DC: a class's spell save DC, or 8 + proficiency + the best of some abilities. */
  const dcOf = (spec: DcSpec | undefined, featureId?: string): FeatureDc | undefined => {
    if (!spec) return undefined;
    let breakdown: Breakdown | undefined;
    if (typeof spec.by === "object" && !Array.isArray(spec.by)) {
      // The ability picked on the feature or feat (Gift of the Gem Dragon: the one it raised).
      const picked = sources.find((s) => s.id === featureId)?.choices[spec.by.choice]?.[0] as Ability | undefined;
      if (!picked || !(picked in mods)) return undefined;
      breakdown = sum([{ label: "Base", value: 8 }, pbPart(), abilityPart(picked)]);
    } else if (typeof spec.by === "number") breakdown = sum([{ label: "Set by hand", value: spec.by }]);
    else if (typeof spec.by === "string") {
      const cls = spec.by.slice(6);
      breakdown = cls === "*" ? [...spellcasting].sort((a, b) => b.saveDc.total - a.saveDc.total)[0]?.saveDc : spellcasting.find((x) => x.id === cls)?.saveDc;
      if (!breakdown) return undefined;
    } else {
      const best = [...spec.by].sort((a, b) => mods[b] - mods[a])[0]!;
      breakdown = sum([{ label: "Base", value: 8 }, pbPart(), abilityPart(best)]);
    }
    return { value: breakdown.total, save: spec.save, name: spec.name, breakdown };
  };

  // Resources.
  const resources: ResourceResult[] = [];
  for (const s of sources) {
    for (const r of s.grant.resources ?? []) {
      const max = Math.max(r.min ?? 0, evalFlat(r.max, ctxFor(s)));
      const used = Math.min(c.resourcesUsed[r.id] ?? 0, max);
      const shortNow = r.shortFrom && (c.classes.find((x) => x.class === r.shortFrom!.class)?.level ?? 0) >= r.shortFrom.level;
      const entry: ResourceResult = { id: r.id, name: r.name, max, used, remaining: max - used, reset: shortNow ? "short" : r.reset, source: s.label };
      const origin = s.itemInstanceId ? "item" : s.origin;
      if (origin) entry.origin = origin;
      if (r.die) {
        const terms = evalExpr(r.die, ctxFor(s));
        const die = terms[0];
        entry.die = die && die.kind === "dice" ? die.dice.replace(/^1d/, "d") : r.die;
      }
      if (r.pool) entry.pool = { sides: r.pool.sides, values: c.pools[r.id] ?? [] };
      if (r.tally) entry.tally = r.tally;
      resources.push(entry);
    }
  }
  // More uses from another feature (Unbridled Seasons: one more Action Surge).
  for (const s of sources)
    for (const add of s.grant.resourceAdds ?? []) {
      const r = resources.find((x) => x.id === add.resource);
      if (!r) continue;
      r.max += add.amount;
      r.remaining = r.max - r.used;
    }

  // Spells: class lists from the character, plus spells features grant or let the player pick.
  const spellDefs = new Map<string, { def: ReturnType<typeof reg.get<"spell">> | undefined; list: string; prepared: boolean; granted?: GrantedSpellRef; notInBook?: boolean }>();
  type GrantedSpellRef = {
    resource?: string;
    from?: string;
    atWill?: boolean;
    withSlots?: boolean;
    extra?: string;
    scroll?: { instanceId: string; level: number; caster?: string; dc?: number; attack?: number; stored?: boolean; by?: string; entry?: string; from?: string };
    pointCost?: { resource: string; amount: number };
    /** Its own casting time from this source (a prayer bead: 1 bonus action). */
    castingTime?: string;
    /** Cast only through the item's own uses (a prayer bead), never with your slots. */
    noSlots?: boolean;
    /** Cast with an item's charges (a wand), at `castAt` or the spell's level and up. */
    charges?: { instanceId: string; item: string; remaining: number; cost: number; perLevel?: boolean; maxLevel?: number; extras?: { label: string; extra: number; effect?: string }[] };
    castAt?: number;
    /** Added to its save DC and spell attack (Tithanonas' Spell Shard, Tier II). */
    dcBonus?: { value: number; label: string };
    dc?: number;
    noConcentration?: boolean;
    extraPerLong?: number;
  };
  for (const inst of c.spells) {
    spellDefs.set(`${inst.list}|${inst.spell}`, { def: reg.has(inst.spell) ? reg.get(inst.spell, "spell") : undefined, list: inst.list, prepared: inst.prepared, ...(inst.notInBook ? { notInBook: true } : {}) });
    if (!reg.has(inst.spell)) warnings.push(`Spell "${inst.spell}" isn't in any content pack.`);
  }
  // Tasha's expanded lists that are on (Additional Druid Spells): their spells count as on the class list.
  const expanded = expandedFromSources(sources, reg);
  // Prepared casters other than wizards (cleric, druid, paladin) prepare from their whole class list.
  for (const cl of c.classes) {
    const def = reg.find(cl.class, "class");
    const sc = def?.spellcasting;
    if (!def || !sc || def.spellPreparation !== "prepared" || def.id === "class:wizard") continue;
    const max = maxSpellLevel(def, cl.level);
    const listName = def.id.replace(/^class:/, "");
    for (const sp of reg.list("spell")) {
      if (sp.level < 1 || sp.level > max || !onClassList(sp, [listName], expanded)) continue;
      const key = `${sc.id}|${sp.id}`;
      if (!spellDefs.has(key)) spellDefs.set(key, { def: sp, list: sc.id, prepared: false });
    }
  }
  for (const s of sources) {
    const ownList = s.grant.spellcasting?.id;
    for (const g of s.grant.spells ?? []) {
      // Only while a switch is on (Floar's Fire Bolt).
      if (g.whileToggle && !c.toggles.includes(g.whileToggle)) continue;
      const list = g.list ?? ownList ?? casters[0]?.id ?? "innate";
      const granted: GrantedSpellRef = { from: s.label };
      if (g.resource) granted.resource = g.resource;
      if (g.atWill) granted.atWill = true;
      if (g.pointCost) granted.pointCost = g.pointCost;
      if (g.extra) granted.extra = g.extra;
      if (g.noConcentration) granted.noConcentration = true;
      if (g.scroll) granted.scroll = g.scroll;
      if (g.castAt) granted.castAt = g.castAt;
      if (g.castingTime) granted.castingTime = g.castingTime;
      // An item's own once-a-day spell (a prayer bead): cast from the item, not with your slots.
      if (s.itemInstanceId && g.resource) granted.noSlots = true;
      if (g.dc !== undefined) granted.dc = g.dc;
      // An item's charges (Wand of Fireballs): how many are left on this one.
      if (g.charges && s.itemInstanceId) {
        const inst = c.inventory.find((i) => i.id === s.itemInstanceId);
        const idef = inst ? reg.find(inst.item, "item") : undefined;
        if (inst && idef?.charges) granted.charges = { instanceId: inst.id, item: inst.name ?? idef.name, remaining: Math.max(0, idef.charges.max - (inst.chargesUsed ?? 0)), ...g.charges, ...(g.chargeExtras ? { extras: g.chargeExtras } : {}) };
      }
      if (g.dcBonus && (!g.dcBonus.whileToggle || c.toggles.includes(g.dcBonus.whileToggle))) granted.dcBonus = { value: g.dcBonus.value, label: g.dcBonus.label };
      spellDefs.set(`${list}|${g.spell}`, { def: reg.has(g.spell) ? reg.get(g.spell, "spell") : undefined, list, prepared: true, granted });
      if (g.resource && !reg.has(g.spell)) {
        const res = resources.find((r) => r.id === g.resource);
        if (res) res.spellMissing = { why: "book", spell: g.name ?? g.spell };
      }
    }
    // Spells picked through a feature's spell choices (Magic Initiate, Fey Touched).
    if (reg.has(s.id) && /^(feature|feat):/.test(s.id)) {
      const d = reg.get(s.id, s.id.startsWith("feat:") ? "feat" : "feature") as { choices?: { id: string; kind: string; resource?: string; list?: string; atWill?: boolean; spellbook?: boolean; whileEffect?: string; extra?: string; extraPerLong?: number }[] };
      for (const ch of d.choices ?? []) {
        if (ch.kind !== "spell") continue;
        // Spirit Session: the spell only while its tag is on (until the long rest).
        if (ch.whileEffect && !c.effects.some((e) => e.effect === ch.whileEffect)) continue;
        // Cast with the feature's own spellcasting, or the one the choice names (Mystic Arcanum: warlock).
        const listOf = ch.list ?? ownList;
        if (!listOf) continue;
        // The picks, or your own spell put on this list when none is picked (Fey Touched: a homebrew spell).
        const picks = (s.choices[ch.id] ?? []).length ? s.choices[ch.id]! : spellPicks(c, reg, s.id, ch as never, listOf);
        if (ch.resource && !picks.length) {
          const res = resources.find((r) => r.id === ch.resource);
          if (res) res.spellMissing = { why: "pick", feature: s.label };
        }
        for (const id of picks) {
          const def = reg.has(id) ? reg.get(id, "spell") : undefined;
          // Spell Mastery, Signature Spells: chosen from the spells in your spellbook.
          if (ch.spellbook && !c.spells.some((i) => i.list === listOf && i.spell === id && !i.notInBook))
            warnings.push(`${s.label}: ${def?.name ?? id} isn't in your spellbook. Kept, beyond the rules.`);
          const granted: GrantedSpellRef = {};
          if (def && def.level > 0 && ch.resource) {
            granted.resource = ch.resource;
            // "Magic Initiate: free 1st-level spell" becomes "Magic Initiate: Guiding Bolt".
            const res = resources.find((r) => r.id === ch.resource);
            if (res) res.name = `${res.name.split(":")[0]}: ${def.name}`;
          }
          // Thinking Stone: each one cast without a slot, counted per rest.
          if (def && ch.extra) {
            granted.extra = ch.extra;
            if (ch.extraPerLong) granted.extraPerLong = ch.extraPerLong;
          }
          // Spell Mastery: at will at its own level; slots still cast it higher.
          if (def && def.level > 0 && ch.atWill) {
            granted.atWill = true;
            granted.withSlots = true;
            granted.from = s.label;
          }
          spellDefs.set(`${listOf}|${id}`, { def, list: listOf, prepared: true, granted });
        }
      }
    }
  }
  // Spells that must mostly come from some schools (Eldritch Knight: abjuration and evocation).
  for (const s of sources) {
    if (!reg.has(s.id) || !/^(feature|feat):/.test(s.id)) continue;
    const d = reg.get(s.id, s.id.startsWith("feat:") ? "feat" : "feature") as { choices?: ChoiceDef[] };
    for (const ch of d.choices ?? []) {
      const lim = ch.spells?.schoolLimit;
      if (!lim) continue;
      const free = schoolFreePicks(c, reg, lim.freeBy);
      const outside = (s.choices[ch.id] ?? []).filter((id) => {
        const sp = reg.find(id, "spell");
        return sp && sp.level > 0 && !lim.schools.includes(sp.school.toLowerCase());
      });
      if (outside.length > free)
        warnings.push(`${s.label}: ${outside.length} spells outside ${lim.schools.join(" and ")}; you may have ${free} from any school at your level.`);
    }
  }
  const preparedLists = new Set(
    c.classes.map((cl) => reg.get(cl.class, "class")).filter((d) => d.spellPreparation === "prepared" && d.spellcasting).map((d) => d.spellcasting!.id),
  );
  const classLists = new Set(c.classes.map((cl) => reg.get(cl.class, "class").spellcasting?.id).filter(Boolean) as string[]);
  const pactList = c.classes.map((cl) => reg.get(cl.class, "class")).find((d) => d.spellcasting?.progression === "pact")?.spellcasting?.id;
  const slotsTotal = slots.slots.map((n, i) => n + (c.extraSlots[String(i + 1)] ?? 0));
  const modFor = (list: string) => {
    const sc = spellcasting.find((x) => x.id === list);
    return sc && !noAbilityLists.has(sc.id) ? mods[sc.ability] : 0;
  };
  const pickByLevel = (table: Record<string, string>, level: number) => {
    const keys = Object.keys(table).map(Number).filter((k) => k <= level).sort((a, b) => a - b);
    const k = keys.at(-1) ?? Math.min(...Object.keys(table).map(Number));
    return table[String(k)]!;
  };
  // Changing a spell's damage type.
  const DAMAGE_TYPES = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];
  const TRANSMUTABLE = ["acid", "cold", "fire", "lightning", "poison", "thunder"];
  // Metamagic Adept's two options, picked by name (Empowered Spell, Transmuted Spell…).
  const adeptPicks = sources.some((s) => s.id === "feat:metamagic-adept") ? (c.choices["feat:metamagic-adept"]?.options ?? []).map((x) => x.toLowerCase()) : [];
  const hasTransmuted = sources.some((s) => s.id === "feature:metamagic-transmuted-spell") || adeptPicks.includes("transmuted spell");
  const adeptEmpowered = adeptPicks.includes("empowered spell") && !sources.some((s) => s.id === "feature:metamagic-empowered-spell");
  /** The points Metamagic is paid from: Metamagic Adept's while it has some (they're only good for Metamagic), then sorcery points. */
  const metamagicPay = () => {
    const pools = METAMAGIC_POOLS.flatMap((id) => resources.filter((x) => x.id === id));
    return (pools.find((x) => x.remaining > 0) ?? pools.find((x) => x.id === "sorcery-points") ?? pools[0])?.id;
  };
  /** The spell's own choice of damage type, read from its text: a list of three or more types joined with "or", where the caster chooses. */
  const textTypeChoice = (def: { text: string[]; summary?: string }): string[] | undefined => {
    const T = DAMAGE_TYPES.join("|");
    const re = new RegExp(`\\b((?:${T})(?:(?:,\\s+(?:or\\s+)?|\\s+or\\s+)(?:${T})){2,})\\b`, "i");
    for (const p of [...def.text, ...(def.summary ? [def.summary] : [])]) {
      const m = re.exec(p);
      // "(acid, cold, fire...)" in a summary reads the same.
      if (m && /choose|choice|of your choosing/i.test(p)) return m[1]!.split(/,\s+(?:or\s+)?|\s+or\s+/).map((x) => x.toLowerCase()).filter(Boolean);
    }
    return undefined;
  };
  const hasAwakened = sources.some((s) => /awakened spellbook/i.test(s.label));
  const awakenedByLevel: Record<number, string[]> = {};
  if (hasAwakened) {
    for (const x of c.spells.filter((x) => x.list === "wizard")) {
      const d = reg.find(x.spell, "spell");
      // Every damage type that appears in it: its own, its other parts (Ice Storm), its choices (Chromatic Orb).
      const types = d?.damage ? [d.damage.type, ...(d.damage.also ?? []).map((a) => a.type), ...(d.damage.typeOptions ?? []), ...(textTypeChoice(d) ?? [])].filter((t): t is string => !!t).map((t) => t.toLowerCase()) : [];
      if (d && types.length && d.level > 0) awakenedByLevel[d.level] = [...new Set([...(awakenedByLevel[d.level] ?? []), ...types])];
    }
  }
  const damageTypeChoices = (def: { id: string; text: string[]; summary?: string; level: number }, type: string | undefined, list: string): NonNullable<SpellResult["typeChoices"]> => {
    const out: NonNullable<SpellResult["typeChoices"]> = [];
    // Listed by the content (Spirit Guardians: radiant or necrotic, picked on each roll).
    const listed = (reg.find(def.id, "spell") as { damage?: { typeOptions?: string[] } } | undefined)?.damage?.typeOptions;
    if (listed?.length) return [{ kind: "spell", label: "the spell's choice", options: listed }];
    // The spell's own choice: a list of three or more damage types joined with "or", where the caster chooses.
    const own = textTypeChoice(def);
    if (own) out.push({ kind: "spell", label: "the spell's choice", options: own });
    // Floar: fire or radiant, swapped on the roll while it's on.
    for (const src of sources) {
      const sw = src.grant.damageTypeSwap;
      if (sw && type && sw.types.includes(type) && c.toggles.includes(sw.toggle)) out.push({ kind: "spell", label: sw.label, options: sw.types.filter((t) => t !== type) });
    }
    if (hasTransmuted && type && TRANSMUTABLE.includes(type)) {
      const pay = metamagicPay();
      const pts = pay ? resources.find((r) => r.id === pay) : undefined;
      out.push({ kind: "transmuted", label: "Transmuted Spell, 1 sorcery point", options: TRANSMUTABLE, ...(pts ? { cost: { resource: pts.id, amount: 1 } } : {}) });
    }
    if (hasAwakened && list === "wizard" && def.level > 0 && type) {
      const byLevel: Record<number, string[]> = {};
      for (let l = def.level; l <= 9; l++) {
        const others = (awakenedByLevel[l] ?? []).filter((t) => t !== type);
        if (others.length) byLevel[l] = others;
      }
      if (Object.keys(byLevel).length) out.push({ kind: "awakened", label: "Awakened Spellbook", options: [], byLevel });
    }
    return out;
  };

  const spells: SpellResult[] = [];
  for (const { def, list, prepared, granted, notInBook } of spellDefs.values()) {
    if (!def) continue;
    const sc = spellcasting.find((x) => x.id === list);
    const listLabel = sc?.label ?? list;
    const mod = modFor(list);
    const withMod = (dice: string) => dice.replace(/\bMOD\b/g, String(mod)).replace(/\+\s*-/g, "- ").replace(/\s+/g, "");
    const castLevels = def.level === 0 ? [0] : slotsTotal.map((n, i) => (n > 0 ? i + 1 : 0)).filter((l) => l >= def.level);
    const r: SpellResult = {
      id: def.id,
      name: def.name,
      level: def.level,
      school: def.school,
      castingTime: granted?.castingTime ?? def.castingTime,
      range: def.range,
      components: def.components,
      duration: def.duration,
      concentration: def.concentration,
      ritual: def.ritual,
      text: def.text,
      higherLevels: def.higherLevels,
      placeholder: def.text.length === 0,
      source: def.source.book ?? def.source.pack,
      list: { id: list, label: listLabel },
      ready: def.level === 0 || granted || !preparedLists.has(list) ? "always" : prepared ? "prepared" : "not prepared",
      // Multiclassing (PHB p. 164): Pact Magic slots cast your other classes' spells, and your Spellcasting slots cast your warlock spells.
      // A warlock spell of 6th level or higher is a Mystic Arcanum: cast once per long rest, never with a slot.
      cast: granted?.atWill ? { slotLevels: granted.withSlots ? castLevels.filter((l) => l > def.level) : [], atWill: true } : { slotLevels: list === pactList && def.level > 5 ? [] : castLevels.filter((l) => l > 0) },
    };
    if (def.material) r.material = def.material;
    if (notInBook && !granted) r.notInBook = true;
    if (def.summary) r.summary = def.summary;
    if (def.singleTarget) r.singleTarget = true;
    if (granted?.from && granted.from !== listLabel) r.fromFeature = granted.from;
    else if (!classLists.has(list) && sc) r.fromFeature = listLabel;
    const beams = BEAMS[def.id];
    if (beams) {
      const byLevel: Record<number, number> = {};
      if (beams.byCharacterLevel) byLevel[0] = beams.byCharacterLevel(level);
      else for (let l = def.level; l <= 9; l++) byLevel[l] = beams.bySlot!(l);
      r.beams = { byLevel, what: beams.what };
    }
    const sc0 = SPELL_CRITS[def.id];
    if (sc0) {
      r.crit = { at: sc0.at, extraDice: sc0.extraDice, label: sc0.label };
    }
    const darts = DARTS[def.id];
    if (darts) {
      const byLevel: Record<number, number> = {};
      for (let l = def.level; l <= 9; l++) byLevel[l] = darts.bySlot(l);
      r.darts = { dice: darts.dice, byLevel, what: darts.what };
    }
    const timer = durationTimer(def.duration);
    if (timer) r.timer = timer;
    if (sc && def.attack) {
      r.attack = roll([`roll.attack.spell.${def.attack}`, `roll.attack.spell.${def.id.replace(/^spell:/, "")}`], [pbPart(), castingPart(sc), ...statAdds(["stat.spell.attack", `stat.spell.attack.${sc.id}`]), ...(granted?.dcBonus ? [{ label: granted.dcBonus.label, value: granted.dcBonus.value }] : [])]);
      r.attackKind = def.attack;
      // Shocking Grasp: advantage against a target in metal armor (ticked by the app for a party member who wears it).
      if (def.id === "spell:shocking-grasp") r.attack.suggestions.push({ label: SHOCKING_METAL, effect: "advantage", reason: "the target is wearing armor made of metal", apply: { flat: 0, dice: [], mode: "advantage" } });
      if (elvenAccuracy && sc.ability !== "str") r.attack.tripleAdvantage = "Elven Accuracy";
      const ownCrit = SPELL_CRITS[def.id];
      if (ownCrit) r.attack.critAt = Math.min(r.attack.critAt ?? 20, ownCrit.at);
    }
    // Its save: the item's own DC when it has one (Wind Fan: 13), even with no spellcasting of yours.
    if (def.save && (sc || granted?.dc !== undefined)) r.save = { ability: def.save.ability, dc: (granted?.dc ?? sc!.saveDc.total) + (granted?.dcBonus?.value ?? 0), onSuccess: def.save.onSuccess };
    // Untamed Flame: the Circle spells of 1 action can be cast as a bonus action, up to a slot level.
    for (const src of sources) {
      const ac = src.grant.altCast;
      if (!ac || def.level === 0) continue;
      if (ac.fromTime && def.castingTime.toLowerCase() !== ac.fromTime.toLowerCase()) continue;
      const granting = new Set(ac.spellsOf.flatMap((f) => (reg.has(f) ? (reg.get(f, "feature").grant?.spells ?? []).map((g) => g.spell) : [])));
      if (!granting.has(def.id)) continue;
      const fx = ac.effect && (!ac.effectFrom || sources.some((x) => x.id === ac.effectFrom)) ? ac.effect : undefined;
      (r.altCasts ??= []).push({ label: ac.label, time: ac.time, ...(ac.maxLevel !== undefined ? { maxLevel: evalFlat(ac.maxLevel, ctxFor(src)) } : {}), ...(ac.keepSlotOn ? { keepSlotOn: ac.keepSlotOn } : {}), ...(fx ? { effect: fx } : {}) });
    }
    if (sc && SPELL_CHECKS[def.id])
      r.check = {
        ability: sc.ability,
        roll: roll([`roll.check.${sc.ability}`, "roll.check.spell", `roll.check.spell.${def.school.toLowerCase()}`], [abilityPart(sc.ability)]),
        text: SPELL_CHECKS[def.id]!,
      };
    const levelsFor = (table?: Record<string, string>, byCharacter = false) => {
      if (!table) return undefined;
      const out: Record<number, string> = {};
      if (byCharacter || def.level === 0) out[0] = withMod(pickByLevel(table, level));
      else for (let l = def.level; l <= 9; l++) out[l] = withMod(pickByLevel(table, l));
      return out;
    };
    if (def.damage) {
      const byLevel = levelsFor(def.damage.atSlot ?? def.damage.atCharacterLevel, !def.damage.atSlot);
      if (byLevel) r.damage = def.damage.type ? { type: def.damage.type, byLevel } : { byLevel };
      // Other dice in another situation (Toll the Dead's d12s): its own roll button.
      const alt = def.damage.alt;
      const altLevels = alt && levelsFor(alt.atSlot ?? alt.atCharacterLevel, !alt.atSlot);
      if (r.damage && alt && altLevels) {
        r.damage.alt = { label: alt.label, byLevel: altLevels };
        if (def.damage.label) r.damage.label = def.damage.label;
      }
      // Further parts never take the spellcasting modifier: only the spell's main damage says "+ MOD".
      const also = (def.damage.also ?? []).flatMap((p) => {
        const t = p.atSlot ?? p.atCharacterLevel;
        if (!t) return [];
        const out: Record<number, string> = {};
        if (!p.atSlot || def.level === 0) out[0] = pickByLevel(t, level);
        else for (let l = def.level; l <= 9; l++) out[l] = pickByLevel(t, l);
        return [{ type: p.type, byLevel: out }];
      });
      if (r.damage && also.length) r.damage.also = also;
      // Spell-specific modifiers too (Agonizing Blast: "roll.damage.spell.eldritch-blast").
      // Cantrips too: "roll.damage.spell.cantrip" (Blessed Strikes, Potent Spellcasting).
      // By school and level too: "roll.damage.spell.school.evocation" (Empowered Evocation), "roll.damage.spell.level.3" (Overchannel: 1st to 5th);
      // by damage type: "roll.damage.spell.type.fire" (Flames of Phlegethos).
      // A type that can change on the roll (Transmuted Spell, a spell's own choice): what goes with each type is an
      // option for that type only (Flames of Phlegethos on fire, Elemental Affinity on its type), offered when it's the one rolled.
      const tcs = r.damage ? damageTypeChoices(def, r.damage.type, list) : [];
      const canChange = tcs.length > 0;
      r.damageBonus = roll(
        ["roll.damage.spell", `roll.damage.spell.${def.id.replace(/^spell:/, "")}`, ...(def.level === 0 ? ["roll.damage.spell.cantrip"] : ["roll.damage.spell.leveled"]), `roll.damage.spell.school.${def.school.toLowerCase()}`, `roll.damage.spell.level.${def.level}`, ...(def.damage?.type && !canChange ? [`roll.damage.spell.type.${def.damage.type}`] : []), `roll.damage.spell.list.${list}`],
        [],
      );
      if (canChange) {
        const types = [...new Set([def.damage?.type, ...tcs.flatMap((x) => [...x.options, ...Object.values(x.byLevel ?? {}).flat()])].filter((t): t is string => !!t))];
        for (const t of types) {
          const tb = roll([`roll.damage.spell.type.${t}`], []);
          const only = [t];
          for (const p of tb.parts) if (p.value) r.damageBonus.suggestions.push({ label: p.label, effect: `${p.value > 0 ? "+" : ""}${p.value} (${t})`, apply: { flat: p.value, dice: [] }, preset: "always", forTypes: only });
          for (const d of tb.dice) r.damageBonus.suggestions.push({ label: d.label, effect: `+${d.dice} (${t})`, apply: { flat: 0, dice: [d.dice], ...(d.damageType ? { damageType: d.damageType } : {}) }, preset: "always", forTypes: only });
          for (const sg of tb.suggestions) r.damageBonus.suggestions.push({ ...sg, forTypes: sg.forTypes ?? only });
          for (const n of tb.notes ?? []) (r.damageBonus.typedNotes ??= []).push({ text: n, types: only });
          for (const n of tb.typedNotes ?? []) (r.damageBonus.typedNotes ??= []).push(n);
        }
      }
      // Empowered Spell: from Metamagic Adept too (up to your Charisma modifier dice, at least one); paid from its points first.
      if (adeptEmpowered && r.damage && !r.damageBonus.rerollOne) {
        const n = Math.max(1, abilities.cha.modifier);
        r.damageBonus.rerollOne = { label: "Empowered Spell", ...(n > 1 ? { count: n } : {}) };
      }
      const ro = r.damageBonus.rerollOne;
      if (ro?.label === "Empowered Spell") {
        const pay = metamagicPay();
        if (pay) ro.spends = { resource: pay, amount: 1 };
      }
      // Overchannel: what it costs this time (free the first time after a long rest, then 2d12, 3d12… necrotic per spell level).
      const oc = resources.find((x) => x.id === "overchannel");
      for (const sg of r.damageBonus.suggestions)
        if (sg.label === "Overchannel" && oc)
          sg.reason = oc.used === 0 ? "a wizard spell of 1st to 5th level; the first time since your long rest costs nothing" : `a wizard spell of 1st to 5th level; this time you take ${oc.used + 1}d12 necrotic per spell level (ignores resistance and immunity)`;
      // Elemental Adept (remastered): dice of the chosen type count as at least your proficiency bonus.
      const adeptTypes = sources.filter((x) => x.id === "feat:elemental-adept").flatMap((x) => x.choices.type ?? []);
      // Its dice are matched by type on the roll, so a type changed to one of yours counts too (Transmuted Spell, Chromatic Orb).
      if (adeptTypes.length && def.damage?.type && (adeptTypes.includes(def.damage.type) || canChange)) r.damageBonus.minDie = { value: pb, types: adeptTypes, label: "Elemental Adept" };
    }
    if (def.heal) {
      r.heal = { byLevel: levelsFor(def.heal.atSlot)! };
      // "roll.heal.spell" (Disciple of Life) and "roll.heal.spell.selfIfOthers" (Blessed Healer): worked out at each slot level, leveled spells only.
      if (def.level > 0) {
        const perLevel = (selector: string) => {
          const out: Record<number, { label: string; value: number; dice?: string }[]> = {};
          for (const s of sources)
            for (const m of s.grant.modifiers ?? []) {
              if (m.selector !== selector || m.op !== "add" || m.value === undefined) continue;
              for (const l of Object.keys(r.heal!.byLevel).map(Number)) {
                // Dice too (Moon Sickle: 1d4).
                const terms = evalExpr(m.value, { ...ctxFor(s), slotLevel: l });
                const dice = terms.filter((t) => t.kind === "dice").map((t) => (t as { dice: string }).dice).join("+");
                (out[l] ??= []).push({ label: m.label ?? s.label, value: terms.reduce((n, t) => n + (t.kind === "flat" ? t.value : 0), 0), ...(dice ? { dice } : {}) });
              }
            }
          return Object.keys(out).length ? out : undefined;
        };
        const bonus = perLevel("roll.heal.spell");
        if (bonus) r.heal.bonus = bonus;
        const back = perLevel("roll.heal.spell.selfIfOthers");
        if (back) r.heal.selfIfOthers = back;
        // Options to tick on the healing roll (Spiritual Focus: 1d6 on one healing roll).
        if (!r.damageBonus) {
          const opt = roll(["roll.heal.spell.option", `roll.heal.spell.option.list.${list}`], []);
          // …and dice to roll again (Empowered Healing: any number, a sorcery point).
          if (opt.suggestions.length || opt.rerollOne) r.damageBonus = opt;
        }
      }
    }
    const typeChoices = r.damage ? damageTypeChoices(def, r.damage.type, list) : [];
    if (typeChoices.length) r.typeChoices = typeChoices;
    if (!granted?.atWill && slots.pact && def.level > 0 && def.level <= slots.pact.level) {
      r.cast.pact = { level: slots.pact.level, remaining: Math.max(0, slots.pact.count - c.pactSlotsUsed) };
    }
    if (granted?.charges) {
      const ch = granted.charges;
      const from = granted.castAt ?? Math.max(1, def.level);
      const top = ch.perLevel ? Math.min(9, ch.maxLevel ?? 9) : from;
      const options: { level: number; cost: number; label?: string; effect?: string }[] = Array.from({ length: Math.max(1, top - from + 1) }, (_, i) => ({ level: from + i, cost: ch.cost + (ch.perLevel ? i : 0) }));
      // More charges for more (the Shard's Longstrider: +20 ft for 3 more).
      for (const x of ch.extras ?? []) options.push({ level: from, cost: ch.cost + x.extra, label: x.label, ...(x.effect ? { effect: x.effect } : {}) });
      r.cast = { slotLevels: [], charges: { instanceId: ch.instanceId, item: ch.item, remaining: ch.remaining, options } };
    }
    if (granted?.pointCost) {
      const res = resources.find((x) => x.id === granted.pointCost!.resource);
      if (res) r.cast.points = { resource: res.id, name: res.name, amount: granted.pointCost.amount, remaining: res.remaining };
    }
    // Awakened Spellbook: a wizard ritual at its normal casting time, once per long rest.
    if (def.ritual && list === "wizard" && !granted) {
      const res = resources.find((x) => x.id === "awakened-spellbook");
      if (res) r.cast.fastRitual = { resource: res.id, name: "Awakened Spellbook", remaining: res.remaining };
    }
    if (granted?.resource) {
      const res = resources.find((x) => x.id === granted.resource);
      if (res) r.cast.free = { resource: res.id, name: res.name, remaining: res.remaining, ...(granted.castAt ? { level: granted.castAt } : {}), ...(granted.noConcentration ? { noConcentration: true } : {}) };
    }
    if (granted?.extra) {
      const n = c.extraCasts?.[`${list}|${def.id}`];
      r.cast.extra = { tag: granted.extra, sinceShort: n?.short ?? 0, sinceLong: n?.long ?? 0, ...(granted.extraPerLong ? { perLong: granted.extraPerLong } : {}) };
      // Counted per long rest (Thinking Stone): not prepared, so no slots for it.
      if (granted.extraPerLong) {
        r.cast.slotLevels = [];
        delete r.cast.pact;
      }
    }
    if (granted?.noSlots) {
      r.cast.slotLevels = [];
      delete r.cast.pact;
    }
    // Cast only to store it in an object (Thinking Stone): its effect waits for the object to be used.
    if (casters.find((x) => x.id === list)?.stores) r.stores = true;
    if (granted?.scroll) {
      // The scroll sets the DC and attack bonus by its level (DMG p. 200), not your spellcasting;
      // unless it's written with yours (Master Scrivener: your wizard spell save DC and attack bonus).
      const writer = granted.scroll.caster ? spellcasting.find((x) => x.id === granted.scroll!.caster) : undefined;
      // Someone else's numbers (another wizard's Master Scrivener scroll, a gnome's Thinking Stone object).
      const given = granted.scroll.dc !== undefined ? ([granted.scroll.dc, granted.scroll.attack ?? granted.scroll.dc - 8] as const) : undefined;
      const stored = !!granted.scroll.stored;
      const [dc, attack] = given ?? (writer ? [writer.saveDc.total, writer.attack.total] : SCROLL_DC[granted.scroll.level] ?? [13, 5]);
      const myLists = c.classes.flatMap((cl) => {
        const d = reg.find(cl.class, "class");
        return d?.spellcasting && onClassList(def, [d.id.replace(/^class:/, "")], expanded) ? [d] : [];
      });
      // Above what you can cast: a check with your spellcasting ability, DC 10 + the spell's level.
      const highest = Math.max(0, ...slotsTotal.map((n, i) => (n > 0 ? i + 1 : 0)), slots.pact?.level ?? 0);
      const abilities = (myLists.length ? myLists : c.classes.map((cl) => reg.find(cl.class, "class")).filter((d) => d?.spellcasting))
        .map((d) => spellcasting.find((x) => x.id === d!.spellcasting!.id)?.ability)
        .filter((a): a is Ability => !!a);
      const ability = abilities.reduce<Ability | undefined>((b, a) => (b === undefined || mods[a] > mods[b] ? a : b), undefined) ?? "int";
      r.cast = {
        slotLevels: [],
        scroll: {
          instanceId: granted.scroll.instanceId,
          level: granted.scroll.level,
          dc,
          attack,
          onList: stored || myLists.length > 0,
          ...(stored ? { stored: true } : {}),
          ...(granted.scroll.by ? { by: granted.scroll.by } : {}),
          ...(granted.scroll.entry ? { entry: granted.scroll.entry } : {}),
          ...(granted.scroll.from ? { from: granted.scroll.from } : {}),
        },
      };
      if (def.level > highest && !writer && !given && !stored) r.cast.scroll!.check = { dc: 10 + def.level, ability, bonus: mods[ability] };
      r.list = { id: list, label: granted.scroll.from ?? (stored ? "Stored spell" : "Spell scroll") };
      r.ready = "always";
      r.fromFeature = granted.scroll.from
        ? `${granted.scroll.from}${granted.scroll.by ? ` (${granted.scroll.by})` : ""}`
        : stored
        ? `Thinking Stone object${granted.scroll.by ? ` (${granted.scroll.by})` : ""}`
        : `Spell scroll (${granted.scroll.level === 0 ? "cantrip" : `level ${granted.scroll.level}`}${granted.scroll.by ? `, by ${granted.scroll.by}` : ""})`;
      if (def.attack) {
        r.attack = roll([`roll.attack.spell.${def.attack}`], [{ label: writer ? `Spell attack (${writer.label})` : given ? `Spell attack (${granted.scroll.by ?? "its maker"})` : "Spell scroll", value: attack }]);
        r.attackKind = def.attack;
      }
      if (def.save) r.save = { ability: def.save.ability, dc, onSuccess: def.save.onSuccess };
    }
    spells.push(r);
  }
  spells.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  for (const sc of spellcasting) {
    if (!preparedLists.has(sc.id)) continue;
    const cl = c.classes.find((x) => reg.get(x.class, "class").spellcasting?.id === sc.id)!;
    const count = spells.filter((x) => x.list.id === sc.id && x.ready === "prepared").length;
    // Ability modifier + class level; a half caster (paladin) adds half its level, rounded down (PHB p. 84).
    const prog = reg.get(cl.class, "class").spellcasting?.progression;
    const levels = prog === "half" ? Math.floor(cl.level / 2) : prog === "third" ? Math.floor(cl.level / 3) : cl.level;
    sc.prepared = { count, max: Math.max(1, mods[sc.ability] + levels) };
  }

  // Usable features, with their cost resolved against the resources above.
  const amountOf = (expr: ValueExpr, src: Source): Amount => {
    const terms = evalExpr(expr, ctxFor(src));
    const dice = terms.flatMap((t) => (t.kind === "dice" ? [t.dice] : []));
    const flat = terms.reduce((n, t) => n + (t.kind === "flat" ? t.value : 0), 0);
    const text = [...dice, ...(flat || !dice.length ? [String(flat)] : [])].join(" + ");
    return { dice, flat, text };
  };
  const actions: ActionResult[] = [];
  for (const s of sources) {
    for (const a of s.grant.actions ?? []) {
      const entry: ActionResult = { id: a.id, name: a.name, economy: a.economy, source: s.label, toggles: a.toggles };
      if (/^(feature|feat|race|background):/.test(s.id)) entry.featureId = s.id;
      if (a.roll) entry.roll = { ...amountOf(a.roll.dice, s), label: a.roll.label, ...(a.roll.table ? { table: a.roll.table } : {}), ...(a.roll.times ? { times: a.roll.times } : {}), ...(a.roll.types ? { types: a.roll.types } : {}), ...(a.roll.afterChoice ? { afterChoice: true } : {}), ...(a.roll.anyOnDouble ? { anyOnDouble: true } : {}) };
      // Its damage can be maximized by an option for its types (Destructive Wrath on Wrath of the Storm's 2d8).
      if (a.roll?.types && entry.roll) {
        const mx = active.find((x) => x.mod.op === "maximize" && x.mod.forTypes?.some((t) => a.roll!.types!.includes(t)) && conditionState(x.mod.when) !== "fail");
        if (mx) entry.roll.maxWith = { label: labelOf(mx), ...(mx.mod.spends ? { spends: mx.mod.spends } : {}) };
      }
      // Master Scrivener: the spells in your spellbook it can write.
      if (a.scribesScroll) {
        const sc = a.scribesScroll;
        entry.scribesScroll = { list: sc.list, maxLevel: sc.maxLevel, higher: sc.higher };
        const names = c.spells
          .filter((i) => i.list === sc.list && !i.notInBook)
          .map((i) => (reg.has(i.spell) ? reg.get(i.spell, "spell") : undefined))
          .filter((d): d is NonNullable<typeof d> => !!d && d.level >= 1 && d.level <= sc.maxLevel)
          .map((d) => d.name);
        const options = [...new Set(names)].sort();
        entry.choose = { label: options.length ? `Which spell goes on the scroll? (level ${sc.maxLevel} or lower, cast ${sc.higher} higher)` : `No spell of level ${sc.maxLevel} or lower in your spellbook`, options: options.length ? options : ["Nothing to write"] };
      }
      if (a.selfEffect) entry.selfEffect = a.selfEffect;
      if (a.holdsRoll) entry.holdsRoll = true;
      if (a.endsSource) entry.endsSource = true;
      if (a.fall) entry.fall = true;
      if (a.releases) entry.releases = a.releases;
      if (a.endsEffects) entry.endsEffects = a.endsEffects;
      if (a.rollsSpell) entry.rollsSpell = a.rollsSpell;
      if (a.attack) {
        // Its list's spell attack, or your best when you don't cast from that list.
        const best = [...casters].sort((x, y) => mods[y.ability] - mods[x.ability])[0];
        const sc = casters.find((x) => x.id === a.attack!.list) ?? best;
        const base = sc ? [pbPart(), castingPart(sc), ...statAdds(["stat.spell.attack", `stat.spell.attack.${sc.id}`])] : [pbPart()];
        entry.attack = { kind: a.attack.kind, damageType: a.attack.damageType, list: sc?.id ?? a.attack.list, ability: sc?.ability ?? "cha", roll: roll([`roll.attack.spell.${a.attack.kind}`], base) };
      }
      if (s.effectInstanceId) entry.effectInstanceId = s.effectInstanceId;
      if (a.duration) entry.duration = a.duration;
      else if (!a.untilTurnStart && !NO_TIMER.has(a.id) && !a.pactItem) {
        // "for 1 minute", "Lasts 8 hours": a timer tag when it's used, read from the note (or the feature's summary when it has one action).
        const single = (s.grant.actions ?? []).length === 1;
        const summary = single && reg.has(s.id) ? (reg.find(s.id, "feature") ?? reg.find(s.id, "feat"))?.summary : undefined;
        const d = statedDuration(a.note ?? "") ?? (summary ? statedDuration(summary) : undefined);
        if (d) entry.duration = d;
      }
      if (a.notAfterMoving) entry.notAfterMoving = true;
      if (a.restores) entry.restores = a.restores;
      if (a.restoresPactSlots) entry.restoresPactSlots = a.restoresPactSlots;
      if (a.restsAway) entry.restsAway = true;
      if (a.consumesItem) entry.consumesItem = true;
      if (a.pactItem) {
        entry.pactItem = a.pactItem;
        // Pact of the Blade: the weapon's form, any simple or martial melee weapon.
        if (a.pactItem.kind === "blade")
          entry.choose = { label: "Which melee weapon?", options: reg.list("item").filter((d) => d.weapon?.kind === "melee" && !d.magic).map((d) => d.name).filter((n, i, all) => all.indexOf(n) === i).sort() };
      }
      if (a.everyDays) {
        entry.everyDays = a.everyDays;
        if (a.everyDaysIfRollAtMost !== undefined) entry.everyDaysIfRollAtMost = evalFlat(a.everyDaysIfRollAtMost, ctxFor(s));
      }
      if (a.endsConditions?.length) entry.endsConditions = a.endsConditions;
      if (a.endsAllConditions) entry.endsAllConditions = true;
      if (a.healEntered) entry.healEntered = a.healEntered;
      if (a.cost) {
        const free = spells.filter((sp) => sp.cast.free?.resource === a.cost!.resource).map((sp) => ({ id: sp.id, list: sp.list.id }));
        if (free.length) entry.spells = free;
        // "Magic Initiate spell (free)" becomes "Guiding Bolt (free)" once the spell is picked.
        const only = free.length === 1 ? spells.find((sp) => sp.id === free[0]!.id) : undefined;
        if (only && / spell \(free\)$/.test(a.name)) entry.name = `${only.name} (free)`;
      }
      if (a.stopsMovement) entry.stopsMovement = true;
      if (a.opensSummon) entry.opensSummon = a.opensSummon;
      if (a.summons) entry.summons = { companion: a.summons.companion, tempHp: a.summons.tempHp !== undefined ? Math.max(0, evalFlat(a.summons.tempHp, ctxFor(s))) : 0 };
      // "{dc:wis}" (a ki save DC) and "{spelldc}" in the note, worked out.
      if (a.note) entry.note = fillTag(a.note).replace(/\{spelldc\}/g, spellDcText).replace(/\{dc:(str|dex|con|int|wis|cha)\}/g, (_, ab: Ability) => `DC ${8 + pb + mods[ab]}`);
      if (a.cost) {
        // The first of its pools the character has (`or`: Dragon Fear spends whichever Breath Weapon is yours).
        const ids = [a.cost.resource, ...(a.cost.or ?? [])];
        const r = ids.map((id) => resources.find((x) => x.id === id)).find((x) => !!x);
        if (!r) warnings.push(`${a.name}: its resource "${a.cost.resource}" doesn't exist.`);
        entry.cost = { resource: r?.id ?? a.cost.resource, name: r?.name ?? a.cost.resource, amount: a.cost.amount, remaining: r?.remaining ?? 0 };
      }
      if (a.tempHp !== undefined) entry.tempHp = amountOf(a.tempHp, s);
      // "halfhpmax": half your hit point maximum (Unearthly Recovery).
      if (a.heal === "halfhpmax") entry.heal = { dice: [], flat: Math.floor(hpMax.total / 2), text: `${Math.floor(hpMax.total / 2)} (half your hit point maximum)` };
      else if (a.heal !== undefined) entry.heal = amountOf(a.heal, s);
      if (a.others) entry.others = true;
      if (a.anyTimes) entry.anyTimes = true;
      if (a.gives) entry.gives = { effect: a.gives.effect, ...(a.gives.selfWarning ? { selfWarning: a.gives.selfWarning } : {}) };
      // Combat Inspiration (Valor): the die can also go on weapon damage or AC.
      // The college's own die (Combat Inspiration, Mote of Potential, Unfailing Inspiration): what the creature can do with it.
      if (entry.gives?.effect === "other:bardic-inspiration") {
        const own = [
          ["feature:college-of-valor-combat-inspiration", "other:bardic-inspiration-valor"],
          ["feature:college-of-creation-mote-of-potential", "other:bardic-inspiration-creation"],
          ["feature:college-of-eloquence-unfailing-inspiration", "other:bardic-inspiration-eloquence"],
        ].find(([f]) => sources.some((x) => x.id === f));
        if (own) entry.gives.effect = own[1]!;
      }
      if (s.common) entry.common = true;
      for (const k of ["asAttack", "withAttackAction", "dash", "untilTurnStart", "endsConcentration", "infoOnly"] as const) if (a[k]) entry[k] = true;
      if (a.concentration) entry.concentration = a.concentration;
      if (a.check) entry.check = a.check;
      if (a.choose) entry.choose = a.choose;
      if (a.beforeFirstAttack) entry.beforeFirstAttack = true;
      if (a.belowHalfHp) entry.belowHalfHp = true;
      // The Moonblade's defender rune: no more than its bonus (+1, and +1 for each "+1 more" rune).
      if (a.choose && a.upToItemBonus && s.itemInstanceId) {
        const inst = c.inventory.find((i) => i.id === s.itemInstanceId);
        const def = inst ? reg.find(inst.item, "item") : undefined;
        const plus = (mods: typeof s.grant.modifiers) => (mods ?? []).filter((m) => m.selector === "item.attack" && m.op === "add" && !m.when && typeof m.value === "number" && m.value > 0).reduce((n, m) => n + (m.value as number), 0);
        const picked = (inst?.picks ?? []).map((id) => def?.picks?.options.find((o) => o.id === id)?.grant.modifiers);
        const bonus = (def?.magic?.bonus ?? 0) + plus(def?.grant?.modifiers) + picked.reduce((n, m) => n + plus(m), 0);
        const fits = (o: string) => Number(/^\+(\d+)/.exec(o)?.[1] ?? 0) <= bonus;
        entry.choose = { ...a.choose, options: a.choose.options.filter(fits) };
      }
      // Call the Hunt: up to your Constitution modifier (minimum 1) creatures; temporary HP for each.
      if (a.choose && a.choiceTempHp) {
        entry.choiceTempHp = a.choiceTempHp.each;
        const ab = a.choiceTempHp.upToMod;
        if (ab) entry.choose = { ...entry.choose!, options: entry.choose!.options.filter((o) => Number(/^(\d+)/.exec(o)?.[1] ?? 0) <= Math.max(1, mods[ab])) };
      }
      if (a.extraAction) entry.extraAction = true;
      if (a.limited) entry.limited = true;
      if (a.flexibleCasting) {
        // Font of Magic: the slots you could make (2/3/5/6/7 points for 1st-5th) or turn into points.
        const points = resources.find((r) => r.id === a.cost?.resource)?.remaining ?? 0;
        const options =
          a.flexibleCasting === "toSlot"
            ? [1, 2, 3, 4, 5].map((l) => `Level ${l} slot for ${FLEX_COST[l]} points${FLEX_COST[l]! > points ? " (not enough)" : ""}`)
            : [
                ...slotsTotal.flatMap((n, i) => (n - (c.slotsUsed[String(i + 1)] ?? 0) > 0 ? [`Level ${i + 1} slot into ${i + 1} points`] : [])),
                // A Pact Magic slot is a spell slot too (Sage Advice): it turns into points like any other.
                ...(slots.pact && c.pactSlotsUsed < slots.pact.count ? [`Pact Magic slot (Level ${slots.pact.level}) into ${slots.pact.level} points`] : []),
              ];
        entry.choose = { label: a.flexibleCasting === "toSlot" ? "Which slot to create?" : "Which slot to turn into points?", options };
        entry.flexibleCasting = a.flexibleCasting;
        delete entry.cost;
      }
      if (a.spendAmount) entry.spendAmount = a.spendAmount;
      if (a.whileTempHp) entry.whileTempHp = true;
      if (s.itemInstanceId) entry.itemInstanceId = s.itemInstanceId;
      if (a.charges && s.itemInstanceId) {
        const inst = c.inventory.find((i) => i.id === s.itemInstanceId);
        const idef = inst ? reg.find(inst.item, "item") : undefined;
        if (inst && idef?.charges) entry.charges = { amount: a.charges, item: inst.name ?? idef.name, remaining: idef.charges.max - (inst.chargesUsed ?? 0) };
      }
      // A class feature's healing gets more (Tome of Wound Forbidding: your proficiency bonus): in its roll, or noted for one you enter.
      if (/^feature:/.test(s.id) && (a.heal !== undefined || a.spendAmount?.heals)) {
        const extra = active.filter((x) => x.mod.selector === "roll.heal.feature" && x.mod.op === "add" && x.mod.value !== undefined && conditionState(x.mod.when) !== "fail");
        const value = extra.reduce((n, x) => n + flatOf(x), 0);
        if (value) {
          const label = extra.map((x) => labelOf(x)).join(", ");
          if (entry.heal) entry.heal = { ...entry.heal, flat: entry.heal.flat + value, text: `${entry.heal.text} + ${value} (${label})` };
          else entry.healBonus = { label, value };
        }
      }
      if (a.recoversSlots) {
        // Half the class level, or a fixed budget (Pearl of Power); an item can add to it (Arcane Grimoire: one level more on Arcane Recovery).
        const more = statAdds(`stat.recover.${a.id}`).reduce((n, p) => n + p.value, 0);
        const budget = (a.recoversSlots.budget ?? Math.ceil((a.recoversSlots.class ? (classLevels[a.recoversSlots.class] ?? 0) : level) / 2)) + more;
        entry.recoversSlots = { budget, maxLevel: a.recoversSlots.maxLevel, ...(a.recoversSlots.count ? { count: a.recoversSlots.count } : {}) };
      }
      if (a.slotHeal) entry.slotHeal = a.slotHeal;
      if (a.choiceSpendsSlot) entry.choiceSpendsSlot = true;
      if (a.choiceRefillsCharges) entry.choiceRefillsCharges = true;
      // What it also does from a level on (`autoChoice`): before that, it isn't there.
      if (a.autoChoice) {
        if (level >= a.autoChoice.level) entry.autoChoice = a.autoChoice.choice;
        else delete entry.untilTurnStart;
      }
      if (a.choiceToggles && (!a.autoChoice || entry.autoChoice)) entry.choiceToggles = entry.choose && a.upToItemBonus ? Object.fromEntries(Object.entries(a.choiceToggles).filter(([o]) => entry.choose!.options.includes(o))) : a.choiceToggles;
      // Defensive Duelist (remastered): proficiency bonus + half Dexterity (rounded up, at least 1).
      if (a.id === "defensive-duelist") {
        const half = Math.max(1, Math.ceil(mods.dex / 2));
        entry.note = `+${pb + half} AC against that attack (proficiency ${pb} + half Dexterity ${half}); +${pb + Math.max(1, mods.dex)} if you took the Dodge action. ${a.note ?? ""}`.trim();
      }
      // Harness Divine Power: which expended slot comes back (up to half the proficiency bonus, rounded up).
      if (a.id === "harness-divine-power") {
        const top = Math.ceil(pb / 2);
        const options = slotsTotal.flatMap((n, i) => (i + 1 <= top && (c.slotsUsed[String(i + 1)] ?? 0) > 0 ? [`Level ${i + 1} slot`] : []));
        const harness = resources.find((r) => r.id === "harness-divine-power");
        entry.choose = { label: options.length ? `Which slot comes back? (up to level ${top})` : `No expended slot of level ${top} or lower`, options: options.length ? options : ["Nothing to restore"] };
        if (harness && harness.remaining <= 0) entry.note = `${entry.note ?? ""} No Harness Divine Power uses left until a long rest.`.trim();
      }
      const dc = dcOf(ACTION_DCS[a.id] ?? (entry.featureId ? FEATURE_DCS[entry.featureId] ?? customDc(entry.featureId) : undefined), entry.featureId);
      if (dc) entry.dc = dc;
      actions.push(entry);
    }
  }

  // Lines other features add to an action's note (Arcane Charge on Action Surge), and rolls made twice (Controlled Surge).
  for (const src of sources)
    for (const n of src.grant.actionNotes ?? []) {
      if (n.minLevel && level < n.minLevel) continue;
      const targets = actions.filter((x) => x.id === n.action);
      const text = n.value !== undefined ? n.text.replace("{value}", String(evalFlat(n.value, ctxFor(src)))) : n.text;
      for (const t of targets) {
        t.note = `${t.note ? `${t.note} ` : ""}${src.label}: ${text}`;
        if (n.rollTimes && t.roll) t.roll = { ...t.roll, times: n.rollTimes };
        if (n.heal !== undefined && t.heal) t.heal = amountOf(n.heal, src);
        if (n.dc && !t.dc) {
          const dc = dcOf(n.dc);
          if (dc) t.dc = dc;
        }
      }
    }

  // Spells stored in objects (Thinking Stone): using one is an action, bonus action or reaction like the spell's own,
  // on the Actions page and in combat; it opens the spell, and the object is used up.
  for (const sp of spells) {
    const st = sp.cast.scroll;
    if (!st?.stored) continue;
    const t = sp.castingTime.toLowerCase();
    const economy = t.startsWith("1 bonus action") ? "bonus" : t.startsWith("1 reaction") ? "reaction" : "action";
    // A ring holding several (Ring of Spell Storing): one action each, and casting one frees its space.
    actions.push({
      id: st.entry ? `stored-${st.instanceId}-${st.entry}` : `stored-${st.instanceId}`,
      name: `${sp.name} (${st.from ? `from ${st.from}` : "stored"})`,
      economy,
      source: sp.fromFeature ?? "Thinking Stone object",
      toggles: [],
      spells: [{ id: sp.id, list: sp.list.id }],
      note: st.from
        ? `Cast it from ${st.from}: ${sp.name} at level ${st.level}${sp.save ? `, DC ${st.dc}` : ""}${sp.attack ? `, ${st.attack >= 0 ? "+" : ""}${st.attack} to hit` : ""}. Its space is free again.`
        : `Use the object: ${sp.name}${sp.save ? `, DC ${st.dc}` : ""}${sp.attack ? `, ${st.attack >= 0 ? "+" : ""}${st.attack} to hit` : ""}. It's used up.`,
    });
  }

  // Defenses and senses.
  const defenses: DerivedSheet["defenses"] = { resist: [], immune: [], vulnerable: [] };
  for (const a of active) {
    const m = /^defense\.(resist|immune|vulnerable)\.(.+)$/.exec(a.mod.selector);
    if (!m || conditionState(a.mod.when) !== "pass" || a.mod.mode === "suggested") continue;
    const list = defenses[m[1] as keyof typeof defenses];
    if (!list.includes(m[2]!)) list.push(m[2]!);
  }
  // Given by hand.
  for (const k of ["resist", "immune", "vulnerable"] as const) for (const v of c.defenseAdjust?.[k] ?? []) if (!defenses[k].includes(v)) defenses[k].push(v);
  // Senses: the best range of each. A race's or feature's own sense, and senses from items and effects
  // (Goggles of Night, a shared Eyes of Night); one that extends a sense you already have adds to the best
  // of the others (Goggles: +60), never to another extension. Ranges don't add up otherwise.
  const plain: Record<string, { label: string; value: number }[]> = {};
  const extenders: Record<string, { label: string; value: number; ifAlready: number }[]> = {};
  for (const s of sources) for (const [sense, range] of Object.entries(s.grant.senses ?? {})) (plain[sense] ??= []).push({ label: s.label, value: range });
  for (const a of active) {
    const m = /^sense\.(.+)$/.exec(a.mod.selector);
    if (!m || a.mod.op !== "grantSense" || a.mod.mode === "suggested" || conditionState(a.mod.when) !== "pass") continue;
    const value = typeof a.mod.value === "number" ? a.mod.value : evalFlat(a.mod.value ?? 0, ctxFor(a.source));
    if (a.mod.ifAlready) (extenders[m[1]!] ??= []).push({ label: labelOf(a), value, ifAlready: a.mod.ifAlready });
    else (plain[m[1]!] ??= []).push({ label: labelOf(a), value });
  }
  const senses: Record<string, number> = {};
  const senseSources: Record<string, { label: string; value: number }[]> = {};
  for (const sense of new Set([...Object.keys(plain), ...Object.keys(extenders)])) {
    const own = plain[sense] ?? [];
    const had = Math.max(0, ...own.map((x) => x.value));
    const all = [...own, ...(extenders[sense] ?? []).map((e) => (had > 0 ? { label: `${e.label} (+${e.ifAlready})`, value: had + e.ifAlready } : { label: e.label, value: e.value }))].sort((a, b) => b.value - a.value);
    senses[sense] = all[0]!.value;
    senseSources[sense] = all;
  }

  const effects: EffectResult[] = c.effects.map((e) => {
    const base = { instanceId: e.id, reminders: [] as string[], concentration: false, includes: [] as { id: string; name: string }[] };
    let r: EffectResult;
    const def = e.effect === "custom" ? undefined : reg.find(reg.effectId(e.effect), "effect");
    if (!def) {
      r = { ...base, id: e.effect, name: e.custom?.name ?? e.effect, category: "other" };
      if (e.custom?.text) r.summary = e.custom.text;
      if (e.custom?.modifiers.length) r.changes = e.custom.modifiers;
      for (const inc of e.custom?.includes ?? []) {
        const d = reg.find(inc, "effect");
        if (d && !r.includes.some((x) => x.id === inc)) {
          r.includes.push({ id: inc, name: d.name });
          r.reminders.push(...d.reminders);
        }
      }
      if (e.custom?.disease) r.disease = true;
      if (e.custom?.exhaustion) {
        r.exhaustion = e.custom.exhaustion;
        r.includes.push({ id: "condition:exhaustion", name: `Exhaustion ${e.custom.exhaustion}` });
      }
      if (!e.custom) warnings.push(`Effect "${e.effect}" isn't in the content pack.`);
    } else {
      const reminders = def.reminders.map(fillTag);
      for (const inc of [...def.includes, ...((e.choice && def.includesByChoice?.[e.choice]) || [])]) reminders.push(...reg.get(inc, "effect").reminders);
      r = { ...base, id: def.id, name: def.name, category: def.category, concentration: def.concentration, reminders };
      if (def.disease) r.disease = true;
      if (def.restAfter) r.restAfter = def.restAfter;
      // Its turn reminder: only for the picks it's for (Eyebite: Sickened), dice at the cast level (Caustic Brew at 3rd: 6d4).
      // An instance with no pick yet counts as the first option (Flesh to Stone added before it had stages).
      const turnPick = e.choice ?? def.choice?.options?.[0];
      if (def.turn && (!def.turn.choices || (turnPick && def.turn.choices.includes(turnPick)))) {
        const t = def.turn;
        r.turn = { when: t.when, ...(t.save ? { save: t.save } : {}), ...(e.dc ? { dc: e.dc } : {}), ...(t.once ? { once: true } : {}) };
        if (t.save?.tally) r.turn.saves = { ok: e.saves?.ok ?? 0, fail: e.saves?.fail ?? 0 };
        if (t.damage) {
          let dice = t.damage.dice;
          const up = t.damage.upcast;
          const lvl = e.castLevel ?? def.upcast?.baseLevel;
          if (up && lvl && lvl > up.base) {
            const m = /^(\d+)d(\d+)$/.exec(dice);
            const a = /^(\d+)d(\d+)$/.exec(up.add);
            if (m && a && m[2] === a[2]) dice = `${Number(m[1]) + Number(a[1]) * (lvl - up.base)}d${m[2]}`;
          }
          r.turn.damage = { dice, type: t.damage.type, ...(t.damage.onFail ? { onFail: true } : {}), ...(t.damage.half ? { half: true } : {}), ...(t.damage.note ? { note: t.damage.note } : {}) };
        }
      }
      const quiet = !!def.resistsCures && !sources.some((s) => s.effectInstanceId === e.id);
      if (def.givesExhaustion) {
        r.exhaustion = e.exhaustion ?? 0;
        if (r.exhaustion && !quiet) r.includes.push({ id: "condition:exhaustion", name: `Exhaustion ${r.exhaustion}` });
        if (!quiet && def.includesAtExhaustion && r.exhaustion >= def.includesAtExhaustion.at) for (const inc of def.includesAtExhaustion.includes) r.includes.push({ id: inc, name: reg.find(inc, "effect")?.name ?? inc });
      }
      if (def.resistsCures) {
        r.resistsCures = true;
        if (!sources.some((s) => s.effectInstanceId === e.id)) r.suppressed = true;
      }
      if (def.summary) r.summary = def.summary;
      if (def.levels) {
        r.level = e.level ?? 1;
        r.maxLevel = def.levels.length;
      }
    }
    if (e.rounds !== undefined) r.rounds = e.rounds;
    if (e.minutes !== undefined) r.minutes = e.minutes;
    if (e.from) r.from = e.from;
    if (e.untilRest) r.untilRest = e.untilRest;
    if (def?.choice) {
      r.choice = { label: def.choice.label, options: def.choice.options };
      if (e.choice) r.choice.value = e.choice;
    }
    if (def?.upcast) r.upcast = { baseLevel: def.upcast.baseLevel, castLevel: e.castLevel ?? def.upcast.baseLevel };
    if (def?.levelNotes) r.levelNotes = def.levelNotes;
    if (def?.counter) {
      const k = def.counter;
      const left = Math.max(0, Math.min(k.start, e.count ?? k.start));
      r.counter = { label: k.label, left, start: k.start, endsAtZero: !!k.endsAtZero };
      if (k.use) {
        r.counter.use = { label: k.use.label, heal: k.use.heal };
        // Goodberry with Disciple of Life: each berry as a 1st-level healing spell (some tables allow it).
        if (k.use.spellBonus) {
          const lvl = e.castLevel ?? def.upcast?.baseLevel ?? 1;
          const bonus = sources.flatMap((src) =>
            (src.grant.modifiers ?? []).filter((m) => m.selector === "roll.heal.spell" && m.op === "add" && m.value !== undefined).map((m) => ({ label: m.label ?? src.label, value: evalFlat(m.value!, { ...ctxFor(src), slotLevel: lvl }) })),
          ).filter((b) => b.value > 0);
          if (bonus.length) r.counter.use.bonus = bonus;
        }
      }
      const need = left > 0 ? k.need?.[Math.min(left, k.need.length) - 1] : undefined;
      if (need !== undefined) r.counter.need = need;
      if (k.ac) r.counter.ac = k.ac.base + (k.ac.ability ? abilities[k.ac.ability].modifier : 0);
      // Guardian of Faith: what it deals, against your best spell save DC.
      if (k.strike) {
        const dcs = spellcasting.map((x) => x.saveDc.total);
        r.counter.strike = { ...k.strike, ...(dcs.length ? { dc: Math.max(...dcs) } : {}) };
      }
    }
    if (def?.endsOn) r.endsOn = def.endsOn;
    if (e.untilTurnStart) r.untilTurnStart = true;
    // A switch it holds with words of its own (Reckless Attack): those words on its card.
    for (const t of e.toggles ?? []) for (const line of TOGGLE_REMINDERS[t] ?? []) if (!r.reminders.includes(line)) r.reminders.push(line);
    if (e.untilTurnStart && e.custom?.name.startsWith("Ready")) r.release = e.readied ? { spell: { id: e.readied.spell, list: e.readied.list, level: e.readied.level } } : {};
    if (def?.usedUp) {
      const label = def.modifiers.find((m) => m.label)?.label;
      if (label) r.usedUp = label;
      if (def.keepIfFails) r.keepIfFails = def.keepIfFails;
    }
    if (def) {
      const walk = (ids: string[]) => {
        for (const id of ids) {
          const inc = reg.find(id, "effect");
          if (!inc || r.includes.some((x) => x.id === id)) continue;
          r.includes.push({ id, name: inc.name });
          walk(inc.includes);
        }
      };
      walk([...def.includes, ...((e.choice && def.includesByChoice?.[e.choice]) || [])]);
    }
    return r;
  });

  // An option picked before its level (Rune Carver's Hill Rune before fighter 7th): warned, kept.
  for (const cl of c.classes) {
    const def = reg.find(cl.class, "class");
    const sub = cl.subclass ? reg.find(cl.subclass, "subclass") : undefined;
    for (const ref of [...(def?.features ?? []), ...(sub?.features ?? [])]) {
      if (ref.level > cl.level) continue;
      const fd = reg.find(ref.feature, "feature");
      for (const ch of fd?.choices ?? []) {
        if (!ch.optionLevels) continue;
        for (const v of c.choices[fd!.id]?.[ch.id] ?? []) {
          const need = ch.optionLevels[v];
          if (need && cl.level < need) warnings.push(`${v.replace(/\s*\(\d+(st|nd|rd|th)\)$/, "")} needs ${def?.name ?? "class"} level ${need}; you're level ${cl.level}. Kept, beyond the rules.`);
        }
      }
    }
  }

  const toggles: DerivedSheet["toggles"] = [];
  // Switched-on features with reminders show as switches even without a modifier (Twilight Sanctuary).
  for (const a of actions)
    for (const name of a.toggles)
      // One that lasts until your next turn (Reckless Attack) shows as its effect chip instead, with these words.
      if (TOGGLE_REMINDERS[name] && !a.untilTurnStart && !toggles.some((t) => t.name === name)) toggles.push({ name, label: TOGGLE_LABELS[name] ?? a.name, on: c.toggles.includes(name), reminders: TOGGLE_REMINDERS[name]!.map(fillTag) });
  // Things that are on until you switch them off (the runes you know).
  for (const s of sources)
    for (const m of s.grant.modifiers ?? []) {
      const off = m.when?.toggleOff;
      if (off && !toggles.some((t) => t.name === off)) toggles.push({ name: off, label: s.label, on: !c.toggles.includes(off), inverted: true });
    }
  for (const a of active) {
    const name = a.mod.when?.toggle;
    if (!name || toggles.some((t) => t.name === name)) continue;
    // The action that switches it on names it best ("Form of Dread"); a note's label is a sentence, so fall back to the source.
    const switcher = actions.find((x) => x.toggles.includes(name));
    // Dodge shows as its own effect chip while it lasts, not as a switch.
    if (switcher?.common) continue;
    // A pick that lasts until your next turn (Defender's bonus to AC) shows as its effect chip too.
    // (Switched on by hand before, with no chip of its own: it keeps its switch, to switch it off.)
    if (!(c.toggles.includes(name) && !c.effects.some((e) => e.toggles?.includes(name))) && sources.some((src) => (src.grant.actions ?? []).some((x) => x.untilTurnStart && Object.values(x.choiceToggles ?? {}).some((ts) => ts.includes(name))))) continue;
    const byAction = switcher?.name;
    const label = TOGGLE_LABELS[name] ?? byAction ?? (a.mod.op === "note" ? a.source.label : labelOf(a));
    toggles.push({ name, label, on: c.toggles.includes(name), ...(TOGGLE_REMINDERS[name] ? { reminders: TOGGLE_REMINDERS[name]!.map(fillTag) } : {}) });
  }

  // Features that are on by themselves (a paladin's auras), off while you're unconscious or incapacitated.
  const featureTags: FeatureTag[] = [];
  for (const s of sources) {
    const t = FEATURE_TAGS[s.id];
    if (!t || featureTags.some((x) => x.id === s.id)) continue;
    if (t.whileToggle && !c.toggles.includes(t.whileToggle)) continue;
    const why = t.needs === "conscious" && unconscious ? "You're unconscious." : t.needs === "notIncapacitated" && incapacitated ? "You're incapacitated." : undefined;
    featureTags.push({ id: s.id, name: t.name, active: !why, ...(why ? { why } : {}), reminders: t.reminders.map(fillTag) });
  }
  // Curses: while you're attuned to the item (or have it equipped, for one without attunement), until lifted.
  for (const inst of c.inventory) {
    const def = reg.find(inst.item, "item");
    if (!def?.curse || inst.curseLifted) continue;
    const holds = def.requiresAttunement ? inst.attuned : inst.equipped;
    if (!holds) continue;
    const name = inst.name ?? def.name;
    featureTags.push({
      id: `curse:${inst.id}`,
      name: `Curse: ${def.curse.name ?? name}`,
      active: true,
      curse: { instanceId: inst.id, item: name },
      reminders: [def.curse.text, "Only Remove Curse or similar magic ends it; until then you can't willingly let it go (the app warns, it never stops you)."],
    });
  }

  // Archdruid: Wild Shape without limit. Its uses are never counted as spent.
  const unlimited = new Map<string, string>();
  for (const s of sources) for (const id of s.grant.unlimitedResources ?? []) unlimited.set(id, s.label);
  for (const r of resources) {
    const by = unlimited.get(r.id);
    if (!by) continue;
    r.used = 0;
    r.remaining = r.max;
    r.unlimited = by;
  }
  for (const a of actions) if (a.cost && unlimited.has(a.cost.resource)) a.cost = { ...a.cost, remaining: Math.max(a.cost.remaining, a.cost.amount) };
  // Channel Divinity from two classes (2014 multiclassing): taking the feature again gives that class's options, not
  // more uses. One pool, with the uses of whichever class grants more; the other class's actions spend it.
  const resourceAliases: Record<string, string> = {};
  // The same feature from two classes (Harness Divine Power, cleric and paladin): one pool and one action, the larger
  // number of uses; like Channel Divinity, getting it again gives no extra pool.
  for (let i = resources.length - 1; i >= 0; i--) {
    const r = resources[i]!;
    const first = resources.find((x) => x.id === r.id);
    if (!first || first === r) continue;
    first.max = Math.max(first.max, r.max);
    first.used = Math.min(first.max, c.resourcesUsed[first.id] ?? 0);
    first.remaining = first.max - first.used;
    if (r.source && r.source !== first.source && !first.source.includes(r.source)) first.source = `${first.source} and ${r.source}`;
    resources.splice(i, 1);
    for (let j = actions.length - 1; j >= 0; j--) {
      const a = actions[j]!;
      if (a.id === r.id && actions.findIndex((x) => x.id === a.id) !== j) actions.splice(j, 1);
    }
  }
  for (const [main = "", ...others] of SHARED_POOLS) {
    const m = resources.find((r) => r.id === main);
    for (const o of others) {
      const x = resources.find((r) => r.id === o);
      if (!m || !x) continue;
      m.max = Math.max(m.max, x.max);
      m.used = Math.min(m.max, (c.resourcesUsed[main] ?? 0) + (c.resourcesUsed[o] ?? 0));
      m.remaining = m.max - m.used;
      m.source = `${m.source} and ${x.source} (shared)`;
      resources.splice(resources.indexOf(x), 1);
      resourceAliases[o] = main;
    }
    if (m && Object.values(resourceAliases).includes(main))
      for (const a of actions) if (a.cost && (a.cost.resource === main || resourceAliases[a.cost.resource] === main)) a.cost = { ...a.cost, resource: main, name: m.name, remaining: m.remaining };
  }
  // A resource spent by a feature that rolls a die (Second Wind's d10): that die, and what it does.
  for (const r of resources) {
    // One feature among several that spend it (Hand of Healing on ki points) says nothing of the pool.
    if (r.id === "ki") continue;
    const a = actions.find((x) => x.cost?.resource === r.id && (x.heal?.dice.length || x.tempHp?.dice.length || x.roll?.dice.length));
    if (!a) continue;
    const amt = a.heal ?? a.tempHp ?? a.roll!;
    if (!r.die) r.die = amt.dice[0]!.replace(/^1d/, "d");
    r.effect = a.heal ? `heals ${amt.text}` : a.tempHp ? `${amt.text} temporary HP` : `${amt.text} ${a.roll!.label}`;
  }

  // Feats' prerequisites (a feat picked through Human Above All, at a level, or by the race): warned, never blocked.
  {
    const race = reg.find(c.race, "race");
    const raceNames = race ? [race.id, race.name, race.group ?? ""].map((x) => x.toLowerCase()) : [];
    const martial = new Set(reg.list("item").filter((i) => i.weapon?.category === "martial").map((i) => i.name.toLowerCase()));
    for (const s of sources) {
      if (!s.id.startsWith("feat:")) continue;
      const pre = reg.find(s.id, "feat")?.prerequisite;
      if (!pre) continue;
      const missing: string[] = [];
      if (pre.races || pre.small) {
        const byRace = (pre.races ?? []).some((r) => raceNames.includes(r.toLowerCase()));
        const bySize = !!pre.small && sizeNow.base.toLowerCase() === "small";
        if (!byRace && !bySize) missing.push("race");
      }
      if (pre.abilities && !Object.entries(pre.abilities).some(([ab, min]) => abilities[ab as Ability].score.total >= min)) missing.push("score");
      if (pre.armor && !profs.armor.has(pre.armor)) missing.push("armor");
      if (pre.martialWeapon && !profs.weapon.has("martial") && ![...profs.weapon].some((w) => martial.has(w.toLowerCase()))) missing.push("weapon");
      if (pre.spellcasting && !spellcasting.length && !spellDefs.size) missing.push("spells");
      if (missing.length) warnings.push(`${s.label}: needs ${pre.text}, which this character doesn't meet. Kept; your DM's call.`);
    }
  }

  const sheet: DerivedSheet = {
    toggles,
    featureTags,
    level,
    proficiencyBonus: pb,
    proficiencyBreakdown: pbBreakdown,
    critRange: (() => {
      const from: { label: string; at: number }[] = [];
      for (const a of modsFor(["roll.attack.weapon.melee", "roll.attack.weapon.ranged", "roll.attack.spell.melee", "roll.attack.spell.ranged"]))
        if (a.mod.op === "critRange" && a.mod.mode !== "suggested" && conditionState(a.mod.when) === "pass" && !from.some((f) => f.label === labelOf(a))) from.push({ label: labelOf(a), at: flatOf(a) });
      if (c.critAdjust && c.critAdjust.at < 20) from.push({ label: `Set by hand${c.critAdjust.note ? ` (${c.critAdjust.note})` : ""}`, at: c.critAdjust.at });
      return { at: Math.min(20, ...from.map((f) => f.at)), from };
    })(),
    abilities,
    saves,
    deathSave,
    deathSaveRoll: deathRoll,
    skills,
    tools,
    anyTool,
    abilityChecks,
    passives: { perception: passive("perception"), investigation: passive("investigation"), insight: passive("insight") },
    ac,
    initiative,
    speed,
    jump,
    speeds: otherSpeeds(speed),
    hpMax,
    hitDice,
    attacks,
    actions,
    spells,
    effects,
    spellcasting,
    optionalFeatures: c.classes.flatMap((cl) => {
      const d = reg.find(cl.class, "class");
      const sub = cl.subclass ? reg.find(cl.subclass, "subclass") : undefined;
      return [...(d?.features ?? []), ...(sub?.features ?? [])]
        .filter((f) => f.optional && f.level <= cl.level)
        .flatMap((f) => {
          const fd = reg.find(f.feature, "feature");
          if (!fd) return [];
          // What it stands in for, by name ("instead of Favored Enemy").
          // Only what this character has: Blessed Strikes stands in for this domain's Divine Strike, not every domain's.
          const mine = new Set([...(d?.features ?? []), ...(sub?.features ?? [])].map((x) => x.feature));
          const instead = [...new Set((f.replaces ?? []).filter((id) => mine.has(id)).map((id) => (reg.find(id, "feature")?.name ?? id).replace(/\s*\(.*\)$/, "")))];
          return [{ id: fd.id, name: fd.name, className: d!.name, level: f.level, ...(fd.summary ? { summary: fd.summary } : {}), ...(instead.length ? { instead } : {}), on: !c.optionalOff?.includes(fd.id), both: !!c.optionalBoth?.includes(fd.id) }];
        });
    }),
    optionalClasses: c.classes.flatMap((cl) => {
      const d = reg.find(cl.class, "class");
      const sub = cl.subclass ? reg.find(cl.subclass, "subclass") : undefined;
      const all = [...(d?.features ?? []), ...(sub?.features ?? [])].filter((f) => f.optional && reg.find(f.feature, "feature"));
      const reached = all.filter((f) => f.level <= cl.level);
      if (reached.length < 2 || !d) return [];
      const ids = [...new Set(all.map((f) => f.feature))];
      const onCount = reached.filter((f) => !c.optionalOff?.includes(f.feature)).length;
      return [{ className: d.name, ids, on: onCount === reached.length, some: onCount > 0 && onCount < reached.length }];
    }),
    spellSlots: slotsTotal.map((total, i) => ({ level: i + 1, total, used: Math.min(total, c.slotsUsed[String(i + 1)] ?? 0) })),
    resources,
    ...(Object.keys(resourceAliases).length ? { resourceAliases } : {}),
    proficiencies: {
      armor: [...profs.armor],
      weapons: [...profs.weapon],
      tools: [...profs.tool],
      languages: [...profs.language].sort((x, y) => x.localeCompare(y)),
      removed: c.profRemoved ?? [],
    },
    defenses,
    senses,
    senseSources,
    features: [
      ...(() => {
        const origins = featureOrigins(c, reg, sources);
        const groups = featureGroups(c, reg, sources);
        return featureEntries(sources, reg).map((f) => {
          const dc = dcOf(FEATURE_DCS[f.id] ?? customDc(f.id), f.id);
          const origin = origins.get(f.id);
          const group = groups.get(f.id) ?? { key: "other", label: "Other", order: 90 };
          return { ...f, ...(dc ? { dc } : {}), ...(origin ? { origin } : {}), group };
        });
      })(),
      // A custom background's feature written by the player.
      ...(c.background === "background:custom" && c.customBackground?.featureName
        ? [{ id: "background:custom-feature", name: c.customBackground.featureName, kind: "background" as const, source: "Your own background", group: { key: "background", label: "Background", order: 50 }, ...(c.customBackground.featureText ? { summary: c.customBackground.featureText } : {}) }]
        : []),
    ],
    extras: c.extras.map((x) => ({
      id: x.id,
      kind: x.kind,
      value: x.value,
      name:
        x.kind === "feat" || x.kind === "spell"
          ? reg.find(x.value, x.kind)?.name ?? x.value
          : x.kind === "skill" || x.kind === "expertise"
            ? SKILL_NAMES[x.value as Skill] ?? x.value
            : x.value,
      tag: x.tag,
      reason: x.reason,
    })),
    components: (() => {
      const mine = new Set(c.spells.map((x) => x.spell));
      const seen = new Set<string>();
      const out: DerivedSheet["components"] = [];
      for (const sp of spells) {
        if (seen.has(sp.id) || !(mine.has(sp.id) || sp.ready !== "not prepared")) continue;
        const need = materialNeed(sp.material);
        if (!need) continue;
        seen.add(sp.id);
        out.push({ spell: sp.id, spellName: sp.name, material: sp.material!, ...need, have: componentCount(c.components[sp.id]) > 0, count: componentCount(c.components[sp.id]) });
      }
      return out.sort((a, b) => a.spellName.localeCompare(b.spellName));
    })(),
    companions: [
      ...sources.flatMap((s) =>
        (s.grant.companions ?? []).map((d) => {
          // One an action summons (Hound of Ill Omen) is only out while that action's timer runs.
          const out = !d.summonedBy || c.effects.some((e) => e.companion === d.id);
          const state = c.companions[d.id];
          const r = withCompanionState(deriveCompanion(d, s.label, out ? state : state && { ...state, form: undefined }, ctxFor(s), spellcasting), state, reg, ctxFor(s));
          if (d.summonedBy) r.summonedBy = { action: d.summonedBy, out };
          return { ...r, command: d.command ?? { economy: "bonus" as const, attackInstead: true } };
        }),
      ),
      // Companions the player made (Companion Builder).
      // Ranger's Companion bonds one of them while the feature is in use.
      ...(c.customCompanions ?? []).map((cc) =>
        withCompanionState(
          withCreatureRiders(
            deriveCustomCompanion(cc, c.companions[customCompanionId(cc.id)], ctx, cc.bond === "rangers-companion" && sources.some((s) => s.id === "feature:rangers-companion")),
            cc.from ? reg.find(cc.from, "creature") : undefined,
          ),
          c.companions[customCompanionId(cc.id)],
          reg,
          ctx,
        ),
      ),
    ],
    rules,
    ...(armorWorn?.def.armor ? { wornArmor: { name: armorWorn.inst.name ?? armorWorn.def.name, ...(armorMetal(armorWorn.def.id, armorWorn.inst.name ?? armorWorn.def.name, armorWorn.def.armor.category) !== undefined ? { metal: armorMetal(armorWorn.def.id, armorWorn.inst.name ?? armorWorn.def.name, armorWorn.def.armor.category) } : {}) } } : {}),
    ...(() => {
      const z = active.find((x) => x.mod.selector === "hp.zero" && x.mod.op === "zeroInstead" && x.mod.value !== undefined);
      if (!z) return {};
      const allies = active.find((x) => x.mod.selector === "hp.zero" && x.mod.op === "zeroInsteadAllies" && x.mod.value !== undefined);
      return { zeroInstead: { label: labelOf(z), hp: flatOf(z), ...(z.mod.spends ? { resource: z.mod.spends.resource } : {}), ...(allies ? { allies: flatOf(allies) } : {}) } };
    })(),
    encumbrance,
    size: sizeNow,
    initiativeRegains: sources.flatMap((s) => (s.grant.initiativeRegain ? [{ ...s.grant.initiativeRegain, from: s.label }] : [])),
    shortRestRegains: sources.flatMap((s) => (s.grant.shortRestRegain ?? []).map((g) => ({ ...g, from: s.label }))),
    afterLongRest: sources.flatMap((s) => {
      const g = s.grant.afterLongRest;
      if (!g) return [];
      return [{ effect: g.effect, ...(g.minutes ? { minutes: g.minutes } : {}), ...(g.dc !== undefined ? { dc: evalFlat(g.dc, ctxFor(s)) } : {}), from: s.label }];
    }),
    ...(() => {
      const known = new Map<MetamagicId, { id: MetamagicId; name: string; from: string }>();
      for (const m of METAMAGIC) if (sources.some((x) => x.id === m.feature)) known.set(m.id, { id: m.id, name: m.name, from: "Metamagic" });
      // Metamagic Adept: its two options, picked by name.
      for (const label of c.choices["feat:metamagic-adept"]?.options ?? []) {
        const m = METAMAGIC.find((x) => x.name.toLowerCase() === label.toLowerCase());
        if (m && !known.has(m.id) && sources.some((x) => x.id === "feat:metamagic-adept")) known.set(m.id, { id: m.id, name: m.name, from: "Metamagic Adept" });
      }
      if (!known.size) return {};
      const pools = METAMAGIC_POOLS.flatMap((id) => {
        const r = resources.find((x) => x.id === id);
        return r ? [{ resource: r.id, name: r.name, remaining: r.remaining }] : [];
      });
      return { metamagic: { options: METAMAGIC.filter((m) => known.has(m.id)).map((m) => known.get(m.id)!), pools, chaMod: abilities.cha.modifier } };
    })(),
    castReminders: sources.flatMap((s) => {
      const r = s.grant.castReminder;
      if (!r) return [];
      const text = r.value !== undefined ? r.text.replace("{value}", String(evalFlat(r.value, ctxFor(s)))) : r.text;
      return [{ text, minLevel: r.minLevel, from: s.label, ...(r.damageTypes ? { damageTypes: r.damageTypes } : {}), ...(r.spells ? { spells: r.spells } : {}), ...(r.time ? { time: r.time } : {}), ...(r.offers ? { offers: r.offers } : {}) }];
    }),
    breath: (() => {
      const base = Math.max(5, (1 + mods.con) * 10);
      let out: { rounds?: number; label: string; notes: string[] } = { rounds: base, label: `${Math.max(0.5, 1 + mods.con)} minute${1 + mods.con === 1 ? "" : "s"} (1 + Constitution modifier)`, notes: [] };
      for (const a of modsFor(["stat.breath"])) {
        if (conditionState(a.mod.when) === "fail") continue;
        if (a.mod.op === "note" && a.mod.label) out.notes.push(a.mod.label);
        if (a.mod.op === "set") {
          const v = flatOf(a);
          // 0: never runs out (Unending Breath); otherwise this many rounds if longer (Lizardfolk: 150).
          if (v === 0) out = { label: labelOf(a), notes: out.notes };
          else if (out.rounds !== undefined && v > out.rounds) out = { rounds: v, label: `${v / 10} minutes (${labelOf(a)})`, notes: out.notes };
        }
      }
      return out;
    })(),
    suffocationRounds: Math.max(1, mods.con),
    longRest: (() => {
      const four = sources.find((s) => ["feature:trance", "feature:trait-trance", "feature:reborn-deathless-nature"].includes(s.id));
      return four ? { hours: 4, why: four.label } : { hours: 8 };
    })(),
    ...(allowed("rule.notSurprised") ? { notSurprised: modsFor(["rule.notSurprised"]).find((a) => a.mod.op === "allow")?.mod.label ?? "You can't be surprised" } : {}),
    ...(() => {
      const m = modsFor(["roll.hitdie"]).find((a) => a.mod.op === "multiply" && conditionState(a.mod.when) === "pass");
      return m ? { hitDieMultiplier: { value: flatOf(m), label: labelOf(m) } } : {};
    })(),
    ...(sources.some((s) => s.id === "feature:invocation-gift-of-the-ever-living-ones") && c.toggles.includes("ever-living-near") ? { selfMaxHealing: "Gift of the Ever-Living Ones" } : {}),
    attacksPerAction: Math.max(
      sources.some((s) => /^feature:extra-attack/.test(s.id)) ? 2 : 1,
      ...sources.map((s) => (s.grant.extraAttacks !== undefined ? evalFlat(s.grant.extraAttacks, ctxFor(s)) : 1)),
    ),
    warnings,
  };
  for (const s of sources) if (s.grant.toggleAttacks && c.toggles.includes(s.grant.toggleAttacks.toggle)) sheet.attacksPerAction += s.grant.toggleAttacks.count;
  const first = onFirstTurn(c) ? sources.filter((s) => s.grant.firstTurnAttacks) : [];
  if (first.length) {
    const count = first.reduce((n, s) => n + s.grant.firstTurnAttacks!, 0);
    sheet.attacksPerAction += count;
    sheet.firstTurnAttacks = { count, label: first.map((s) => s.label).join(", ") };
  }
  if (slots.pact) sheet.pactSlots = { ...slots.pact, used: Math.min(slots.pact.count, c.pactSlotsUsed) };
  if (c.concentration) sheet.concentration = c.concentration;
  // Wild Shape and Polymorph.
  const limits = wildShapeLimits(c, sheet.features.map((f) => f.name));
  if (limits) sheet.wildShape = limits;
  // Combat Wild Shape: transforming is a bonus action.
  if (limits?.bonusAction) for (const a of sheet.actions) if (a.id === "wild-shape") a.economy = "bonus";
  const shape = deriveShape(
    c,
    reg,
    {
      abilities: Object.fromEntries(ABILITIES.map((a) => [a, sheet.abilities[a].score.total])) as Record<Ability, number>,
      pb,
      saves: Object.fromEntries(ABILITIES.map((a) => [a, sheet.saves[a].proficient ? 1 : 0])) as Record<Ability, number>,
      skills: Object.fromEntries(SKILLS.map((k) => [k, Number(sheet.skills[k].proficiency) || 0])) as Record<Skill, number>,
    },
    limits,
  );
  if (shape) {
    sheet.shape = shape;
    // What's on you holds in a form too: spells, potions, conditions. Your own features only when the form keeps them
    // (Wild Shape, Shapechange, Animal Shapes: Rage's resistances); what you wear and carry, never.
    const holds = (a: ActiveMod) => a.source.effectInstanceId !== undefined || (shape.kind !== "polymorph" && shape.kind !== "truepolymorph" && !a.source.itemInstanceId);
    // In a form you wear no armor, and formulas go by its body (Mage Armor: 13 + its Dexterity).
    const applies = (a: ActiveMod) => a.mod.mode !== "suggested" && conditionState(a.mod.when?.noArmor ? { ...a.mod.when, noArmor: undefined } : a.mod.when) === "pass";
    const inForm = (a: ActiveMod) => {
      const own = ctxFor(a.source);
      return evalFlat(a.mod.value ?? 0, { ...own, mods: Object.fromEntries(ABILITIES.map((ab) => [ab, shape.abilities[ab].modifier])) as typeof own.mods });
    };
    const acMods = modsFor(["stat.ac"]).filter((a) => a.source.effectInstanceId !== undefined && applies(a));
    const why: string[] = [];
    let formAc = shape.ac;
    let acLeast: ActiveMod | undefined;
    for (const a of acMods) {
      if (a.mod.op !== "acBase" || a.mod.value === undefined) continue;
      // A number alone is the least it can be, with everything else counted (Barkskin); a formula is another base.
      if (typeof a.mod.value === "number") acLeast = !acLeast || inForm(a) > inForm(acLeast) ? a : acLeast;
      else if (inForm(a) > formAc) {
        formAc = inForm(a);
        why.splice(0, why.length, labelOf(a));
      }
    }
    for (const a of acMods) {
      if (a.mod.op !== "add" || a.mod.value === undefined) continue;
      const n = inForm(a);
      formAc += n;
      if (n) why.push(`${labelOf(a)} ${signed(n)}`);
    }
    if (acLeast && inForm(acLeast) > formAc) {
      formAc = inForm(acLeast);
      why.splice(0, why.length, `${labelOf(acLeast)}: at least ${formAc}`);
    }
    if (why.length) shape.acNote = [shape.acNote, `${shape.ac} by itself`, ...why].filter(Boolean).join("; ");
    shape.ac = formAc;
    shape.defenses = { ...shape.defenses, resist: [...shape.defenses.resist], immune: [...shape.defenses.immune], vulnerable: [...shape.defenses.vulnerable] };
    const range = { ...shape.senseRanges };
    let step = SIZES.findIndex((x) => shape.size.toLowerCase().startsWith(x.toLowerCase()));
    const sizeNotes: string[] = [];
    for (const a of active) {
      if (!holds(a) || !applies(a)) continue;
      const d = /^defense\.(resist|immune|vulnerable)\.(.+)$/.exec(a.mod.selector);
      if (d && !shape.defenses[d[1] as "resist"].includes(d[2]!)) shape.defenses[d[1] as "resist"].push(d[2]!);
      // Special senses of your own only if the form has them; a spell's, always.
      const sense = /^sense\.(.+)$/.exec(a.mod.selector);
      if (sense && a.mod.op === "grantSense" && !a.mod.ifAlready && a.source.effectInstanceId !== undefined) range[sense[1]!] = Math.max(range[sense[1]!] ?? 0, inForm(a));
      if (a.mod.selector === "stat.size" && a.mod.op === "set" && step >= 0 && inForm(a) > step) {
        step = Math.min(SIZES.length - 1, inForm(a));
        sizeNotes.push(`${labelOf(a)}: ${SIZES[step]}`);
      }
    }
    if (enlarge && step >= 0) {
      step = Math.max(0, Math.min(SIZES.length - 1, step + (enlarge.choice === "Enlarge" ? 1 : -1)));
      sizeNotes.push(enlarge.choice === "Enlarge" ? "Enlarged: one size larger" : "Reduced: one size smaller");
    }
    if (sizeNotes.length) {
      shape.size = SIZES[step]!.replace(/^./, (x) => x.toUpperCase());
      shape.sizeWhy = sizeNotes;
    }
    if (Object.keys(range).length) {
      shape.senseRanges = range;
      shape.senses = Object.entries(range).map(([k, v]) => `${k} ${v} ft`).join(", ");
    }
    if (shape.kind === "wildshape" && sources.some((s) => s.id === "feature:circle-of-the-moon-primal-strike"))
      shape.notes.push("Primal Strike: this form's attacks count as magical for overcoming resistance and immunity to nonmagical attacks and damage.");
    // In a form, initiative uses its Dexterity (Wild Shape keeps your other bonuses, like Alert); its Multiattack sets the attacks.
    const dexMod = shape.abilities.dex.modifier;
    const kept = shape.kind === "wildshape" || shape.kind === "shapechange" ? sheet.initiative.parts.filter((p) => !/dexterity/i.test(p.label)) : [];
    const parts = [{ label: `${shape.name}'s Dexterity modifier`, value: dexMod }, ...kept];
    sheet.initiative = { ...sheet.initiative, parts, total: parts.reduce((t, p) => t + p.value, 0) };
    sheet.attacksPerAction = shape.attacksPerAction + (sheet.firstTurnAttacks?.count ?? 0);
    // Its walking speed replaces yours (Haste and the like still apply).
    if (shape.walk !== undefined) sheet.speed = statWith("stat.speed.walk", [{ label: `${shape.name}'s speed`, value: shape.walk }]);
    // A form's own speeds come with its stat block; yours don't carry over.
    sheet.speeds = [];
  }
  return sheet;
}

/** The readable list of traits and features, one per definition. */
function featureEntries(sources: Source[], reg: ContentRegistry): FeatureEntry[] {
  const out: FeatureEntry[] = [];
  const seen = new Set<string>();
  for (const s of sources) {
    const kind = /^(race|background|feature|feat):/.exec(s.id)?.[1] as FeatureEntry["kind"] | undefined;
    if (!kind || seen.has(s.id)) continue;
    seen.add(s.id);
    const def = reg.find(s.id, kind);
    if (!def) continue;
    const e: FeatureEntry = { id: def.id, name: def.name, kind, source: [def.source.book, def.source.page ? `p. ${def.source.page}` : ""].filter(Boolean).join(" ") || def.source.pack };
    if (def.summary) e.summary = def.summary;
    if (def.text?.length) e.text = def.text;
    if (s.common) e.common = true;
    out.push(e);
  }
  return out;
}

/**
 * Where each feature comes from: the class and the class level it's gained at
 * (not the character's total level), the subclass, race, background, a feat,
 * or the feature it was picked in (Archery: "Fighter 1 · Fighting Style").
 */
/**
 * The race's fixed ability score increases and where each goes: on its own ability, or moved to another
 * (Tasha's, Customizing Your Origin: { cha: "dex" } puts a Tiefling's +2 Charisma on Dexterity).
 * Increases the player picks (Half-Elf's two +1s, Variant Human) are already theirs to place: not listed.
 */
export function raceBonusLines(c: Character, reg: ContentRegistry): { from: Ability; to: Ability; amount: number }[] {
  const race = reg.find(c.race, "race");
  const fixed = race?.grant?.abilityBonuses ?? {};
  return ABILITIES.filter((a) => fixed[a]).map((a) => ({ from: a, to: c.raceMoves?.[a] ?? a, amount: fixed[a]! }));
}

export function featureOrigins(c: Character, reg: ContentRegistry, sources: Source[]): Map<string, string> {
  const out = new Map<string, string>();
  const race = reg.find(c.race, "race");
  if (race) {
    out.set(race.id, "Race");
    for (const f of race.features) out.set(f, `Race (${race.name})`);
  }
  const bg = c.background ? reg.find(c.background, "background") : undefined;
  if (bg) {
    out.set(bg.id, "Background");
    for (const f of bg.features) out.set(f, `Background (${bg.name})`);
  }
  for (const cl of c.classes) {
    const def = reg.find(cl.class, "class");
    if (!def) continue;
    const sub = cl.subclass ? reg.find(cl.subclass, "subclass") : undefined;
    const pool = [...def.features, ...(sub?.features ?? [])];
    for (const f of activeFeatures(def.features, cl.level, c.optionalOff, pool, c.optionalBoth)) if (!out.has(f.feature)) out.set(f.feature, `${def.name} ${f.level}`);
    if (sub) for (const f of activeFeatures(sub.features, cl.level, c.optionalOff, pool, c.optionalBoth)) if (!out.has(f.feature)) out.set(f.feature, `${sub.name} (${def.name} ${f.level})`);
  }
  for (const ft of c.feats) {
    const def = reg.find(ft.feat, "feat");
    if (!def) continue;
    out.set(def.id, "Feat");
    for (const f of def.features) if (!out.has(f)) out.set(f, `Feat (${def.name})`);
  }
  for (const x of c.extras) if (x.kind === "feat" && !out.has(x.value)) out.set(x.value, `Beyond the rules (${x.tag})`);
  // Picked in another feature (a fighting style, a maneuver, an invocation): that feature's origin and name.
  for (let pass = 0; pass < 3; pass++) {
    for (const s of sources) {
      const parent = out.get(s.id);
      if (!parent) continue;
      const name = (reg.find(s.id, "feature") ?? reg.find(s.id, "feat"))?.name ?? s.label;
      for (const picked of Object.values(s.choices).flat()) {
        if (typeof picked === "string" && !out.has(picked) && /^(feature|feat):/.test(picked)) out.set(picked, `${parent} · ${name}`);
      }
    }
  }
  return out;
}

/**
 * The Sheet's section of each feature (see FeatureGroup): the same sources as featureOrigins, kept as data so the
 * page can group, sort and search them.
 */
export function featureGroups(c: Character, reg: ContentRegistry, sources: Source[]): Map<string, FeatureGroup> {
  const out = new Map<string, FeatureGroup>();
  const classes = [...c.classes].sort((a, b) => b.level - a.level);
  classes.forEach((cl, i) => {
    const def = reg.find(cl.class, "class");
    if (!def) return;
    const sub = cl.subclass ? reg.find(cl.subclass, "subclass") : undefined;
    const pool = [...def.features, ...(sub?.features ?? [])];
    const g = { key: cl.class, label: `${def.name} ${cl.level}`, order: 10 + i * 2 };
    for (const f of activeFeatures(def.features, cl.level, c.optionalOff, pool, c.optionalBoth)) if (!out.has(f.feature)) out.set(f.feature, { ...g, level: f.level });
    // Its subclass's features: a section of their own, right after the class's.
    const sg = sub ? { key: sub.id, label: `${sub.name} (${def.name})`, order: 11 + i * 2 } : undefined;
    if (sub && sg) for (const f of activeFeatures(sub.features, cl.level, c.optionalOff, pool, c.optionalBoth)) if (!out.has(f.feature)) out.set(f.feature, { ...sg, level: f.level, subclass: sub.name });
  });
  const race = reg.find(c.race, "race");
  if (race) {
    const g = { key: "race", label: `Race: ${race.name}`, order: 0 };
    out.set(race.id, g);
    for (const f of race.features) if (!out.has(f)) out.set(f, g);
  }
  const bg = c.background ? reg.find(c.background, "background") : undefined;
  if (bg) {
    const g = { key: "background", label: `Background: ${bg.name}`, order: 50 };
    out.set(bg.id, g);
    for (const f of bg.features) if (!out.has(f)) out.set(f, g);
  }
  if (c.background === "background:custom") out.set("background:custom-feature", { key: "background", label: "Background", order: 50 });
  // The table's extra background features (Haunted Memories): with the background's own.
  for (const id of c.extraFeatures) {
    if (out.has(id) || reg.find(id, "feature")?.source.book !== "Background extras") continue;
    out.set(id, { key: "background", label: bg && c.background !== "background:custom" ? `Background: ${bg.name}` : "Background", order: 50 });
  }
  const feats = { key: "feats", label: "Feats", order: 60 };
  for (const ft of c.feats) {
    const def = reg.find(ft.feat, "feat");
    if (!def) continue;
    if (!out.has(def.id)) out.set(def.id, feats);
    for (const f of def.features) if (!out.has(f)) out.set(f, { ...feats, pickedIn: def.name });
  }
  for (const x of c.extras) if (x.kind === "feat" && !out.has(x.value)) out.set(x.value, { key: "extras", label: "Beyond the rules", order: 70 });
  // Picked in another feature (a fighting style, a maneuver, an invocation): in that feature's section, under its name.
  for (let pass = 0; pass < 3; pass++) {
    for (const s of sources) {
      const parent = out.get(s.id);
      if (!parent) continue;
      const name = (reg.find(s.id, "feature") ?? reg.find(s.id, "feat"))?.name ?? s.label;
      for (const picked of Object.values(s.choices).flat()) {
        if (typeof picked === "string" && !out.has(picked) && /^(feature|feat):/.test(picked)) {
          out.set(picked, { ...parent, pickedIn: name });
        }
      }
    }
  }
  return out;
}

/** Uses whose stated duration belongs to someone else or to a spell (Bardic Inspiration's die, Extended Spell). */
const NO_TIMER = new Set(["bardic-inspiration", "shadow-touched-invisibility", "extended-spell", "chef-treat"]);

/** "for 1 minute", "Lasts 8 hours", ", up to 1 hour" → a timer; nothing when no duration is stated. */
export function statedDuration(text: string): { rounds?: number; minutes?: number } | undefined {
  const m = /\b(?:for|lasts?|,)\s+(?:up to\s+)?(1|one|an?|10|ten|8|eight|24)\s+(minute|hour|round)s?\b/i.exec(text);
  if (!m) return undefined;
  const n = { one: 1, a: 1, an: 1, ten: 10, eight: 8 }[m[1]!.toLowerCase() as "one"] ?? Number(m[1]);
  const unit = m[2]!.toLowerCase();
  if (unit === "round") return { rounds: n };
  const minutes = unit === "hour" ? n * 60 : n;
  return minutes <= 1 ? { rounds: minutes * 10 } : { minutes };
}

/** How many of a component you have: older saves kept yes/no (yes is one). */
export const componentCount = (v: boolean | number | undefined): number => (v === true ? 1 : typeof v === "number" ? v : 0);

/** Sorcery points to create a spell slot (PHB p. 101). */
export const FLEX_COST: Record<number, number> = { 1: 2, 2: 3, 3: 5, 4: 6, 5: 7 };

/**
 * Spells whose darts all deal one roll's damage (the table's ruling, as the
 * designers read it: roll 1d4 + 1 once, and every dart deals that).
 */
const DARTS: Record<string, { dice: string; what: string; bySlot: (slot: number) => number }> = {
  "spell:magic-missile": { dice: "1d4 + 1", what: "darts", bySlot: (s) => s + 2 },
};

/** Spells that make several separate attacks. */
const BEAMS: Record<string, { what: string; byCharacterLevel?: (lvl: number) => number; bySlot?: (slot: number) => number }> = {
  "spell:eldritch-blast": { what: "beams", byCharacterLevel: (l) => 1 + (l >= 5 ? 1 : 0) + (l >= 11 ? 1 : 0) + (l >= 17 ? 1 : 0) },
  "spell:scorching-ray": { what: "rays", bySlot: (s) => 3 + (s - 2) },
  "spell:blade-of-disaster": { what: "attacks", bySlot: () => 2 },
};

/** Spells with their own critical range and extra dice on a critical hit (Blade of Disaster: 18–20, 12d12 in all). */
const SPELL_CRITS: Record<string, { at: number; extraDice: number; label: string }> = {
  "spell:blade-of-disaster": { at: 18, extraDice: 4, label: "Blade of Disaster" },
};

/** "Concentration, up to 1 minute" → 10 rounds; "8 hours" → 480 minutes; "Instantaneous" → nothing. */
export function durationTimer(duration: string): { rounds?: number; minutes?: number } | undefined {
  const m = /(\d+)\s*(round|minute|hour|day)s?/i.exec(duration);
  if (!m) return undefined;
  const n = Number(m[1]);
  const unit = m[2]!.toLowerCase();
  if (unit === "round") return { rounds: n };
  const minutes = unit === "minute" ? n : unit === "hour" ? n * 60 : n * 1440;
  return minutes <= 1 ? { rounds: minutes * 10 } : { minutes };
}

/** How many spells may come from any school (a class table, e.g. "ekFreeSchool"), at the class's level. */
export function schoolFreePicks(c: Character, reg: ContentRegistry, table: string): number {
  for (const cl of c.classes) {
    const t = reg.find(cl.class, "class")?.progression?.[table];
    if (t) return t[cl.level - 1] ?? 0;
  }
  return 0;
}

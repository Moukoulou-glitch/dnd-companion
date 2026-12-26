import { z } from "zod";
import { Ability, DamageType, DefId, ValueExpr } from "./core.js";

/**
 * Selectors are dotted paths saying what a modifier touches. A trailing "*"
 * matches everything below that point.
 *
 * Rolls
 *   roll.attack.weapon.melee | roll.attack.weapon.ranged | roll.attack.spell.melee | roll.attack.spell.ranged
 *   roll.damage.weapon.melee | roll.damage.weapon.ranged | roll.damage.spell
 *   roll.save.<ability>
 *   roll.check.<ability>            (every check with that ability, skills included)
 *   roll.check.skill.<skill>
 *   roll.initiative                 (initiative is also a Dexterity check, so roll.check.dex applies too)
 * Stats
 *   stat.ac | stat.speed.walk | stat.hp.max | stat.spell.dc | stat.spell.attack
 *   stat.passive.<skill>
 * Defenses
 *   defense.resist.<damageType> | defense.immune.<damageType> | defense.vulnerable.<damageType>
 * Item-scoped (only inside an item's own grant; applies to rolls made with that item)
 *   item.attack | item.damage
 * One attack, from anywhere (house rules, features)
 *   attack.<attackId> | damage.<attackId>           (attackId = item definition id or AttackDef id)
 *   attack.<attackId>.thrown | damage.<attackId>.thrown
 *   roll.attack.weapon.thrown | roll.damage.weapon.thrown   (any melee weapon thrown at range)
 *
 * Examples: "roll.attack.*", "roll.save.*", "roll.check.skill.stealth", "stat.ac".
 */
export const Selector = z.string().min(1);
export type Selector = z.infer<typeof Selector>;

/**
 * When a modifier applies. Everything listed must hold. The engine can check
 * the structured fields; `text` is a condition the app cannot know (e.g.
 * "target is within 5 ft"), which always turns the modifier into a suggestion.
 */
export const Condition = z
  .object({
    /** Effects only: applies only when the effect's choice is this (Enlarge/Reduce: "Enlarge"). */
    choice: z.string().optional(),
    /** Not wearing body armor (a shield is allowed). */
    noArmor: z.boolean().optional(),
    /** Wearing body armor (Fighting Style: Defense). */
    withArmor: z.boolean().optional(),
    /** Not wearing heavy armor. */
    noHeavyArmor: z.boolean().optional(),
    /** Not holding a shield. */
    noShield: z.boolean().optional(),
    /** Holding a shield. */
    withShield: z.boolean().optional(),
    /** Final ability scores at least these values, e.g. { "dex": 16 }. */
    minScore: z.record(Ability, z.number().int()).optional(),
    /** From this level in a class (Elemental Gift's resistance: warlock 6th). */
    classLevel: z.object({ class: DefId, min: z.number().int().min(1).max(20) }).strict().optional(),
    /** Not once you have this feature (Floar's 1d10 on leveled spells: replaced by Zenith's dice at 14th). */
    notFeature: DefId.optional(),
    /** A named on/off state on the character, e.g. "raging", "sharpshooter". */
    toggle: z.string().optional(),
    /** On unless the player switches this state on (a rune you know: "rune-fire-off" when its object isn't with you). */
    toggleOff: z.string().optional(),
    /** Only while you're conscious (Aura of Protection). */
    conscious: z.boolean().optional(),
    /** Only while you aren't incapacitated (Aura of Alacrity). */
    notIncapacitated: z.boolean().optional(),
    /** Only on a turn you've attacked with the Attack action (Blade Flourish's +10 ft walking speed). */
    attackAction: z.boolean().optional(),
    /** Only on your first turn of a combat (Dread Ambusher). With `text` and no combat tracked, it's offered. */
    firstTurn: z.boolean().optional(),
    /** Only with the weapon held in one hand, or in two (Dueling, Great Weapon Fighting): the roll knows, the sheet doesn't. */
    hands: z.enum(["one", "two"]).optional(),
    /** Human-readable condition the engine cannot verify. */
    text: z.string().optional(),
  })
  .strict();
export type Condition = z.infer<typeof Condition>;

export const ModifierOp = z.enum([
  /** Add a flat number or dice to the roll or stat. */
  "add",
  /** Advantage on the roll. 2014 rule: any advantage + any disadvantage cancel. */
  "advantage",
  "disadvantage",
  /** Offer an alternative AC base formula (Mage Armor, Unarmored Defense). The highest applicable one wins. */
  "acBase",
  /** Treat any d20 below `value` as `value` (Reliable Talent). */
  "minD20",
  /** Reroll dice at or below `value` once (Great Weapon Fighting, Halfling Lucky). */
  "reroll",
  /** After the damage roll, pick one damage die and roll it again; the new roll counts (Piercer). */
  "rerollOneDie",
  /** The damage can be of another type, picked on the roll: `value` lists them, "acid|cold|fire" (Draconic Strike). */
  "changeDamageType",
  /** Damage dice deal their maximum (Overchannel), as a tick-box. */
  "maximize",
  /** Critical hit range starts at `value` (Champion: 19). */
  "critRange",
  /** Extra weapon damage dice on a critical hit (Brutal Critical). */
  "extraCritDice",
  /** Extra flat damage added only on a natural 20 (Vicious weapon). */
  "critBonusDamage",
  /** Weapons: what else a natural 20 does, shown with the critical hit's damage; `value` is the text (Sword of Life Stealing's temporary hit points). */
  "critNote",
  /** Weapons: on a natural 20, roll another d20; on a 20, `value` happens (Sword of Sharpness: a limb is cut off). */
  "critD20",
  /** Weapons: on a natural 20 you gain `value` temporary hit points (Sword of Life Stealing: 10). */
  "critTempHp",
  /** Weapons: on any critical hit, damage of type `value` equal to half the target's hit point maximum (Wave: necrotic); the roll asks for that maximum. */
  "critHalfMax",
  /** Weapons: the weapon gains a property (`value`: "finesse", or "thrown", 20/60 ft unless it has a range): a moonblade's rune. Selector item.weapon. */
  "addProperty",
  /** Weapons: what any critical hit does, shown with its damage; `value` is the text (Cloak of Nightclaw: disadvantage on Dexterity saves). */
  "critHitNote",
  /**
   * Once (its `spends` resource), when you'd drop to 0 hit points you drop to `value` instead (Tattoo of Last Hope: your
   * Charisma modifier, at least 1). Selector hp.zero.
   */
  "zeroInstead",
  /** With zeroInstead: temporary hit points it gives your allies then (`value`). Selector hp.zero. */
  "zeroInsteadAllies",
  /** Raise the Dexterity cap of medium armor to `value` (Medium Armor Master: 3). Selector stat.ac. */
  "mediumArmorDexCap",
  /** Stats: the value becomes at most `value` (Grappled: speed 0). */
  "set",
  /** Ability scores: the score becomes at least `value` while it lasts (Potion of Giant Strength: Strength 21). Selector stat.ability.<ability>. */
  "setMin",
  /** Stats: multiply, rounding down (Exhaustion 2: speed × 0.5; Haste: × 2). */
  "multiply",
  /** Rolls: the roll fails automatically (Paralyzed: Strength and Dexterity saves). */
  "autoFail",
  "resist",
  "vulnerable",
  "immune",
  /** Rolls: a reminder shown with the roll; `label` is the text (Ancestral Protectors on your first hit). */
  "note",
  /**
   * d20 rolls with advantage or disadvantage: both dice are added together instead of keeping one,
   * and a total of exactly `value` counts as a natural 20 (Adama: 20). A tick-box on the roll.
   */
  "sumD20",
  /** Checks: a total below this ability's score counts as the score (`value`: "str"; Indomitable Might). */
  "atLeastScore",
  /**
   * A rule permission, no number: "rule.twoWeapon.nonLight" (Dual Wielder:
   * two-weapon fighting with weapons that aren't light), "rule.twoWeapon.ability"
   * (Two-Weapon Fighting style: ability modifier on the off-hand damage).
   */
  "allow",
  /**
   * A speed of another kind: selector "stat.speed.swim", "stat.speed.fly" or
   * "stat.speed.climb"; value in feet, or "walk" for "equal to your walking
   * speed". The best one of each kind counts.
   */
  "grantSpeed",
  /**
   * A sense: selector "sense.darkvision" (or blindsight, tremorsense, truesight), `value` in feet.
   * With `ifAlready`: that many feet more instead, if you already have the sense from something
   * else (Goggles of Night: 60, or +60; Umbral Sight: 60, or +30). The best range counts; they don't add up.
   */
  "grantSense",
]);
export type ModifierOp = z.infer<typeof ModifierOp>;

export const Modifier = z
  .object({
    selector: Selector,
    op: ModifierOp,
    value: ValueExpr.optional(),
    /** auto: always applied when its condition holds. suggested: shown as a toggle in the roll composer. */
    mode: z.enum(["auto", "suggested"]).default("auto"),
    when: Condition.optional(),
    /** Same key = doesn't stack; the engine keeps the best one. */
    stackingKey: z.string().optional(),
    /** Overrides the source name in breakdowns, e.g. "Archery". */
    label: z.string().optional(),
    damageType: DamageType.optional(),
    /** In an effect with a choice: the damage type is what was chosen (Chromatic Infusion: fire). */
    damageTypeFromChoice: z.boolean().optional(),
    /** Usable once per turn (Sneak Attack): the roll warns if it was already used this turn. */
    oncePerTurn: z.boolean().optional(),
    /** Only on the weapon attack made as part of casting its spell (Booming Blade): never offered on your other attacks. */
    spellAttack: z.string().optional(),
    /** grantSpeed (fly): it can hover. */
    hover: z.boolean().optional(),
    /** grantSense: feet added instead when you already have the sense from something else. */
    ifAlready: z.number().int().min(1).optional(),
    /** Ticking it on a roll spends this (a superiority die). */
    spends: z.object({ resource: z.string(), amount: z.number().int().min(1).default(1) }).strict().optional(),
    /**
     * On a damage roll: only when it has dice of these types, after Transmuted Spell or a type you pick
     * (Destructive Wrath: lightning or thunder; maximize then maxes only those dice). A note: shown only then.
     */
    forTypes: z.array(z.string()).optional(),
    /** Only one option of a group per roll (one maneuver per attack). */
    group: z.string().optional(),
    /** Starts ticked: always (a smite waiting for the next hit), or on a reaction attack (Riposte, Brace). */
    preset: z.enum(["always", "reaction"]).optional(),
  })
  .strict();
export type Modifier = z.infer<typeof Modifier>;

/**
 * A proficiency target can be fixed ("perception") or point at a choice the
 * player makes on the character ({ choice: "canny-skill" }).
 */
export const ChoiceRef = z.object({ choice: z.string() }).strict();
export const Target = z.union([z.string(), ChoiceRef]);
export type Target = z.infer<typeof Target>;

export const Proficiency = z
  .object({
    /**
     * "skillOrExpertise": proficiency in the skill, or expertise if another
     * source already makes the character proficient (Athlete, Keen Mind).
     */
    kind: z.enum(["save", "skill", "expertise", "skillOrExpertise", "armor", "weapon", "tool", "language"]),
    target: Target,
  })
  .strict();
export type Proficiency = z.infer<typeof Proficiency>;

export const ResetRule = z.enum(["short", "long", "dawn", "manual"]);
export type ResetRule = z.infer<typeof ResetRule>;

/**
 * How a feature's dice look when 3D dice are on: a preset's name ("psionic",
 * "martial", "shadow", "divine", "vital"…) or a look of its own. Looks only:
 * it never changes what's rolled.
 */
export const DiceThemeSpec = z.union([
  z.string(),
  z
    .object({
      preset: z.string().optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      material: z.string().optional(),
      impact: z.string().optional(),
      particles: z.string().optional(),
      glow: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
    })
    .strict(),
]);

/** A countable pool: Rage, Favored Foe, Fey Step, a custom "Shadow Charges". */
export const ResourceDef = z
  .object({
    id: z.string(),
    name: z.string(),
    /** Its dice's look (3D dice): every option that spends it rolls in this theme. */
    diceTheme: DiceThemeSpec.optional(),
    max: ValueExpr,
    reset: ResetRule,
    /** For die-based pools (Psionic Energy, Hit Dice). */
    die: z.string().optional(),
    /**
     * Each use is a roll made in advance and kept (Portent: d20s rolled after
     * a long rest). The player records the values and spends them one by one.
     */
    pool: z.object({ sides: z.number().int().min(2) }).strict().optional(),
    /** Never fewer than this (Bardic Inspiration: Charisma modifier, at least once). */
    min: z.number().int().optional(),
    /** Comes back on a short rest from this class level (Font of Inspiration: bard 5). */
    shortFrom: z.object({ class: DefId, level: z.number().int().min(1).max(20) }).strict().optional(),
    /** Only from this level: the character's, or with `levelOf`, that class's (Drow Magic's Darkness: 5th; Shadow Magic's Darkness: sorcerer 3rd). */
    minLevel: z.number().int().min(1).max(20).optional(),
    levelOf: DefId.optional(),
    /** It counts uses rather than being spent (Relentless Rage's DC, Overchannel's damage): what it counts, shown when it's tapped. */
    tally: z.string().optional(),
  })
  .strict();
export type ResourceDef = z.infer<typeof ResourceDef>;

export const Progression = z.enum(["full", "half", "third", "pact", "none"]);
export type Progression = z.infer<typeof Progression>;

/** A source of spellcasting: a class, or a feat/feature with its own ability. */
export const SpellcastingDef = z
  .object({
    id: z.string(),
    label: z.string(),
    /**
     * Fixed, or the ability the player picked on the granting feat ({ choice: "ability" }),
     * or read from another pick through `map` (Ritual Caster: the class → its ability).
     */
    ability: z.union([
      Ability,
      ChoiceRef,
      z.object({ choice: z.string(), map: z.record(z.string(), Ability) }).strict(),
      /** Your own, from the first of these spellcastings you have (Necklace of Prayer Beads: your cleric, druid or paladin spell save DC). */
      z.object({ from: z.array(z.string()).min(1) }).strict(),
    ]),
    progression: Progression,
    /** A subclass's spellcasting (Eldritch Knight): its slots follow this class's levels. */
    levelsOf: DefId.optional(),
    /** No spellcasting ability: the DC is 8 + proficiency and the attack is the proficiency bonus (Thinking Stone). `ability` is then ignored. */
    noAbility: z.boolean().optional(),
    /** Its spells get a list of their own on the Spells page, by this name (Thinking Stone spells), and stay out of the others. */
    tab: z.string().optional(),
    /** Its spells are cast only to store them in an object (Thinking Stone): their effect comes when the object is used, not now. */
    stores: z.boolean().optional(),
  })
  .strict();
export type SpellcastingDef = z.infer<typeof SpellcastingDef>;

/** A spell granted by a feature, with how it can be cast. */
export const GrantedSpell = z
  .object({
    spell: DefId,
    /** Name shown until a spell definition exists in a pack. */
    name: z.string(),
    casting: z.string(),
    /** Free cast pool, e.g. once per long rest. */
    resource: z.string().optional(),
    /** Spellcasting id it is cast with when the granting feature has none of its own (Primal Awareness: "ranger"). */
    list: z.string().optional(),
    /** Cast at will, without a slot (Armor of Shadows: mage armor). */
    atWill: z.boolean().optional(),
    /** Cast by spending points of a resource instead of a slot (Eyes of the Dark: Darkness for 2 sorcery points). */
    pointCost: z.object({ resource: z.string(), amount: z.number().int().min(1) }).strict().optional(),
    /** Only from this level: the character's, or with `levelOf`, that class's (Drow Magic's Darkness: 5th; Shadow Magic's Darkness: sorcerer 3rd). */
    minLevel: z.number().int().min(1).max(20).optional(),
    levelOf: DefId.optional(),

    /** Given by the table beyond the rules: cast without a slot too, counted per rest (its tag: "DM allows"). */
    extra: z.string().optional(),
    /**
     * Cast with the item's charges (Wand of Fireballs: 3 at 3rd, one more a level): `cost` at the spell's level
     * (or `castAt`), and with `perLevel` one more charge for each level above, up to `maxLevel`.
     */
    charges: z.object({ cost: z.number().int().min(1), perLevel: z.boolean().optional(), maxLevel: z.number().int().min(1).max(9).optional() }).strict().optional(),
    /** More charges for more effect, offered as their own casting buttons (Tithanonas' Spell Shard: Longstrider +20 ft for 3 more). */
    chargeExtras: z.array(z.object({ label: z.string(), extra: z.number().int().min(1), effect: DefId.optional() }).strict()).optional(),
    /** Its save DC and spell attack go up while a switch is on (Tithanonas' Spell Shard, Tier II: +2). */
    dcBonus: z.object({ value: z.number().int(), label: z.string(), whileToggle: z.string().optional() }).strict().optional(),
    /** Only while this switch is on (Floar's Fire Bolt). */
    whileToggle: z.string().optional(),
    /** Its free cast needs no concentration (Unbridled Seasons: Beacon of Hope once per long rest). */
    noConcentration: z.boolean().optional(),
    /** Always cast at this level (Staff of Power's fireball: 5th). */
    castAt: z.number().int().min(1).max(9).optional(),
    /** Its own casting time from this source (a prayer bead's spell: 1 bonus action). */
    castingTime: z.string().optional(),
    /** Its own save DC instead of yours (Wand of Fireballs: 15). */
    dc: z.number().int().optional(),
    /** Written on a spell scroll in the inventory: read it to cast it (used up). */
    scroll: z
      .object({
        instanceId: z.string(),
        level: z.number().int().min(0).max(9),
        caster: z.string().optional(),
        /** Written or stored by someone else with these numbers (another wizard's Master Scrivener scroll, a gnome's Thinking Stone object). */
        dc: z.number().int().optional(),
        attack: z.number().int().optional(),
        /** A spell stored in an object (Thinking Stone): anyone who knows how can use it; no class list, no check. */
        stored: z.boolean().optional(),
        by: z.string().optional(),
        /** Stored in an item that holds several (Ring of Spell Storing): which one, and the item's name; casting it frees that space. */
        entry: z.string().optional(),
        from: z.string().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type GrantedSpell = z.infer<typeof GrantedSpell>;

/**
 * An attack a feature gives directly, with no inventory item (Psychic Blades,
 * natural weapons, unarmed strikes). Built and rolled exactly like a weapon.
 */
export const AttackDef = z
  .object({
    id: z.string(),
    name: z.string(),
    category: z.enum(["simple", "martial"]),
    kind: z.enum(["melee", "ranged"]),
    damage: z.string(),
    damageType: DamageType,
    properties: z
      .array(z.enum(["ammunition", "finesse", "heavy", "light", "loading", "reach", "special", "thrown", "two-handed", "versatile"]))
      .default([]),
    range: z.tuple([z.number(), z.number()]).optional(),
    /** Action used to make it, when not a normal Attack action. */
    action: z.enum(["attack", "bonus"]).default("attack"),
    /** Only after attacking with another attack this turn (the second Psychic Blade). */
    requires: z.object({ attack: z.string(), text: z.string() }).strict().optional(),
  })
  .strict();
export type AttackDef = z.infer<typeof AttackDef>;

/**
 * Something the character can choose to do that isn't an attack: Rage,
 * Form of Dread, Fey Step, Portent, igniting a Flame Tongue. Using it spends
 * its cost and switches on its states; dice it rolls (temp HP, healing) are
 * rolled when used and the result is recorded with the use.
 */
export const ActionDef = z
  .object({
    id: z.string(),
    name: z.string(),
    /** Its dice's look (3D dice), when it rolls any. */
    diceTheme: DiceThemeSpec.optional(),
    /** Only from this level: the character's, or with `levelOf`, that class's (Drow Magic's Darkness: 5th; Shadow Magic's Darkness: sorcerer 3rd). */
    minLevel: z.number().int().min(1).max(20).optional(),
    levelOf: DefId.optional(),
    /** Only up to this level (Divine Intervention's roll, until Divine Intervention Improvement at 20th). */
    maxLevel: z.number().int().min(1).max(20).optional(),

    economy: z.enum(["action", "bonus", "reaction", "free"]),
    /** Resource spent per use. */
    /** Resource spent per use; `or`: other pools it spends when the first isn't yours (Dragon Fear: either dragonborn's Breath Weapon). */
    cost: z.object({ resource: z.string(), amount: z.number().int().min(1).default(1), or: z.array(z.string()).optional() }).strict().optional(),
    /** On/off states switched on (e.g. "raging"). */
    toggles: z.array(z.string()).default([]),
    tempHp: ValueExpr.optional(),
    heal: ValueExpr.optional(),
    /**
     * Writes a spell from your spellbook onto a scroll (Master Scrivener): a spell of up to `maxLevel`, written
     * `higher` levels above its own; the scroll is gone at your next long rest.
     */
    scribesScroll: z.object({ list: z.string(), maxLevel: z.number().int().min(1).max(9), higher: z.number().int().min(0).max(8).default(0) }).strict().optional(),
    /** Healing whose amount is typed in rather than rolled, and what it is (Keeper of Souls: the dead creature's number of Hit Dice). */
    healEntered: z.string().optional(),
    /** The healing can go to another creature (Healing Hands: touch a creature): asks whether it's on you. */
    others: z.boolean().optional(),
    /** No once-a-turn limit: used for each creature it applies to (Twilight Sanctuary's end of a turn). Never warned as "already used this turn". */
    anyTimes: z.boolean().optional(),
    /**
     * The effect it gives the creature it's used on (Bardic Inspiration: its die, from the resource spent).
     * "Put its effect on me" tracks it on you; `selfWarning` when the rules give it to someone else.
     */
    gives: z.object({ effect: DefId, selfWarning: z.string().optional() }).strict().optional(),
    /** Dice rolled when used, with what the number means (Spirit Shield: damage prevented). */
    roll: z
      .object({
        dice: ValueExpr,
        label: z.string(),
        /** What each face means (Nathair's Mischief's d4 surge): the result shown is table[roll - 1]. */
        table: z.array(z.string()).optional(),
        /** Rolled this many times, keeping one you pick (Controlled Chaos: the surge table twice). */
        times: z.number().int().min(2).max(3).optional(),
        /** Rolled after the pick from `choose`, and recorded with it (Theros: the phenomenon, then 1d10 days). */
        afterChoice: z.boolean().optional(),
        /** Rolled more than once (roll.times) and every face the same: any line of the table may be picked (Mystical Connection). */
        anyOnDouble: z.boolean().optional(),
        /** The damage types it can deal (Wrath of the Storm: lightning or thunder): options for those types are offered (Destructive Wrath). */
        types: z.array(z.string()).optional(),
      })
      .strict()
      .optional(),
    /** Rolls this spell's attack and damage, at the level the effect was cast with (Spiritual Weapon's later attacks). */
    rollsSpell: DefId.optional(),
    /**
     * It makes a spell attack (Tentacle of the Deeps: melee; Starry Form's Luminous Arrow: ranged) with the spell
     * attack bonus of `list` (your best one if you don't cast from it): its `roll` is the damage on a hit, of `damageType`.
     */
    attack: z.object({ kind: z.enum(["melee", "ranged"]), list: z.string(), damageType: DamageType }).strict().optional(),
    /** An effect it puts on you, with the pick from `choose` as the effect's choice and `duration` as its time (Chromatic Infusion: the damage type). */
    selfEffect: DefId.optional(),
    /**
     * Starts a timer named after the action (Rage: 10 rounds). Its toggles
     * switch off when it runs out. `fromRoll` turns the rolled number into the
     * duration (Psychic Whispers: hours).
     */
    duration: z
      .object({ rounds: z.number().int().min(1).optional(), minutes: z.number().int().min(1).optional(), fromRoll: z.enum(["rounds", "minutes", "hours", "days"]).optional() })
      .strict()
      .optional(),
    /** Gives back uses of another resource (Psionic Power: regain one die). */
    restores: z.object({ resource: z.string(), amount: z.number().int().min(1).default(1), or: z.array(z.string()).optional() }).strict().optional(),
    /**
     * Once every this many days (Divine Intervention after a success: 7; Charm of Sunlight: 10). Using it
     * writes a note in the Backstory with the in-world date and when it can be used again.
     */
    everyDays: z.number().int().min(1).optional(),
    /** Its use stays spent for as many long rests as its roll (Limited Wish: 1d4). */
    restsAway: z.boolean().optional(),
    /**
     * Gives you your pact item (Pact of the Talisman: the talisman; Pact of the Tome: the Book of Shadows; Pact of the
     * Blade: the weapon picked from `choose`), worn or held. The one it gave you before, if you still carry it, is gone
     * (the talisman to ash, the book destroyed, the weapon vanishes).
     */
    pactItem: z.object({ kind: z.enum(["talisman", "tome", "blade"]), item: DefId.optional() }).strict().optional(),
    /** Using it destroys its item (an elemental gem broken, a bead of force thrown): one fewer in the inventory. */
    consumesItem: z.boolean().optional(),
    /** Only a roll at or under this starts the wait (Divine Intervention: your cleric level). */
    everyDaysIfRollAtMost: ValueExpr.optional(),
    /** Pact Magic slots come back: all (Eldritch Master), or this many (Rod of the Pact Keeper: 1). */
    restoresPactSlots: z.union([z.boolean(), z.number().int().min(1)]).optional(),
    /** Ends these effects or conditions on you (Stillness of Mind: charmed, frightened). */
    endsConditions: z.array(DefId).optional(),
    /** All of them end, not just one (Guarded Mind: every charm and fright). */
    endsAllConditions: z.boolean().optional(),
    /**
     * The table result rolled is kept as a tag until a short or long rest, replacing the one this
     * action kept before (Tales from Beyond: the tale you hold). `releases`: actions whose kept tags this one ends (bestowing the tale).
     */
    holdsRoll: z.boolean().optional(),
    /** Using it ends the effect that gives it (Booming Blade: the target moved, then the spell ends), and your concentration on that spell. */
    endsSource: z.boolean().optional(),
    releases: z.array(z.string()).optional(),
    /** Effects it ends, on you and on companions and summoned creatures ("other:spirit-tale-*": a prefix): a new tale ends the last one's. */
    endsEffects: z.array(z.string()).optional(),
    /** Opens the falling panel: the height, the dice, Slow Fall and Feather Fall (a common action). */
    fall: z.boolean().optional(),
    /** Only if you haven't moved this turn (Steady Aim). */
    notAfterMoving: z.boolean().optional(),
    /** Your speed becomes 0 for the rest of the turn (Steady Aim). */
    stopsMovement: z.boolean().optional(),
    /** Short reminder of what happens, shown on the button. */
    note: z.string().optional(),
    /** Ability checks it calls for, by skill (Grapple: athletics), with a DC when there is one (Stabilize: 10). */
    check: z.object({ skills: z.array(z.string()).min(1), dc: z.number().int().optional() }).strict().optional(),
    /** Takes the place of one attack of the Attack action (Grapple, Shove). */
    asAttack: z.boolean().optional(),
    /** Part of the Attack action, on top of its attacks (Shield Master's shove): offered with it; a warning when no Attack action was taken this turn. */
    withAttackAction: z.boolean().optional(),
    /** Adds your speed to this turn's movement (Dash). */
    dash: z.boolean().optional(),
    /** Font of Magic's Flexible Casting: a spell slot into sorcery points, or points into a slot. */
    flexibleCasting: z.enum(["toSlot", "toPoints"]).optional(),
    /** Gives you one more action this turn (Action Surge). */
    /**
     * An extra action of its own, once per turn, that doesn't use your action
     * (Haste). "Attack" in its choices is one weapon attack.
     */
    limited: z.boolean().optional(),
    extraAction: z.boolean().optional(),
    /**
     * Spends as many points of its cost's resource as the player says (Lay on
     * Hands), healing that much when `heals`; the panel asks for the number.
     */
    /** `cures`: instead of healing, points per poison or disease ended on the target (Lay on Hands: 5 each). */
    spendAmount: z.object({ label: z.string(), heals: z.boolean().optional(), tempHp: z.boolean().optional(), cures: z.object({ each: z.number().int().min(1), label: z.string() }).strict().optional() }).strict().optional(),
    /** Its toggles last only while you have temporary hit points (Blackrazor's devoured soul): they switch off when those run out. */
    whileTempHp: z.boolean().optional(),
    /** Spends this many of its item's charges (Ring of the Great Pine Cone's Whisperer of the Elements: 5). */
    charges: z.number().int().min(1).optional(),
    /** Its toggles last until the start of your next turn (Dodge). */
    untilTurnStart: z.boolean().optional(),
    /** Done before your first attack with its item on your turn (Defender): a warning after one, or used twice in a turn. */
    beforeFirstAttack: z.boolean().optional(),
    /** Only while you have fewer than half your hit points (Unearthly Recovery): a warning otherwise, never blocked. */
    belowHalfHp: z.boolean().optional(),
    /**
     * The pick from `choose` starts with a number of creatures ("3 allies"): you gain `each` temporary HP per creature
     * (Call the Hunt: 5). With `upToMod`, only picks up to that ability's modifier (minimum 1) are offered.
     */
    choiceTempHp: z.object({ each: z.number().int().min(1), upToMod: Ability.optional() }).strict().optional(),
    /** Its `choose` options are "+N …": only those up to the item's own bonus are offered (the Moonblade's defender rune). */
    upToItemBonus: z.boolean().optional(),
    /**
     * Using it takes your concentration, as a spell would, for this many rounds (Favored Foe: 10) or minutes (an elemental gem: 60). It's kept as
     * concentration on `feature:<the action's id>`; while it lasts, its damage costs no other use.
     */
    concentration: z.object({ rounds: z.number().int().min(1).optional(), minutes: z.number().int().min(1).optional() }).strict().optional(),
    /** Ends your concentration. */
    endsConcentration: z.boolean().optional(),
    /** Asks what to pick when used (Ready: which action), and names the effect after it. */
    choose: z.object({ label: z.string(), options: z.array(z.string()).min(1) }).strict().optional(),
    /** Nothing to record: the panel only explains, and points to where it's done (Attack: the weapons above). */
    infoOnly: z.boolean().optional(),
    /** Then opens this summon's picker (Theros: Heammer Wisps), when the pick from `choose` is `onChoice` (or always). */
    opensSummon: z.object({ summon: DefId, onChoice: z.string().optional() }).strict().optional(),
    /**
     * Brings out a companion of the same feature (Hound of Ill Omen) with all its
     * hit points and these temporary HP; it stays while the action's timer runs.
     */
    summons: z.object({ companion: z.string(), tempHp: ValueExpr.optional() }).strict().optional(),
    /**
     * Recover spent spell slots whose levels add up to half your level in `class` (rounded up),
     * none above `maxLevel` (Arcane Recovery, Natural Recovery). The panel asks which.
     */
    recoversSlots: z
      .object({
        class: DefId.optional(),
        maxLevel: z.number().int().min(1).max(9),
        /** A fixed budget of slot levels instead of half the class level (Pearl of Power: 3). */
        budget: z.number().int().min(1).optional(),
        /** At most this many slots (Pearl of Power: one). */
        count: z.number().int().min(1).optional(),
      })
      .strict()
      .optional(),
    /** The pick from `choose` switches these on, and the other picks' off (Starry Form: "Dragon" → starry-form-dragon). */
    choiceToggles: z.record(z.string(), z.array(z.string())).optional(),
    /** From this character level, using it is this pick of `choiceToggles`, without asking (Blessing of the Raven Queen: ghostly at 3rd). */
    autoChoice: z.object({ level: z.number().int().min(1).max(20), choice: z.string() }).strict().optional(),
    /** Spend a spell slot to heal this die per slot level (Combat Wild Shape: 1d8). The panel asks which slot. */
    slotHeal: z.object({ die: z.string() }).strict().optional(),
    /** With `choiceSpendsSlot`: the slot's level comes back as its item's charges, never past their maximum (Tithanonas' Spell Shard). */
    choiceRefillsCharges: z.boolean().optional(),
    /** The pick from `choose` names a spell slot ("3rd (15)"): using it spends a slot of that level (Song of Defense, Drake's Breath). */
    choiceSpendsSlot: z.boolean().optional(),
  })
  .strict();
export type ActionDef = z.infer<typeof ActionDef>;

/** Everything a source (race, class level, feat, item, manual entry) gives a character. */
/** An attack a companion makes. "spell" uses the owner's spell attack modifier. */
export const CompanionAttack = z
  .object({
    name: z.string(),
    kind: z.enum(["melee", "ranged"]).default("melee"),
    toHit: z.union([z.literal("spell"), ValueExpr]),
    reach: z.string().optional(),
    /** Damage dice, e.g. "1d8". */
    damage: z.string(),
    /** Flat damage added to the dice, e.g. "2 + pb". */
    damageBonus: ValueExpr.optional(),
    damageType: DamageType,
    note: z.string().optional(),
  })
  .strict();

/** One stat block a companion can take (Beast of the Land, Sea or Sky). */
export const CompanionForm = z
  .object({
    id: z.string(),
    name: z.string(),
    size: z.string(),
    type: z.string(),
    ac: ValueExpr,
    /** HP maximum: base + perLevel × levels in `class`. */
    hp: z.object({ base: z.number().int(), perLevel: z.number().int(), class: DefId }).strict(),
    speed: z.string(),
    abilities: z.record(Ability, z.number().int().min(1).max(30)),
    /** Added to every ability check and saving throw (Primal Bond). */
    checkBonus: ValueExpr.optional(),
    /** Saving throw totals that differ from the ability modifier (a stat block's "Saving Throws" line); "2 + pb" for one that grows. */
    saves: z.record(Ability, ValueExpr).optional(),
    senses: z.string().optional(),
    languages: z.string().optional(),
    traits: z.array(z.object({ name: z.string(), summary: z.string() }).strict()).default([]),
    attacks: z.array(CompanionAttack).default([]),
    /** Damage it's immune to, resists or is vulnerable to (a drake: its essence). */
    immune: z.array(DamageType).optional(),
    resist: z.array(DamageType).optional(),
    vulnerable: z.array(DamageType).optional(),
    /** Damage it rolls without an attack roll, with the part of its turn it uses (Infused Strikes: a reaction, 1d6 of its essence). */
    rolls: z
      .array(
        z
          .object({
            name: z.string(),
            dice: z.string(),
            damageType: DamageType,
            economy: z.enum(["action", "bonus", "reaction", "free"]),
            note: z.string().optional(),
          })
          .strict(),
      )
      .optional(),
    /**
     * What it gains as the owner's class levels rise (the Drakewarden's drake:
     * Medium and winged at 7th, Large at 15th). Each step that's reached applies,
     * in order: size and speed replace, traits and extra damage add up.
     */
    growth: z
      .array(
        z
          .object({
            level: z.number().int().min(1).max(20),
            class: DefId,
            /** The feature's name, for breakdowns ("Bond of Fang and Scale"). */
            label: z.string(),
            size: z.string().optional(),
            speed: z.string().optional(),
            traits: z.array(z.object({ name: z.string(), summary: z.string() }).strict()).optional(),
            /** Extra damage dice of their own type on one of its attacks (Magic Fang: 1d6 of its essence). */
            extraDamage: z.array(z.object({ attack: z.string(), dice: z.string(), damageType: DamageType }).strict()).optional(),
            /** The owner resists this damage type while it's with them (Bond of Fang and Scale). */
            ownerResist: DamageType.optional(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();
export type CompanionForm = z.infer<typeof CompanionForm>;

export const CompanionDef = z
  .object({
    id: z.string(),
    name: z.string(),
    /** Spellcasting id whose attack modifier and save DC the companion uses. */
    spellcasting: z.string().optional(),
    forms: z.array(CompanionForm).min(1),
    /** How it acts in combat, shown on the Play screen. */
    combatNote: z.string().optional(),
    /**
     * When it takes its turn: `own` (rolls its own initiative: the Hound of Ill Omen), `yours` (acts on your
     * turn: the Primal Companion), `after` (shares your initiative, right after you: the Wildfire Spirit).
     */
    turn: z.enum(["own", "yours", "after"]).optional(),
    /** Only out while the timer of the action that summons it runs (Hound of Ill Omen: that action's id). */
    summonedBy: z.string().optional(),
    /** Commanding it: a bonus action by default, and it can attack in place of one of your attacks (Primal Companion). */
    command: z.object({ economy: z.enum(["action", "bonus"]), attackInstead: z.boolean().default(false) }).strict().optional(),
    /** Bringing it back: spend a spell slot of 1st level or higher. */
    revive: z.object({ note: z.string() }).strict().optional(),
    /**
     * Summoned with an action (the Drakewarden's drake): free once per `resource`,
     * or with a spell slot of `slotMin` or higher. Each summoning picks a form and
     * brings it with all its hit points.
     */
    summon: z.object({ resource: z.string(), slotMin: z.number().int().min(1).max(9), note: z.string() }).strict().optional(),
  })
  .strict();
export type CompanionDef = z.infer<typeof CompanionDef>;

export const Grant = z
  .object({
    abilityBonuses: z.record(Ability, z.number()).optional(),
    /** +amount to each ability the player picked for `choice` (Athlete: +1 to STR or DEX). */
    /** Bonuses to abilities the player picks; several (Fizban's dragonborn: +2 to one, +1 to another). */
    abilityChoice: z
      .union([z.object({ choice: z.string(), amount: z.number().int() }).strict(), z.array(z.object({ choice: z.string(), amount: z.number().int() }).strict()).min(1)])
      .optional(),
    attacks: z.array(AttackDef).optional(),
    actions: z.array(ActionDef).optional(),
    modifiers: z.array(Modifier).optional(),
    proficiencies: z.array(Proficiency).optional(),
    resources: z.array(ResourceDef).optional(),
    spellcasting: SpellcastingDef.optional(),
    /** Another class's spells join a class's list (Divine Soul: cleric spells as sorcerer spells), and the list's new name. */
    spellListAdds: z.object({ list: z.string(), classes: z.array(z.string()).min(1), name: z.string() }).strict().optional(),
    /**
     * Tasha's expanded spell list for a class ("Additional Druid Spells"): these spells join that class's
     * list while the feature is on, and so does any spell whose book entry names the class under
     * "Optional/Variant Classes".
     */
    expandedSpells: z
      .object({
        class: z.string(),
        spells: z.array(DefId).default([]),
        /**
         * Also every spell whose book entry names the class under "Optional/Variant Classes" (Tasha's lists:
         * the default). A patron's or other subclass's own list says false: only its spells join.
         */
        withVariants: z.boolean().optional(),
      })
      .strict()
      .optional(),
    /** These resources can be used without limit (Archdruid: Wild Shape). */
    unlimitedResources: z.array(z.string()).optional(),
    /** Uses that come back when you finish a short rest (Sorcerous Restoration: 4 sorcery points). */
    shortRestRegain: z.array(z.object({ resource: z.string(), amount: z.number().int().min(1) }).strict()).optional(),
    /** A higher maximum for these ability scores (Primal Champion: Strength and Constitution up to 24). */
    abilityMax: z.record(Ability, z.number().int().min(1).max(30)).optional(),
    spells: z.array(GrantedSpell).optional(),
    senses: z.record(z.string(), z.number()).optional(),
    companions: z.array(CompanionDef).optional(),
    /** Attacks per Attack action (Extra Attack: 2; a fighter's 3 at 11th level and 4 at 20th). */
    extraAttacks: ValueExpr.optional(),
    /** More attacks with the Attack action on your first turn of a combat (Dread Ambusher: 1). */
    firstTurnAttacks: z.number().int().min(1).optional(),
    /** More attacks with the Attack action while this state is on (Invincible Conqueror, Astral Barrage: 1). */
    toggleAttacks: z.object({ toggle: z.string(), count: z.number().int().min(1) }).strict().optional(),
    /** When you roll initiative with none of this resource left, you regain `amount` (Relentless: a superiority die; Perfect Self: 4 ki). */
    initiativeRegain: z.object({ resource: z.string(), amount: z.number().int().min(1).default(1) }).strict().optional(),
    /** An effect put on you when you finish a long rest (Tranquility: Sanctuary), for `minutes` or until the next long rest, with its save DC when it has one. */
    afterLongRest: z.object({ effect: DefId, minutes: z.number().int().min(1).optional(), dc: ValueExpr.optional() }).strict().optional(),
    /**
     * While `toggle` is on, a spell dealing one of `types` can deal another of them instead, picked on the roll
     * (Floar: fire or radiant).
     */
    damageTypeSwap: z.object({ types: z.array(z.string()).min(2), toggle: z.string(), label: z.string() }).strict().optional(),
    /**
     * Another casting time for some spells (Untamed Flame: a Circle spell of 1 action as a bonus action): the spells the
     * listed features grant, up to `maxLevel`; `keepSlotOn`: a d10 rolled after, and on this or more the slot comes back;
     * `effect`: put on you when you cast this way, from `effectFrom` (Zenith: +2 AC until your next turn).
     */
    altCast: z
      .object({
        label: z.string(),
        time: z.string(),
        spellsOf: z.array(DefId).min(1),
        fromTime: z.string().optional(),
        maxLevel: ValueExpr.optional(),
        keepSlotOn: z.number().int().min(1).max(10).optional(),
        effect: DefId.optional(),
        effectFrom: DefId.optional(),
      })
      .strict()
      .optional(),
    /** A reminder each time you cast a spell of `minLevel` or higher (Voice of Authority: an ally you target can attack with its reaction). */
    castReminder: z
      .object({
        text: z.string(),
        minLevel: z.number().int().min(0).max(9).default(1),
        /** Only for spells that can deal one of these types (Heart of the Storm: lightning or thunder; after Transmuted Spell too). */
        damageTypes: z.array(z.string()).optional(),
        /** "{value}" in the text, worked out (Heart of the Storm: half your sorcerer level). */
        value: ValueExpr.optional(),
        /** Only for these spells, and with `time`, only cast with that casting time (Theros: Plant Growth over 8 hours). */
        spells: z.array(DefId).optional(),
        time: z.string().optional(),
        /** Then this action is offered, while it has uses (Theros: "use it now?"). */
        offers: z.string().optional(),
      })
      .strict()
      .optional(),
    /**
     * A line added to another action's note, about how this feature changes it (Arcane Charge on Action Surge,
     * Instinctive Pounce on Rage). "{value}" in the text is `value` worked out (Guardian Spirit: half your druid level).
     */
    actionNotes: z
      .array(
        z
          .object({
            action: z.string(),
            text: z.string(),
            value: ValueExpr.optional(),
            /** Its roll is made this many times, keeping one you pick (Controlled Surge: the Wild Surge twice). */
            rollTimes: z.number().int().min(2).max(3).optional(),
            /** Only from this character level (the eladrin's season on Fey Step: 3rd). */
            minLevel: z.number().int().min(1).max(20).optional(),
            /** A save it adds, 8 + proficiency + the best of these abilities (Fey Step's season: Wisdom against Charisma). */
            dc: z.object({ save: z.string(), by: z.array(Ability).min(1), name: z.string() }).strict().optional(),
            /** Its healing becomes this (Battleaxe of Regina Lapsa: Second Wind 1d12 + fighter level). */
            heal: ValueExpr.optional(),
          })
          .strict(),
      )
      .optional(),
    /** More uses of a resource another feature gives (Unbridled Seasons: one more Action Surge). */
    resourceAdds: z.array(z.object({ resource: z.string(), amount: z.number().int().min(1) }).strict()).optional(),
  })
  .strict();
export type Grant = z.infer<typeof Grant>;

/** A choice a feature asks the player to make, e.g. Canny's skill. */
export const ChoiceDef = z
  .object({
    id: z.string(),
    label: z.string(),
    /** "feature": each chosen value is a feature id that becomes active (Fighting Style, Magic Initiate class). */
    kind: z.enum(["skill", "ability", "language", "tool", "option", "spell", "feature", "feat"]),
    count: z.number().int().positive().default(1),
    /** Allowed values; empty means any of that kind. */
    from: z.array(z.string()).optional(),
    /** Spell choices: the free-cast pool the chosen spells use (Magic Initiate's once per long rest). */
    resource: z.string().optional(),
    /** Spell choices: the spellcasting they're cast with when the feature has none of its own (Mystic Arcanum: "warlock"). */
    list: z.string().optional(),
    /** Only asked of characters built in the app: older sheets already have it in their scores (Variant Human's +1s). */
    newOnly: z.boolean().optional(),
    /** How many grows with class level, read from the class's table (Eldritch Invocations: "invocations"). */
    countBy: z.string().optional(),
    /** Spell choices: which spells qualify (Magic Initiate cleric cantrips: classes ["cleric"], level 0). */
    spells: z
      .object({
        classes: z.array(z.string()).optional(),
        level: z.number().int().min(0).max(9).optional(),
        maxLevel: z.number().int().min(0).max(9).optional(),
        /** Lower-case school names (Fey Touched: divination or enchantment). */
        schools: z.array(z.string()).optional(),
        /** Only spells with the ritual tag (Book of Ancient Secrets). */
        ritual: z.boolean().optional(),
        /** Leveled spells only from this level (Eldritch Knight's spells known: 1). */
        minLevel: z.number().int().min(0).max(9).optional(),
        /** No higher than the character's highest spell slot. */
        upToSlots: z.boolean().optional(),
        /** The class lists come from another pick on the same feat (Ritual Caster's class). */
        classesFrom: z.string().optional(),
        /** No higher than half the character's level, rounded up (Ritual Caster). */
        upToHalfLevel: z.boolean().optional(),
        /** A casting time of 1 action, bonus action or reaction, and no concentration (Thinking Stone). */
        quick: z.boolean().optional(),
        /**
         * Most picks must come from these schools; `freeBy` names the class
         * table of how many may come from any school (Eldritch Knight: 1 at 3rd, +1 at 8th, 14th, 20th).
         */
        schoolLimit: z.object({ schools: z.array(z.string()).min(1), freeBy: z.string() }).strict().optional(),
      })
      .strict()
      .optional(),
    /** Feature choices: any feature a background gives (a custom background borrows one). */
    featuresOf: z.literal("background").optional(),
    /** Option choices: the class level a value needs (Rune Carver's Hill Rune: 7); picked earlier, the app warns. */
    optionLevels: z.record(z.string(), z.number().int().min(1).max(20)).optional(),
    /** Option choices: the feature each picked value brings with it (Rune Carver: "Fire Rune" → the Fire Rune's passive and invoke). */
    grants: z.record(z.string(), DefId).optional(),
    /** Spell choices: each picked spell is cast without a slot, counted per rest under this tag (Thinking Stone: once per long rest each). */
    extra: z.string().optional(),
    /** With `extra`: how many times each per long rest (more warns, never blocks). */
    extraPerLong: z.number().int().min(1).optional(),
    /** Spell choices: cast at will at the spell's own level, slots still work for higher levels (Spell Mastery). */
    atWill: z.boolean().optional(),
    /** Spell choices: the spells should be in your spellbook (Spell Mastery, Signature Spells); a picked one that isn't is warned about. */
    spellbook: z.boolean().optional(),
    /** What counts as picked until the player picks (a background's own skills, now a choice). */
    defaults: z.array(z.string()).optional(),
    /** "No skill" / "No language" is offered: picking it leaves the rest of the choice empty, and nothing is left to choose. */
    none: z.boolean().optional(),
    /** No upper limit: `count` is where it starts and more can be added (a ritual book grows as you copy spells). */
    open: z.boolean().optional(),
    /** Spell choices: the picks count toward this spell list's Spells Known (Magical Secrets: "bard"), so that many fewer are asked for there. */
    inKnown: z.string().optional(),
    /** Spell choices: the picked spell is yours only while this effect is on you (Spirit Session: until your next long rest). */
    whileEffect: DefId.optional(),
    /** Spell choices with a `from` list: other spells it may be swapped for later (Divine affinity: any cleric spell), listed after with a note. */
    orSpells: z.object({ classes: z.array(z.string()), minLevel: z.number().int().min(0).max(9).optional(), upToSlots: z.boolean().optional(), note: z.string() }).strict().optional(),
  })
  .strict();
export type ChoiceDef = z.infer<typeof ChoiceDef>;

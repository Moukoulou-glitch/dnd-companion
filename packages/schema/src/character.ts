import { z } from "zod";
import { Ability, DamageType, DefId, Ruleset, Skill } from "./core.js";
import { Grant, Modifier } from "./modifiers.js";

export const SCHEMA_VERSION = 1;

/** Choices the player made for a definition: choiceId -> chosen values. */
export const ChoiceValues = z.record(z.string(), z.array(z.string()));
export type ChoiceValues = z.infer<typeof ChoiceValues>;

export const ClassLevel = z
  .object({
    class: DefId,
    subclass: DefId.optional(),
    /** Up to 20 by the rules; more only when the table allows it (the app warns). */
    level: z.number().int().min(1).max(40),
    /**
     * Hit points rolled at each level after the first, in order. Missing
     * entries use the fixed average (half the die + 1).
     */
    hpRolls: z.array(z.number().int().min(1)).optional(),
  })
  .strict();
export type ClassLevel = z.infer<typeof ClassLevel>;

export const FeatInstance = z
  .object({
    feat: DefId,
    /** Where it came from, shown in breakdowns: "Level 4 ASI", "Variant human". */
    from: z.string(),
  })
  .strict();
export type FeatInstance = z.infer<typeof FeatInstance>;

/** A spell cast into an item that holds it (Ring of Spell Storing), with the original caster's numbers. */
export const StoredSpell = z
  .object({
    id: z.string(),
    spell: DefId,
    level: z.number().int().min(1).max(9),
    dc: z.number().int().min(1).max(40).optional(),
    attack: z.number().int().min(-5).max(30).optional(),
    by: z.string().max(80).optional(),
  })
  .strict();
export type StoredSpell = z.infer<typeof StoredSpell>;

/** A warlock's pact item: which pact, and the warlock it belongs to (their character id and name). */
export const PactItem = z.object({ kind: z.enum(["talisman", "tome", "blade"]), owner: z.string().max(100), ownerName: z.string().max(80) }).strict();
export type PactItem = z.infer<typeof PactItem>;

export const ItemInstance = z
  .object({
    id: z.string(),
    item: DefId,
    quantity: z.number().int().min(0).default(1),
    equipped: z.boolean().default(false),
    attuned: z.boolean().default(false),
    /** Display name override, e.g. a named heirloom. */
    name: z.string().optional(),
    notes: z.string().optional(),
    /** Charges used (a wand, a chime). */
    chargesUsed: z.number().int().min(0).optional(),
    /** The creature it holds (Iron Flask: one at a time): one from the app's list, or only a name for one that isn't. */
    holds: z.object({ creature: DefId.optional(), name: z.string().max(80) }).strict().optional(),
    /** How much of each piece is left, for an item sold by length or count (a rope cut to 30 feet); absent: as it comes. */
    amount: z.number().min(0).max(100000).optional(),
    /** Its curse was lifted (Remove Curse): the curse no longer holds for this one. */
    curseLifted: z.boolean().optional(),
    /** Which weapon or armor it is, for an item that can be several (Frost Brand: a greatsword). */
    base: DefId.optional(),
    /** A spell scroll: the spell written on it, and the level it's written at (default: from the item's name, or the spell's own). */
    scroll: z
      .object({
        spell: DefId,
        level: z.number().int().min(0).max(9).optional(),
        /** Cast with this spellcasting's save DC and attack bonus, whoever reads it (Master Scrivener: your wizard's). */
        caster: z.string().optional(),
        /** Someone else's numbers: another wizard's Master Scrivener scroll, a Rock Gnome's Thinking Stone object (8 + their proficiency, + their proficiency). */
        dc: z.number().int().min(1).max(40).optional(),
        attack: z.number().int().min(-5).max(30).optional(),
        /** A spell stored in an object (Thinking Stone): no class list or level check; used up when used. */
        stored: z.boolean().optional(),
        /** Who wrote or stored it. */
        by: z.string().max(80).optional(),
      })
      .strict()
      .optional(),
    /** Gone at the end of your next long rest (Master Scrivener's scroll). */
    untilLongRest: z.boolean().optional(),
    /** The parts picked on this one (Necklace of Prayer Beads: ["blessing", "curing", "curing"]). */
    picks: z.array(z.string()).optional(),
    /** Spells cast into it (Ring of Spell Storing): the slot level, and the caster's DC and attack bonus. */
    storedSpells: z.array(StoredSpell).optional(),
    /**
     * A warlock's pact item (Pact of the Talisman's talisman, Pact of the Tome's Book of Shadows, Pact of the Blade's
     * weapon) and whose it is: the owner's uses and features go with it, whoever carries it.
     */
    pact: PactItem.optional(),
  })
  .strict();
export type ItemInstance = z.infer<typeof ItemInstance>;

/** A grant typed in by hand, for anything the packs don't cover yet. */
export const ManualGrant = z
  .object({
    label: z.string(),
    grant: Grant,
  })
  .strict();
export type ManualGrant = z.infer<typeof ManualGrant>;

/** An effect currently on the character. */
export const EffectInstance = z
  .object({
    id: z.string(),
    /** Pack effect id, or "custom" with `custom` filled in. */
    effect: DefId,
    /** The companion this effect's action brought out (Hound of Ill Omen): it's gone when the effect ends. */
    companion: z.string().optional(),
    custom: z
      /** text: the player's own description, shown on its card (not applied by the rules). */
      .object({
        name: z.string(),
        modifiers: z.array(Modifier),
        text: z.string().max(2000).optional(),
        /** Conditions it puts on you (their rules apply, and they show on its card). */
        includes: z.array(z.string()).max(16).optional(),
        /** A disease: what cures diseases ends it (Lay on Hands, Lesser Restoration, Physician's Touch, Heroes' Feast). */
        disease: z.boolean().optional(),
        /** Exhaustion levels it gives while it lasts; they add to any exhaustion you already have (six at most). */
        exhaustion: z.number().int().min(1).max(6).optional(),
      })
      .strict()
      .optional(),
    /** Ends at the next short rest (or any rest) or at the next long rest. */
    untilRest: z.enum(["short", "long"]).optional(),
    /** Rounds left; absent = until removed. */
    rounds: z.number().int().min(0).optional(),
    /** Minutes left, for long effects (Mage Armor: 480). */
    minutes: z.number().int().min(0).optional(),
    /** What was chosen for it (Hex: "str"). */
    choice: z.string().optional(),
    /** Slot level it was cast with, for upcast effects (Aid at 3rd level). */
    castLevel: z.number().int().min(1).max(9).optional(),
    /** States switched off when it ends (Rage ends "raging"). */
    toggles: z.array(z.string()).optional(),
    /** Ends when your next turn starts (Dodge). */
    untilTurnStart: z.boolean().optional(),
    /** Taken outside combat: it ends when you end your turn (there's no next turn to wait for). */
    outOfCombat: z.boolean().optional(),
    /** What a spell put in writing holds (Glyph of Warding, Symbol, Contingency): set off from its tag. */
    inscribed: z
      .object({
        /** The spell held in it (Glyph of Warding's spell glyph, Contingency), at the level it goes off. */
        spell: z.object({ spell: z.string(), list: z.string(), level: z.number().int().min(0).max(9) }).strict().optional(),
        /** Glyph of Warding's explosive runes: damage type, the glyph's slot level, the save DC. */
        runes: z.object({ type: z.string(), level: z.number().int().min(1).max(9), dc: z.number().int() }).strict().optional(),
        /** Symbol: which one, and the save DC. */
        symbol: z.object({ name: z.string(), dc: z.number().int() }).strict().optional(),
      })
      .strict()
      .optional(),
    /** A spell held with the Ready action, released with your reaction. */
    readied: z.object({ spell: z.string(), list: z.string(), level: z.number().int().min(0).max(9) }).strict().optional(),
    /** For leveled effects (Exhaustion). */
    level: z.number().int().min(1).optional(),
    /** How many are left of what it counts (Mirror Image: duplicates). */
    count: z.number().int().min(0).optional(),
    /** The caster's save DC, typed once on its turn reminder (Hold Person's). */
    dc: z.number().int().min(1).max(40).optional(),
    /** Its saves counted so far (Contagion: three of a kind). */
    saves: z.object({ ok: z.number().int().min(0).max(10), fail: z.number().int().min(0).max(10) }).strict().optional(),
    /** Exhaustion levels it gives (a disease's own: Aleriasa), added to yours while it's active. */
    exhaustion: z.number().int().min(0).max(6).optional(),
    /** Who or what applied it, e.g. "Cleric's Bless". */
    from: z.string().optional(),
    /** Ends when this character's own concentration ends (a spell they cast on themselves). */
    concentration: z.boolean().optional(),
    /**
     * Its time is kept by the caster's concentration (Bless from a party member): it doesn't count down here; the
     * caster's app sets what's left. Who that is.
     */
    timedBy: z.string().max(120).optional(),
  })
  .strict();
export type EffectInstance = z.infer<typeof EffectInstance>;

/** A spell the character knows or has in a spellbook, on one of their spell lists. */
export const SpellInstance = z
  .object({
    spell: DefId,
    /** Spellcasting id it is cast with: "wizard", "ranger", "warlock"... */
    list: z.string(),
    /** For prepared casters (wizard, cleric...): on today's prepared list. */
    prepared: z.boolean().default(false),
    /** A wizard's spell prepared without being in the spellbook (beyond the rules: the app warned). */
    notInBook: z.boolean().optional(),
  })
  .strict();
export type SpellInstance = z.infer<typeof SpellInstance>;

export const Note = z
  .object({
    id: z.string(),
    /** Colour tag: "red", "gold", "green", "teal", "blue", "purple", or "none". */
    category: z.string(),
    title: z.string(),
    body: z.string(),
    pinned: z.boolean().default(false),
    /** Real date and time it was written and last changed (ISO). */
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
    /** Session number it belongs to. */
    session: z.number().int().min(0).optional(),
    /** The in-world date when it was written, as shown by the character's calendar. */
    gameDate: z.string().optional(),
    /** The same in-world moment as calendar minutes, for putting notes in order by in-world date (notes from before have only `gameDate`). */
    gameMinutes: z.number().int().min(0).optional(),
    /** Written by the app from the DM's Sending: its title (who it's from) and words can't be changed. */
    fromDm: z.boolean().optional(),
    /** The DM put it on this character's page (shown as "by DM"; the player keeps its words as they are). */
    byDm: z.boolean().optional(),
  })
  .strict();

/** A calendar made by the table: months with their days, the week, hours in a day. */
export const CalendarDef = z
  .object({
    name: z.string().max(60),
    months: z.array(z.object({ name: z.string().max(40), days: z.number().int().min(1).max(400) }).strict()).min(1).max(40),
    weekdays: z.array(z.string().max(30)).min(1).max(20),
    hoursPerDay: z.number().int().min(1).max(100).default(24),
    /** Shown after the year ("After the Schism"). */
    era: z.string().max(60).optional(),
  })
  .strict();
export type CalendarDef = z.infer<typeof CalendarDef>;

/** Who the character is, their story and the in-world time. */
export const Story = z
  .object({
    traits: z.string().max(4000).default(""),
    ideals: z.string().max(4000).default(""),
    bonds: z.string().max(4000).default(""),
    flaws: z.string().max(4000).default(""),
    backstory: z.string().max(100000).default(""),
    /** The session being played now, for new notes. */
    session: z.number().int().min(0).default(1),
    calendar: z
      .object({
        kind: z.enum(["normal", "mithiologio", "custom"]).default("normal"),
        custom: CalendarDef.optional(),
        /** Minutes since the first minute of year 1. */
        minutes: z.number().int().min(0).default(0),
        /** Moves with rests and "time passes". */
        followRests: z.boolean().default(true),
        /** Set by the DM's campaign clock: the player can't move or change it, and rests don't move it. */
        campaign: z.boolean().optional(),
      })
      .strict()
      .default({}),
  })
  .strict();
export type Story = z.infer<typeof Story>;

const Uses = z.object({ max: z.number().int().min(1).max(99), reset: z.enum(["short", "long", "dawn"]) }).strict();
const Duration = z.object({ rounds: z.number().int().min(1).optional(), minutes: z.number().int().min(1).optional() }).strict();

/**
 * An action the player writes: an attack, something that forces a save,
 * healing, or anything else, with its economy, source, target, duration and uses.
 */
export const CustomAction = z
  .object({
    id: z.string(),
    name: z.string().min(1).max(80),
    economy: z.enum(["action", "bonus", "reaction", "free"]),
    source: z.string().max(80).default(""),
    description: z.string().max(4000).default(""),
    kind: z.enum(["attack", "save", "heal", "other"]),
    attack: z
      .object({
        mode: z.enum(["melee", "ranged"]).default("melee"),
        /** "spell": your spellcasting ability; "none": no ability modifier. */
        ability: z.enum(["str", "dex", "con", "int", "wis", "cha", "spell", "none"]).default("str"),
        proficient: z.boolean().default(true),
        bonus: z.number().int().min(-20).max(20).default(0),
        damage: z.string().max(40).default("1d6"),
        addAbility: z.boolean().default(true),
        damageBonus: z.number().int().min(-50).max(50).default(0),
        damageType: DamageType.default("bludgeoning"),
      })
      .strict()
      .optional(),
    save: z
      .object({
        ability: Ability,
        /** A number, "spell" (your spell save DC), or an ability for 8 + proficiency + that modifier. */
        dc: z.union([z.number().int().min(1).max(40), z.literal("spell"), Ability]).default("spell"),
        onSuccess: z.enum(["half", "none", "other"]).default("none"),
        damage: z.string().max(40).optional(),
        damageType: DamageType.optional(),
        /** A condition it imposes on a failed save (condition:frightened). */
        condition: z.string().optional(),
      })
      .strict()
      .optional(),
    heal: z.object({ amount: z.string().max(40), temp: z.boolean().default(false) }).strict().optional(),
    target: z.string().max(80).optional(),
    range: z.string().max(40).optional(),
    duration: Duration.optional(),
    concentration: z.boolean().default(false),
    uses: Uses.optional(),
  })
  .strict();
export type CustomAction = z.infer<typeof CustomAction>;

/** A spell the player writes, cast with one of the character's spellcasting lists. */
export const CustomSpell = z
  .object({
    id: z.string(),
    name: z.string().min(1).max(80),
    level: z.number().int().min(0).max(9),
    school: z.string().max(30).default("Evocation"),
    castingTime: z.string().max(60).default("1 action"),
    range: z.string().max(60).default("Self"),
    components: z.array(z.enum(["V", "S", "M"])).default(["V", "S"]),
    material: z.string().max(200).optional(),
    duration: z.string().max(60).default("Instantaneous"),
    concentration: z.boolean().default(false),
    ritual: z.boolean().default(false),
    description: z.string().max(6000).default(""),
    higherLevels: z.string().max(2000).optional(),
    attack: z.enum(["melee", "ranged"]).optional(),
    save: z.object({ ability: Ability, onSuccess: z.enum(["half", "none", "other"]) }).strict().optional(),
    damage: z.object({ dice: z.string().max(40), type: z.string().max(20).optional(), addMod: z.boolean().default(false), perSlot: z.string().max(20).optional(), cantripScaling: z.boolean().default(false) }).strict().optional(),
    heal: z.object({ dice: z.string().max(40), addMod: z.boolean().default(false), perSlot: z.string().max(20).optional() }).strict().optional(),
    area: z.string().max(60).optional(),
    source: z.string().max(80).default(""),
    /**
     * What it does to whoever it's on, applied by the sheet (AC, advantage, bonuses...), and a
     * reminder in the player's words for what the app doesn't apply. Cast on yourself, it becomes a tag.
     */
    effect: z
      .object({
        modifiers: z.array(Modifier).default([]),
        text: z.string().max(2000).optional(),
        untilRest: z.enum(["short", "long"]).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type CustomSpell = z.infer<typeof CustomSpell>;

/**
 * An item the player makes (a family locket, a strange key). Its name, type,
 * description, weight and value are only shown; its `modifiers` (if any) are
 * applied by the sheet while it's equipped, and attuned if it needs attunement,
 * like a magic item's. No modifiers: nothing on the sheet changes.
 */
export const CustomItem = z
  .object({
    id: z.string(),
    name: z.string().min(1).max(80),
    /** Kinds; a weapon has its numbers in `weapon`, ammunition the weapons it's for in `ammoFor`. */
    category: z.enum(["gear", "tool", "consumable", "wondrous", "focus", "weapon", "ammunition"]).default("gear"),
    /** A weapon: started from an existing weapon (`base`) or made up, with its properties (PHB p. 146). */
    weapon: z
      .object({
        base: DefId.optional(),
        category: z.enum(["simple", "martial"]).default("simple"),
        kind: z.enum(["melee", "ranged"]).default("melee"),
        damage: z.string().max(20).default("1d6"),
        damageType: DamageType.default("bludgeoning"),
        versatileDamage: z.string().max(20).optional(),
        properties: z.array(z.enum(["ammunition", "finesse", "heavy", "light", "loading", "reach", "special", "thrown", "two-handed", "versatile"])).default([]),
        range: z.tuple([z.number().int().min(0), z.number().int().min(0)]).optional(),
      })
      .strict()
      .optional(),
    /** Ammunition: the weapons it's shot from (weapon ids, "item:longbow"). */
    ammoFor: z.array(z.string()).optional(),
    /** +1, +2 or +3 to attack and damage (a magic weapon or ammunition). */
    bonus: z.number().int().min(0).max(3).optional(),
    rarity: z.enum(["common", "uncommon", "rare", "very rare", "legendary", "artifact"]).optional(),
    /** Its curse, in the player's words: shown as a tag while it holds. */
    curse: z.string().max(4000).optional(),
    charges: z.object({ max: z.number().int().min(1).max(999), regain: z.string().max(20).optional() }).strict().optional(),
    /** An artifact's properties: which table, the d100 roll, and the DM's pick when it asks for one (a skill, a damage type, a spell). */
    artifact: z
      .array(z.object({ table: z.enum(["minor-good", "major-good", "minor-bad", "major-bad"]), roll: z.number().int().min(1).max(100), pick: z.string().max(80).optional() }).strict())
      .max(12)
      .optional(),
    description: z.string().max(6000).default(""),
    weight: z.number().min(0).max(100000).optional(),
    value: z.object({ amount: z.number().min(0), unit: z.enum(["cp", "sp", "ep", "gp", "pp"]) }).strict().optional(),
    requiresAttunement: z.boolean().default(false),
    modifiers: z.array(Modifier).default([]),
    source: z.string().max(80).default(""),
  })
  .strict();
export type CustomItem = z.infer<typeof CustomItem>;

/**
 * A companion the player makes (a pet, a mount, a hireling): one stat block,
 * written by hand or started from a creature in the content. It joins the
 * companions on Play: HP, attacks, checks and saves, Dodge and Ready.
 */
export const CustomCompanion = z
  .object({
    id: z.string(),
    name: z.string().min(1).max(60),
    /** What it is to you, shown with it: "Pet", "Mount", "Hireling". */
    kind: z.string().max(40).default(""),
    /** The creature it was started from, if any. */
    from: z.string().optional(),
    size: z.enum(["Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan"]).default("Medium"),
    type: z.string().max(40).default("beast"),
    ac: z.number().int().min(0).max(40),
    hpMax: z.number().int().min(1).max(9999),
    speed: z.string().max(120).default("30 ft."),
    abilities: z.record(Ability, z.number().int().min(1).max(30)),
    /** Saving throw totals that differ from the ability modifier. */
    saves: z.record(Ability, z.number().int().min(-10).max(30)).optional(),
    senses: z.string().max(200).optional(),
    languages: z.string().max(200).optional(),
    traits: z.array(z.object({ name: z.string().min(1).max(80), summary: z.string().max(2000) }).strict()).default([]),
    attacks: z
      .array(
        z
          .object({
            name: z.string().min(1).max(60),
            kind: z.enum(["melee", "ranged"]).default("melee"),
            toHit: z.number().int().min(-10).max(30),
            reach: z.string().max(60).optional(),
            damage: z.string().max(40),
            damageBonus: z.number().int().min(-20).max(50).default(0),
            damageType: DamageType,
            note: z.string().max(400).optional(),
          })
          .strict(),
      )
      .default([]),
    /** The player's notes (Markdown), shown on its sheet. */
    notes: z.string().max(4000).default(""),
    /**
     * Bonded through a feature: the Beast Master's Ranger's Companion. While
     * that feature is in use it adds the ranger's numbers (proficiency bonus,
     * hit points from ranger levels) to this stat block.
     */
    bond: z.enum(["rangers-companion"]).optional(),
    /** When it takes its turn: its own initiative (the default) or on your turn. A bonded Ranger's Companion acts on your turn. */
    turn: z.enum(["own", "yours"]).optional(),
  })
  .strict();
export type CustomCompanion = z.infer<typeof CustomCompanion>;

/** A background made by the player ("You don't know me!"). */
export const CustomBackground = z
  .object({
    name: z.string().max(60).default(""),
    /** Of the two tool proficiencies or languages, how many are languages. */
    languages: z.number().int().min(0).max(2).default(1),
    /** A feature written by the player, when not taken from another background. */
    featureName: z.string().max(80).optional(),
    featureText: z.string().max(2000).optional(),
  })
  .strict();
export type Note = z.infer<typeof Note>;

/** What the character has used on the current turn of a combat. */
export const CombatState = z
  .object({
    round: z.number().int().min(1).default(1),
    /** Between "Start my turn" and "End my turn". */
    myTurn: z.boolean().default(false),
    /** At least one turn started in this combat, so the next one is a new round. */
    hadTurn: z.boolean().default(false),
    action: z.number().int().min(0).default(0),
    bonus: z.number().int().min(0).default(0),
    reaction: z.number().int().min(0).default(0),
    /** Attacks made with the Attack action this turn (Extra Attack allows more than one). */
    attacks: z.number().int().min(0).default(0),
    /** Extra actions this turn (Action Surge). */
    extraActions: z.number().int().min(0).default(0),
    /** Feet moved this turn. */
    moved: z.number().int().min(0).default(0),
    /** What set your speed to 0 for the rest of this turn (Steady Aim). */
    speedZero: z.string().optional(),
    /** Dash taken this turn (each adds your speed). */
    dashes: z.number().int().min(0).default(0),
    /** Your initiative roll for this combat. */
    initiative: z.number().int().optional(),
    /** Attacks made this turn, for the second Psychic Blade and two-weapon fighting. */
    attackedWith: z
      .array(z.object({ attackId: z.string(), itemInstanceId: z.string().optional(), melee: z.boolean(), light: z.boolean() }).strict())
      .default([]),
    /** Once-per-turn options already used this turn (Sneak Attack), by label. */
    onceUsed: z.array(z.string()).default([]),
    /** Features used this turn, by action id (so Steady Aim isn't spent twice). */
    usedThisTurn: z.array(z.string()).default([]),
    /** Haste's extra action was used to make one weapon attack: the next one doesn't count against the Attack action. */
    hasteAttack: z.boolean().default(false),
    /** 2014: after a bonus-action spell, the only other spell this turn is an action cantrip. */
    bonusSpell: z.boolean().default(false),
    /** A spell of 1st level or higher cast with an action this turn. */
    leveledActionSpell: z.boolean().default(false),
  })
  .strict();
export type CombatState = z.infer<typeof CombatState>;

/** What a creature beside you (a companion) has used of its turn; reset when its turn starts. */
export const TurnUsed = z
  .object({
    action: z.boolean().default(false),
    bonus: z.boolean().default(false),
    reaction: z.boolean().default(false),
    attacks: z.number().int().min(0).default(0),
    moved: z.number().int().min(0).default(0),
    dashes: z.number().int().min(0).default(0),
  })
  .strict();
export type TurnUsed = z.infer<typeof TurnUsed>;

/** A companion's state: which form it has, its name and hit points. HP missing means full. */
export const CompanionState = z
  .object({
    /** Its initiative in this combat (one that rolls its own). */
    initiative: z.number().int().optional(),
    /** Its turn: what it has used. */
    used: TurnUsed.optional(),
    form: z.string().optional(),
    name: z.string().optional(),
    hp: z.object({ current: z.number().int().min(0), temp: z.number().int().min(0).default(0) }).strict().optional(),
    /** Actions it took that last until your next turn starts (Dodge, Ready: Attack), shown as tags. */
    states: z
      .array(z.object({ id: z.string(), name: z.string(), outOfCombat: z.boolean().optional() }).strict())
      .default([]),
    /** Dismissed until you summon it again (it keeps its hit points). */
    away: z.boolean().optional(),
    /** Commanded this turn (Primal Companion): "any" action, with your bonus action; "attack", in place of one of your attacks. */
    commanded: z.enum(["any", "attack"]).optional(),
    /** Conditions, spells and other effects on it (Bless, Poisoned), with rounds when timed. */
    effects: z
      .array(
        z
          .object({
            id: z.string(),
            effect: DefId,
            rounds: z.number().int().min(0).optional(),
            choice: z.string().optional(),
            slotLevel: z.number().int().min(1).max(9).optional(),
            concentration: z.boolean().optional(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();
export type CompanionState = z.infer<typeof CompanionState>;

/** How a character came by something beyond the rules. */
export const EXTRA_TAGS = ["DM allows", "Backstory", "Roleplay", "House rule", "Reward", "Pay to Win"] as const;
export const ExtraTag = z.enum(EXTRA_TAGS);
export type ExtraTag = z.infer<typeof ExtraTag>;

/** Why: a tag and the player's own words (up to 250 characters). */
export const ExtraNote = z.object({ tag: ExtraTag, reason: z.string().max(250).default("") }).strict();
export type ExtraNote = z.infer<typeof ExtraNote>;

/**
 * Something the table gave beyond the rules (a feat without the level, a
 * skill for good roleplay), with why. Applied like any other source.
 */
export const Extra = z
  .object({
    id: z.string(),
    kind: z.enum(["skill", "expertise", "language", "tool", "weapon", "armor", "feat", "spell"]),
    /** Skill key, language or tool name, feat id or spell id. */
    value: z.string(),
    /** Spells: the spellcasting it's cast with (a class list id), or the ability when the character has none. */
    list: z.string().optional(),
    ability: Ability.optional(),
    tag: ExtraTag,
    reason: z.string().max(250).default(""),
  })
  .strict();
export type Extra = z.infer<typeof Extra>;

export const Character = z
  .object({
    id: z.string(),
    schemaVersion: z.literal(SCHEMA_VERSION),
    ruleset: Ruleset,
    name: z.string(),
    player: z.string().optional(),
    alignment: z.string().optional(),
    xp: z.number().int().min(0).optional(),
    /** Ability scores before racial bonuses and other grants. */
    abilities: z.record(Ability, z.number().int().min(1).max(30)),
    race: DefId,
    background: DefId.optional(),
    classes: z.array(ClassLevel).min(1),
    feats: z.array(FeatInstance).default([]),
    /** Choices keyed by the definition that asked for them. */
    choices: z.record(DefId, ChoiceValues).default({}),
    manualGrants: z.array(ManualGrant).default([]),
    /** Table rules (house rules, rulings) active for this character: feature ids from a pack. */
    rules: z.array(DefId).default([]),
    inventory: z.array(ItemInstance).default([]),
    currency: z
      .object({ cp: z.number(), sp: z.number(), ep: z.number(), gp: z.number(), pp: z.number() })
      .partial()
      .default({}),
    hp: z
      .object({
        current: z.number().int(),
        temp: z.number().int().min(0).default(0),
      })
      .strict(),
    hitDiceUsed: z.record(z.string(), z.number().int().min(0)).default({}),
    deathSaves: z
      .object({ successes: z.number().int().min(0).max(3), failures: z.number().int().min(0).max(3) })
      .strict()
      .default({ successes: 0, failures: 0 }),
    /** Uses spent per resource id. */
    resourcesUsed: z.record(z.string(), z.number().int().min(0)).default({}),
    /** Spell slots spent, keyed by slot level ("1".."9"). */
    slotsUsed: z.record(z.string(), z.number().int().min(0)).default({}),
    /** Spell slots created beyond the usual (Flexible Casting); they vanish on a long rest. */
    extraSlots: z.record(z.string(), z.number().int().min(0)).default({}),
    /** Pact Magic slots spent. */
    pactSlotsUsed: z.number().int().min(0).default(0),
    spells: z.array(SpellInstance).default([]),
    /** The spell the character is concentrating on, if any. */
    concentration: z
      .object({
        spell: DefId,
        name: z.string(),
        /** Slot level it was cast at (for rolling its ongoing damage). */
        level: z.number().int().min(0).max(9).optional(),
        rounds: z.number().int().min(0).optional(),
        minutes: z.number().int().min(0).optional(),
      })
      .strict()
      .optional(),
    /**
     * Something under way that takes time (a ritual, a spell with a casting time of
     * minutes or hours): started, not finished. Finishing passes the time and then
     * casts it (the slot is spent then); interrupted, nothing is spent.
     */
    timed: z
      .object({
        name: z.string(),
        minutes: z.number().int().min(1),
        /** The cast it finishes with: the castSpell details. */
        cast: z
          .object({
            spell: DefId,
            list: z.string(),
            level: z.number().int().min(0).max(9),
            using: z.enum(["slot", "pact", "free", "ritual", "none", "extra", "scroll", "points", "charges"]),
            selfEffect: z.boolean().default(false),
            choice: z.string().optional(),
            castingTime: z.string().optional(),
            consumeComponent: z.boolean().optional(),
            /** Metamagic used on it (Extended, Subtle…): spent when it's cast. */
            metamagic: z.array(z.string().max(20)).max(6).optional(),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
    /** Conditions and effects currently on the character. */
    effects: z.array(EffectInstance).default([]),
    /** Named on/off states the engine reads, e.g. "raging". */
    toggles: z.array(z.string()).default([]),
    inspiration: z.boolean().default(false),
    /** Inspiration on hand (the table allows up to 10). */
    inspirations: z.number().int().min(0).max(10).default(0),
    /** Maximum hit points changed by hand: a vampire's bite reduces it; both at 0 is your normal maximum. */
    maxHpAdjust: z.object({ reduce: z.number().int().min(0).default(0), increase: z.number().int().min(0).default(0) }).strict().default({ reduce: 0, increase: 0 }),
    /**
     * The race's ability score increases put on other abilities (Tasha's, Customizing Your Origin):
     * the race's ability → where its increase goes. { cha: "dex" }: a Tiefling's +2 Charisma becomes +2 Dexterity.
     */
    raceMoves: z.record(Ability, Ability).optional(),
    /**
     * Uses that a rest doesn't bring back until some days have passed (Divine Intervention after your deity
     * answered: 7 days): the resource → the in-world minute it's back, and what held it. Restoring it by hand
     * ends the wait too.
     */
    resourceHolds: z.record(z.string(), z.object({ until: z.number().int().min(0).optional(), rests: z.number().int().min(1).optional(), from: z.string() }).strict()).optional(),
    /**
     * Ability scores changed by hand: a bonus, a penalty (a shadow's Strength
     * drain, gone after a rest when marked), or "becomes N" (Amulet of Health:
     * 19, no effect if already higher).
     */
    abilityAdjust: z
      .record(
        Ability,
        z
          .object({
            bonus: z.number().int().min(0).default(0),
            penalty: z.number().int().min(0).default(0),
            penaltyEndsOnRest: z.boolean().default(false),
            setTo: z.number().int().min(1).max(30).optional(),
            setNote: z.string().max(60).optional(),
            /** Permanent changes (Manual of Gainful Exercise +2, maximum 22), each with where it came from. */
            permanent: z
              .array(z.object({ amount: z.number().int().min(-30).max(30), from: z.string().max(60).default(""), newMax: z.number().int().min(1).max(30).optional() }).strict())
              .optional(),
          })
          .strict(),
      )
      .default({}),
    /** Present while the character is in a combat. */
    combat: CombatState.optional(),
    /** Rolls made in advance and kept (Portent), keyed by resource id. */
    pools: z.record(z.string(), z.array(z.number().int())).default({}),
    /** Features given by the campaign rather than a class or race (Charm of Sunlight). */
    extraFeatures: z.array(DefId).default([]),
    /** Feats, skills, expertise, languages, tools and spells the table gave beyond the rules, each with why. */
    extras: z.array(Extra).default([]),
    /** Why a choice holds more picks than the rules give, keyed "source|choice" (or "spells|<class>|<kind>"). */
    extraNotes: z.record(z.string(), ExtraNote).default({}),
    /** Spells with a costly or consumed material component: whether the character has it now, by spell id. */
    /** How many of each costly or consumed material component the character has (true from older saves: one). */
    components: z.record(DefId, z.union([z.boolean(), z.number().int().min(0).max(999)])).default({}),
    /**
     * Wild Shape or Polymorph: the creature's stat block replaces yours, and
     * its hit points take damage first (PHB p. 66, p. 266).
     */
    shape: z
      .object({
        kind: z.enum(["wildshape", "polymorph", "truepolymorph", "shapechange", "animalshapes"]),
        creature: DefId,
        hp: z.number().int().min(0),
        /** The effect (Polymorph, True Polymorph) that holds the form: removing it ends the form, and the form ending removes it. */
        effect: z.string().optional(),
        /** Polymorph cast by this character on themselves: it ends with their concentration. */
        ownSpell: z.boolean().optional(),
        /** Recharge actions used and waiting for their d6 (Fire Breath, Recharge 5–6). */
        recharge: z.array(z.string()).optional(),
      })
      .strict()
      .optional(),
    /** Creatures a spell summoned, created or animated, each with its hit points. */
    summons: z
      .array(
        z
          .object({
            id: z.string(),
            creature: DefId,
            name: z.string().optional(),
            hp: z.number().int().min(0),
            /** Temporary hit points (Durable Summons: 30), lost first. */
            temp: z.number().int().min(0).optional(),
            /** The spell that brought it. */
            spell: DefId,
            /** Summoned together: one group, one initiative when it's shared. */
            group: z.string(),
            initiative: z.number().int().optional(),
            concentration: z.boolean().optional(),
            /** Its own turn: what it has used. Reset when its turn starts. */
            used: z
              .object({
                action: z.boolean().default(false),
                bonus: z.boolean().default(false),
                reaction: z.boolean().default(false),
                attacks: z.number().int().min(0).default(0),
                moved: z.number().int().min(0).default(0),
                dashes: z.number().int().min(0).default(0),
              })
              .strict()
              .optional(),
            /** Conditions and spells on it (Bless, Frightened), with rounds when timed. */
            effects: z
              .array(
                z
                  .object({
                    id: z.string(),
                    effect: DefId,
                    rounds: z.number().int().min(0).optional(),
                    choice: z.string().optional(),
                    slotLevel: z.number().int().min(1).max(9).optional(),
                    /** Your spell on it (Bless): it ends with your concentration. */
                    concentration: z.boolean().optional(),
                  })
                  .strict(),
              )
              .optional(),
            /** A spell it is concentrating on itself. */
            concentrating: z.string().optional(),
            /** Its own spells used: "N/day" uses by spell, slots by "slot:<level>". */
            spellUses: z.record(z.string(), z.number().int().min(0)).optional(),
            /** Recharge actions used and waiting for their d6 (Fire Breath). */
            recharge: z.array(z.string()).optional(),
            /** Maximum hit points changed by hand (a vampire's bite). */
            maxHpAdjust: z.object({ reduce: z.number().int().min(0).default(0), increase: z.number().int().min(0).default(0) }).strict().optional(),
          })
          .strict(),
      )
      .default([]),
    /** Wizard: gold set aside for copying spells into the spellbook (materials and fine inks). */
    spellbookFunds: z.number().min(0).default(0),
    /**
     * Ability Score Improvements taken, one per class level that gives one:
     * +2 to one ability or +1 to two, or a feat instead (kept in `feats` too).
     */
    asi: z
      .array(
        z
          .object({
            class: DefId,
            level: z.number().int().min(1).max(20),
            abilities: z.record(Ability, z.number().int().min(1).max(2)).optional(),
            feat: DefId.optional(),
          })
          .strict(),
      )
      .default([]),
    /**
     * Class levels already settled before the app tracked ASIs (characters
     * made outside the app): no ASI is asked for at or below them. Absent for
     * characters that haven't levelled in the app yet: nothing is asked.
     */
    asiBaseline: z.record(DefId, z.number().int().min(0)).optional(),
    /** Made with the app's builder: every build choice is asked for and applied. */
    builtInApp: z.boolean().optional(),
    /** Companions from features (Primal Companion), keyed by companion id. */
    companions: z.record(z.string(), CompanionState).default({}),
    /** Per-character preferences. Real dice is the default: most players at the table roll physical dice. */
    settings: z
      .object({
        physicalDice: z.boolean().default(true),
        /** Ask after each attack with a weapon that needs ammunition whether to count one used. */
        trackAmmo: z.boolean().optional(),
        /** Encumbrance rule the player picked: the standard carrying capacity, the variant, or none (not tracked). */
        encumbrance: z.enum(["standard", "variant"]).optional(),
        /** The skills shown on Play (up to 3) when the player picked them; otherwise the three rolled most. */
        playSkills: z.array(Skill).max(3).optional(),
      })
      .strict()
      .default({}),
    notes: z.array(Note).default([]),
    story: Story.default({}),
    /**
     * Bonuses and penalties by hand on saves, skills and passive senses:
     * "save.all", "save.dex", "skill.all", "skill.stealth", "passive.all", "passive.perception".
     */
    /** Proficiency bonus changed by hand (a curse, a boon), with why. */
    /** Resistances, immunities (damage types or conditions) and vulnerabilities given by hand. */
    defenseAdjust: z
      .object({ resist: z.array(z.string()).default([]), immune: z.array(z.string()).default([]), vulnerable: z.array(z.string()).default([]), note: z.string().max(80).optional() })
      .strict()
      .default({ resist: [], immune: [], vulnerable: [] }),
    /** Size and creature type changed by hand (a curse, a Reincarnate, Enlarge for good). */
    size: z.enum(["tiny", "small", "medium", "large", "huge", "gargantuan"]).optional(),
    creatureType: z.string().max(40).optional(),
    /** Healer feat: creatures patched up with a healer's kit since the last rest (once each per rest). */
    healerUsed: z.array(z.string()).default([]),
    /** When the last long rest ended, on the in-world clock (minutes): a second within 24 hours is warned. */
    lastLongRestAt: z.number().int().min(0).optional(),
    /** Short rests since the last long rest (the table allows 3: a fourth is warned, never refused). Absent: none. */
    shortRests: z.number().int().min(0).max(99).optional(),
    pbAdjust: z.object({ bonus: z.number().int().min(0).max(10).default(0), penalty: z.number().int().min(0).max(10).default(0), note: z.string().max(80).optional() }).strict().default({ bonus: 0, penalty: 0 }),
    /** Critical hits on attack rolls from this natural d20 up, set by hand (a homebrew boon); features that widen it more still count. */
    critAdjust: z.object({ at: z.number().int().min(2).max(20), note: z.string().max(80).optional() }).strict().optional(),
    rollAdjust: z.record(z.string(), z.object({ bonus: z.number().int().min(0).default(0), penalty: z.number().int().min(0).default(0), note: z.string().max(80).optional() }).strict()).default({}),
    customBackground: CustomBackground.optional(),
    /**
     * Effects of my concentration spells on other characters of my campaign (Bless on a friend): when the
     * concentration ends, the app ends them there too.
     */
    partyLinks: z.array(z.object({ target: z.string(), instance: z.string(), spell: z.string(), name: z.string().max(200) }).strict()).optional(),
    /** Actions and spells the player wrote. */
    customActions: z.array(CustomAction).default([]),
    customSpells: z.array(CustomSpell).default([]),
    customItems: z.array(CustomItem).default([]),
    /** Ammunition spent since the last fight ended (inventory instance → how many), half of it recoverable. */
    ammoSpent: z.record(z.string(), z.number().int().min(0)).optional(),
    customCompanions: z.array(CustomCompanion).default([]),
    /** Proficiencies the table took away (a DM ruling), whatever gives them: kind, target, why. */
    profRemoved: z.array(z.object({ kind: z.enum(["save", "skill", "expertise", "armor", "weapon", "tool", "language"]), target: z.string(), reason: z.string().max(250).optional() }).strict()).default([]),
    /** Tasha's optional class features this character doesn't use (feature ids). */
    optionalOff: z.array(z.string()).default([]),
    /** Tasha's optional features kept together with what they replace (beyond the rules: Blessed Strikes and Divine Strike). */
    optionalBoth: z.array(z.string()).default([]),
    /** Spells the table gave beyond the rules, cast without a slot: how many times since the last short and the last long rest ("list|spell"). */
    extraCasts: z.record(z.string(), z.object({ short: z.number().int().min(0), long: z.number().int().min(0) }).strict()).default({}),
  })
  .strict();
export type Character = z.infer<typeof Character>;
/** The shape as written in JSON, before defaults are filled in. */
export type CharacterInput = z.input<typeof Character>;

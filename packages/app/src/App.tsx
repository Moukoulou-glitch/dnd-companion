import { turnSeen, turnSteps, type TurnSeen } from "./turnFollow";
import { useBesideInCombat } from "./beside";
import { DmBar, DmCharacters, type DmFight, type DmPc } from "./components/DmCharacters";
import { DmSessions, PlayerSessions, SessionEditor } from "./components/Sessions";
import { isRecap, recapNotes, sessionIdOf, useRecaps } from "./recaps";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ACTION_TARGETS, SPELL_TARGETS, friendlyTargets, targetWarnings, backupCost, copyCost, buildItems, shapeKindOf, customCompanionId, customItemId, customSpellId, withCustom, castingEconomy, castingMinutes, creatureSpellRoll, formatBonus, summonBlock, materialNeed, maxSpellLevel, newCharacter, derive, spellListOf, signed, turnWarnings, SHOCKING_METAL, spellTargetCount, targetCountFromText, metamagicName, type TurnIntent, type RollBreakdown, glance, besideOf } from "@dnd/engine";
import { ABILITIES, ABILITY_NAMES, SKILL_NAMES, type Ability, type Character, type OperationType, type Skill } from "@dnd/schema";
import { roll as rollDice, secureRng, type ComposerBase } from "@dnd/dice";
import type { RollRecord } from "./rolls";
import { ShapePanel, TextList, TransformPanel } from "./components/Shapes";
import { SummonGroupPanel, SummonMemberPanel, SummonPicker, SummonSpellPanel, type SpellSource } from "./components/Summons";
import type { ShapeKind } from "@dnd/engine";
import { BookChecks, formatCopyTime } from "./components/CopySpell";
import type { ActionResult, DerivedSheet, EffectResult, SpellResult, WeaponAttack } from "@dnd/engine";
import { ActionsTab, AttackRow } from "./components/ActionsTab";
import { CompanionPanel, MovePanel } from "./components/Combat";
import { SwipeAway } from "./components/Swipe";
import { ConditionLinks, RichText } from "./components/Conditions";
import { Composer, ResultView, type AfterRollOption, type OptionInfo } from "./components/Composer";
import { featureDamage } from "./featureDamage";
import { combatSummary, summaryNote } from "./combatSummary";
import { CombatSummaryPanel } from "./components/CombatSummary";
import { PartySummary, partyLines } from "./components/PartySummary";
import type { CombatSummary as PartyFight } from "./fightSummary";
import { INSCRIBE, InscribePanel, SYMBOLS, type Inscribed } from "./components/Inscribe";
import { AskPrompt, AskWait, castReaction, Countdown, DamagePrompt, BoonPrompt, HelpPrompt, wayChoices, type AskRollProps } from "./components/AskPrompt";
import { ASK_GRACE_MS, beforeMoves, auraSuggestions, partyAuras, damageAfter, helperOptions, type HelpUse, passiveReturns, coverOn, endsOnDamage, castLevels, damageOptions, ELEMENTS, rollAmount, attackAnswer, attackHits, attackState, autoSave, decideNext, describeAnswer, exchangeOptions, hasEvasion, negated, saveDamage, saveDamageRules, effectOps, usePartyAsks, withMove, type Ask, type AskAnswer, type AskBody, type AskSave, type Move } from "./partyAsks";
import { AddEffectPanel, EffectChips, EffectPanel, tallySave } from "./components/Effects";
import { FeaturePanel } from "./components/FeaturePanel";
import { DcBig, Reminders } from "./components/DcBig";
import { DistributePanel } from "./components/Distribute";
import { RageVeins, greyLevel, useFlourishes } from "./components/Fx";
import { FxLayer, playFx } from "./fx/FxLayer";
import { SENTIENT_WEAPONS, sentientDiceKey } from "./fx/sentient";
import { relicsOf } from "./fx/relics";
import { RelicStrip } from "./components/RelicStrip";
import { spellInfoOf } from "./fx/generated";
import { NameFx } from "./fx/NameFx";
import { featureFor } from "./fx/features";
import { DiceStrip, setTwilightTwenty } from "./dice/DiceStrip";
import { DiceSettings } from "./dice/DiceSettings";
import { freeSpellsOf, ownFeatureOf, ridersOf, rollOptionsOf, usesOf } from "./ownFeature";
import { flourishAfter } from "./flourish";
import { d20s, facesOrRoll, rollOrThrow } from "./dice/quick";
import { dice3dOn, useDiceMode } from "./dice3dSetting";
import { throwDice } from "./diceBox";
import { useFeedback } from "./dice/feedback";
import { ProficienciesPanel } from "./components/Proficiencies";
import { EconomyMenu } from "./components/EconomyMenu";
import { MetamagicStep, MetamagicTargets, metamagicChoices } from "./components/Metamagic";
import type { EconomyKind } from "./components/Combat";
import { HP_TIER_WORDS, hpBlinks, hpTier } from "./hp";
import { mostlyTwilight, strikeFx } from "./fx/triggers";
import { CustomActionForm, CustomItemForm, CustomSpellForm } from "./components/CustomForms";
import { CompanionBuilder } from "./components/CompanionBuilder";
import { RosterList, rosterLines } from "./components/Roster";
import { CREST_LEVEL, Crest, CrestSigil, GLIMPSE_MS, characterLevel, crestFor, raceCrest, rollsGlimpse } from "./fx/crest";
import { RollAdjustPanel } from "./components/RollAdjust";
import { DurablePanel } from "./components/Durable";
import { StablePanel } from "./components/Stable";
import { ItemUsePanel } from "./components/ItemUse";
import { ToolCheck } from "./components/ToolCheck";
import { DefensesPanel } from "./components/Defenses";
import { IdentityPanel } from "./components/PlayTab";
import { HealerPanel } from "./components/Healer";
import { NoteView, BackstoryTab } from "./components/BackstoryTab";
import { CUSTOM_BG, CustomBackgroundWizard } from "./components/CustomBackground";
import { HpPad } from "./components/HpPad";
import { PbPanel, CritPanel, AbilityAdjustPanel, MaxHpPanel, SummonMaxHp } from "./components/Adjust";
import { DamageReducePanel } from "./components/Monk";
import { BackgroundPicker } from "./components/BackgroundPicker";
import { AddExtraPanel, ExtraEditor, ExtraInline, skillExtra } from "./components/Extras";
import { AddItemPanel, AmmoRecover, CoinPanel, InventoryTab, ItemPanel, itemDef } from "./components/InventoryTab";
import { HOUND, hounded, quarryChoice, quarryOf } from "./hound";
import { awake, FRAME, onOpen, tellTable } from "./frame";
import { pickedAs, attackReach, reachIn, standsAs, weaponStands } from "./near";
import { bookReport, registry } from "./content";
import { BookText, BooksPanel } from "./components/BookText";
import { DmSendingPanel, SendingPanel, SendingReceivedPanel, receivedNote, sendingNote } from "./components/Sending";
import { formatWorld } from "./calendar";
import { actionDays, everyDaysNote, interventionNote, lastsDaysNote, spellDays } from "./everyDays";
import { UsedWhenPanel } from "./components/UsedWhen";
import { WishPanel } from "./components/Wish";
import { FallPanel } from "./components/Fall";
import { BuildPanel, LevelUpPanel, NewCharacterPanel, type NewCharacterInput } from "./components/Builder";
import { flashEnabled, flashForFeature, flashForSpell, flashTorch, hasZenith, setFlashEnabled } from "./flash";
import { PlayTab, type PlayPrompts } from "./components/PlayTab";
import { attackOverlays, liveAttack } from "./oneTime";
import { NumberStep } from "./components/Adjust";
import { zeroHpOptions } from "@dnd/store";

const BEACON_EFFECT = "effect:beacon-of-hope";

/** What was chosen before damage that drops you to 0 is recorded. */
type ZeroHpChoice = { relentless?: true; grave?: { saved: boolean; total?: number; crit?: boolean }; rage?: { saved: boolean; total?: number } };
import { CLASS_DICE_COLOURS, classDiceColour, mainClass, setDiceClasses, setDiceResources, setDiceState, usePickedDiceColour } from "./diceColours";
import { Choose, Confirm, PoolRollPanel, SlotSpendPanel, SpendDiePanel } from "./components/Prompts";
import { AccountGate, AccountLine, MoveOverScreen } from "./components/Account";
import { AdminPanel } from "./components/Admin";
import { Monsters } from "./components/Monsters";
import { DmMessages, PlayerMessages } from "./components/Messages";
import { readerOf, reading, type Reader } from "./languages";
import { encounterApi, joinedKey, useEncounters } from "./encounter";
import { DmCombat } from "./components/DmCombat";
import { CombatBubble } from "./components/CombatBubble";
import { MessageBubble } from "./components/MessageBubble";
import { withReceived } from "./crossEvents";
import { AttackResumeContext, type AttackResume, type AttackResumeSlot } from "./attackResume";
import { noteTurns } from "./legendaryTurns";
import { useMonsterAsks, type DmTools, type MonsterAsks } from "./components/MonsterActs";
import { DmAlerts } from "./components/DmAlerts";
import { againstSheet, againstSheetWhy, type TargetSheet } from "./monsterAsks";
import { against, againstWhy, type Against } from "@dnd/vtt-contract";
import { DmSend } from "./components/DmSend";
import { PartyInfo, SaveTargets } from "./components/Party";
import { messagesAdminApi, messagesPlayerApi, useInbox, type Inbox } from "./messages";
import { TaleBestowPanel, taleNumber } from "./components/Tales";
import { signInAgain, signOut, type Encounter } from "./cloud";
import type { Account } from "./useCharacters";
import { BottomSheet, BreakdownLines } from "./components/Sheet";
import { SheetTab } from "./components/SheetTab";
import { SpellPanel, SpellsTab, spellAsAttack, type ClassList } from "./components/SpellsTab";
import { filesIn, THIS_DEVICE, useCharacters } from "./useCharacters";
import { backupDue, daysSince, lastBackup, snoozeBackup, snoozedUntil } from "./backup";
import { formatMinutes } from "./time";
import { DiePick } from "./components/DiePick";
import { TokenLooks } from "./components/TokenLooks";

/** The table's homebrew axe whose d4 is rolled before an attack (asked in openAttack). */
const LAPSA_ITEM = "item:battleaxe-of-regina-lapsa";
import { vibrateFor, type HpState } from "./vibrate";

/** Damage in an area of yours with a save (Glyph of Warding's runes, a Breath Weapon): what, which save, half or none. */
/**
 * A spell set off by what held it: Glyph of Warding or Contingency (`from`: no slot, no turn, no concentration), or a
 * readied spell released with your reaction (`readied`: already cast, its concentration held as usual). Who it lands on
 * is picked as for a cast.
 */
interface Release {
  from: string;
  level: number;
  readied?: boolean;
}
interface AreaSave {
  what: string;
  ability: Ability;
  dc: number;
  half: boolean;
  magical?: boolean;
  spell?: { id: string; name: string; level: number };
}
type Tab = "play" | "actions" | "spells" | "sheet" | "inventory" | "story";
const TAB_KEY = "selected-tab";

interface GrowingArea {
  question: string;
  what: string;
  /** Creatures counted at least (you; or you and whoever started it). */
  min: number;
  /** Feet of radius per creature that used it. */
  per: number;
  /** The tag it leaves on you, with the radius as its choice. */
  effect?: string;
  detail: (total: number) => string;
}
/** Areas that grow with every creature that joins (Charm of Sunlight): how many in total, and the radius. */
const GROWING_AREAS: Record<string, GrowingArea> = {
  "charm-of-sunlight": {
    question: "How many creatures used their Charm in total, you included? Allies within 60 ft who earned it with you can join with their reaction.",
    what: "Sphere of sunlight",
    min: 1,
    per: 10,
    effect: "other:charm-of-sunlight",
    detail: (n) => (n > 1 ? `Each of the ${n - 1} who joined gets a crown of light of their own that moves with them.` : "Just your crown of light."),
  },
  "charm-of-sunlight-join": {
    question: "How many creatures used their Charm in total, the one who started it and you included?",
    what: "Sphere of sunlight",
    min: 2,
    per: 10,
    effect: "other:charm-of-sunlight",
    detail: () => "You get a crown of light of your own that moves with you.",
  },
};
const TABS: { id: Tab; label: string }[] = [
  { id: "play", label: "Play" },
  { id: "actions", label: "Actions" },
  { id: "spells", label: "Spells" },
  { id: "sheet", label: "Sheet" },
  { id: "inventory", label: "Items" },
  { id: "story", label: "Backstory" },
];

function rollDie(sides: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0]! % sides) + 1;
}

/** How long since the last full backup; louder after a month (the browser can lose its storage). */
function BackupNote() {
  const at = lastBackup();
  const days = at ? daysSince(at) : undefined;
  const stale = days === undefined || days >= 30;
  // Whether the browser agreed to keep this site's storage (asked at start; browsers decide on their own).
  const [kept, setKept] = useState<boolean | undefined>();
  useEffect(() => {
    void navigator.storage?.persisted?.().then(setKept, () => undefined);
  }, []);
  return (
    <p className={`note${stale ? " danger-text" : ""}`}>
      Everything is saved on this device as you play, but a browser can lose it (cleared data, a new phone). {days === undefined ? "No full backup from this device yet." : days === 0 ? "Last full backup: today." : `Last full backup: ${days} day${days === 1 ? "" : "s"} ago.`} Import the backup file here to bring everyone back.
      {kept === true ? " This browser has agreed to keep the app's data (it won't clear it to free space)." : kept === false ? " This browser hasn't promised to keep the app's data, so a backup matters more." : ""}
    </p>
  );
}

/** War Caster's spell takes the reaction (castingEconomy reads "reaction"). */
const WAR_CASTER_TIME = "1 reaction (War Caster)";

/** Smites with nothing lasting after the hit: their concentration ends with it. */
/** Readers of a message in a language: each character on this device, with their languages and reading magic. */
/** Its save is made as it's cast; the damage the sheet gives for it is of something else that may follow (a web set on fire). */
const DAMAGE_LATER = new Set(["spell:web", "spell:control-water"]);
const savesAtCast = (sp: { id: string; damage?: unknown; attack?: unknown }) => !sp.attack && (!sp.damage || DAMAGE_LATER.has(sp.id));
function liveReaders(roster: { id: string }[], sheetOf: (id: string) => { character: Character; sheet: DerivedSheet } | undefined): Reader[] {
  return roster.flatMap((r) => {
    const x = sheetOf(r.id);
    return x ? [readerOf(x.character, x.sheet)] : [];
  });
}
/** A Symbol's save, as the glyph names it ("Constitution"). */
const symbolAbility = (name: string) => (Object.entries(ABILITY_NAMES).find(([, v]) => v === name)?.[0] ?? "con") as Ability;
const ENDS_ON_HIT = new Set(["spell:thunderous-smite"]);


/** Changes this device has already asked about (a concentration check): kept across reloads for a day. */
const ASKED_KEY = "dnd-asked-ops";
const askedHere = new Set<string>();
function firstAsk(opId: string): boolean {
  if (askedHere.has(opId)) return false;
  askedHere.add(opId);
  let list: [string, number][] = [];
  try {
    list = JSON.parse(localStorage.getItem(ASKED_KEY) ?? "[]") as [string, number][];
  } catch {
    /* no storage here: asked as it comes */
  }
  if (list.some(([id]) => id === opId)) return false;
  const now = Date.now();
  try {
    localStorage.setItem(ASKED_KEY, JSON.stringify([...list.filter(([, at]) => now - at < 86400_000).slice(-200), [opId, now]]));
  } catch {
    /* fine */
  }
  return true;
}

export function App() {
  const s = useCharacters();
  // Messages between the DM and the players (on the account only).
  const isDm = s.account.kind === "cloud" && s.account.me.admin;
  /** Who gives campaign gifts and background extras: the DM (with no account, on this device alone: anyone). */
  const canGift = s.account.kind !== "cloud" || isDm;
  const inbox = useInbox(s.account.kind === "cloud" && s.account.online && !s.account.signedOut, isDm);
  // Panels opened earlier read the latest state through this ref, never a stale copy.
  const live = useRef(s);
  // L7: the DM's session recaps, in the notes of every character of their campaign.
  const recaps = useRecaps(s.account.kind === "cloud" && s.account.online && !s.account.signedOut, s.account.kind === "cloud" ? s.account.me.email : undefined, isDm, (fresh) =>
    s.setToast({ id: Date.now(), text: `📜 ${fresh.length === 1 ? `Your DM's recap of session ${fresh[0]!.number} is here` : `${fresh.length} recaps from your DM are here`}: Backstory, Notes.`, canUndo: false }),
  );
  const recapsNow = useRef(recaps);
  recapsNow.current = recaps;
  const [noteEdit, setNoteEdit] = useState<{ id: string; at: number }>();
  // C1: the DM's combats. The selected character joins the one it's in (surprised? initiative), sends its
  // initiative, follows the DM's turn order (its turn starts and ends with it), and ends with it.
  const encs = useEncounters(s.account.kind === "cloud" && s.account.online && !s.account.signedOut);
  const joinCombat = useRef<(() => void) | undefined>(undefined);
  const encsLive = useRef(encs);
  encsLive.current = encs;
  // L1: for the DM, a turn that ended with a legendary creature in the fight: asked at the top (DmAlerts).
  useEffect(() => {
    if (isDm) noteTurns(encs.encounters);
  }, [isDm, encs.encounters]);
  /** C4: the DM's monsters in the open character's combat, still standing (players see their names and how hurt). */
  const foes = () => {
    const ch = live.current.character;
    const e = ch ? encsLive.current.encounters.find((x) => x.order.some((o) => o.characterId === ch.id)) : undefined;
    return e ? e.order.filter((o) => o.kind === "monster" && o.health !== "down") : [];
  };
  // Hound of Ill Omen: the one it's after is down, and it's gone.
  const quarry = s.character && !s.playerOf(s.character.id) ? quarryOf(s.character) : undefined;
  const fell = !quarry?.id
    ? false
    : quarry.id.startsWith("m:")
      ? encs.encounters.some((x) => x.order.some((o) => o.key === quarry.id && (o.health === "down" || o.hp === 0)))
      : s.party.find((p) => p.id === quarry.id)?.character.hp.current === 0;
  useEffect(() => {
    if (fell && quarry) live.current.act("removeEffect", { instanceId: quarry.effect }, `${quarry.name} is down: the Hound of Ill Omen is gone.`);
  }, [fell, quarry?.effect]);
  const lastTurn = useRef<Record<string, TurnSeen>>({});
  const sentInit = useRef<Record<string, string>>({});
  useEffect(() => {
    const ch = s.character;
    const sh = s.sheet;
    if (!ch || !sh || !encs.loaded) return;
    // V1: a player's character the DM has open here: their own phone joins, rolls and follows the turns.
    if (s.playerOf(ch.id)) return;
    const e = encs.encounters.find((x) => x.order.some((o) => o.characterId === ch.id));
    let joined: string | null = null;
    try {
      joined = localStorage.getItem(joinedKey(ch.id));
    } catch {
      /* fine */
    }
    if (!e) {
      // The DM ended the combat this character joined: theirs ends too (its summary follows).
      if (joined) {
        try {
          localStorage.removeItem(joinedKey(ch.id));
          localStorage.removeItem(`dnd-combat-turn:${ch.id}`);
          localStorage.removeItem(`dnd-combat-init:${ch.id}`);
        } catch {
          /* fine */
        }
        // C5b: the party's summary (kept by the DM's phone at the end) comes with this character's own.
        endedCombat.current = joined;
        if (ch.combat) s.act("endCombat", {}, "The DM ended the combat.");
      }
      return;
    }
    const entry = e.order.find((o) => o.characterId === ch.id)!;
    if (joined !== e.id) {
      try {
        localStorage.setItem(joinedKey(ch.id), e.id);
      } catch {
        /* fine */
      }
      if (!ch.combat) joinCombat.current?.();
    }
    // Initiative rolled on this phone, not on the DM's page yet: sent (once for each value).
    const init = ch.combat?.initiative;
    const sentKey = `${e.id}:${init}`;
    const sentAt = `dnd-combat-init:${ch.id}`;
    if (sentInit.current[ch.id] === undefined) {
      // N1: remembered past a reload, or the app would undo the DM's correction with the old roll.
      try {
        sentInit.current[ch.id] = localStorage.getItem(sentAt) ?? "";
      } catch {
        /* fine */
      }
    }
    if (init !== undefined && entry.init !== init && sentInit.current[ch.id] !== sentKey) {
      sentInit.current[ch.id] = sentKey;
      void encounterApi.combatInit(e.id, ch.id, init, sh.abilities.dex.modifier).then((r) => {
        try {
          if (!("error" in r)) localStorage.setItem(sentAt, sentKey);
        } catch {
          /* fine */
        }
        void encs.refresh();
      });
    }
    // The turn: the DM's order leads.
    // N1: turns that came and went while this phone slept (or between two looks) count too: turnFollow.ts.
    if (!ch.combat || entry.out) return;
    const seenKey = `dnd-combat-turn:${ch.id}`;
    const now = turnSeen(e, entry.key);
    let was = lastTurn.current[ch.id];
    if (!was) {
      try {
        was = JSON.parse(localStorage.getItem(seenKey) ?? "null") ?? undefined;
      } catch {
        /* fine */
      }
    }
    if (was?.e === now.e && was.now === now.now) return;
    lastTurn.current[ch.id] = now;
    try {
      localStorage.setItem(seenKey, JSON.stringify(now));
    } catch {
      /* fine */
    }
    const steps = turnSteps(was, now, ch.combat.myTurn, ch.combat.hadTurn ? ch.combat.round : 0);
    const quiet = steps.missed > 0 || steps.start;
    if (steps.end && !quiet) s.act("endTurn", {}, "Turn ended: the DM moved on.");
    else if (steps.end) s.actOn(ch.id, "endTurn", {});
    for (let i = 0; i < steps.missed; i++) {
      s.actOn(ch.id, "startTurn", {});
      s.actOn(ch.id, "endTurn", {});
    }
    const missed = steps.missed ? `${steps.missed === 1 ? "A turn of yours" : `${steps.missed} turns of yours`} passed while this app wasn't looking: counted.` : "";
    if (steps.start) s.act("startTurn", {}, [missed, "Your turn (the DM's turn order)."].filter(Boolean).join(" "));
    else if (missed) s.setToast({ id: Date.now(), text: missed, canUndo: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [encs.encounters, encs.loaded, s.character?.id, s.character?.combat?.initiative, !!s.character?.combat, s.character?.combat?.myTurn]);
  // S1: those it summoned, and its companions, in the DM's turn order.
  useBesideInCombat({
    ch: s.character,
    sheet: s.sheet,
    reg: registry,
    encounter: encs.loaded && s.character ? encs.encounters.find((x) => x.order.some((o) => o.characterId === s.character!.id)) : undefined,
    theirs: !!s.character && !!s.playerOf(s.character.id),
    record: (type, payload) => s.character && s.actOn(s.character.id, type, payload as never),
    refresh: encs.refresh,
  });
  // Ending your turn in the DM's combat moves it on to the next in the order.
  useEffect(() => {
    const h = (ev: Event) => {
      const d = (ev as CustomEvent<{ type: string; after: Character }>).detail;
      if (d.type !== "endTurn") return;
      const e = encs.encounters.find((x) => x.turn === `pc:${d.after.id}`);
      if (e) void encounterApi.combatEndTurn(e.id, d.after.id).then(() => encs.refresh());
    };
    window.addEventListener("dnd-op", h);
    return () => window.removeEventListener("dnd-op", h);
  }, [encs]);
  /** Companions the spell being cast also goes on (picked on the spell's panel), used when it's cast. */
  const castOnCompanions = useRef<string[]>([]);
  /** The DM's monsters picked on a spell's page, for its damage roll. */
  const foesPicked = useRef<{ spell: string; ids: string[] } | null>(null);
  /** Metamagic picked for the casting under way ("quickened", "extended"…), sent with the cast. */
  const metaPick = useRef<string[]>([]);
  /** Careful and Heightened Spell from the last casting: used when its saves are asked (once). */
  const castMeta = useRef<{ spell: string; careful?: number; heightened?: boolean; twinned?: boolean; asked?: boolean } | null>(null);
  /** How many it can target as just cast: Twinned Spell's second creature counted. */
  const targetMax = (sp: SpellResult, level: number) => {
    const n = spellTargetCount(sp, level);
    return n !== undefined && castMeta.current?.spell === sp.id && castMeta.current.twinned ? n + 1 : n;
  };
  /** Revivify, Spare the Dying: the party member it's cast on, sent once it's cast. */
  const inscribeFor = useRef<Inscribed | null>(null);
  // A stored spell going off now (Glyph of Warding, Contingency, a readied spell released): what held it, for the cast that follows.
  const releaseFor = useRef<Release | null>(null);
  const reviveFor = useRef<{ target: string; name: string } | null>(null);
  /** How the spell was last cast (Awakened Spellbook changes a damage type only when a slot was spent). */
  const lastCastUsing = useRef<{ spell: string; using: string } | null>(null);
  /** Which of an item's charge options was picked for the cast being made (the Shard's Longstrider for 20 ft). */
  const chargeOptionRef = useRef<number | undefined>(undefined);
  /** The ritual being cast is at its normal casting time (Awakened Spellbook). */
  const fastRitual = useRef(false);
  const growJoin = useRef(0);
  live.current = s;
  // 3D dice follow the class this character has the most levels in.
  setDiceClasses(s.character?.classes ?? []);
  setTwilightTwenty(mostlyTwilight(s.character ?? undefined));
  setDiceState({ raging: !!s.character?.toggles.includes("raging") });
  setDiceResources(s.sheet?.resources ?? []);
  // The tab you were on comes back after a refresh (or when the app is opened again).
  const [tab, setTabState] = useState<Tab>(() => {
    try {
      const t = localStorage.getItem(TAB_KEY);
      return t && (TABS as readonly { id: string }[]).some((x) => x.id === t) ? (t as Tab) : "play";
    } catch {
      return "play";
    }
  });
  const setTab = (t: Tab) => {
    setTabState(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      /* private mode: it just won't be remembered */
    }
  };
  // The backup reminder on Play: only when there are changes no backup has, and the last one is old.
  const [, setSnoozed] = useState(0);
  const lastFull = lastBackup();
  const backupCard = backupDue({ now: Date.now(), lastBackup: lastFull, snoozedUntil: snoozedUntil(), oldestUnsaved: s.oldestUnsaved })
    ? {
        days: lastFull ? daysSince(lastFull) : undefined,
        onBackup: () => s.exportAll(),
        onLater: () => {
          snoozeBackup();
          setSnoozed((n) => n + 1);
        },
      }
    : undefined;
  // A panel's body is rendered on every app render, so it always shows the current character.
  // Panels stack: a condition opened from inside another panel goes back to it when closed.
  const [panels, setPanels] = useState<{ title: string; body: ReactNode | (() => ReactNode) }[]>([]);
  const panel = panels.at(-1) ?? null;
  // L2: an attack that hit with its damage not rolled, in a panel: kept (a bubble) when the panel goes, to open again.
  const panelsNow = useRef(panels);
  panelsNow.current = panels;
  const resumes = useRef(new WeakMap<object, AttackResume>());
  const [parked, setParked] = useState<{ id: string; title: string; body: ReactNode | (() => ReactNode); resume: AttackResume }[]>([]);
  const park = (gone: { title: string; body: ReactNode | (() => ReactNode) }[]) => {
    const kept = gone.flatMap((p) => {
      const r = resumes.current.get(p);
      return r ? [{ id: `${Date.now()}-${Math.random()}`, title: p.title, body: p.body, resume: r }] : [];
    });
    if (kept.length) setParked((was) => [...was.filter((x) => !kept.some((k) => k.body === x.body)), ...kept].slice(-4));
  };
  const slots = useRef(new WeakMap<object, AttackResumeSlot>());
  const slotFor = (p: object): AttackResumeSlot => {
    let sl = slots.current.get(p);
    if (!sl) {
      const resume = resumes.current.get(p);
      sl = { ...(resume ? { resume } : {}), report: (r) => (r ? resumes.current.set(p, r) : resumes.current.delete(p)) };
      slots.current.set(p, sl);
    }
    return sl;
  };
  // A step opened from inside a panel (an item's use, a summoned creature's hit points): it goes on top, with a
  // back button to the panel it came from. Anything else opened replaces what's shown.
  const stepping = useRef(false);
  const open = useCallback((title: string, body: ReactNode | (() => ReactNode)) => {
    const onTop = stepping.current;
    if (!(onTop && panelsNow.current.length)) park(panelsNow.current);
    setPanels((p) => (onTop && p.length ? [...p, { title, body }] : [{ title, body }]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const push = useCallback((title: string, body: ReactNode | (() => ReactNode)) => setPanels((p) => [...p, { title, body }]), []);
  const close = useCallback(() => {
    park(panelsNow.current);
    setPanels([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const back = useCallback(() => {
    park(panelsNow.current.slice(-1));
    setPanels((p) => p.slice(0, -1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** L2: a kept attack opened again, where it was (the panels shown now are kept too, if they hold one). */
  const reopenParked = (id: string) => {
    const k = parked.find((x) => x.id === id);
    if (!k) return;
    park(panelsNow.current);
    setParked((was) => was.filter((x) => x.id !== id));
    const np = { title: k.title, body: k.body };
    resumes.current.set(np, k.resume);
    setPanels([np]);
  };
  /** Opens what `go` opens as a step on top of the panel shown now (with a back button to it). */
  const sub = (go: () => void) => {
    stepping.current = true;
    try {
      go();
    } finally {
      stepping.current = false;
    }
  };

  // Flourishes: a golden glow when Channel Divinity is used, veins of blood when Rage starts.
  const [rageAt, setRageAt] = useState(0);
  const onRage = useCallback(() => setRageAt(Date.now()), []);
  const actionName = useCallback((id: string) => live.current.sheet?.actions.find((a) => a.id === id)?.name, []);
  useFlourishes(onRage, actionName);
  // The school a spell really has (from its definition), for the cast effect's colour.
  const spellSchool = useCallback((id: string) => (registry.find(id, "spell") as { school?: string } | undefined)?.school, []);
  // What a spell's generated effect needs (level, school, damage, area): from the SRD or a book file on this device.
  const spellLook = useCallback((id: string) => spellInfoOf(registry.find(id, "spell")), []);
  // Which feature a recorded use belongs to (its action, resource or state), for its class's animation.
  const featureUsed = useCallback((type: string, payload: unknown) => featureFor(live.current.sheet ?? undefined, type, payload), []);

  // Recharge abilities roll their d6 by themselves when a turn starts (yours in a form, or a summoned creature's).
  useEffect(() => {
    const h = (e: Event) => {
      const { type, payload, after } = (e as CustomEvent<{ type: string; payload: { id?: string; newTurn?: boolean }; after: Character }>).detail;
      const jobs: { summon?: string; names: string[]; who: string }[] = [];
      if (type === "startTurn" && after.shape?.recharge?.length) jobs.push({ names: after.shape.recharge, who: "" });
      if (type === "summonEconomy" && payload.newTurn && payload.id) {
        const m = after.summons.find((x) => x.id === payload.id);
        if (m?.recharge?.length) jobs.push({ summon: m.id, names: m.recharge, who: `${m.name ?? registry.find(m.creature, "creature")?.name ?? "It"}: ` });
      }
      if (!jobs.length) return;
      setTimeout(() => {
        for (const j of jobs)
          for (const name of j.names) {
            const at = Number(/\(recharge (\d)/i.exec(name)?.[1] ?? 6);
            const d6 = rollDie(6);
            const ok = d6 >= at;
            live.current.act("recharge", { ...(j.summon ? { summon: j.summon } : {}), name, used: !ok }, `${j.who}${name}: rolled ${d6} on the d6, ${ok ? "ready again" : "still recharging"}.`);
          }
      }, 0);
    };
    window.addEventListener("dnd-op", h);
    return () => window.removeEventListener("dnd-op", h);
  }, []);

  // Below level 10, a natural 20 may show the race's crest for a moment: 5% per character level.
  const [glimpse, setGlimpse] = useState(0);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const h = (e: Event) => {
      const r = (e as CustomEvent<RollRecord>).detail;
      const ch = live.current.character;
      if (!ch || r.kind !== "d20" || r.natural !== 20) return;
      const level = characterLevel(ch);
      if (level >= CREST_LEVEL || !rollsGlimpse(level, (secureRng(100) - 1) / 100)) return;
      if (t) clearTimeout(t);
      setGlimpse((n) => n + 1);
      t = setTimeout(() => setGlimpse(0), GLIMPSE_MS);
    };
    window.addEventListener("dnd-roll", h);
    return () => {
      window.removeEventListener("dnd-roll", h);
      if (t) clearTimeout(t);
    };
  }, []);

  // A fight over: what it came to (damage dealt and taken, healing, spells, what was spent, what's still on you), with
  // picking up ammunition shot in it when there is some.
  const partyHeals = useRef<{ name: string; amount: number; at: number }[]>([]);
  /** C5b: the DM's combat this character was in, just ended: its party summary is fetched for the fight's panel. */
  const endedCombat = useRef<string | null>(null);
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ type: string; after: Character }>).detail;
      if (d.type !== "endCombat") return;
      const ammo = Object.values(d.after.ammoSpent ?? {}).some((n) => n > 0);
      const openAmmo = () => live.current.character ? <AmmoRecover character={live.current.character} registry={registry} act={live.current.act} done={close} /> : null;
      setTimeout(async () => {
        // The End combat just recorded may not be in what's on screen yet (a render to come): a moment for it.
        for (let i = 0; i < 40 && live.current.history[live.current.history.length - 1]?.op.type !== "endCombat"; i++) await new Promise((ok) => setTimeout(ok, 50));
        const cur = live.current;
        const sum = cur.character && cur.sheet ? combatSummary(cur.history, cur.rolls, cur.character, cur.sheet, registry, partyHeals.current) : undefined;
        partyHeals.current = [];
        // C5b: the party's part, when the DM ended a combat of theirs (it may take a moment to be kept).
        const encId = endedCombat.current;
        endedCombat.current = null;
        let party: PartyFight | undefined;
        if (encId) {
          for (let i = 0; i < 3 && !party; i++) {
            const r = await encounterApi.combatHistory(encId);
            if (!("error" in r) && r.summaries[0]) party = r.summaries[0].summary as PartyFight;
            else await new Promise((ok) => setTimeout(ok, 1500));
          }
        }
        if (!sum) return party ? open("The fight is over", () => <PartySummary s={party!} me={cur.character?.id ?? ""} />) : ammo ? open("Ammunition", openAmmo) : undefined;
        // Kept in the Backstory notes too (red), with the session and the in-world date when they're set.
        const own = summaryNote(sum);
        const note = party ? { title: own.title, body: `${own.body}\n\n${partyLines(party).join("\n")}` } : own;
        const st = cur.character!.story;
        cur.act("addNote", { ...note, category: "red", pinned: false, ...(st.session !== undefined ? { session: st.session } : {}), ...(st.calendar ? { gameDate: formatWorld(st.calendar.minutes, st.calendar.kind, st.calendar.custom), gameMinutes: st.calendar.minutes } : {}) }, "The fight's summary is saved in your notes (Backstory).");
        open("The fight is over", () => (
          <>
            {party && <PartySummary s={party} me={cur.character?.id ?? ""} />}
            <CombatSummaryPanel summary={sum} {...(ammo ? { onAmmo: () => push("Ammunition", openAmmo) } : {})} onClose={close} />
          </>
        ));
      }, 0);
    };
    window.addEventListener("dnd-op", h);
    return () => window.removeEventListener("dnd-op", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Effects that ask something on your turn (Hold Person's save at its end, Caustic Brew's acid at its start): a reminder.
  const turnEffects = useRef<((when: "start" | "end") => void) | undefined>(undefined);
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ type: string }>).detail;
      if (d.type !== "endTurn" && d.type !== "startTurn") return;
      const when = d.type === "endTurn" ? "end" : "start";
      setTimeout(() => turnEffects.current?.(when), 30);
    };
    window.addEventListener("dnd-op", h);
    return () => window.removeEventListener("dnd-op", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Twilight Sanctuary: your turn ends in your own sphere: temporary HP, or end a charm or a fright on you.
  const twilightTurn = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ type: string; after: Character }>).detail;
      if (d.type !== "endTurn" || !d.after.toggles.includes("twilight-sanctuary")) return;
      setTimeout(() => twilightTurn.current?.(), 0);
    };
    window.addEventListener("dnd-op", h);
    return () => window.removeEventListener("dnd-op", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The phone buzzes when the character drops below half, to 0, or dies.
  const hpState = useRef<HpState | undefined>(undefined);
  useEffect(() => {
    if (!s.character || !s.sheet) return;
    const now: HpState = { id: s.character.id, hp: s.character.hp.current, max: s.sheet.hpMax.total, failures: s.character.deathSaves.failures };
    vibrateFor(hpState.current, now);
    hpState.current = now;
  }, [s.character, s.sheet]);

  // Toasts disappear after a few seconds; undo stays reachable in the meantime.
  useEffect(() => {
    if (!s.toast) return;
    const t = setTimeout(() => s.setToast(null), 6000);
    return () => clearTimeout(t);
  }, [s.toast, s.setToast]);

  /** The content with this character's own spells and their effects (a custom spell's tag). */
  /** "My dice", "App rolls" or "3D dice" in a roll: the character's setting, with what changed in words. */
  const setPhysicalDice = (p: boolean, label?: string) =>
    live.current.act("setField", { path: ["settings", "physicalDice"], value: p }, label ?? (p ? "Rolling your own dice." : "The app rolls for you."));
  const effReg = () => (live.current.character ? withCustom(registry, live.current.character) : registry);
  /** Set while a scroll's check has just passed, so casting goes on without asking again. */
  const scrollChecked = useRef(false);
  /** Each cast counts up (Empowered Evocation: once per casting); the spell and how often it was added this casting. */
  const castSeq = useRef(0);
  const empowered = useRef<{ seq: number; spell: string; used: number }>({ seq: -1, spell: "", used: 0 });
  // The DM's Sending to one of my characters: it arrives (its words float in), I answer or not; both go in that
  // character's notes and the answer goes back. Once per Sending on this device until answered.
  const sendingShown = useRef(new Set<string>());
  useEffect(() => {
    if (isDm) return;
    const next = inbox.sendings.find((x) => !sendingShown.current.has(x.id) && live.current.has(x.character));
    if (!next) return;
    sendingShown.current.add(next.id);
    const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).slice(0, 40);
    playFx({ kind: "sending", words: words(next.body), incoming: true });
    open("A Sending to you", () => (
      <DmSendingPanel
        characterName={next.characterName}
        from={next.from}
        text={next.body}
        onAnswer={(reply) => {
          const ch = live.current.roster.find((r) => r.id === next.character)?.character;
          const cal = ch?.story.calendar;
          live.current.actOn(next.character, "addNote", {
            ...receivedNote(next.from, next.body, reply),
            category: "blue",
            pinned: false,
            ...(ch?.story.session !== undefined ? { session: ch.story.session } : {}),
            ...(cal ? { gameDate: formatWorld(cal.minutes, cal.kind, cal.custom), gameMinutes: cal.minutes } : {}),
            fromDm: true,
          });
          void messagesPlayerApi.answerSending(next.id, reply.trim()).then(() => inbox.refresh());
          if (reply.trim()) playFx({ kind: "sending", words: words(reply) });
          s.setToast({ id: Date.now(), text: reply.trim() ? `Your answer went to ${next.from}: saved in ${next.characterName}'s notes.` : `The Sending is saved in ${next.characterName}'s notes.`, canUndo: false });
          close();
        }}
      />
    ));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inbox.sendings, isDm]);
  // The DM: an answer to a Sending arrives (its words float in, once).
  useEffect(() => {
    if (!isDm) return;
    for (const a of inbox.sendings) {
      if (sendingShown.current.has(a.id)) continue;
      sendingShown.current.add(a.id);
      playFx({ kind: "sending", words: (a.reply ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 40), incoming: true });
      s.setToast({ id: Date.now(), text: `${a.characterName} answers the Sending from ${a.from}: “${a.reply}”`, canUndo: false });
      void messagesAdminApi.seenAnswer(a.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inbox.sendings, isDm]);

  // My concentration spells' effects on party members (Bless on a friend): their time follows my concentration's.
  // Each time it moves (my turn ends, time passes, set by hand), what's left is sent to them.
  const linkTime = useRef(new Map<string, string>());
  useEffect(() => {
    const ch = s.character;
    const conc = ch?.concentration;
    const links = (ch?.partyLinks ?? []).filter((l) => conc?.spell === l.spell);
    if (!ch || !conc || !links.length || (conc.rounds === undefined && conc.minutes === undefined)) return;
    const left = conc.rounds !== undefined ? { rounds: conc.rounds, minutes: null } : { minutes: conc.minutes!, rounds: null };
    const key = JSON.stringify(left);
    const byTarget = new Map<string, string[]>();
    for (const l of links) {
      const was = linkTime.current.get(l.instance);
      linkTime.current.set(l.instance, key);
      // Seen for the first time (just cast, or the app opened): it already has this time.
      if (was === undefined || was === key) continue;
      byTarget.set(l.target, [...(byTarget.get(l.target) ?? []), l.instance]);
    }
    for (const [target, ids] of byTarget) void s.partySend(ch.id, target.replace(/^party:/, ""), ids.map((instanceId) => ({ type: "updateEffect" as const, payload: { instanceId, ...left } })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.character?.concentration?.rounds, s.character?.concentration?.minutes, s.character?.partyLinks]);

  // What my concentration held on the DM's monsters (Web's restrained) ends with it, in the DM's combat.
  const heldUp = useRef<{ id: string; spell: string } | undefined>(undefined);
  useEffect(() => {
    const ch = s.character;
    const was = heldUp.current;
    const now = ch?.concentration;
    heldUp.current = ch && now ? { id: ch.id, spell: now.spell } : undefined;
    if (!ch || !was || was.id !== ch.id || was.spell === now?.spell) return;
    const e = encs.encounters.find((x) => x.order.some((o) => o.characterId === ch.id));
    if (e) void encounterApi.combatRelease(e.id, ch.id, now?.name).then(() => encs.refresh());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.character?.id, s.character?.concentration?.spell]);

  // My concentration spells' effects on party members (Bless on a friend): when the concentration ends, they end there.
  const unlinking = useRef(new Set<string>());
  useEffect(() => {
    const ch = s.character;
    const stale = (ch?.partyLinks ?? []).filter((l) => ch?.concentration?.spell !== l.spell && !unlinking.current.has(l.instance));
    if (!ch || !stale.length) return;
    for (const l of stale) unlinking.current.add(l.instance);
    const byTarget = new Map<string, typeof stale>();
    for (const l of stale) byTarget.set(l.target, [...(byTarget.get(l.target) ?? []), l]);
    void (async () => {
      for (const [target, links] of byTarget) await s.partySend(ch.id, target.replace(/^party:/, ""), links.map((l) => ({ type: "removeEffect" as const, payload: { instanceId: l.instance } })));
      s.act("partyLink", { clear: [...new Set(stale.map((l) => l.spell))] }, `Your concentration ended: ${[...new Set(stale.map((l) => l.name))].join(", ")} ends on your party members too.`);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.character?.partyLinks, s.character?.concentration?.spell]);

  // A spell of mine used up on a party member (Guidance's d4 rolled by them): once it's gone from everyone I put
  // it on (seen there first, so a copy fetched before it arrived doesn't count), my concentration on it ends.
  const linkSeen = useRef(new Set<string>());
  useEffect(() => {
    const ch = s.character;
    const conc = ch?.concentration;
    if (!ch || !conc) return;
    const links = (ch.partyLinks ?? []).filter((l) => l.spell === conc.spell && l.target.startsWith("party:"));
    const def = registry.find(conc.spell.replace(/^spell:/, "effect:"), "effect");
    if (!links.length || !def?.usedUp) return;
    let gone = 0;
    for (const l of links) {
      const mate = s.party.find((p) => `party:${p.id}` === l.target);
      if (!mate) continue;
      if (mate.character.effects.some((e) => e.id === l.instance)) linkSeen.current.add(l.instance);
      else if (linkSeen.current.has(l.instance)) gone++;
    }
    const onMe = ch.effects.some((e) => e.effect === def.id);
    if (gone === links.length && !onMe) s.act("endConcentration", {}, `${def.name} was used: your concentration on it ends.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.party, s.character?.partyLinks, s.character?.concentration?.spell]);

  // Saves and attacks between party members: asked here, answered on the target's phone (or rolled by the app).
  const pa = usePartyAsks(s.account.kind === "cloud" && s.account.online && !s.account.signedOut && (s.party.some((p) => p.active) || encs.session.length > 0));
  // A party member (or my other device) changed one of the characters here: brought in within seconds.
  const catching = useRef(false);
  useEffect(() => {
    if (catching.current || !s.behind(pa.versions)) return;
    catching.current = true;
    void s.syncNow().finally(() => {
      catching.current = false;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pa.versions]);
  // C3: what the DM's Combat page uses to act on players' characters (their sheets, and changes sent to them).
  const dmTools = useMemo<DmTools>(() => ({ sheet: (id) => live.current.dmSheet(id) as Promise<TargetSheet | undefined>, raw: (id) => live.current.dmRaw(id), character: (id) => live.current.dmCharacter(id), send: (ids, ops) => live.current.dmSend(ids, ops as never) }), []);
  // P1: what the monsters ask and are asked, followed on every page while a combat runs (one player's time running
  // out is seen to wherever the DM is), and shown at the top.
  const ma = useMonsterAsks(isDm && encs.encounters.length > 0 ? dmTools : undefined);
  const maNow = useRef(ma);
  maNow.current = ma;
  ma.track(encs.encounters);
  const asksLive = useRef(pa);
  asksLive.current = pa;
  /** Answered asks, kept after the server stops sending them (the roll that waits on one still shows it). */
  const askCache = useRef(new Map<string, Ask>());
  const askDealt = useRef(new Set<string>());
  const askAuto = useRef(new Set<string>());
  /** Asks this phone has answered as the target, hidden at once. */
  const [askAnswered, setAskAnswered] = useState<string[]>([]);
  /** Waiting on party members who could step in (Protection, Interception): what's said meanwhile. */
  const [helpWait, setHelpWait] = useState<string | null>(null);
  useEffect(() => {
    for (const a of pa.asks) if (a.answer) askCache.current.set(a.id, a);
    const name = (ab: Ability) => ABILITY_NAMES[ab];
    for (const a of pa.asks) {
      if (!a.answer || askDealt.current.has(a.id)) continue;
      // Mine asked it, its player answered: the outcome, and an effect that lasts with my concentration.
      if (s.has(a.fromId) && !a.fromSeen && a.answeredBy === "target") {
        askDealt.current.add(a.id);
        const b = a.body;
        if (b.kind === "save" && b.effect?.concentration && b.spell && a.answer.success === false && !a.answer.countered)
          s.actOn(a.fromId, "partyLink", { add: { target: `party:${a.targetId}`, instance: b.effect.instanceId, spell: b.spell.id, name: b.effect.name } });
        // A helper's answer is read where it's waited on (the attack goes on); only the others are said here.
        if (b.kind !== "help") s.setToast({ id: Date.now(), text: describeAnswer(a, name), canUndo: false });
        void pa.seen(a.id, "from");
        s.refreshParty();
        continue;
      }
      // Asked of mine while this phone wasn't answering: the app rolled; the roll goes into the recent rolls.
      if (s.has(a.targetId) && !s.playerOf(a.targetId) && !a.targetSeen && a.answeredBy === "from") {
        askDealt.current.add(a.id);
        if (a.answer.roll) s.addRollTo(a.targetId, a.answer.roll);
        s.setToast({ id: Date.now(), text: `${a.answer.auto && a.body.kind === "save" ? "While you were away: " : ""}${describeAnswer(a, name)}`, canUndo: false });
        void pa.seen(a.id, "target");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pa.asks]);
  /** Damage from a failed save, waiting a moment for this character's reactions (Stone's Endurance, Hellish Rebuke). */
  const [localDamage, setLocalDamage] = useState<{ targetId: string; fromId: string; fromName: string; what: string; parts: { amount: number; type?: string }[]; magical: boolean; fromSpell: boolean; saved: boolean; rules?: ReturnType<typeof saveDamageRules>; deadline: number } | null>(null);
  /** A sheet in an exchange: the open character's own, or a party member's as the party sees it. */
  function sheetOf(id: string): DerivedSheet | undefined {
    if (id === live.current.selectedId && live.current.sheet) return live.current.sheet;
    return live.current.party.find((p) => p.id === id)?.sheet;
  }
  /**
   * A move in a party exchange: `turn` is whose move it is, `by` which side this phone is (the same, or the other
   * side's app moving for it once its time is up). Whose turn follows is worked out here; the last move ends it
   * with the answer, and a save's damage and effect are taken (on this phone's character, or sent to the party member).
   */
  async function makeMove(a: Ask, turn: "target" | "from", move: Omit<Move, "side" | "at">, extra: Partial<AskAnswer> = {}, by: "target" | "from" = turn): Promise<Ask | undefined> {
    const sheets = { target: sheetOf(a.targetId), from: sheetOf(a.fromId) };
    const after = withMove(a, turn, move);
    const next = decideNext(after, sheets);
    let answer: AskAnswer | undefined;
    if (next === "done") {
      if (a.body.kind === "attack") answer = attackAnswer(after, extra);
      else if (a.body.kind === "damage") answer = { used: (after.moves ?? []).flatMap((m) => m.used ?? []), taken: a.body.parts, ...extra };
      else {
        const neg = negated(after.moves ?? []);
        answer = {
          used: (after.moves ?? []).flatMap((m) => m.used ?? []),
          ...(neg.has(-1) ? { countered: true } : {}),
          ...(after.moves?.some((m) => m.kind === "skip") ? { skipped: true } : {}),
          ...(sheets.target && hasEvasion(sheets.target) ? { evasion: true } : {}),
          ...extra,
        };
      }
    }
    const res = await asksLive.current.move(a, by, move, next, answer);
    if (typeof res === "string") {
      live.current.setToast({ id: Date.now(), text: `Not sent: ${res}`, canUndo: false });
      return undefined;
    }
    if (!res.accepted) return undefined;
    askCache.current.set(a.id, res.ask);
    if (next === "done") finishAsk(res.ask, by);
    return res.ask;
  }
  /** An exchange this phone ended: the save's roll recorded, its damage and effect taken or sent, and what happened said. */
  function finishAsk(a: Ask, by: "target" | "from") {
    askDealt.current.add(a.id);
    const ans = a.answer;
    const b = a.body;
    if (!ans) return;
    if (ans.roll && live.current.has(a.targetId) && !live.current.playerOf(a.targetId)) live.current.addRollTo(a.targetId, ans.roll);
    // Damage that landed after the target's reactions; Magic Missile's darts when Shield didn't stop them.
    const dmgOps = (parts: { amount: number; type?: string }[], magical: boolean, fromSpell: boolean) => parts.filter((d) => d.amount > 0).map((d) => ({ type: "damage" as const, payload: { amount: d.amount, ...(d.type ? { damageType: d.type } : {}), ...(magical ? { magical: true } : {}), ...(fromSpell ? { fromSpell: true } : {}), source: a.fromId } }));
    const landing = b.kind === "damage" ? (ans.skipped ? [] : (ans.taken ?? b.parts)) : b.kind === "attack" && b.missile && ans.hit ? (b.damage ?? []) : [];
    // Magic Missile's darts: a party member nearby may step in first (Spirit Shield, Aura of the Guardian).
    if (landing.length && b.kind === "attack" && b.missile && inSession().length) {
      void (async () => {
        let parts = landing;
        const h = await runHelpers("damage", { id: a.targetId, character: { name: a.targetName } }, { what: b.what, parts, by: a.fromName });
        if (h?.use.take) {
          const to = h.use.take === "half" ? damageAfter(parts, { halve: "all" }) : parts;
          toParty(`party:${h.helperId}`, dmgOps(to, true, true).map((o) => ({ ...o, payload: { ...o.payload, ...(h.use.take === "all" ? { unreduced: true } : {}) } })), `${h.helperName}'s ${h.use.name}: ${to.reduce((n, p) => n + p.amount, 0)} damage to ${h.helperName} instead of ${a.targetName}.`);
          return;
        }
        if (h?.use.reduce || h?.use.minus) parts = damageAfter(parts, { off: (h.use.reduce ?? 0) + (h.use.minus ?? 0) });
        const ops = dmgOps(parts, true, true);
        if (!ops.length) return;
        if (by === "target") for (const o of ops) live.current.actOn(a.targetId, o.type, o.payload);
        else void live.current.partySend(a.fromId, a.targetId, ops);
      })();
    } else if (landing.length) {
      const ops = dmgOps(landing, b.kind === "damage" ? !!b.magical : true, b.kind === "damage" ? !!b.fromSpell : true);
      if (by === "target") for (const o of ops) live.current.actOn(a.targetId, o.type, o.payload);
      else void live.current.partySend(a.fromId, a.targetId, ops);
    }
    if (b.kind === "save" && !ans.countered && !ans.skipped && ans.success !== undefined) void landSave(a, by, ans, b);
    live.current.setToast({ id: Date.now(), text: describeAnswer(a, (ab) => ABILITY_NAMES[ab]), canUndo: false });
  }
  /**
   * A save's damage and effect, once it's known: a party member nearby may step in first (Spirit Shield,
   * Interception, Aura of the Guardian: then the damage goes to them, unreduced, and the spell's effect stays on
   * the target; Harm's drop to the maximum by what they took). Then it lands (or is sent).
   */
  async function landSave(a: Ask, by: "target" | "from", ans: AskAnswer, b: AskSave) {
    let parts = saveDamage(b, !!ans.success, ans.evasion);
    if (parts.some((p) => p.amount > 0) && inSession().length) {
      const h = await runHelpers("damage", { id: a.targetId, character: { name: a.targetName } }, { what: b.what, parts, by: a.fromName });
      if (h?.use.take) {
        const to = h.use.take === "half" ? damageAfter(parts, { halve: "all" }) : parts;
        const took = to.reduce((n, p) => n + p.amount, 0);
        toParty(`party:${h.helperId}`, to.filter((p) => p.amount > 0).map((p) => ({ type: "damage" as const, payload: { amount: p.amount, ...(p.type ? { damageType: p.type } : {}), ...(b.magical ? { magical: true } : {}), ...(b.spell ? { fromSpell: true } : {}), ...(h.use.take === "all" ? { unreduced: true } : {}), source: a.fromId } })), `${h.helperName}'s ${h.use.name}: ${took} damage to ${h.helperName} instead of ${a.targetName}.`);
        // The rest of the spell stays on the target: its effect, and Harm's drop by what the helper took.
        const cut = !ans.success && b.maxHpCut ? [{ type: "damage" as const, payload: { amount: 0, maxHpCut: { ...b.maxHpCut, amount: took } } }] : [];
        const rest = [...cut, ...(!ans.success ? effectOps(b) : [])];
        if (rest.length) {
          if (by === "target") for (const o of rest) live.current.actOn(a.targetId, o.type, o.payload);
          else void live.current.partySend(a.fromId, a.targetId, rest);
        }
        if (by === "from" && !ans.success && b.effect?.concentration && b.spell) live.current.actOn(a.fromId, "partyLink", { add: { target: `party:${a.targetId}`, instance: b.effect.instanceId, spell: b.spell.id, name: b.effect.name } });
        return;
      }
      if (h?.use.reduce || h?.use.minus) {
        parts = damageAfter(parts, { off: (h.use.reduce ?? 0) + (h.use.minus ?? 0) });
        live.current.setToast({ id: Date.now(), text: `${h.helperName}'s ${h.use.name} for ${a.targetName}: ${h.use.said}.`, canUndo: false });
      }
    }
    {
      const dmg = parts.filter((d) => d.amount > 0).map((d) => ({ type: "damage" as const, payload: { amount: d.amount, ...(d.type ? { damageType: d.type } : {}), ...(b.magical ? { magical: true } : {}), ...(b.spell ? { fromSpell: true } : {}), ...saveDamageRules(b, !!ans.success), source: a.fromId } }));
      const ops = [...dmg, ...(!ans.success ? effectOps(b) : [])];
      if (by === "target") {
        // Something to use on taking it (Stone's Endurance, Hellish Rebuke): a moment first, then it lands.
        const mine = live.current.selectedId === a.targetId ? live.current.sheet : undefined;
        const raw = dmg.map((o) => ({ amount: o.payload.amount, ...(o.payload.damageType ? { type: o.payload.damageType } : {}) }));
        if (mine && raw.length && damageOptions(mine, { parts: raw }).length) {
          if (!ans.success) for (const o of effectOps(b)) live.current.actOn(a.targetId, o.type, o.payload);
          setLocalDamage({ targetId: a.targetId, fromId: a.fromId, fromName: a.fromName, what: b.what, parts: raw, magical: !!b.magical, fromSpell: !!b.spell, saved: !!ans.success, rules: saveDamageRules(b, !!ans.success), deadline: Date.now() + asksLive.current.skew + 20_000 });
        } else for (const o of ops) live.current.actOn(a.targetId, o.type, o.payload);
      } else {
        if (ops.length) void live.current.partySend(a.fromId, a.targetId, ops);
        if (!ans.success && b.effect?.concentration && b.spell) live.current.actOn(a.fromId, "partyLink", { add: { target: `party:${a.targetId}`, instance: b.effect.instanceId, spell: b.spell.id, name: b.effect.name } });
      }
    }
  }
  const makeMoveRef = useRef(makeMove);
  makeMoveRef.current = makeMove;
  // The other side's time is up (and a little more): this app moves for it. The target: the save is rolled, or no
  // reaction. The attacker or caster: it lets things stand.
  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now() + asksLive.current.skew;
      for (const a of asksLive.current.asks) {
        const turn = a.turn ?? "target";
        if (a.answer || turn === "done" || now < a.deadline + ASK_GRACE_MS) continue;
        // C4: a monster's side waits for the DM, however long.
        if (turn === "target" && a.targetId.startsWith("m:")) continue;
        const key = `${a.id}:${a.seq ?? 0}`;
        if (askAuto.current.has(key)) continue;
        const mineFrom = live.current.has(a.fromId);
        const mineTarget = live.current.has(a.targetId) && !live.current.playerOf(a.targetId);
        let by: "target" | "from" | undefined;
        if (turn === "target" && mineFrom) by = "from";
        else if (turn === "from" && mineTarget) by = "target";
        else if (turn === "from" && mineFrom) by = "from";
        if (!by) continue;
        askAuto.current.add(key);
        const b = a.body;
        if (turn === "target" && b.kind === "save") {
          const sh = sheetOf(a.targetId);
          if (!sh) continue;
          const r = autoSave(sh.saves[b.ability], `${b.what}: ${ABILITY_NAMES[b.ability]} save`, b.dc);
          void makeMoveRef.current(a, "target", { kind: "save", auto: true }, { auto: true, roll: r.record, success: r.success }, by);
        } else void makeMoveRef.current(a, turn, { kind: "pass", auto: true }, { auto: true }, by);
      }
    }, 1000);
    return () => clearInterval(t);
  }, []);

  // Taking damage (entered here, or sent by a party member): an effect that can end on it (Turn Undead, Sleep,
  // Hypnotic Pattern) is named, and the player says whether it ends.
  const damageSeen = useRef<{ id: string | null; n: number }>({ id: null, n: 0 });
  useEffect(() => {
    const id = s.selectedId;
    const n = s.history.length;
    const seen = damageSeen.current;
    if (seen.id !== id || n < seen.n) {
      damageSeen.current = { id, n };
      return;
    }
    if (n === seen.n) return;
    const fresh = s.history.slice(seen.n);
    damageSeen.current = { id, n };
    // Party members' auras that matter for what just happened (resistance, Aura of Life at 0 HP, Courage, Devotion).
    askAuras(fresh.map((h) => h.op));
    // Damage that asks for a concentration save, wherever it was recorded (a party member's attack, a save's damage
    // landed here, your other device): the save is asked here, while you still hold that spell. Recent ones only
    // (not a day's worth caught up at once); several hits: the hardest one.
    {
      const now = Date.now();
      const conc = s.character?.concentration;
      // Asked once per change on this device (not again when the app is opened again).
      const recent = fresh.filter((h) => h.op.type === "damage" && now - Number(h.op.at.slice(0, 13)) < 10 * 60_000 && firstAsk(h.op.id));
      const checks = recent.flatMap((h) => (h.prompts ?? []).filter((p) => p.kind === "concentration" && !p.summon));
      const dead = recent.find((h) => !h.op.at.endsWith(`-${THIS_DEVICE}`) && (h.prompts ?? []).some((p) => p.kind === "dead"));
      if (dead) openDead(dead.prompts!.find((p) => p.kind === "dead")!.reason ?? "");
      else if (checks.length && conc) {
        const dc = Math.max(...checks.map((p) => p.dc));
        setTimeout(() => openConcentrationCheck(dc), 0);
      }
    }
    const hurt = fresh.some((h) => h.op.type === "damage" && !(h.op.payload as { companion?: string }).companion && ((h.op.payload as { amount?: number }).amount ?? 0) > 0);
    if (!hurt) return;
    const ending = (s.sheet?.effects ?? []).filter(endsOnDamage);
    if (ending.length) askEndsOnDamage(ending.map((e) => e.instanceId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.history.length, s.selectedId]);

  // N1: the DM: every character of the campaigns (and their own), as it is now, for the bar at the top and the lists.
  // Each open character's sheet is worked out once per change, not on every drawing.
  const sheetsHere = useRef(new WeakMap<Character, DerivedSheet>());
  const dmPcs = (): DmPc[] => {
    if (!isDm) return [];
    const now = live.current;
    const sheetHere = (id: string) => {
      const character = now.roster.find((r) => r.id === id)?.character;
      if (!character) return undefined;
      const sheet = sheetsHere.current.get(character) ?? derive(character, registry);
      sheetsHere.current.set(character, sheet);
      return { character, sheet };
    };
    const one = (id: string, name: string, ch: Character, sh: DerivedSheet, more: Partial<DmPc>): DmPc => ({
      id,
      name,
      campaign: "",
      active: false,
      classes: rosterLines(ch, registry).classes.split(" / ").map((x) => x.split(" · ")[0]).join(" / "),
      ...glance(ch, sh, registry),
      beside: besideOf(ch, sh, registry),
      ...more,
    });
    const out = now.party.flatMap((p) => {
      if (!p.campaign) return [];
      // One open here is shown as it is here (a change of the DM's shows at once).
      const open = sheetHere(p.id);
      return [one(p.id, open?.character.name ?? p.name, open?.character ?? p.character, open?.sheet ?? p.sheet, { campaign: p.campaign, active: p.active, ...(p.owner && (s.account.kind !== "cloud" || p.owner !== s.account.me.email) ? { owner: p.owner } : {}) })];
    });
    for (const r of now.roster) {
      if (out.some((x) => x.id === r.id)) continue;
      const sh = sheetHere(r.id);
      if (sh) out.push(one(r.id, r.name, sh.character, sh.sheet, r.player ? { owner: r.player } : {}));
    }
    return out;
  };
  const dmFights = (): DmFight[] => (isDm ? encsLive.current.encounters.map((e) => ({ campaign: e.campaign, order: e.order.flatMap((o) => (o.characterId ? [o.characterId] : [])), ...(e.turn?.startsWith("pc:") ? { turn: e.turn.slice(3) } : {}) })) : []);
  // While a fight runs, the DM's view of everyone is kept fresh (only what changed is sent).
  const fighting = isDm && encs.encounters.length > 0;
  const freshParty = useRef(s.refreshParty);
  freshParty.current = s.refreshParty;
  useEffect(() => {
    if (!fighting) return;
    freshParty.current();
    const t = setInterval(() => awake() && freshParty.current(), 5000);
    return () => clearInterval(t);
  }, [fighting]);
  // In a window on the tabletop: opened on one character, one monster or one stat block.
  const [frame, setFrame] = useState(FRAME);
  useEffect(() => {
    if (FRAME) onOpen(setFrame);
  }, []);
  const [framed, setFramed] = useState<"opening" | "open" | string>("opening");
  const online = s.account.kind === "cloud" && s.account.online;
  const openFramed = async (id: string) => {
    // One's own is here already; someone else's is fetched, for the DM.
    const err = s.has(id) && !isDm ? void s.select(id) : await s.openPlayers(id);
    if (!err) {
      setFrame((f) => (f?.open === "character" && f.id === id ? f : { open: "character", id }));
      setFramed("open");
    }
    return err;
  };
  useEffect(() => {
    if (!frame || !s.ready) return;
    if (s.account.kind !== "cloud" || s.account.signedOut) return tellTable("signed-out");
    tellTable("ready");
    if (frame.open === "character" && framed !== "open" && !isDm && !s.has(frame.id)) {
      // Theirs, on its way from their account.
      const t = setTimeout(() => setFramed("This character isn't on your account."), 12_000);
      return () => clearTimeout(t);
    }
    if (frame.open === "character" && framed !== "open") void openFramed(frame.id).then((err) => err && setFramed(err));
  }, [frame, s.ready, s.account.kind, online, s.roster.length]);
  /** Opens a companion or a summoned creature of theirs: made further down, once there's a sheet. */
  const openBeside = useRef<(ref: string) => void>();
  const beside = frame?.open === "character" && framed === "open" && s.character?.id === frame.id && !!s.sheet ? frame.beside : undefined;
  useEffect(() => {
    if (beside) openBeside.current?.(beside);
  }, [beside]);
  if (!s.ready) return null;

  if (s.account.kind === "signed-out") return <AccountGate title="Sign in again" text="Your sign-in has run out. Sign in again to get to your characters." action="Sign in" onAction={signInAgain} />;
  if (s.account.kind === "no-access") return <AccountGate title="No access yet" text={`${s.account.message} Then come back here.`} action="Use another account" onAction={signOut} />;
  if (s.moveOver && s.account.kind === "cloud") return <MoveOverScreen move={s.moveOver} online={s.account.online} email={s.account.me.email} onMove={s.doMoveOver} />;
  if (frame && (frame.open !== "character" || framed !== "open"))
    return (
      <main className="framed">
        <FxLayer school={() => undefined} />
        {frame.open === "warm" ? null : frame.open === "character" ? (
          <p className="note">{framed === "opening" ? "Opening…" : framed}</p>
        ) : !isDm ? (
          <p className="note">Only the DM opens these.</p>
        ) : frame.open === "creature" ? (
          <Monsters start={frame.id} />
        ) : (
          <DmCombat start={frame} tools={dmTools} ma={ma} openSheet={openFramed} send={s.dmSend} pc={(id) => dmPcs().find((p) => p.id === id)} />
        )}
      </main>
    );
  if (s.error && !s.character) return <p style={{ padding: 16 }}>{s.error}</p>;
  if (!s.character || !s.sheet) return <Welcome create={s.create} readImport={s.readImport} deleted={s.deleted} restore={s.restore} purge={s.purge} account={s.account} sync={s.syncNow} openCharacter={s.openPlayers} dmPcs={dmPcs} dmFights={dmFights} inbox={inbox} dmSend={s.dmSend} dmTools={dmTools} readers={liveReaders(s.roster, s.sheetOf)} encounters={isDm ? encs.encounters : []} ma={ma} />;

  const { character: c, sheet } = s;

  /**
   * Checks what the player is about to do against the turn's rules. With no
   * problems it goes ahead at once; otherwise it lists them and offers
   * "Use anyway". It never blocks. `back` reopens the panel the warning
   * replaced: cancelled, or after going ahead.
   */
  const guard = (intent: TurnIntent, proceed0: () => void, back?: { cancelled?: () => void; done?: () => void }): boolean => {
    const cur = live.current;
    const warnings = cur.character && cur.sheet ? turnWarnings(cur.character, cur.sheet, intent) : [];
    // Witch Bolt: in combat, your action for anything but its beam ends the spell (PHB p. 289).
    const bolt = witchBoltEnds(intent);
    if (bolt) warnings.push(`Witch Bolt ends if you use your action for anything else: ${intent.name} ends it.`);
    const proceed = () => {
      proceed0();
      if (bolt) endWitchBolt(bolt);
    };
    if (!warnings.length) {
      proceed();
      return true;
    }
    open(intent.name, () => (
      <>
        <p className="sub-head">Before you do that</p>
        <ul className="warn-list">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
        <div className="big-actions">
          <button className="big" onClick={() => (back?.cancelled ? back.cancelled() : close())}>
            Cancel
          </button>
          <button
            className="big primary"
            onClick={() => {
              proceed();
              // What goes ahead opens its own next panel (the roll) or closes; only `done` reopens one.
              if (back?.done) back.done();
            }}
          >
            Use anyway
          </button>
        </div>
      </>
    ));
    return false;
  };
  /** Witch Bolt on you (your casting, in combat) that this action would end: the effect, when it would. */
  function witchBoltEnds(intent: TurnIntent) {
    const ch = live.current.character;
    if (!ch?.combat || intent.economy !== "action" || intent.actionId === "witch-bolt-again" || intent.name === "Witch Bolt") return undefined;
    return ch.effects.find((e) => e.effect === "effect:witch-bolt");
  }
  function endWitchBolt(e: Character["effects"][number]) {
    const cur = live.current;
    if (cur.character?.concentration?.spell === "spell:witch-bolt") cur.act("endConcentration", {}, "Witch Bolt ends: your action went to something else.");
    if (cur.character?.effects.some((x) => x.id === e.id)) cur.act("removeEffect", { instanceId: e.id }, "Witch Bolt ends: your action went to something else.");
  }
  const hpNow = Math.min(c.hp.current, sheet.hpMax.total);
  const grey = greyLevel(c);
  const openChoices = buildItems(c, registry).filter((i) => !i.done).length;
  const hpPct = Math.round((hpNow / sheet.hpMax.total) * 100);
  // From character level 10: the race's crest round the HP box and the name.
  const crest = crestFor(c, registry.find(c.race, "race")?.name) ?? (glimpse ? raceCrest(c, registry.find(c.race, "race")?.name) : undefined);
  // A glimpse after a natural 20 (below level 10): it fades in and out, and plays again on the next one.
  const crestKey = crest && glimpse ? `glimpse-${glimpse}` : "crest";

  /** Your shield guardian, bound to you while you wear its Master's Amulet (and it's here, with hit points). */
  const boundGuardian = () => {
    const ch = live.current.character;
    const g = live.current.sheet?.companions.find((x) => x.custom?.from === "creature:shield-guardian" && x.form);
    if (!ch || !g || !ch.inventory.some((i) => i.item === "item:masters-amulet" && i.equipped)) return undefined;
    const st = ch.companions[g.id];
    if (st?.away || st?.hp?.current === 0) return undefined;
    return g;
  };
  const openHp = () =>
    open("Hit points", () => (
      <HpPad
        sourceToggles={!!live.current.sheet?.rules.heavyArmorMaster}
        spellToggle={!!live.current.sheet?.defenses.resist.includes("spells")}
        {...(boundGuardian() ? { boundTo: boundGuardian()!.name } : {})}
        rangedToggle={!!live.current.sheet?.defenses.resist.includes("ranged")}
        magicalAll={!!(live.current.sheet?.defenses.resist.includes("nonmagical") || live.current.sheet?.defenses.immune.includes("nonmagical"))}
        {...(live.current.sheet?.actions.some((a) => a.id === "uncanny-dodge") ? { halveWith: "Uncanny Dodge" } : {})}
        {...(() => {
          // Wearing another warlock's talisman, with Rebuke of the Talisman: an attack's hit asks them for their reaction.
          const ch = live.current.character;
          const w = ch ? rebukerFor(ch) : undefined;
          return w ? { hitToggle: `an attack hit me (ask ${w.character.name}: Rebuke of the Talisman)` } : {};
        })()}
        onDamage={(amountIn, type, src) => {
          if (src?.hit && live.current.character) askRebuke(live.current.character, undefined, "an attack", amountIn);
          // Uncanny Dodge: an attack you can see, halved, for your reaction.
          let amount = amountIn;
          if (src?.halved) {
            amount = Math.floor(amountIn / 2);
            live.current.act("useAction", { action: "uncanny-dodge" }, `Uncanny Dodge: ${amountIn} halved to ${amount}.`);
          }
          const magical = !!src?.magical;
          const fromSpell = !!src?.spell;
          const bound = !!src?.bound;
          const ranged = !!src?.ranged;
          // Durable: offer a Hit Die to soak the damage first (a reaction, before resistances).
          const sh = live.current.sheet;
          const ch = live.current.character;
          const diceLeft = sh?.hitDice.filter((h) => h.total - h.used > 0) ?? [];
          const reactionFree = !ch?.combat || (ch.combat.reaction ?? 0) < 1;
          if (sh?.rules.durable && diceLeft.length && reactionFree && amount > 0) return openDurable(amount, type, magical, fromSpell, bound, ranged);
          // Absorb Elements: elemental damage, and a way to cast it (a slot, or an object holding it).
          if (sh && type && ELEMENTS.includes(type) && reactionFree && amount > 0 && castLevels(sh, "spell:absorb-elements").length) return openAbsorb(amount, type, magical, fromSpell, bound, ranged);
          takeDamage(amount, type, magical, fromSpell, bound, ranged);
        }}
        onHeal={(amount) => {
          s.act("heal", { amount }, `Healed ${amount}.`);
          close();
        }}
        onTemp={(amount) => {
          s.act("setTempHp", { amount }, amount ? `${amount} temporary HP.` : "Temporary HP removed.");
          close();
        }}
        onSet={(n) => {
          const was = live.current.character?.hp.current ?? 0;
          s.act("setHp", { current: n }, `Hit points set to ${n} (were ${was}).`);
          close();
        }}
        {...(live.current.sheet ? { max: live.current.sheet.hpMax.total } : {})}
        temp={live.current.character?.hp.temp ?? 0}
        below={
          live.current.character && live.current.sheet ? <MaxHpPanel character={live.current.character} sheet={live.current.sheet} reg={registry} act={live.current.act} /> : null
        }
      />
    ));

  /**
   * Damage that would drop you to 0 without killing you outright, with
   * Relentless Endurance left: ask first, then record the damage once with the
   * answer in it (so a replay never asks again, and two taps can't record it twice).
   */
  /**
   * Before damage that would drop you to 0 is recorded: Strength of the Grave (a Charisma save) and
   * Relentless Endurance, each only when it would actually help. A failed save can still be followed
   * by Relentless Endurance. `go` records the damage with what was chosen.
   */
  const withZeroHp = (payload: { amount: number; damageType?: string; magical?: true; fromSpell?: true }, go: (extra: ZeroHpChoice) => void) => {
    const ch = live.current.character;
    const o = ch ? zeroHpOptions(ch, payload, registry) : { relentless: false };
    if (!o.grave && !o.relentless && !o.rage) return go({});
    let answered = false;
    const finish = (extra: ZeroHpChoice) => {
      if (answered) return;
      answered = true;
      go(extra);
    };
    const askRelentless = (extra: ZeroHpChoice) => {
      if (!o.relentless) return finish(extra);
      // Relentless Endurance, or Undying Sentinel (Oath of the Ancients): whichever has its use left.
      const r = ["relentless-endurance", "undying-sentinel"].map((id) => live.current.sheet?.resources.find((x) => x.id === id)).find((x) => x && x.remaining > 0);
      const name = r?.name ?? "Relentless Endurance";
      open(`${name}?`, () => (
        <Confirm
          question={`${payload.amount} damage drops you to 0 hit points. Use ${name} to drop to 1 instead?`}
          detail="Once per long rest. Not used: you fall unconscious and make death saves."
          no="No, drop to 0"
          yes="Yes, drop to 1"
          onNo={() => finish(extra)}
          onYes={() => finish({ ...extra, relentless: true })}
        />
      ));
    };
    /** A saving throw against a DC, then what follows with its result. */
    const saveThen = (title: string, ability: "cha" | "con", dc: number, dcLabel: string, then: (result: { saved: boolean; total?: number }) => void) => {
      let total: number | undefined;
      open(`${title}: DC ${dc}`, () => (
        <Composer
          title={title}
          base={live.current.sheet!.saves[ability]}
          dc={dc}
          dcLabel={dcLabel}
          afterRoll={afterRollFor()}
          saveRoll
          onOptionsUsed={recordOptions}
          onSpend={spendTicked}
          physical={live.current.character?.settings.physicalDice ?? true}
          onPhysicalChange={setPhysicalDice}
          onRolled={(r) => {
            total = r.total;
            live.current.addRoll(r);
          }}
          onCheck={(passed) => {
            const result = { saved: passed, ...(total !== undefined ? { total } : {}) };
            // A moment to see the roll, then the damage is recorded with its result.
            setTimeout(() => then(result), 1100);
          }}
        />
      ));
    };
    // Relentless Rage (while raging): a Constitution save; on a failure Relentless Endurance can still be used.
    const askRage = (extra: ZeroHpChoice) => {
      const rage = o.rage;
      if (!rage) return askRelentless(extra);
      open("Relentless Rage?", () => (
        <Choose
          question={`${payload.amount} damage drops you to 0 hit points while you're raging. Relentless Rage: a Constitution saving throw, DC ${rage.dc}. On a success you drop to 1 instead.`}
          detail="The DC goes up by 5 each time you use it, and back to 10 after a short or long rest."
          options={[
            { label: `Roll the Constitution save (DC ${rage.dc})`, onPick: () => saveThen("Relentless Rage", "con", rage.dc, "Constitution saving throw", (r) => (r.saved ? finish({ ...extra, rage: r }) : askRelentless({ ...extra, rage: r }))) },
            { label: "Don't use it", onPick: () => askRelentless(extra) },
          ]}
        />
      ));
    };
    const grave = o.grave;
    if (!grave) return askRage({});
    const rollSave = () => {
      let total: number | undefined;
      open(`Strength of the Grave: DC ${grave.dc}`, () => (
        <Composer
          title="Strength of the Grave"
          base={live.current.sheet!.saves.cha}
          dc={grave.dc}
          dcLabel="Charisma saving throw"
          onOptionsUsed={recordOptions}
          onSpend={spendTicked}
          physical={live.current.character?.settings.physicalDice ?? true}
          onPhysicalChange={setPhysicalDice}
          onRolled={(r) => {
            total = r.total;
            live.current.addRoll(r);
          }}
          onCheck={(passed) => {
            const result = { saved: passed, ...(total !== undefined ? { total } : {}) };
            // A moment to see the roll, then the damage is recorded with its result.
            setTimeout(() => (passed ? finish({ grave: result }) : askRage({ grave: result })), 1100);
          }}
        />
      ));
    };
    open("Strength of the Grave?", () => (
      <Choose
        question={`${payload.amount} damage drops you to 0 hit points. Strength of the Grave: a Charisma saving throw, DC ${grave.dc} (5 + the damage taken). On a success you drop to 1 instead.`}
        detail="Not against a critical hit or radiant damage. It's used up only when the save succeeds, then not again until a long rest."
        options={[
          { label: `Roll the Charisma save (DC ${grave.dc})`, onPick: rollSave },
          { label: "It was a critical hit: can't use it", onPick: () => askRage({ grave: { saved: false, crit: true } }) },
          { label: "Don't use it", onPick: () => askRage({}) },
        ]}
      />
    ));
  };

  /**
   * A use that comes back only after days (Divine Intervention after a success: 7; Charm of Sunlight: 10):
   * a note in the Backstory with the session, the in-world date and the day it can be used again.
   */
  const noteEveryDays = (a: ActionResult, rolled?: number) => {
    const note = everyDaysNote(a, rolled, live.current.character?.story);
    if (note) return void live.current.act("addNote", note, `${a.name}: noted in your Backstory (next in ${a.everyDays} days).`);
    // Something that lasts days (Theros: 1d10 days; Blackrazor's 24 hours): when it ends, in the Backstory too.
    const eff = a.selfEffect ? effReg().find(a.selfEffect, "effect") : undefined;
    const days = actionDays(a, rolled, eff?.minutes);
    if (days) live.current.act("addNote", lastsDaysNote(a.name, days, live.current.character?.story, "used"), `${a.name}: noted in your Backstory (${days} day${days === 1 ? "" : "s"}).`);
  };
  /** A spell that lasts a day or more (Gentle Repose: 10 days; Water Breathing: 24 hours): a note with the day it ends. */
  const noteSpellDays = (name: string, duration: string | undefined) => {
    const days = spellDays(duration);
    if (days) live.current.act("addNote", lastsDaysNote(name, days, live.current.character?.story), `${name}: noted in your Backstory (${days} day${days === 1 ? "" : "s"}).`);
  };
  /**
   * Divine Intervention: the player says when (session and day, on any of the calendars) for its Backstory
   * note, then the rest of the use goes on.
   */
  const INTERVENTIONS = new Set(["divine-intervention", "divine-intervention-sure"]);
  const askIntervention = (a: ActionResult, rolled: number | undefined, then: () => void) => {
    const story = live.current.character?.story;
    if (!story) return then();
    const answered = a.everyDaysIfRollAtMost === undefined || (rolled !== undefined && rolled <= a.everyDaysIfRollAtMost);
    open(a.name, () => (
      <UsedWhenPanel
        name={a.name}
        story={story}
        detail={answered ? `Your deity answered${rolled !== undefined ? ` (${rolled})` : ""}: not again for ${a.everyDays ?? 7} days.` : `No answer (${rolled}): it can be tried again after a long rest.`}
        onSkip={then}
        onSave={(w) => {
          live.current.act(
            "addNote",
            interventionNote({ name: a.name, session: w.session, minutes: w.minutes, kind: w.kind, ...(w.kind === "custom" && story.calendar.custom ? { custom: story.calendar.custom } : {}), ...(rolled !== undefined ? { rolled } : {}), answered, ...(a.everyDays ? { days: a.everyDays } : {}), story }),
            `${a.name}: noted in your Backstory.`,
          );
          then();
        }}
      />
    ));
  };

  /** Sending's message: written after the cast, saved as a note (with the session and in-world date), the words sent off. */
  /** Wish: duplicate a spell (it's on your Spells tab for now, at will), or wish for something else (its stress, 2d4 days rolled). */
  const openWish = () =>
    open("Wish", () => (
      <WishPanel
        registry={registry}
        onDuplicate={(spell) => {
          live.current.act("addEffect", { instanceId: crypto.randomUUID(), effect: "effect:wish-duplicate", choice: spell, rounds: 1 }, `Wish: ${registry.find(spell, "spell")?.name ?? spell}, cast it from your Spells.`);
          // Its card, once the sheet has it.
          const show = (tries: number) => {
            const sp = live.current.sheet?.spells.find((x) => x.id === spell);
            if (sp) return openSpell(sp);
            if (tries > 0) setTimeout(() => show(tries - 1), 60);
            else close();
          };
          show(10);
        }}
        onOther={() => {
          void rollOrThrow("2d4", true, undefined, { source: "Wish" }).then((r) => {
            live.current.act("addEffect", { instanceId: crypto.randomUUID(), effect: "effect:wish-stress", minutes: r.total * 1440 }, `Wish's stress: Strength 3 for ${r.total} days; necrotic damage for each spell you cast until a long rest.`);
            live.current.act("addNote", lastsDaysNote("Wish's stress", r.total, live.current.character?.story, "began"), `Wish's stress: noted in your Backstory.`);
            close();
          });
        }}
      />
    ));

  const openSending = () =>
    open("Sending", () => (
      <SendingPanel
        onSkip={close}
        onSend={(to, text) => {
          const ch = live.current.character;
          const cal = ch?.story.calendar;
          live.current.act(
            "addNote",
            {
              ...sendingNote(to, text),
              category: "blue",
              pinned: false,
              ...(ch?.story.session !== undefined ? { session: ch.story.session } : {}),
              ...(cal ? { gameDate: formatWorld(cal.minutes, cal.kind, cal.custom), gameMinutes: cal.minutes } : {}),
            },
            "Words sent: saved in your notes.",
          );
          playFx({ kind: "sending", words: text.trim().split(/\s+/).filter(Boolean).slice(0, 40) });
          close();
        }}
      />
    ));

  /** Someone's Sending reached you: the words you heard and your answer, saved as a note; theirs arrive, yours go off. */
  const openSendingReceived = () =>
    open("A Sending to you", () => (
      <SendingReceivedPanel
        onSkip={close}
        onSave={(from, text, reply) => {
          const ch = live.current.character;
          const cal = ch?.story.calendar;
          live.current.act(
            "addNote",
            {
              ...receivedNote(from, text, reply),
              category: "blue",
              pinned: false,
              ...(ch?.story.session !== undefined ? { session: ch.story.session } : {}),
              ...(cal ? { gameDate: formatWorld(cal.minutes, cal.kind, cal.custom), gameMinutes: cal.minutes } : {}),
            },
            reply.trim() ? "A Sending and your answer: saved in your notes." : "A Sending to you: saved in your notes.",
          );
          const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).slice(0, 40);
          playFx({ kind: "sending", words: words(text), incoming: true });
          // Your answer goes off once theirs has arrived.
          if (reply.trim()) setTimeout(() => playFx({ kind: "sending", words: words(reply) }), Math.min(3400, 1600 + words(text).length * 60) + 200);
          close();
        }}
      />
    ));

  /** Effects on you that make you charmed or frightened (the condition, or a spell or feature that includes it). */
  const charmOrFright = () =>
    (live.current.sheet?.effects ?? []).filter((e) => {
      if (e.id === "condition:charmed" || e.id === "condition:frightened") return true;
      const def = registry.find(e.id, "effect") as { includes?: string[] } | undefined;
      return !!def?.includes?.some((x) => x === "condition:charmed" || x === "condition:frightened");
    });

  /**
   * Twilight Sanctuary for another creature ending its turn in the sphere: its temporary HP (the end-of-turn
   * action, given to it), or one charm or fright on it ending (companions and summoned creatures the app tracks).
   */
  function openTwilightOther() {
    const a = live.current.sheet?.actions.find((x) => x.id === "twilight-sanctuary-turn");
    const charmish = (id: string) => {
      if (id === "condition:charmed" || id === "condition:frightened") return true;
      const def = registry.find(id, "effect") as { includes?: string[] } | undefined;
      return !!def?.includes?.some((x) => x === "condition:charmed" || x === "condition:frightened");
    };
    /** Ending a charm or fright on another creature: on a companion or summoned creature that has it, it comes off; anyone else tracks it on their own sheet. */
    const endOn = (what: "charmed" | "frightened") => {
      const others = allTargets().filter((t) => t.kind !== "me");
      const hits = others.flatMap((t) => t.effects.filter((e) => charmish(e) && (e === `condition:${what}` || (registry.find(e, "effect") as { includes?: string[] } | undefined)?.includes?.includes(`condition:${what}`))).map((e) => ({ t, e })));
      const word = what === "charmed" ? "charm" : "fright";
      const someone = () => {
        live.current.setToast({ id: Date.now(), text: `Twilight Sanctuary: one ${word} on that creature ends (they take it off their own sheet).`, canUndo: false });
        close();
      };
      if (!hits.length) return someone();
      open(`End a ${word}`, () => (
        <>
          <p className="note">On which creature?</p>
          <div className="group">
            {hits.map(({ t, e }) => (
              <button
                key={`${t.id}-${e}`}
                className="row"
                onClick={() => {
                  const name = registry.find(e, "effect")?.name ?? e;
                  if (t.kind === "party") toParty(t.id, partyEffects(t.id, e).slice(0, 1).map((x) => ({ type: "removeEffect" as const, payload: { instanceId: x.id } })), `Twilight Sanctuary: ${name} ends on ${t.name}.`);
                  else if (t.kind === "companion") live.current.act("companionEffect", { companion: t.id, effect: e, add: false }, `Twilight Sanctuary: ${name} ends on ${t.name}.`);
                  else live.current.act("summonEffect", { id: t.id.slice(7), effect: e, add: false }, `Twilight Sanctuary: ${name} ends on ${t.name}.`);
                  close();
                }}
              >
                <div className="row-main">
                  <div className="row-title">{t.name}</div>
                  <div className="row-sub">{registry.find(e, "effect")?.name ?? e}</div>
                </div>
              </button>
            ))}
            <button className="row" onClick={someone}>
              <div className="row-main">
                <div className="row-title">Someone else</div>
                <div className="row-sub">They take it off their own sheet</div>
              </div>
            </button>
          </div>
        </>
      ));
    };
    open("Twilight Sanctuary: another creature", () => {
      return (
        <>
          <p className="note">A creature of your choice ended its turn in your sphere. Grant it one benefit.</p>
          <div className="group">
            {a && (
              <button className="row" onClick={() => sub(() => openFeature(a, undefined, undefined, "other"))}>
                <div className="row-main">
                  <div className="row-title">Temporary hit points</div>
                  <div className="row-sub">{a.tempHp?.text ?? "1d6 + your cleric level"}: pick who on the next screen</div>
                </div>
              </button>
            )}
            <button className="row" onClick={() => endOn("charmed")}>
              <div className="row-main">
                <div className="row-title">End a charm on it</div>
                <div className="row-sub">One effect causing it to be charmed</div>
              </div>
            </button>
            <button className="row" onClick={() => endOn("frightened")}>
              <div className="row-main">
                <div className="row-title">End a fright on it</div>
                <div className="row-sub">One effect causing it to be frightened</div>
              </div>
            </button>
          </div>
        </>
      );
    });
  }

  /** Twilight Sanctuary at the end of your turn: 1d6 + cleric level temporary HP, or end one charm or fright on you. */
  twilightTurn.current = () => openTwilightTurn();
  turnEffects.current = (when) => {
    const due = (live.current.sheet?.effects ?? []).filter((x) => x.turn && x.turn.when === when);
    if (due.length) openTurnEffects(when, due.map((x) => x.instanceId), true);
  };

  /** Roll an effect's damage to you (yours or the app's dice), then take it. `half`: halved (a save made). */
  const effectDamage = (name: string, dice: string, type: string, half: boolean, then: () => void) => {
    const take = (n: number) => {
      const amount = half ? Math.floor(n / 2) : n;
      takeDamage(amount, type, true, true);
      live.current.setToast({ id: Date.now(), text: `${name}: ${amount} ${type} damage${half ? ` (half of ${n})` : ""}.`, canUndo: false });
      then();
    };
    if (live.current.character?.settings.physicalDice ?? true)
      return push(`${name}: ${dice} ${type}`, () => (
        <>
          <p className="note">Roll {dice} and enter the total{half ? " (it's halved)" : ""}.</p>
          <TotalPad onDone={(n) => {
            close();
            take(n);
          }} />
        </>
      ));
    void rollOrThrow(dice, true, `${name}: ${type}`).then((r) => take(r.total));
  };

  /**
   * What just happened, against the party's auras you may be inside: damage of a type one resists (Aura of Life:
   * necrotic, Aura of Purity: poison, Aura of Warding: from spells) gives half of it back; at 0 HP when your turn
   * starts, Aura of Life gives 1 HP; frightened or charmed in Aura of Courage or Devotion ends at once. Each asks first.
   */
  function askAuras(ops: { type: string; payload: unknown }[]) {
    const auras = myAuras();
    if (!auras.length) return;
    const sh = live.current.sheet;
    const ch = live.current.character;
    if (!sh || !ch) return;
    const asks: { question: string; detail: string; yes: string; run: () => void }[] = [];
    for (const op of ops) {
      if (op.type === "damage") {
        const p = op.payload as { amount?: number; damageType?: string; fromSpell?: boolean; companion?: string };
        if (p.companion || !p.amount) continue;
        // Already resisted on your own sheet: nothing more.
        if (p.damageType && sh.defenses.resist.includes(p.damageType)) continue;
        const a = auras.find((x) => x.resist?.some((r) => (r === "spells" ? !!p.fromSpell : r === p.damageType)));
        if (!a) continue;
        const back = p.amount - Math.floor(p.amount / 2);
        asks.push({
          question: `You took ${p.amount}${p.damageType ? ` ${p.damageType}` : ""} damage. Are you within ${a.feet} ft of ${a.fromName}?`,
          detail: `${a.fromName}'s ${a.name}: ${a.note ?? "resistance"}. Resistance halves it: ${back} back.`,
          yes: `Yes: ${back} back`,
          run: () => live.current.act("heal", { amount: back }, `${a.fromName}'s ${a.name}: resistance, ${back} back.`),
        });
      }
      if (op.type === "startTurn" && ch.hp.current === 0) {
        const a = auras.find((x) => x.regain1);
        if (a)
          asks.push({
            question: `At 0 hit points as your turn starts. Are you within ${a.feet} ft of ${a.fromName}?`,
            detail: `${a.fromName}'s ${a.name}: you regain 1 hit point.`,
            yes: "Yes: 1 hit point",
            run: () => live.current.act("heal", { amount: 1 }, `${a.fromName}'s ${a.name}: 1 hit point.`),
          });
      }
      if (op.type === "addEffect") {
        const p = op.payload as { instanceId: string; effect: string; custom?: { includes?: string[] } };
        const def = p.effect === "custom" ? undefined : (registry.find(registry.effectId(p.effect), "effect") as { includes?: string[] } | undefined);
        const conds = [p.effect, ...(def?.includes ?? []), ...(p.custom?.includes ?? [])];
        for (const a of auras.filter((x) => x.blocks && conds.includes(`condition:${x.blocks}`)))
          asks.push({
            question: `You'd be ${a.blocks}. Are you within ${a.feet} ft of ${a.fromName}?`,
            detail: `${a.fromName}'s ${a.name}: ${a.note}.`,
            yes: `Yes: not ${a.blocks}`,
            run: () => live.current.act("removeEffect", { instanceId: p.instanceId }, `${a.fromName}'s ${a.name}: you aren't ${a.blocks}.`),
          });
      }
    }
    const next = (i: number): void => {
      const q = asks[i];
      if (!q) return;
      push("Party aura", () => (
        <Choose
          question={q.question}
          detail={q.detail}
          options={[
            { label: q.yes, onPick: () => (q.run(), back(), next(i + 1)) },
            { label: "No, I'm not", onPick: () => (back(), next(i + 1)) },
          ]}
        />
      ));
    };
    next(0);
  }

  /** You took damage: for each effect that can end on it, its text, and whether it ends. */
  function askEndsOnDamage(ids: string[]): void {
    const [first, ...rest] = ids;
    const e = live.current.sheet?.effects.find((x) => x.instanceId === first);
    if (!e) return rest.length ? askEndsOnDamage(rest) : undefined;
    const next = () => (rest.length ? askEndsOnDamage(rest) : close());
    push(e.name, () => (
      <Choose
        question={`You took damage: does ${e.name} end?`}
        detail={[e.summary, ...e.reminders].filter(Boolean).join(" ")}
        options={[
          { label: `Yes, ${e.name} ends`, onPick: () => (live.current.act("removeEffect", { instanceId: e.instanceId }, `${e.name} ends: you took damage.`), next()) },
          { label: "No, it goes on", onPick: next },
        ]}
      />
    ));
  }

  /** A repeat save against a party member's spell (Hold Person): a notice to that caster, while the campaign is in session. */
  function tellCaster(from: string | undefined, name: string, ability: Ability | undefined, saved: boolean, ends: boolean | undefined, n?: number) {
    const ch = live.current.character;
    if (!ch || !from) return;
    const caster = inSession().find((p) => from.startsWith(`${p.character.name}'s`));
    if (!caster) return;
    const text = `${ch.name}: ${ability ? `${ABILITY_NAMES[ability]} save` : "save"}${n !== undefined ? ` ${n}` : ""} against your ${name}, ${saved ? "succeeded" : "failed"}${ends ? `: ${name} ends` : saved ? "" : `: ${name} goes on`}.`;
    void asksLive.current.create(ch.id, caster.id, { kind: "notice", what: name, text });
  }

  /**
   * What effects on you ask on your turn: a save (with the caster's DC, typed once and kept) that ends them or decides
   * their damage, damage to take, or both. Each is rolled, skipped, or ended by hand; done ones drop off the list.
   */
  function openTurnEffects(when: "start" | "end" | "caster", ids: string[], stack = false) {
    const show = stack ? push : open;
    show(when === "start" ? "Start of your turn" : when === "end" ? "End of your turn" : "Effect", () => {
      const list = (live.current.sheet?.effects ?? []).filter((x) => ids.includes(x.instanceId) && x.turn);
      if (!list.length) return <p className="note">Nothing more to do.</p>;
      const left = (id: string) => ids.filter((x) => x !== id);
      const reopen = (id: string) => {
        close();
        const rest = left(id).filter((x) => live.current.sheet?.effects.some((y) => y.instanceId === x));
        if (rest.length) openTurnEffects(when, rest, true);
      };
      return (
        <>
          {list.map((x) => {
            const t = x.turn!;
            // My own spell, and I'm in it: my own DC.
            const own = !x.turn!.dc && live.current.character?.concentration?.spell === x.id.replace(/^effect:/, "spell:") ? Math.max(0, ...live.current.sheet!.spellcasting.map((c) => c.saveDc.total)) || undefined : undefined;
            const ab = t.save?.ability;
            const ended = () => {
              live.current.act("removeEffect", { instanceId: x.instanceId }, `${x.name} ends.`);
            };
            const afterDamage = () => {
              if (t.once) ended();
              reopen(x.instanceId);
            };
            const decide = (saved: boolean, n?: number) => {
              // Their spell (from a party member): the caster hears how the save went.
              if (t.save) tellCaster(x.from, x.name, t.save.ability, saved, t.save.ends && saved, n);
              // Counted saves (Contagion, Flesh to Stone): three of a kind decides.
              if (t.save?.tally) {
                const r = tallySave(live.current.act, x, saved);
                if (r.pick?.length)
                  return push(x.name, () => (
                    <Choose
                      question={`${t.save!.tally!.failText ?? "Three failures."} Which one?`}
                      options={r.pick!.map((p) => ({ label: p, onPick: () => (live.current.act("updateEffect", { instanceId: x.instanceId, choice: p, saves: null }, `${x.name}: ${p}.`), close(), reopen(x.instanceId)) }))}
                    />
                  ));
                return reopen(x.instanceId);
              }
              if (saved && t.save?.ends) ended();
              else if (t.save && !t.damage) live.current.setToast({ id: Date.now(), text: `${x.name}: ${saved ? "it succeeded" : "it failed"}${t.save.ends ? ", it goes on" : ""}.`, canUndo: false });
              if (t.damage && (!saved || (!t.damage.onFail && !t.save?.ends) || t.damage.half)) {
                if (saved && t.damage.onFail) return reopen(x.instanceId);
                return effectDamage(x.name, t.damage.dice, t.damage.type, saved && !!t.damage.half, () => reopen(x.instanceId));
              }
              reopen(x.instanceId);
            };
            const rollSave = () => {
              if (!ab) return;
              const base = t.save?.check ? live.current.sheet!.abilityChecks?.[ab] : live.current.sheet!.saves[ab];
              if (!base) return;
              openRoll(`${x.name}: ${ABILITY_NAMES[ab]} ${t.save?.check ? "check" : "save"}`, base, undefined, {
                ...(x.turn?.dc ?? own ? { dc: x.turn?.dc ?? own! } : {}),
                onTotal: (n) => {
                  const dc = live.current.sheet?.effects.find((y) => y.instanceId === x.instanceId)?.turn?.dc ?? own;
                  // With the DC known the app decides; without it, the player says.
                  setTimeout(() => {
                    if (dc) decide(n >= dc, n);
                    else
                      push(x.name, () => (
                        <Choose
                          question={`${n}: did it succeed?`}
                          options={[
                            { label: "Yes, it succeeded", onPick: () => (close(), decide(true)) },
                            { label: "No, it failed", onPick: () => (close(), decide(false)) },
                          ]}
                        />
                      ));
                  }, 1200);
                },
              });
            };
            return (
              <div className="group turn-effect" key={x.instanceId}>
                <div className="row">
                  <div className="row-main">
                    <div className="row-title">{x.name}</div>
                    <div className="row-sub">
                      {[
                        t.save ? `${ABILITY_NAMES[t.save.ability]} ${t.save.check ? "check" : "save"}${t.save.ends ? ": a success ends it" : ""}` : "",
                        t.damage ? `${t.damage.dice} ${t.damage.type}${t.damage.onFail ? " on a failure" : t.damage.half ? ", half on a success" : ""}` : "",
                        t.save?.note ?? "",
                        t.save?.tally ? `Counted: ${t.saves?.ok ?? 0} of ${t.save.tally.need} successes, ${t.saves?.fail ?? 0} of ${t.save.tally.need} failures` : "",
                        t.damage?.note ?? "",
                      ]
                        .filter(Boolean)
                        .join(". ")}
                    </div>
                  </div>
                </div>
                {t.save && (
                  <NumberStep
                    label="The caster's DC"
                    sub={x.turn?.dc ? "kept on the tag" : own ? "your own spell's" : "type it once; it's kept"}
                    value={x.turn?.dc ?? own ?? 0}
                    min={0}
                    max={40}
                    onChange={(n) => live.current.act("updateEffect", { instanceId: x.instanceId, dc: n }, n ? `${x.name}: DC ${n}.` : `${x.name}: DC forgotten.`)}
                  />
                )}
                <div className="confirm" style={{ padding: 8 }}>
                  {t.save ? (
                    <button className="big primary" onClick={rollSave}>
                      Roll the {t.save.check ? "check" : "save"}
                    </button>
                  ) : t.damage ? (
                    <button className="big primary" onClick={() => effectDamage(x.name, t.damage!.dice, t.damage!.type, false, afterDamage)}>
                      Take {t.damage.dice} {t.damage.type}
                    </button>
                  ) : null}
                  <button className="big" onClick={() => reopen(x.instanceId)}>
                    Not this time
                  </button>
                </div>
              </div>
            );
          })}
        </>
      );
    });
  }
  function openTwilightTurn() {
    const a = live.current.sheet?.actions.find((x) => x.id === "twilight-sanctuary-turn");
    open("Twilight Sanctuary", () => {
      const ending = charmOrFright();
      return (
        <>
          <p className="note">Your turn ends in your twilight sphere. Choose one benefit for yourself.</p>
          <div className="group">
            {a && (
              <button className="row" onClick={() => sub(() => openFeature(a, undefined, undefined, "me"))}>
                <div className="row-main">
                  <div className="row-title">Temporary hit points</div>
                  <div className="row-sub">{a.tempHp?.text ?? "1d6 + your cleric level"} (they don't stack: the higher stays)</div>
                </div>
              </button>
            )}
            {ending.map((e) => (
              <button
                key={e.instanceId}
                className="row"
                onClick={() => {
                  live.current.act("removeEffect", { instanceId: e.instanceId }, `Twilight Sanctuary: ${e.name} ends.`);
                  close();
                }}
              >
                <div className="row-main">
                  <div className="row-title">End {e.name}</div>
                  <div className="row-sub">{e.from ? `from ${e.from}` : "the charm or fright on you"}</div>
                </div>
              </button>
            ))}
          </div>
          {!ending.length && <p className="note">Nothing charms or frightens you now, so there's no effect to end.</p>}
          <button className="link" onClick={close}>
            Nothing this turn
          </button>
        </>
      );
    });
  }

  /** Damage to the character, then what it leads to: a concentration save, or instant death. */
  /** Elemental damage you're about to take: Absorb Elements first (its resistance counts on this damage), or take it as it is. */
  const openAbsorb = (amount: number, type: string, magical?: boolean, fromSpell?: boolean, bound?: boolean, ranged?: boolean) =>
    open("Absorb Elements?", () => (
      <>
        <p className="note">
          {amount} {type} damage is about to land. Absorb Elements (your reaction) gives you resistance to {type} now, so it counts on this damage, until the start of your next turn; and 1d6 {type} on your first melee hit next turn.
        </p>
        <div className="choice-grid">
          {wayChoices(castLevels(live.current.sheet!, "spell:absorb-elements")).map((w) => (
            <button
              key={w.list}
              className="tag use"
              onClick={() => {
                castReaction((t, p, said) => live.current.act(t, p, said ?? "Absorb Elements."), live.current.sheet!, "spell:absorb-elements", w, type);
                takeDamage(amount, type, magical, fromSpell, bound, ranged);
              }}
            >
              Absorb Elements
              <small>{w.label}</small>
            </button>
          ))}
        </div>
        <button className="big wide" onClick={() => takeDamage(amount, type, magical, fromSpell, bound, ranged)}>
          No: take {amount} {type}
        </button>
      </>
    ));
  const takeDamage = (amount: number, type?: string, magical?: boolean, fromSpell?: boolean, bound?: boolean, ranged?: boolean) => {
    const payload = { amount, ...(type ? { damageType: type } : {}), ...(magical ? { magical: true as const } : {}), ...(fromSpell ? { fromSpell: true as const } : {}), ...(bound ? { bound: true as const } : {}), ...(ranged ? { ranged: true as const } : {}) };
    withZeroHp(payload, (extra) => {
      const prompts = live.current.act("damage", { ...payload, ...extra }, `Took ${amount}${type ? ` ${type}` : ""} damage${fromSpell ? " from a spell" : ""}.`) as { kind: string; dc: number; reason?: string }[];
      const dead = prompts.find((p) => p.kind === "dead");
      if (dead) return openDead(dead.reason ?? "");
      // A concentration save is asked by the damage watcher (the same for damage sent by a party member).
      close();
    });
  };
  const openDead = (reason: string) =>
    open("Instant death", () => (
      <>
        <p className="over-banner" role="alert">
          <strong>Your character dies.</strong> {reason}
        </p>
        <p className="note">Only magic like Revivify, Raise Dead or a Wish brings them back. If your DM rules otherwise, undo the damage or set the death saves by hand on Play.</p>
        <button className="big wide" onClick={close}>
          Close
        </button>
      </>
    ));
  /** Durable (remastered): spend a Hit Die as a reaction to reduce damage by the die + Constitution (at least 3). */
  const openDurable = (amount: number, type?: string, magical?: boolean, fromSpell?: boolean, bound?: boolean, ranged?: boolean) =>
    open("Durable: spend a Hit Die?", () => (
      <DurablePanel
        amount={amount}
        con={live.current.sheet?.abilities.con.modifier ?? 0}
        dice={(live.current.sheet?.hitDice ?? []).filter((h) => h.total - h.used > 0).map((h) => ({ die: h.die, left: h.total - h.used }))}
        physical={live.current.character?.settings.physicalDice ?? true}
        onSkip={() => takeDamage(amount, type, magical, fromSpell, bound, ranged)}
        onSpend={(die, roll, reduce) => {
          const left = Math.max(0, amount - reduce);
          live.current.act("spendHitDie", { die, roll, reduce: true }, `Durable: ${die} rolled ${roll}, ${reduce} less damage, ${left} left.`);
          if (live.current.character?.combat) live.current.act("useEconomy", { kind: "reaction" }, "Reaction used.");
          if (left > 0) takeDamage(left, type, magical, fromSpell, bound, ranged);
          else close();
        }}
      />
    ));

  /** An action of your own: new, or one to change. */
  const openCustomAction = (id?: string) => {
    const editing = id ? c.customActions.find((x) => x.id === id) : undefined;
    open(editing ? `Change ${editing.name}` : "Your own action", () =>
      live.current.character ? <CustomActionForm c={live.current.character} reg={registry} act={live.current.act} {...(editing ? { editing } : {})} done={close} /> : null,
    );
  };
  /** An item of your own: new (it goes into the inventory), or one to change. */
  const openCustomItem = (id?: string, after?: () => void) => {
    const editing = id ? live.current.character?.customItems.find((x) => x.id === id) : undefined;
    open(editing ? `Change ${editing.name}` : "Your own item", () => <CustomItemForm act={live.current.act} reg={effReg()} {...(editing ? { editing } : {})} done={(deleted) => (after && !deleted ? after() : close())} />);
  };
  /** A spell of your own, cast with one of your spell lists. */
  const openCustomSpell = (id?: string, after?: () => void) => {
    const editing = id ? c.customSpells.find((x) => x.id === id) : undefined;
    const lists = sheet.spellcasting.map((x) => ({ id: x.id, label: x.label }));
    open(editing ? `Change ${editing.name}` : "Your own spell", () =>
      live.current.character ? <CustomSpellForm c={live.current.character} act={live.current.act} lists={lists} {...(editing ? { editing } : {})} done={after ?? close} /> : null,
    );
  };

  /** Another background: its proficiencies and choices follow; gear from the old one stays. */
  const openBackground = () => open("Background", () => <BackgroundPicker current={live.current.character?.background} onPick={(id) => {
    if (id === CUSTOM_BG) return openCustomBackground();
    live.current.act("setDetails", { background: id }, `Background: ${registry.find(id, "background")?.name ?? id}.`);
    close();
  }} />);
  /** "You don't know me! (custom)": a background of your own, step by step. */
  const openCustomBackground = () =>
    open("You don't know me! (custom)", () =>
      live.current.character ? <CustomBackgroundWizard c={live.current.character} reg={registry} act={live.current.act} done={close} /> : null,
    );

  /** Stable at 0 HP: how (unless known), then the 1d4 hours until 1 HP. */
  const openStable = (how?: string) =>
    open("Stable", () => (
      <StablePanel
        how={how}
        onDone={(h, hours) => {
          live.current.act("stabilize", { how: h, hours }, `Stable: 1 HP in ${hours} hour${hours === 1 ? "" : "s"}.`);
          close();
        }}
      />
    ));
  /** Three successes (rolled or marked): stable, and the hours are rolled right away. */
  const afterDeathSave = (prompts: unknown) => {
    if (Array.isArray(prompts) && prompts.some((p: { kind?: string }) => p?.kind === "stable")) openStable("three successful death saves");
    else close();
  };

  /**
   * A death saving throw in the roll screen: advantage or disadvantage, dice added or taken away, your own dice or
   * the app's or the 3D dice, and what applies to all your saves (Bless, Aura of Protection). Against 10: a natural
   * 20 brings you back with 1 HP, a natural 1 is two failures. After the roll, what changes a failed save
   * (Favored by the Gods, Lucky, Inspiration) is offered before it counts; Adama (two d20s added) is an option on it.
   */
  const openDeathSave = () => {
    const sh = live.current.sheet;
    if (!sh) return;
    let done = false;
    openRoll("Death saving throw", sh.deathSaveRoll, undefined, {
      dc: 10,
      mySave: true,
      onDecided: (passed, r) => {
        if (done) return;
        done = true;
        const nat = r.natural;
        const adama = r.lines.some((l) => l.source.startsWith("2d20 added"));
        const said = adama ? `Death save (Adama): ${r.total}` : `Death save: ${r.total}${nat !== undefined && nat !== r.total ? ` (d20 ${nat})` : ""}`;
        let prompts: unknown;
        if (nat === 20) prompts = s.act("deathSave", { result: "critSuccess" }, adama ? `${said}, counts as a natural 20.` : "Death save: natural 20.");
        else if (nat === 1 && !adama) prompts = s.act("deathSave", { result: "critFailure" }, "Death save: natural 1, two failures.");
        else if (passed) prompts = s.act("deathSave", { result: "success" }, `${said}, a success.`);
        else prompts = s.act("deathSave", { result: "failure" }, `${said}, a failure.`);
        // A moment to see the roll, then on (back to 1 HP, stable, or dead).
        setTimeout(() => afterDeathSave(prompts), 1200);
      },
    });
  };

  const openHitDie = (die: string) => {
    const sides = Number(die.slice(1));
    // Song of Rest: the bard's own extra die, once at the end of a short rest in which Hit Dice were spent.
    const song = sheet.actions.find((a) => a.id === "song-of-rest")?.roll;
    const songSides = song ? Number(/d(\d+)/.exec(song.text)?.[1] ?? 6) : 0;
    // Beacon of Hope, or Gift of the Ever-Living Ones: healing you is the maximum (a Hit Die, Song of Rest's die).
    const beacon = live.current.character?.effects.some((e) => e.effect === BEACON_EFFECT) ? "Beacon of Hope" : live.current.sheet?.selfMaxHealing;
    const spend = (rolledAll: number[], withSong: boolean) => {
      const [roll, ...more] = rolledAll.map((r) => (beacon ? sides : r));
      s.act("spendHitDie", { die, roll: roll!, ...(more.length ? { more } : {}) }, `Spent ${more.length ? `${more.length + 1} ${die} Hit Dice` : `a ${die}`}${beacon ? ` (${beacon}: ${sides} each)` : ""}.`);
      if (withSong && songSides && beacon) {
        s.act("heal", { amount: songSides }, `Song of Rest: ${songSides} more hit points (${beacon}: the maximum).`);
        return close();
      }
      if (!withSong || !songSides) return close();
      const heal = (n: number) => {
        s.act("heal", { amount: n }, `Song of Rest: ${n} more hit points.`);
        close();
      };
      open(
        `Song of Rest: 1d${songSides}`,
        <>
          <p className="note">Tap what your d{songSides} shows, or let the app roll.</p>
          <div className="keys" style={{ gridTemplateColumns: "repeat(4, 1fr)", marginTop: 10 }}>
            {Array.from({ length: songSides }, (_, i) => (
              <button key={i} className="key" onClick={() => heal(i + 1)}>
                {i + 1}
              </button>
            ))}
          </div>
          <button className="big" style={{ width: "100%", marginTop: 10 }} onClick={() => void rollOrThrow(`1d${songSides}`, true, undefined, { source: "Song of Rest", ...(beacon ? { max: true } : {}) }).then((r) => heal(r.total))}>
            Roll for me
          </button>
        </>,
      );
    };
    open(`Spend a ${die}`, () => (
      <HitDieEntry
        sides={sides}
        con={formatBonus({ total: sheet.abilities.con.modifier, dice: [] })}
        songSides={songSides}
        beacon={beacon}
        {...(sheet.hitDieMultiplier ? { times: sheet.hitDieMultiplier } : {})}
        onSpend={spend}
        left={(sheet.hitDice.find((h) => h.die === die)?.total ?? 1) - (sheet.hitDice.find((h) => h.die === die)?.used ?? 0)}
        onRoll={(withSong, count) => void facesOrRoll(count, sides, true, { source: beacon === "Beacon of Hope" ? "Beacon of Hope" : "Hit Die", ...(beacon ? { max: true } : {}) }).then((f) => spend(f, withSong))}
      />
    ));
  };

  /** Opens the roll composer for any d20 roll; attacks also get the damage step. */
  /** Portent rolls on hand, offered on every d20 roll. */
  const portentFor = () => {
    const pool = live.current.sheet?.resources.find((r) => r.pool && r.pool.values.length > 0);
    if (!pool?.pool) return undefined;
    return {
      values: pool.pool.values,
      onUse: (index: number) => live.current.act("usePool", { resource: pool.id, index }, `${pool.name}: ${pool.pool!.values[index]} used.`),
    };
  };

  /**
   * After a cast: a feature that can follow it, offered while it has uses (Theros after Plant Growth over 8 hours).
   * True when its panel was opened.
   */
  const offerAfterCast = (spellId: string, level: number, castingTime: string): boolean => {
    const sh = live.current.sheet;
    for (const r of sh?.castReminders ?? []) {
      if (!r.offers || level < r.minLevel) continue;
      if (r.spells && !r.spells.includes(spellId)) continue;
      if (r.time && !castingTime.toLowerCase().includes(r.time.toLowerCase())) continue;
      const a = sh?.actions.find((x) => x.id === r.offers);
      if (!a || (a.cost && a.cost.remaining < a.cost.amount)) continue;
      open(a.name, () => (
        <Confirm question={`Use ${a.name}?`} detail={`${r.from}: ${r.text}`} no="Not now" yes={`Use ${a.name}`} onNo={close} onYes={() => openFeature(a)} />
      ));
      return true;
    }
    return false;
  };

  /** The action an option spent on a roll belongs to (Destructive Wrath's Channel Divinity), for its look. */
  const forUse = (label: string): { for?: string } => {
    const a = live.current.sheet?.actions.find((x) => x.name === label && !x.common);
    return a ? { for: a.id } : {};
  };

  /** Options ticked in the composer that are also features used on your turn (Steady Aim) get recorded. */
  const recordOptions = (labels: string[]) => {
    const cur = live.current;
    // Inspiration: one is spent.
    if (labels.includes("Inspiration") && (cur.character?.inspirations ?? 0) > 0) cur.act("setInspiration", { count: cur.character!.inspirations - 1 }, "Inspiration spent.");
    // A Bardic Inspiration die is lost once it's rolled.
    for (const e of cur.sheet?.effects ?? []) {
      if (!e.usedUp || !labels.includes(e.usedUp)) continue;
      cur.act("removeEffect", { instanceId: e.instanceId }, `${e.name} used: it's gone.`);
      // A spell of my own that ends when used (Guidance on myself): my concentration on it ends too.
      const eff = cur.character?.effects.find((x) => x.id === e.instanceId)?.effect;
      if (eff && cur.character?.concentration?.spell === eff.replace(/^effect:/, "spell:")) cur.act("endConcentration", {}, `${e.name} ended.`);
    }
    // Vigilant Blessing on your initiative: used up by the roll (not used again as an action).
    if (labels.includes("Vigilant Blessing") && cur.character?.toggles.includes("vigilant-blessing")) cur.act("toggle", { name: "vigilant-blessing", on: false }, "Vigilant Blessing: used on this initiative roll.");
    // One that costs a use and no action, ticked on a d20 (Tides of Chaos): the use is spent, in combat or not.
    for (const label of labels) {
      const a = cur.sheet?.actions.find((x) => x.name === label && x.economy === "free" && x.cost);
      if (a) cur.act("useAction", { action: a.id }, `${a.name}: ${a.cost!.amount} ${a.cost!.name.toLowerCase()} spent.`);
    }
    const cb = cur.character?.combat;
    if (!cb) return;
    // Reckless Attack ticked in the roll: switched on until your next turn (its tag, and its advantage on the next Strength melee attacks).
    const reckless = cur.sheet?.actions.find((x) => x.id === "reckless-attack");
    if (reckless && labels.includes(reckless.name) && !cur.character?.toggles.includes("reckless")) cur.act("useAction", { action: reckless.id }, "Reckless Attack: advantage on Strength melee attacks this turn; attacks against you have advantage until your next turn.");
    for (const label of labels) {
      // (One with uses of its own is used from Actions: what's ticked here is what it always gives, as the Hill Rune's
      // advantage against poison.)
      const a = cur.sheet?.actions.find((x) => x.name === label && x.economy !== "free" && !x.cost);
      // A state that's already on (a blessing waiting for this roll) isn't a use of its action.
      if (a?.toggles?.length && a.toggles.every((t) => cur.character?.toggles.includes(t) || label === "Vigilant Blessing")) continue;
      if (a && !cb.usedThisTurn.includes(a.id)) cur.act("useAction", { action: a.id }, `${a.name} used.`);
    }
  };

  /** What was ticked on a roll of mine and costs a use by itself (Dark One's Own Luck on a save): spent. */
  const spendTicked = (used: { label: string; spends?: { resource: string; amount: number } }[]) => {
    for (const u of used) {
      if (!u.spends) continue;
      const r = live.current.sheet?.resources.find((x) => x.id === u.spends!.resource);
      live.current.act("spendResource", { resource: u.spends.resource, amount: u.spends.amount, ...forUse(u.label) }, `${u.label}: ${r?.name ?? "use"} spent${r && r.remaining - u.spends.amount < 0 ? " (none were left)" : ""}.`);
    }
  };

  /** A spell whose casting makes a melee weapon attack with extra damage on it (Booming Blade, Green-Flame Blade). */
  const bladeSpell = (spellId: string) => !!registry.find(spellId.replace(/^spell:/, "effect:"), "effect")?.modifiers.some((m) => (m as { spellAttack?: string }).spellAttack === spellId);
  /** The melee weapons it can be made with: real weapons (and a conjured one: Shadow Blade), not unarmed strikes. */
  const bladeWeapons = () => (live.current.sheet?.attacks ?? []).filter((a) => a.mode === "melee" && !a.offHand && (!!a.itemInstanceId || a.attackId === "attack:shadow-blade"));
  /**
   * The weapon attack made as part of casting such a spell: not the Attack action (no Extra Attack, nothing spent:
   * the casting was the action); the spell's extra damage is ticked on it, and offered on no other attack.
   */
  const openSpellWeaponAttack = (a: WeaponAttack, spellId: string, spellName: string) => {
    const labels = [...a.attack.suggestions, ...a.damage.bonus.suggestions].filter((sg) => sg.spellAttack === spellId).map((sg) => sg.label);
    const onDamageOptions = (used: string[]) => {
      const once = used.filter((l) => a.damage.bonus.suggestions.some((sg) => sg.label === l && sg.oncePerTurn));
      if (once.length && live.current.character?.combat) live.current.act("markOnce", { labels: once }, `${once.join(", ")} used this turn.`);
      for (const l of used) {
        const f = live.current.sheet?.actions.find((x) => x.name === l && x.cost && x.economy === "free");
        if (f && !holdingOn(f)) live.current.act("useAction", { action: f.id }, `${f.name}: ${f.cost!.amount} ${f.cost!.name.toLowerCase()} spent.`);
      }
    };
    openRoll(`${spellName}: ${a.name}`, a.attack, a, {
      spellAttack: spellId,
      notes: [`Part of casting ${spellName}: not the Attack action, so no Extra Attack with it. Its extra damage goes on this attack only.`],
      optionInfo: () => ({ ...optionInfoFor(a), ...Object.fromEntries(labels.map((l) => [l, { preselect: true }])) }),
      onDamageOptions,
    });
  };

  /** A weapon attack's options without those only for a spell's own attack (Booming Blade), unless it's that spell's attack. */
  const spellAttackOnly = (a: WeaponAttack, spell?: string): WeaponAttack => {
    const keep = (sg: { spellAttack?: string }) => !sg.spellAttack || sg.spellAttack === spell;
    if (![...a.attack.suggestions, ...a.damage.bonus.suggestions].some((sg) => !keep(sg))) return a;
    return { ...a, attack: { ...a.attack, suggestions: a.attack.suggestions.filter(keep) }, damage: { ...a.damage, bonus: { ...a.damage.bonus, suggestions: a.damage.bonus.suggestions.filter(keep) } } };
  };

  const openRoll = (
    title: string,
    base: ComposerBase,
    attack?: WeaponAttack,
    opts: {
      notes?: string[];
      onTotal?: (n: number) => void;
      /** Read each time the roll redraws, so a second attack sees what the first used (Hand of Harm once per turn). */
      optionInfo?: Record<string, OptionInfo> | (() => Record<string, OptionInfo>);
      onCommit?: (n: number) => void;
      repeat?: { count: number; what: string };
      onDamageOptions?: (labels: string[]) => void;
      dc?: number;
      /** Read when the panel draws, so it shows the latest (an extra's reason). */
      header?: () => ReactNode;
      damageOnly?: boolean;
      /** A way back to where the roll came from (a summoned creature's stat block). */
      back?: { label: string; to: () => void };
      /** Options turned on in the roll, for someone other than you (a summoned creature's Bardic Inspiration). */
      onOptionsUsed?: (labels: string[]) => void;
      /** Made as a reaction (Riposte, Brace start ticked). */
      reaction?: boolean;
      /** The weapon attack made as part of casting this spell (Booming Blade): its extra damage is offered (and ticked) here only. */
      spellAttack?: string;
      /** A roll for a companion or a summoned creature: your own after-the-roll options (Precision Attack, Focused Aim) aren't offered. */
      notMine?: boolean;
      /** A summoned creature's or companion's roll: its attacks can be against party members too, in its own name. */
      by?: { name: string; summon?: string; companion?: string };
      /** An ability check of yours (a tool's), for after-roll options on checks (Magical Guidance). */
      check?: boolean;
      /** A save of yours that isn't one of the six (a death saving throw), for after-roll options on saves. */
      mySave?: boolean;
      /** Against `dc`: decided (after any after-roll change, or "Accept the failure"); the roll as it stands then. */
      onDecided?: (passed: boolean, r: RollRecord) => void;
      /** Damage in an area with a save (Glyph of Warding's runes): who is in it, party members and your own creatures. */
      areaSave?: AreaSave;
    } = {},
  ) => {
    // Each roll is a fresh composer: the next one (a strike after Hand of Healing) never inherits the last one's dice.
    const rollKey = crypto.randomUUID();
    const healing = attack?.damage.type === "healing";
    // Dice that come back if the roll still fails (Unfailing Inspiration): as they are before the roll uses them up.
    const keepers = opts.notMine ? [] : (live.current.sheet?.effects ?? []).filter((e) => e.keepIfFails && e.usedUp);
    // A saving throw of yours, decided once when the roll opens: the sheet is drawn again after the roll (a new
    // object), and an identity check made then would lose the after-roll options (Favored by the Gods, Diamond Soul).
    const isMySave = !attack && !opts.notMine && !!live.current.sheet && (!!opts.mySave || Object.values(live.current.sheet.saves).includes(base as never));
    // The roll as it stands (after Lucky, Inspiration, Favored by the Gods), for onDecided.
    let lastRoll: RollRecord | undefined;
    const onRollUpdate = (e: Event) => {
      const r = (e as CustomEvent<RollRecord>).detail;
      if (lastRoll && r.id === lastRoll.id) lastRoll = r;
    };
    if (opts.onDecided) window.addEventListener("dnd-roll-update", onRollUpdate);
    // An ability check of yours: an ability, a skill, or a tool (said by the caller).
    const isMyCheck = !attack && !opts.notMine && !!live.current.sheet && !isMySave && (!!opts.check || Object.values(live.current.sheet.skills).includes(base as never));
    return open(title, () => {
      // The attack as the sheet has it now (a smite used on the first hit of Extra Attack is gone from the next).
      const atk = attack ? spellAttackOnly(liveAttack(live.current.sheet, attack), opts.spellAttack) : undefined;
      const rollBase0 = attack && atk && base === attack.attack ? atk.attack : base;
      // Party members' auras you may be inside (Aura of Protection, Holy Aura): offered on your saves.
      // On your attack roll: Zealous Presence, Emboldening Bond.
      const sv = isMySave ? auraSuggestions(myAuras(), "save") : attack && !opts.notMine && !opts.damageOnly && base === attack.attack ? auraSuggestions(myAuras(), "attack") : [];
      const rollBase = sv.length ? { ...rollBase0, suggestions: [...rollBase0.suggestions, ...sv] } : rollBase0;
      return (
      <>
      {opts.back && (
        <button className="link back-link" onClick={opts.back.to}>
          ‹ {opts.back.label}
        </button>
      )}
      <Composer
        key={rollKey}
        title={title}
        {...(healing
          ? {
              healing: true,
              onHealSelf: (n: number) => {
                live.current.act("heal", { amount: n }, `Healed ${n}.`);
                // In a Flurry: on to the strike that comes next.
                if (opts.back) opts.back.to();
                else close();
              },
            }
          : {})}
        {...(attack && !opts.damageOnly ? { ...(opts.notMine ? {} : { afterRoll: afterRollFor(attack) }), onDone: opts.back ? opts.back.to : close } : {})}
        {...(() => {
          // Against a party member: the roll is read against their AC (their player can react) and the damage goes to their sheet.
          const v = attack && !healing && (!opts.notMine || opts.by) ? vsFor(opts.by ? { ...attack, name: `${opts.by.name}'s ${attack.name}` } : attack, undefined, opts.by) : undefined;
          return v ? { vsTargets: v } : {};
        })()}
        {...(isMySave ? { afterRoll: afterRollFor(), saveRoll: true } : {})}
        {...(isMyCheck ? { afterRoll: afterRollFor(), checkRoll: true } : {})}
        {...(() => {
          // After the d20: count the ammunition, and keep a die that didn't help (Unfailing Inspiration).
          const ammo = atk?.ammo && live.current.character?.settings.trackAmmo && !opts.notMine;
          // Whistle of the Ashen Gale (attuned, its use left): after one of your saves, asked whether it succeeded against magic.
          const whistle = isMySave && live.current.sheet?.actions.find((a) => a.id === "whistle-ashen-gale");
          const whistleLeft = whistle ? (live.current.sheet?.resources.find((r) => r.id === "whistle-ashen-gale")?.remaining ?? 0) > 0 : false;
          if (!ammo && !keepers.length && !whistleLeft) return {};
          return {
            afterD20: (enabled: string[]) => (
              <>
                {whistleLeft && whistle && <WhistleAsk act={live.current.act} action={whistle} />}
                {ammo && atk && <AmmoAsk attack={atk} enabled={enabled} act={live.current.act} />}
                {keepers
                  .filter((e) => enabled.includes(e.usedUp!))
                  .map((e) => (
                    <KeepAsk key={e.instanceId} e={e} act={live.current.act} />
                  ))}
              </>
            ),
          };
        })()}
        base={rollBase}
        {...(opts.header ? { header: opts.header() } : {})}
        {...(opts.damageOnly ? { damageOnly: true } : {})}
        {...(opts.areaSave ? areaSaveProps(opts.areaSave) : {})}
        {...(atk
          ? (() => {
              // Crusader's Mantle on a party member near you: its radiant die offered on your weapon's damage.
              const dm = !opts.notMine && !atk.attackId.startsWith("spell:") ? auraSuggestions(myAuras(), "damage") : [];
              return { attack: dm.length ? { ...atk, damage: { ...atk.damage, bonus: { ...atk.damage.bonus, suggestions: [...atk.damage.bonus.suggestions, ...dm] } } } : atk };
            })()
          : {})}
        {...(atk?.typeChoices?.length ? { typeChoices: atk.typeChoices } : {})}
        {...(opts.notes ? { notes: opts.notes } : {})}
        {...(opts.optionInfo ? { optionInfo: typeof opts.optionInfo === "function" ? opts.optionInfo() : opts.optionInfo } : {})}
        {...(opts.onCommit ? { onCommit: opts.onCommit } : {})}
        {...(opts.repeat ? { repeat: opts.repeat } : {})}
        {...(opts.onDamageOptions ? { onDamageOptions: opts.onDamageOptions } : {})}
        {...(opts.dc !== undefined ? { dc: opts.dc } : {})}
        {...(portentFor() ? { portent: portentFor()! } : {})}
        onOptionsUsed={opts.onOptionsUsed ?? recordOptions}
        {...(opts.reaction ? { reaction: true } : {})}
        {...(attack ? { onResolved: (o: "hit" | "crit" | "miss", options: string[]) => strikeFx(attack.attackId, o, options).forEach(playFx) } : {})}
        {...(atk && SENTIENT_WEAPONS[atk.attackId] ? { weaponDice: { key: sentientDiceKey(atk.attackId), name: atk.name.replace(/ \((?:thrown|off-hand)[^)]*\)$/, "") } } : {})}
        {...(atk && !opts.notMine ? { onTempHp: (n: number, label: string) => live.current.act("setTempHp", { amount: n }, `${label}: ${n} temporary hit points (not if the target was a construct or an undead: Undo).`) } : {})}
        onSpend={(used) => {
          for (const u of used) {
            if (u.spends) {
              const r = live.current.sheet?.resources.find((x) => x.id === u.spends!.resource);
              live.current.act("spendResource", { resource: u.spends.resource, amount: u.spends.amount, ...forUse(u.label) }, `${u.label}: ${r?.name ?? "die"} spent${r && r.remaining - u.spends.amount < 0 ? " (none were left)" : ""}.`);
            }
            if (u.endsEffect) {
              // The smite's "next hit" tag goes. Concentration stays for the lasting part (Searing's fire, Wrathful's fear,
              // Blinding's blindness, Banishing's banishment); Thunderous Smite has none, so it ends there.
              const eff = live.current.character?.effects.find((e) => e.id === u.endsEffect);
              const spell = eff?.effect.replace(/^effect:/, "spell:");
              live.current.act("removeEffect", { instanceId: u.endsEffect }, `${u.label}: used on this hit.`);
              if (spell && ENDS_ON_HIT.has(spell) && live.current.character?.concentration?.spell === spell) live.current.act("endConcentration", {}, `${u.label} ends: concentration over.`);
            }
          }
        }}
        physical={live.current.character?.settings.physicalDice ?? true}
        onPhysicalChange={setPhysicalDice}
        {...(opts.onDecided
          ? {
              onCheck: (passed: boolean) => {
                window.removeEventListener("dnd-roll-update", onRollUpdate);
                if (lastRoll) opts.onDecided!(passed, lastRoll);
              },
            }
          : {})}
        onRolled={(r) => {
          lastRoll = r;
          live.current.addRoll(r);
          opts.onTotal?.(r.total);
          // Blade Flourish: its AC, its second creature or its push.
          const fl = opts.notMine ? undefined : flourishAfter(r);
          if (fl?.ac !== undefined) live.current.act("addEffect", { instanceId: crypto.randomUUID(), effect: "other:defensive-flourish", choice: String(fl.ac), untilTurnStart: true }, fl.note);
          else if (fl) live.current.setToast({ id: Date.now(), text: fl.note, canUndo: false });
        }}
      />
      {opts.back && (
        <button className="link back-link" onClick={opts.back.to}>
          ‹ {opts.back.label}
        </button>
      )}
      </>
      );
    });
  };

  /**
   * What can be added to an attack roll after seeing it: Focused Aim (+2 per
   * ki, up to 3), Precision Attack (a superiority die), when the character has them.
   */
  /** Metamagic's points spent: Metamagic Adept's first (only good for Metamagic), then sorcery points. */
  const spendMetamagic = (amount: number, label: string) => {
    const pools = live.current.sheet?.metamagic?.pools ?? [];
    let owed = amount;
    for (const p of pools) {
      const take = Math.min(p.remaining, owed);
      if (take) live.current.act("spendResource", { resource: p.resource, amount: take }, `${label}: ${take} ${p.name.toLowerCase().includes("adept") ? "Metamagic Adept point" : "sorcery point"}${take === 1 ? "" : "s"} spent.`);
      owed -= take;
    }
    // None left: spent from sorcery points anyway (warned on the button); the sheet keeps it at zero.
    if (owed > 0 && pools[0]) live.current.act("spendResource", { resource: pools[0].resource, amount: owed }, `${label}: not enough points left (used anyway).`);
  };
  const afterRollFor = (attack?: WeaponAttack) => {
    const sh = live.current.sheet;
    const ch = live.current.character;
    if (!sh || !ch) return [];
    const out: AfterRollOption[] = [];
    // Seeking Spell (Metamagic): a missed spell attack's d20 rolled again; the new roll counts (2 points; works with another option).
    if (attack?.attackId.startsWith("spell:") && sh.metamagic?.options.some((o) => o.id === "seeking")) {
      const pts = sh.metamagic.pools.reduce((n, p) => n + p.remaining, 0);
      out.push({
        label: "Seeking Spell: reroll (2 sorcery points)",
        group: "Seeking Spell",
        on: "attack",
        sub: pts >= 2 ? `a missed spell attack · the new roll counts · ${pts} left` : `${pts} sorcery point${pts === 1 ? "" : "s"} left: 2 needed`,
        warn: pts < 2,
        run: async (r) => {
          const old = r?.natural;
          if (old === undefined) return undefined;
          const n = (await rollOrThrow("1d20", true, undefined, { source: "Seeking Spell" })).total;
          spendMetamagic(2, `Seeking Spell: rerolled ${old} → ${n}`);
          return { value: n - old, detail: `d20 ${old} → ${n}`, natural: n };
        },
      });
    }
    // Favored by the Gods (Divine Soul): after a failed save or a missed attack, 2d4 more (once per short or long rest).
    const favored = sh.actions.find((a) => a.id === "favored-by-the-gods");
    if (favored) {
      const left = sh.resources.find((r) => r.id === "favored-by-the-gods")?.remaining ?? 0;
      out.push({
        label: "Favored by the Gods +2d4",
        group: "Favored by the Gods",
        on: "any",
        sub: left > 0 ? "a failed save or a miss · once per rest" : "used: no use left until a rest",
        warn: left <= 0,
        run: async () => {
          const r = await rollOrThrow("2d4", true, undefined, { source: "Favored by the Gods" });
          live.current.act("useAction", { action: "favored-by-the-gods", rolled: r.total }, `Favored by the Gods: +${r.total}.`);
          playFx({ kind: "favored", amount: r.total });
          return { value: r.total, detail: `2d4 [${r.total}]` };
        },
      });
    }
    // Guided Strike (War Domain, Oath of Conquest): after seeing an attack roll, before knowing whether it hits, +10
    // for a use of Channel Divinity (spent then).
    for (const gs of sh.actions.filter((x) => x.id === "guided-strike" || x.id === "guided-strike-paladin")) {
      const left = gs.cost?.remaining ?? 0;
      out.push({
        label: "Guided Strike +10",
        group: "Guided Strike",
        on: "attack",
        sub: left > 0 ? `spend Channel Divinity (${left} left) · before you know if it hits` : "no Channel Divinity left until a rest",
        warn: left <= 0,
        run: async () => {
          live.current.act("useAction", { action: gs.id }, `Guided Strike: +10 to the attack roll (Channel Divinity spent).`);
          return { value: 10, detail: "Guided Strike" };
        },
      });
    }
    // A failed save rolled again; the new roll counts: Diamond Soul (Monk 14, 1 ki), Indomitable (Fighter 9, its uses),
    // Fanatical Focus (Zealot 6, once per rage, while raging).
    const rerolls: { action: string; label: string; sub: (left: number) => string; left: number; when?: boolean }[] = [
      { action: "diamond-soul-reroll", label: "Diamond Soul: reroll (1 ki)", sub: (n) => (n > 0 ? "a failed save · the new roll counts" : "no ki left"), left: sh.resources.find((r) => r.id === "ki")?.remaining ?? 0 },
      { action: "indomitable", label: "Indomitable: reroll", sub: (n) => (n > 0 ? `a failed save · ${n} left · the new roll counts` : "no use left until a long rest"), left: sh.resources.find((r) => r.id === "indomitable")?.remaining ?? 0 },
      { action: "fanatical-focus", label: "Fanatical Focus: reroll", sub: () => "a failed save, once per rage · the new roll counts", left: 1, when: ch.toggles.includes("raging") },
    ];
    // On a failed ability check: Magical Guidance (Sorcerer 5, 1 sorcery point) rerolls it; Psi-Bolstered Knack
    // (Soulknife 3) adds a Psionic Energy die.
    if (sh.actions.some((a) => a.id === "magical-guidance")) {
      const sp = sh.resources.find((r) => r.id === "sorcery-points")?.remaining ?? 0;
      out.push({
        label: "Magical Guidance: reroll (1 sorcery point)",
        group: "Magical Guidance",
        on: "check",
        sub: sp > 0 ? "a failed check · the new roll counts" : "no sorcery points left",
        warn: sp <= 0,
        run: async (r) => {
          const old = r?.natural;
          if (old === undefined) return undefined;
          const n = (await rollOrThrow("1d20", true, undefined, { source: "Magical Guidance" })).total;
          live.current.act("useAction", { action: "magical-guidance" }, `Magical Guidance: rerolled ${old} → ${n}.`);
          return { value: n - old, detail: `d20 ${old} → ${n}` };
        },
      });
    }
    // Knowledge from a Past Life (Reborn): after seeing the d20 of a check that uses a skill, +1d6 (proficiency bonus times per long rest).
    if (sh.actions.some((a) => a.id === "past-life")) {
      const left = sh.resources.find((r) => r.id === "past-life")?.remaining ?? 0;
      out.push({
        label: "Knowledge from a Past Life +1d6",
        group: "Knowledge from a Past Life",
        on: "check",
        sub: left > 0 ? `a check that uses a skill · ${left} left` : "no use left until a long rest",
        warn: left <= 0,
        run: async () => {
          const r = await rollOrThrow("1d6", true, undefined, { source: "Knowledge from a Past Life" });
          live.current.act("spendResource", { resource: "past-life", amount: 1 }, `Knowledge from a Past Life: +${r.total}.`);
          return { value: r.total, detail: `1d6 [${r.total}]` };
        },
      });
    }
    const knack = sh.actions.find((a) => a.id === "psi-bolstered-knack");
    if (knack?.roll) {
      const left = sh.resources.find((r) => r.id === "psionic-energy")?.remaining ?? 0;
      out.push({
        label: `Psi-Bolstered Knack +${knack.roll.text}`,
        group: "Psi-Bolstered Knack",
        on: "check",
        sub: left > 0 ? "a failed check with a proficient skill or tool · the die is spent only if it now succeeds" : "no Psionic Energy dice left",
        warn: left <= 0,
        run: async () => {
          const r = await rollOrThrow(knack.roll!.text, true, undefined, { source: "Psi-Bolstered Knack" });
          live.current.act("spendResource", { resource: "psionic-energy", amount: 1 }, `Psi-Bolstered Knack: +${r.total}, a Psionic Energy die spent. If the check still fails, the die isn't spent: restore it on Play.`);
          return { value: r.total, detail: `${knack.roll!.text} [${r.total}]` };
        },
      });
    }
    // Lucky (the feat): a luck point for another d20 on your attack, check or save; you choose which of all the d20s
    // counts (with advantage or disadvantage, any of the three).
    if (sh.actions.some((a) => a.id === "lucky")) {
      const pts = sh.resources.find((r) => r.id === "luck-points")?.remaining ?? 0;
      const lucky = (on: "any" | "check"): AfterRollOption => ({
        label: "Lucky: another d20 (1 luck point)",
        group: "Lucky",
        on,
        sub: pts > 0 ? `${pts} luck point${pts === 1 ? "" : "s"} left · you choose which d20 counts` : "no luck points left until a long rest",
        warn: pts <= 0,
        run: async (r) => {
          const kept = r?.natural;
          if (kept === undefined) return undefined;
          const rolled = r?.d20s?.length ? r.d20s : [kept];
          const n = (await rollOrThrow("1d20", true, undefined, { source: "Lucky" })).total;
          live.current.act("useAction", { action: "lucky" }, `Lucky: ${[...rolled, n].join(", ")}; you choose which counts.`);
          const ord = ["first", "second", "third", "fourth"];
          return {
            value: 0,
            detail: "",
            pick: {
              question: `Lucky rolled ${n}. Which d20 counts?`,
              faces: [...rolled.map((v, i) => ({ label: `${v} (the ${rolled.length > 1 ? `${ord[i]} ` : ""}d20${v === kept ? ", counted" : ""})`, value: v })), { label: `${n} (Lucky's d20)`, value: n }],
              kept,
              detail: (v) => `d20s ${[...rolled, n].join(", ")}: ${v} counts`,
            },
          };
        },
      });
      out.push(lucky("any"), lucky("check"));
    }
    // Inspiration after the roll (table ruling, Nov 25): spend one for another d20; the higher of it and the d20 that
    // counted is kept.
    if ((ch.inspirations ?? 0) > 0) {
      const insp = (on: "any" | "check"): AfterRollOption => ({
        label: "Inspiration: another d20",
        group: "Inspiration after the roll",
        on,
        sub: `${ch.inspirations} on hand · the higher d20 counts`,
        run: async (r) => {
          const kept = r?.natural;
          if (kept === undefined) return undefined;
          const n = (await rollOrThrow("1d20", true, undefined, { source: "Inspiration" })).total;
          const left = Math.max(0, (live.current.character?.inspirations ?? 1) - 1);
          live.current.act("setInspiration", { count: left }, `Inspiration spent after the roll: ${kept} and ${n}; ${Math.max(kept, n)} counts.`);
          return { value: Math.max(0, n - kept), detail: `d20 ${kept} and ${n}: ${Math.max(kept, n)} counts`, natural: Math.max(kept, n) };
        },
      });
      out.push(insp("any"), insp("check"));
    }
    // Pact of the Talisman: the talisman's wearer adds a d4 to a failed ability check; Protection of the Talisman: to a
    // failed save. The uses are its warlock's (proficiency bonus per long rest): yours, or spent on the warlock's sheet
    // when you wear another's talisman. A talisman warlock with no talisman in their Items (before 29ai) still gets them.
    for (const t of wornTalismans()) {
      for (const [res, on, base, what] of [
        ["pact-of-the-talisman", "check", "Talisman", "a failed check"],
        ["protection-of-the-talisman", "save", "Protection of the Talisman", "a failed save"],
      ] as const) {
        const pool = t.resources.find((r) => r.id === res);
        if (!pool) continue;
        const label = `${base}${t.mine ? "" : ` (${t.ownerName}'s)`} +1d4`;
        out.push({
          label,
          group: label,
          on,
          sub: pool.remaining > 0 ? `${what} · ${pool.remaining} left${t.mine ? "" : ` of ${t.ownerName}'s`}${t.legacy ? " · while wearing the talisman (add it in Items: Receive a talisman, on Play)" : ""}` : "no use left until its warlock's long rest",
          warn: pool.remaining <= 0,
          run: async () => {
            const r = await rollOrThrow("1d4", true, undefined, { source: base });
            if (t.mine) live.current.act("spendResource", { resource: res, amount: 1 }, `${base}: +${r.total}.`);
            else toParty(`party:${t.owner}`, [{ type: "spendResource", payload: { resource: res, amount: 1 } }], `${base}: +${r.total}, one of ${t.ownerName}'s uses spent.`);
            return { value: r.total, detail: `d4 [${r.total}]` };
          },
        });
      }
    }
    // Arcane Deflection (War Magic 2): +4 to a save you failed, for your reaction; only cantrips until the end of your next turn.
    if (sh.actions.some((a) => a.id === "arcane-deflection")) {
      const used = !!ch.combat && (ch.combat.reaction ?? 0) >= 1;
      out.push({
        label: "Arcane Deflection +4",
        group: "Arcane Deflection",
        on: "save",
        sub: used ? "your reaction is already used" : "a failed save · your reaction · then only cantrips until the end of your next turn",
        warn: used,
        run: () => {
          live.current.act("useAction", { action: "arcane-deflection" }, "Arcane Deflection: +4 to the save. Only cantrips until the end of your next turn.");
          return { value: 4, detail: "reaction" };
        },
      });
    }
    for (const rr of rerolls) {
      if (!sh.actions.some((a) => a.id === rr.action) || rr.when === false) continue;
      out.push({
        label: rr.label,
        group: rr.label,
        on: "save",
        sub: rr.sub(rr.left),
        warn: rr.left <= 0,
        run: async (r) => {
          const old = r?.natural;
          if (old === undefined) return undefined;
          const n = (await rollOrThrow("1d20", true, undefined, { source: rr.label.split(":")[0] })).total;
          live.current.act("useAction", { action: rr.action }, `${rr.label.split(":")[0]}: rerolled ${old} → ${n}.`);
          return { value: n - old, detail: `d20 ${old} → ${n}` };
        },
      });
    }
    if (sh.actions.some((a) => a.id === "focused-aim"))
      for (const n of [1, 2, 3])
        out.push({
          label: `Focused Aim +${2 * n}`,
          group: "Focused Aim",
          sub: (() => {
            const ki = sh.resources.find((r) => r.id === "ki")?.remaining ?? 0;
            return ki < n ? `${n} ki · only ${ki} left` : `${n} ki`;
          })(),
          warn: (sh.resources.find((r) => r.id === "ki")?.remaining ?? 0) < n,
          run: () => {
            live.current.act("useAction", { action: "focused-aim", amount: n }, `Focused Aim: ${n} ki for +${2 * n}.`);
            return { value: 2 * n, detail: `${n} ki` };
          },
        });
    // Precision Attack after seeing the roll, from whichever pool knows it (Battle Master, Martial Adept, Superior Technique).
    const precision = sh.attacks.flatMap((a) => a.attack.suggestions).find((x) => x.label === "Precision Attack" && x.spends);
    const pool = precision?.spends ? sh.resources.find((r) => r.id === precision.spends!.resource) : undefined;
    if (precision && pool) {
      const sides = Number(/d(\d+)/.exec(precision.apply.dice[0] ?? pool.die ?? "d8")?.[1] ?? 8);
      out.push({
        label: `Precision Attack +d${sides}`,
        group: "maneuver",
        sub: `${pool.remaining} ${pool.remaining === 1 ? "die" : "dice"} left`,
        warn: pool.remaining <= 0,
        run: () => {
          const v = rollDie(sides);
          live.current.act("spendResource", { resource: pool.id, amount: 1 }, `Precision Attack: d${sides} rolled ${v}.`);
          return { value: v, detail: `d${sides} [${v}]` };
        },
      });
    }
    return out;
  };

  /** Wild Shape or Polymorph: choose the creature. */
  /**
   * Choose a form. `via`: the effect instance it belongs to (`effectId`), an effect to add first (`addEffect`,
   * from "+ Effect"), or the effect a spell just put on you (`forEffect`): looked up when you pick, once the
   * cast is in the character.
   */
  const openTransform = (kind: ShapeKind, via: { effectId?: string; addEffect?: string; forEffect?: string; maxCr?: number; only?: string } = {}) =>
    open(kind === "wildshape" ? "Wild Shape" : kind === "truepolymorph" ? "True Polymorph" : kind === "shapechange" ? "Shapechange" : kind === "animalshapes" ? "Animal Shapes" : "Polymorph", () =>
      live.current.sheet && live.current.character ? (
        <TransformPanel
          kind={kind}
          sheet={live.current.sheet}
          reg={registry}
          character={live.current.character}
          {...(via.maxCr !== undefined ? { maxCr: via.maxCr } : {})}
          {...(via.only ? { only: via.only } : {})}
          onPick={(k, d, uses) =>
            guard(
              {
                name: k === "wildshape" ? "Wild Shape" : k === "shapechange" ? "Shapechange" : k === "animalshapes" ? "Animal Shapes" : "Polymorph",
                // Shapechange: the first form comes with the casting; another one later takes an action.
                economy: k === "wildshape" ? (live.current.sheet?.wildShape?.bonusAction ? "bonus" : "action") : (k === "shapechange" || k === "animalshapes") && live.current.character?.shape?.kind === k ? "action" : "free",
              },
              () => {
                // From "+ Effect": the effect goes on first, and the form is tied to it.
                let effectId = via.effectId ?? (via.forEffect ? [...(live.current.character?.effects ?? [])].reverse().find((e) => e.effect === via.forEffect)?.id : undefined);
                if (via.addEffect) {
                  effectId = crypto.randomUUID();
                  live.current.act("addEffect", { instanceId: effectId, effect: via.addEffect }, `${registry.find(via.addEffect, "effect")?.name ?? "Effect"} added.`);
                }
                live.current.act("transform", { kind: k, creature: d.id, uses, ...(effectId ? { effect: effectId } : {}) }, "Transformed.");
                openShape();
              },
              { cancelled: () => openTransform(k, via) },
            )
          }
        />
      ) : null,
    );

  /** Dice a creature's trait deals on its own (Heated Body: 1d10 fire). */
  const openTraitRoll = (title: string, dice: string, type?: string, extra: Parameters<typeof openRoll>[3] = {}) => {
    const empty = { total: 0, parts: [], dice: [], advantage: [], disadvantage: [], suggestions: [] };
    // Its dice, and a flat number after them (several dice too: "2d8+1d6+3").
    const m = /^(.+?)([+-]\d+)?$/.exec(dice.replace(/\s+/g, ""));
    const a: WeaponAttack = {
      attackId: `trait:${title}`,
      name: title,
      mode: "melee",
      action: "attack",
      ability: "str",
      proficient: false,
      attack: empty,
      damage: { dice: m?.[1] ?? dice, type: type ?? "", bonus: m?.[2] ? { ...empty, total: Number(m[2]), parts: [{ label: "Bonus", value: Number(m[2]) }] } : empty, onCrit: [], critExtraDice: [] },
      properties: [],
    };
    openRoll(title, empty, a, { ...extra, damageOnly: true });
  };

  /** An area that grows with each ally who joins (Charm of Sunlight): how many joined, and the radius. */
  const openGrowingArea = (title: string, g: GrowingArea) =>
    open(title, () => {
      const n = Math.max(g.min, growJoin.current);
      const setN = (v: number) => {
        growJoin.current = Math.max(g.min, v);
        openGrowingArea(title, g);
      };
      const radius = g.per * n;
      return (
        <>
          <p className="note">{g.question}</p>
          <div className="stepper" style={{ justifyContent: "center", margin: "8px auto", width: "fit-content" }}>
            <button aria-label="One fewer" disabled={n <= g.min} onClick={() => setN(n - 1)}>
              −
            </button>
            <span>{n}</span>
            <button aria-label="One more" disabled={n >= 10} onClick={() => setN(n + 1)}>
              +
            </button>
          </div>
          <p className="formula">
            {g.what}: {radius}-foot radius
          </p>
          <p className="note">{g.detail(n)}</p>
          <button
            className="big primary wide"
            onClick={() => {
              growJoin.current = 0;
              if (g.effect) {
                // One tag, the latest radius: an older one from this charm is replaced.
                for (const e of live.current.sheet?.effects ?? []) if (e.id === g.effect) live.current.act("removeEffect", { instanceId: e.instanceId }, "");
                live.current.act("addEffect", { instanceId: crypto.randomUUID(), effect: g.effect, choice: `${radius} ft` }, `${g.what}: ${radius}-foot radius, 1 hour.`);
              } else live.current.setToast({ id: Date.now(), text: `${g.what}: ${radius}-foot radius.`, canUndo: false });
              close();
            }}
          >
            Done
          </button>
        </>
      );
    });

  /** Rolls for a summoned creature come back to its stat block, and use up its Bardic Inspiration. */
  const summonRollOpts = (id: string) => {
    const m = live.current.character?.summons.find((x) => x.id === id);
    const name = m ? m.name ?? registry.find(m.creature, "creature")?.name ?? "it" : "it";
    return {
      notMine: true,
      by: { name, summon: id },
      back: { label: `Back to ${name}`, to: () => openSummonMember(id) },
      onOptionsUsed: (labels: string[]) => {
        const cur = live.current.character?.summons.find((x) => x.id === id);
        for (const e of cur?.effects ?? []) {
          const d = registry.find(e.effect, "effect");
          if (d?.usedUp && d.modifiers.some((mod) => labels.includes(mod.label ?? d.name))) live.current.act("summonEffect", { id, effect: e.effect, instance: e.id, add: false }, `${d.name} used: it's gone.`);
        }
      },
    };
  };

  /** One summoned creature: its turn, effects, concentration, HP, attacks. */
  const openSummonMember = (id: string) =>
    open("Summoned creature", () => {
      const cur = live.current.character;
      const m = cur?.summons.find((s) => s.id === id);
      if (!cur || !m) return <p className="note">It's gone.</p>;
      return (
        <SummonMemberPanel
          member={m}
          reg={registry}
          act={live.current.act}
          inCombat={!!cur.combat}
          openHp={() => sub(() => openSummonHp(id, true))}
          onTraitRoll={(title, dice, type) => openTraitRoll(title, dice, type, summonRollOpts(id))}
          onCheck={(title, base) => openRoll(title, base, undefined, summonRollOpts(id))}
          onRollInitiative={() => {
            const b = summonBlock(registry, m);
            openRoll(`${b?.name ?? "It"}: initiative`, b?.initiative ?? { total: 0, parts: [], dice: [], advantage: [], disadvantage: [], suggestions: [] }, undefined, {
              ...summonRollOpts(id),
              onTotal: (n) => live.current.act("summonInitiative", { group: m.group, id, value: n }, `Initiative ${n}.`),
            });
          }}
          onAddEffect={() =>
            push(`Effect on ${m.name ?? registry.find(m.creature, "creature")?.name ?? "it"}`, () => (
              <AddEffectPanel
                registry={registry}
                act={live.current.act}
                close={() => openSummonMember(id)}
                already={(m.effects ?? []).map((e) => e.effect)}
                onPick={(d, choice, slotLevel) => {
                  live.current.act("summonEffect", { id, effect: d.id, add: true, ...(d.rounds ? { rounds: d.rounds } : d.minutes ? { rounds: d.minutes * 10 } : {}), ...(choice ? { choice } : {}), ...(slotLevel ? { slotLevel } : {}) }, `${d.name} on ${m.name ?? registry.find(m.creature, "creature")?.name ?? "it"}.`);
                  openSummonMember(id);
                }}
              />
            ))
          }
          onSpell={(spell, source) => openSummonSpell(id, spell, source)}
          me={{ name: cur.name, hp: cur.hp.current }}
          physical={cur.settings.physicalDice ?? true}
          openAttack={(a) => {
            const kind = a.action === "bonus" ? "bonus" : "attack";
            openRoll(a.name, a.attack, a, {
              ...summonRollOpts(id),
              onCommit: () => live.current.act("summonEconomy", { id, kind, used: true }, kind === "bonus" ? "Its bonus action." : "Its attack."),
            });
          }}
          back={() => openSummonGroup(m.group)}
        />
      );
    });

  /** A spell a summoned creature casts. */
  const openSummonSpell = (id: string, spell: { name: string; id?: string }, source: SpellSource) =>
    open(spell.id ? registry.find(spell.id, "spell")?.name ?? spell.name : spell.name, () => {
      const m = live.current.character?.summons.find((x) => x.id === id);
      if (!m) return <p className="note">It's gone.</p>;
      return (
        <SummonSpellPanel
          member={m}
          reg={registry}
          spell={spell}
          source={source}
          act={live.current.act}
          back={() => openSummonMember(id)}
          onRoll={(sp, level) => {
            const d = registry.find(m.creature, "creature");
            if (!d) return openSummonMember(id);
            const a = creatureSpellRoll(d, sp, level, source.info);
            const sa = summonBlock(registry, m)?.spellAttack;
            if (sa) a.attack = { ...sa, parts: [...a.attack.parts, ...sa.parts], total: a.attack.total + sa.total };
            openRoll(`${d.name}: ${sp.name}`, a.attack, sp.range ? { ...a, reach: sp.range } : a, { ...summonRollOpts(id), ...(sp.attack ? {} : { damageOnly: true }), ...(a.saveNote ? { notes: [a.saveNote] } : {}) });
          }}
        />
      );
    });

  /** After casting a summoning spell: pick the creatures. */
  const openSummon = (summonId: string, slot: number, caster?: { attack: number; dc: number }) =>
    open(registry.find(summonId, "summon")?.name ?? "Summon", () => (
      <SummonPicker
        reg={registry}
        summon={summonId}
        slot={slot}
        {...(caster ? { caster } : {})}
        {...(() => {
          // How many, rolled (Horn of Valhalla: 3d4 + 3 berserkers).
          const dice = registry.find(summonId, "summon")?.countDice;
          if (dice) return { countOverride: Math.max(1, rollDice(dice).total) };
          // How many by a class level (Theros: half your druid level of Heammer Wisps).
          const by = registry.find(summonId, "summon")?.countByClass;
          if (!by) return {};
          const lvl = live.current.character?.classes.find((x) => x.class === by.class)?.level ?? 0;
          return { countOverride: Math.max(1, Math.floor(lvl / by.divide)) };
        })()}
        onSummon={(creatures) => {
          const def = registry.find(summonId, "summon")!;
          const group = crypto.randomUUID().slice(0, 8);
          // A feature's summons (Theros) have no spell: the summon itself names the group.
          live.current.act("summon", { spell: def.spell ?? def.id, group, creatures, ...(def.concentration && !def.staysHostile ? { concentration: true } : {}) }, `${def.name}.`);
          openSummonGroup(group);
        }}
      />
    ));

  /** A companion's own initiative: d20 + its Dexterity. */
  /** Whether this character's rolls are made by the app (so 3D dice can be thrown for them, when they're on). */
  const appRolls = () => live.current.character?.settings.physicalDice === false;
  const setCompanionInit = (id: string, r: number) => {
    const cur = live.current.sheet?.companions.find((x) => x.id === id);
    const dex = cur?.form?.abilities.dex.modifier ?? 0;
    live.current.act("companionInitiative", { companion: id, value: r + dex }, `${cur?.name ?? "Companion"}: initiative ${r} ${dex >= 0 ? "+" : "−"} ${Math.abs(dex)} = ${r + dex}.`);
  };
  const rollCompanionInit = (id: string) => {
    const name = live.current.sheet?.companions.find((x) => x.id === id)?.name;
    void rollOrThrow("1d20", appRolls(), name).then((r) => setCompanionInit(id, r.total));
  };

  const setSummonInit = (group: string, r: number, id?: string) => {
    const m = live.current.character?.summons.find((s) => s.group === group && (!id || s.id === id));
    const d = m ? registry.find(m.creature, "creature") : undefined;
    const dex = d ? Math.floor(((d.abilities.dex ?? 10) - 10) / 2) : 0;
    live.current.act("summonInitiative", { group, ...(id ? { id } : {}), value: r + dex }, `Initiative ${r} ${dex >= 0 ? "+" : "−"} ${Math.abs(dex)} = ${r + dex}.`);
  };
  const rollSummonInit = (group: string, id?: string) => {
    const m = live.current.character?.summons.find((s) => s.group === group && (!id || s.id === id));
    void rollOrThrow("1d20", appRolls(), m?.name ?? (m ? registry.find(m.creature, "creature")?.name : undefined)).then((r) => setSummonInit(group, r.total, id));
  };

  const openSummonHp = (id: string, fromMember = false) =>
    open("Summoned creature's hit points", () => {
      const m = live.current.character?.summons.find((s) => s.id === id);
      const max = m ? registry.find(m.creature, "creature")?.hp ?? m.hp : 0;
      const back = () => (m ? (fromMember ? openSummonMember(id) : openSummonGroup(m.group)) : close());
      return (
        <HpPad
          sourceToggles
          below={m ? <SummonMaxHp member={m} reg={registry} act={live.current.act} /> : null}
          onDamage={(amount, type, src) => {
            if (!m) return back();
            const prompts = live.current.act("summonHp", { id, damage: amount, ...(type ? { type } : {}), ...src }, `${amount}${type ? ` ${src?.magical ? "magical " : ""}${type}` : ""} damage.`);
            // Concentrating and still up: its Constitution save (DC 10 or half the damage) opens right away.
            const check = prompts.find((p) => p.kind === "concentration" && p.summon === id);
            if (check) openSummonConcCheck(id, check.dc, fromMember);
            else back();
          }}
          onHeal={(amount) => {
            if (m) live.current.act("summonHp", { id, hp: Math.min(max, m.hp + amount) }, `Healed ${amount}.`);
            back();
          }}
          onSet={(n) => {
            if (m) live.current.act("summonHp", { id, hp: n }, `Hit points set to ${n}.`);
            back();
          }}
          max={max}
          onTemp={() => back()}
          temp={0}
        />
      );
    });

  /** A summoned creature's concentration save after damage; a failure ends it. */
  const openSummonConcCheck = (id: string, dc: number, fromMember: boolean) => {
    const m = live.current.character?.summons.find((x) => x.id === id);
    if (!m) return;
    const b = summonBlock(registry, m);
    const name = m.name ?? b?.name ?? "It";
    const back = () => (fromMember ? openSummonMember(id) : openSummonGroup(m.group));
    open(`${name}: concentration`, () => (
      <>
        <button className="link back-link" onClick={back}>
          ‹ Back to {name}
        </button>
        <Composer
          title={`${name}: concentration on ${m.concentrating}`}
          base={b?.saves.con ?? { total: 0, parts: [], dice: [], advantage: [], disadvantage: [], suggestions: [] }}
          dc={dc}
          dcLabel="Constitution saving throw"
          onOptionsUsed={summonRollOpts(id).onOptionsUsed}
          physical={live.current.character?.settings.physicalDice ?? true}
          onPhysicalChange={setPhysicalDice}
          onRolled={(r) => live.current.addRoll(r)}
          onCheck={(passed) => {
            if (!passed) live.current.act("summonConcentration", { id, spell: null }, `${name} loses concentration.`);
          }}
        />
      </>
    ));
  };

  const openSummonGroup = (group: string) =>
    open("Summoned", () =>
      live.current.character ? (
        <SummonGroupPanel character={live.current.character} reg={registry} group={group} act={live.current.act} openRoll={openRoll} openHp={(id: string) => sub(() => openSummonHp(id))} rollInitiative={rollSummonInit} openMember={openSummonMember} />
      ) : null,
    );

  /** The stat block while transformed. */
  /** After a roll in a form: back to its stat block. */
  const backToShape = () => ({ label: `Back to ${live.current.sheet?.shape?.name ?? "your form"}`, to: () => openShape() });
  const openShape = () =>
    open(live.current.sheet?.shape?.name ?? "Your form", () => {
      const cur = live.current;
      const s = cur.sheet?.shape;
      if (!s || !cur.sheet || !cur.character) return <p className="note">You're back in your normal form.</p>;
      return (
        <ShapePanel
          shape={s}
          sheet={cur.sheet}
          act={cur.act}
          openRoll={(t: string, b: RollBreakdown, a?: WeaponAttack) => openRoll(t, b, a, { back: backToShape() })}
          openHp={openHp}
          recharging={cur.character.shape?.recharge ?? []}
          openAttack={(a) => openAttack(a, { back: backToShape() })}
          onTraitRoll={(t, d, ty) => openTraitRoll(t, d, ty, { back: backToShape() })}
          {...(cur.character.combat ? { attacksMade: cur.character.combat.attacks } : {})}
          onUseAction={(name, economy) =>
            guard({ name, economy }, () => {
              if (live.current.character?.combat) live.current.act("useEconomy", { kind: economy, amount: 1 }, `${name}: ${economy === "bonus" ? "bonus action" : economy} used.`);
            })
          }
          normalHp={{ current: cur.character.hp.current, max: cur.sheet.hpMax.total }}
          onAnotherForm={() => {
            const effectId = live.current.character?.shape?.effect;
            openTransform(s.kind === "animalshapes" ? "animalshapes" : "shapechange", effectId ? { effectId } : {});
          }}
          onRevert={() =>
            guard({ name: "Change back", economy: s.kind === "wildshape" ? "bonus" : "free" }, () => {
              if (s.kind === "wildshape" && live.current.character?.combat) live.current.act("useEconomy", { kind: "bonus", amount: 1 }, "Bonus action used.");
              live.current.act("revert", {}, "Back in your normal form.");
              close();
            })
          }
          onHealSlot={(level, pact) =>
            guard({ name: "Combat Wild Shape healing", economy: "bonus" }, async () => {
              const healed = (await rollOrThrow(`${level}d8`, appRolls(), "healing")).total;
              live.current.act("spendSlot", { level, pact: !!pact }, pact ? "Pact slot spent." : `Level ${level} slot spent.`);
              if (live.current.character?.combat) live.current.act("useEconomy", { kind: "bonus", amount: 1 }, "Bonus action used.");
              live.current.act("heal", { amount: healed }, `Combat Wild Shape: ${level}d8 = ${healed} HP.`);
              openShape();
            })
          }
        />
      );
    });

  const monkLevel = () => live.current.character?.classes.find((x) => x.class === "class:monk")?.level ?? 0;
  /** An unarmed strike as the monk makes it (the bonus-action one for Flurry of Blows). */
  const unarmed = (bonus: boolean) => live.current.sheet?.attacks.find((x) => x.attackId === (bonus ? "martial-arts-bonus" : "martial-arts")) ?? live.current.sheet?.attacks.find((x) => x.attackId === "martial-arts");

  /** Deflect Missiles and Slow Fall: the damage taken, the reduction, and what's left. */
  /** A fall: its dice by the height, Slow Fall and Feather Fall, then the damage and landing prone. */
  const openFall = () => {
    const sh = live.current.sheet!;
    const slow = sh.actions.find((x) => x.id === "slow-fall");
    const featherFall = !!live.current.character?.effects.some((e) => e.effect === "effect:feather-fall");
    open("Fall", () => (
      <FallPanel
        {...(slow ? { slowFall: 5 * monkLevel() } : {})}
        featherFall={featherFall}
        physical={live.current.character?.settings.physicalDice ?? true}
        onDone={(dmg, usedSlow) => {
          if (usedSlow && slow) live.current.act("useAction", { action: slow.id }, "Slow Fall: reaction used.");
          // No damage (Feather Fall, Slow Fall taking it all, under 10 ft): you land on your feet.
          if (dmg <= 0) return close();
          withZeroHp({ amount: dmg, damageType: "bludgeoning" }, (extra) => {
            live.current.act("damage", { amount: dmg, damageType: "bludgeoning", ...extra }, `Fell: ${dmg} bludgeoning damage.`);
            live.current.act("addEffect", { instanceId: crypto.randomUUID(), effect: "condition:prone" }, "You land prone.");
            close();
          });
        }}
      />
    ));
  };

  const openReduce = (a: ActionResult) => {
    const sh = live.current.sheet!;
    const deflect = a.id === "deflect-missiles";
    const lvl = monkLevel();
    const dex = sh.abilities.dex.modifier;
    const use = () => live.current.act("useAction", { action: a.id }, `${a.name}: reaction used.`);
    open(a.name, () => (
      <DamageReducePanel
        what={deflect ? "Damage reduced" : "Slow Fall"}
        {...(deflect ? { die: 10 } : {})}
        flat={deflect ? dex + lvl : 5 * lvl}
        flatLabel={deflect ? `Dexterity ${signed(dex)} + monk level ${lvl}` : `5 × monk level ${lvl}`}
        physical={live.current.character?.settings.physicalDice ?? true}
        onApply={(left, reduced) => {
          use();
          if (left > 0) {
            return withZeroHp({ amount: left }, (extra) => {
              live.current.act("damage", { amount: left, ...extra }, `${a.name} stopped ${reduced}: ${left} damage taken.`);
              close();
            });
          }
          close();
        }}
        {...(deflect
          ? {
              onCatch: (throwBack: boolean) => {
                use();
                if (!throwBack) return close();
                live.current.act("spendResource", { resource: "ki" }, "1 ki spent: thrown back.");
                const base = unarmed(false);
                if (!base) return close();
                // As a monk weapon: proficient, Dexterity, the Martial Arts die.
                // A ranged attack: nothing that needs a melee hit or an unarmed strike (Stunning Strike, Hand of Harm).
                const meleeOnly = (sg: { label: string; reason?: string }) => /^(Stunning Strike|Hand of Harm)$/.test(sg.label) || /\bmelee\b|unarmed strike/i.test(sg.reason ?? "");
                const thrown = {
                  ...base,
                  attackId: "deflect-missiles-throw",
                  name: "Deflected missile",
                  mode: "ranged" as const,
                  range: [20, 60] as [number, number],
                  attack: { ...base.attack, suggestions: base.attack.suggestions.filter((sg) => !meleeOnly(sg)) },
                  damage: { ...base.damage, bonus: { ...base.damage.bonus, suggestions: base.damage.bonus.suggestions.filter((sg) => !meleeOnly(sg)) } },
                };
                openRoll(thrown.name, thrown.attack, thrown);
              },
            }
          : {})}
      />
    ));
  };

  /** Flurry of Blows: two unarmed strikes; a Way of Mercy monk can swap strikes for Hand of Healing. */
  const openFlurry = () => {
    const sh = live.current.sheet;
    const strike = unarmed(true);
    const healing = sh?.actions.find((x) => x.id === "hand-of-healing");
    const both = monkLevel() >= 11 && healing;
    const strikes = (n: number) => {
      if (!strike) return close();
      openRoll(strike.name, strike.attack, strike, {
        optionInfo: () => optionInfoFor(strike),
        onDamageOptions: (labels) => {
          const once = labels.filter((l) => strike.damage.bonus.suggestions.some((sg) => sg.label === l && sg.oncePerTurn));
          if (once.length && live.current.character?.combat) live.current.act("markOnce", { labels: once }, `${once.join(", ")} used this turn.`);
          for (const l of labels) {
            const f = live.current.sheet?.actions.find((x) => x.name === l && x.cost && x.economy === "free");
            // Flurry of Healing and Harm (11th): Hand of Harm costs no ki in a Flurry.
            if (f && !holdingOn(f) && !(both && f.id === "hand-of-harm")) live.current.act("useAction", { action: f.id }, `${f.name}: ${f.cost!.amount} ki spent.`);
          }
        },
        ...(n > 1 ? { repeat: { count: n, what: "unarmed strikes" } } : {}),
      });
    };
    const heal = (then?: () => void) => {
      if (!healing) return;
      live.current.act("useAction", { action: healing.id, free: true }, "Hand of Healing in the Flurry: no ki spent.");
      const h = healing.heal;
      const dice = h ? `${h.dice.join("+")}${h.flat ? (h.flat > 0 ? `+${h.flat}` : String(h.flat)) : ""}` : "1d4";
      openTraitRoll("Hand of Healing", dice, "healing", then ? { back: { label: "On to the strike", to: then } } : {});
    };
    // Intoxicated Frenzy (Drunken Master 17th): up to five strikes, each at a different creature.
    const frenzy = sh?.features.some((f) => f.id === "feature:way-of-the-drunken-master-intoxicated-frenzy");
    if (frenzy)
      return open("Flurry of Blows", () => (
        <Choose
          question="Intoxicated Frenzy: up to three more strikes, each one against a different creature."
          options={[
            { label: "Two unarmed strikes", onPick: () => strikes(2) },
            { label: "Three strikes (three creatures)", onPick: () => strikes(3) },
            { label: "Four strikes (four creatures)", onPick: () => strikes(4) },
            { label: "Five strikes (five creatures)", onPick: () => strikes(5) },
          ]}
        />
      ));
    if (!healing) return strikes(2);
    open("Flurry of Blows", () => (
      <Choose
        question="Two unarmed strikes, or swap one for Hand of Healing (no ki)?"
        options={[
          { label: "Hand of Healing, then one strike", onPick: () => heal(() => strikes(1)) },
          ...(both ? [{ label: "Two Hands of Healing (no ki)", onPick: () => heal(() => heal()) }] : []),
          { label: "Two unarmed strikes", onPick: () => strikes(2) },
        ]}
      />
    ));
  };

  /** An effect's spell attack (Spiritual Weapon): your bonus action, then the spell's attack and damage at the level it was cast with. */
  const rollEffectSpell = (a: ActionResult) => {
    const sp = live.current.sheet?.spells.find((x) => x.id === a.rollsSpell);
    if (!sp) return;
    const inst = live.current.character?.effects.find((e) => e.id === a.effectInstanceId);
    const level = inst?.castLevel ?? sp.level;
    guard({ name: a.name, economy: a.economy, actionId: a.id }, () => {
      if (live.current.character?.combat) live.current.act("useAction", { action: a.id }, `${a.name}.`);
      rollSpell(sp, level, false);
    });
  };

  /** A feature's use: its panel, with what it does. From Play's Features (`fromResource`), also a way to spend the use alone. */
  /** Tales from Beyond: bestowing the tale you hold, with what that tale does (Tales.tsx). */
  const openTaleBestow = (a: ActionResult) => {
    const c0 = live.current.character!;
    const held = c0.effects.find((e) => e.effect === "custom" && /-held-tales-from-beyond(-second)?$/.test(e.id));
    const n = taleNumber(held?.custom?.text);
    if (!n) return open(a.name, <p className="note">No tale held: roll one first (Tales from Beyond: a tale, a bonus action and a Bardic Inspiration use).</p>);
    const sh = live.current.sheet!;
    const die = (sh.actions.find((x) => x.id === "tales-from-beyond")?.roll?.dice[0] ?? "1d6").replace(/^\d+/, "");
    const sc = sh.spellcasting.find((x) => x.id === "bard") ?? sh.spellcasting[0];
    const ENDS = ["condition:blinded", "condition:deafened", "condition:paralyzed", "condition:petrified", "condition:poisoned"];
    const conditionsOnMe = c0.effects.filter((e) => ENDS.includes(e.effect)).map((e) => ({ instance: e.id, name: registry.find(e.effect, "effect")?.name ?? e.effect }));
    open(a.name, () => (
      <TaleBestowPanel
        tale={n}
        die={die}
        cha={sh.abilities.cha.modifier}
        bardLevel={c0.classes.find((cl) => cl.class === "class:bard")?.level ?? 0}
        dc={sc?.saveDc.total ?? 8}
        attack={sc?.attack.total ?? 0}
        targets={featureTargets(a)}
        conditionsOnMe={conditionsOnMe}
        physical={live.current.character?.settings.physicalDice ?? true}
        roll={async (f) => (await rollOrThrow(f, true, undefined, { source: "Tales from Beyond" })).total}
        onBestow={(b) =>
          guard({ name: a.name, economy: "action" }, () => {
            live.current.act("useAction", { action: a.id }, `${a.name}: ${b.said}`);
            const what = `Tale of the ${b.name}`;
            const choice = b.effect === "other:spirit-tale-traveler" ? undefined : die;
            const tempTo = (id: string, amount: number) => {
              if (id === "me") live.current.act("setTempHp", { amount: Math.max(amount, live.current.character?.hp.temp ?? 0) }, `${what}: ${amount} temporary HP.`);
              else if (id.startsWith("summon:")) live.current.act("summonHp", { id: id.slice("summon:".length), temp: amount }, `${what}: ${amount} temporary HP.`);
              else if (id.startsWith("party:")) toParty(id, [{ type: "setTempHp", payload: { amount } }], `${what}: ${amount} temporary HP.`);
              else if (id !== "other") live.current.act("setTempHp", { amount, companion: id }, `${what}: ${amount} temporary HP.`);
            };
            const effectOn = (id: string) => {
              if (!b.effect) return;
              // Phantom on you: until the end of your next turn (tags count down as your turns end; this one is ending too).
              const rounds = b.effect === "other:spirit-tale-phantom" ? 2 : undefined;
              if (id === "me") live.current.act("addEffect", { instanceId: crypto.randomUUID(), effect: b.effect, ...(choice ? { choice } : {}), ...(rounds ? { rounds } : {}) }, `${what} on you${choice ? ` (${choice})` : ""}.`);
              else if (id !== "other") giveEffectTo(id, b.effect, choice, what);
            };
            if (b.total !== undefined && (b.tale === 3 || b.tale === 6)) {
              tempTo(b.target, b.total);
              if (b.second) tempTo(b.second, b.total);
            }
            if (b.tale === 11 && b.total !== undefined && b.target !== "other") healTarget(b.target, b.total, what);
            if (b.endCondition) live.current.act("removeEffect", { instanceId: b.endCondition }, `${what}: a condition ends.`);
            if (b.effect) effectOn(b.target);
            // Runaway on you: the teleport takes your reaction.
            if (b.tale === 4 && b.target === "me" && live.current.character?.combat) live.current.act("useEconomy", { kind: "reaction", amount: 1 }, "Tale of the Runaway: your reaction teleports you up to 30 ft.");
            // Renowned Duelist: your melee spell attack against the target, then its damage (2 dice + Charisma, force).
            if (b.tale === 2) {
              const flat = (parts: { label: string; value: number }[]) => ({ total: parts.reduce((t, p) => t + p.value, 0), parts, dice: [], advantage: [], disadvantage: [], suggestions: [] });
              const duel: WeaponAttack = {
                attackId: "tale:renowned-duelist",
                name: "Tale of the Renowned Duelist",
                mode: "melee",
                action: "attack",
                ability: sc?.ability ?? "cha",
                proficient: true,
                attack: flat(sc?.attack.parts ?? [{ label: "Spell attack", value: 0 }]),
                damage: { dice: `2${die}`, type: "force", bonus: flat([{ label: "Charisma", value: sh.abilities.cha.modifier }]), onCrit: [], critExtraDice: [] },
                properties: [],
              };
              return openRoll(duel.name, duel.attack, duel, { notes: ["A melee spell attack (Tales from Beyond): the bestowing action is already spent."] });
            }
            close();
          })
        }
      />
    ));
  };

  /**
   * Rage just started and Frenzy is there (Path of the Berserker): frenzy too? A bonus-action melee attack on each
   * of your later turns while it lasts; one level of exhaustion when it ends (the app adds it). False: nothing to ask.
   */
  const askFrenzy = (): boolean => {
    const sh = live.current.sheet;
    const frenzy = sh?.actions.find((x) => x.id === "frenzy");
    if (!frenzy || live.current.character?.toggles.includes("frenzied")) return false;
    open("Frenzy?", () => (
      <Choose
        question="Go into a frenzy with this rage?"
        detail="While the rage lasts: one melee weapon attack as a bonus action on each of your turns after this one (Frenzy attack). When the rage ends: one level of exhaustion; the app adds it."
        options={[
          { label: "No, just rage", onPick: () => close() },
          {
            label: "Frenzy",
            onPick: () => {
              live.current.act("useAction", { action: frenzy.id }, "Frenzy: a melee weapon attack as a bonus action on each of your later turns; one level of exhaustion when the rage ends.");
              close();
            },
          },
        ]}
      />
    ));
    return true;
  };

  const openFeature = (a: ActionResult, fromResource?: { resource: string; name: string }, onUseOverride?: (rolled?: number) => void, forWhom?: string, warnedWith = false) => {
    if (a.rollsSpell) return rollEffectSpell(a);
    if (a.id === "tales-from-beyond-bestow") return openTaleBestow(a);
    if (a.id === "iron-flask-trap" || a.id === "iron-flask-release") return openIronFlask(a);
    if (a.id === "wild-shape") return openTransform("wildshape");
    if (a.id === "deflect-missiles" || a.id === "slow-fall") return openReduce(a);
    if (a.fall) return openFall();
    // Dwarven Fortitude: when you Dodge, spend a Hit Die to heal, as on a short rest.
    if (a.id === "dwarven-fortitude") {
      const dice = (live.current.sheet?.hitDice ?? []).filter((h) => h.total - h.used > 0);
      return open(a.name, () => (
        <>
          <p className="note">{a.note}</p>
          {dice.length ? (
            dice.map((h) => (
              <button key={h.die} className="big primary wide" style={{ marginTop: 8 }} onClick={() => openHitDie(h.die)}>
                Spend a {h.die} ({h.total - h.used} left)
              </button>
            ))
          ) : (
            <p className="note warn">No Hit Dice left until a long rest.</p>
          )}
        </>
      ));
    }
    // Part of the Attack action (Shield Master's shove): with no Attack action taken this turn, or no shield, it says so first.
    if (a.withAttackAction && !warnedWith) {
      const cb = live.current.character?.combat;
      const why = [
        ...(cb && cb.attacks === 0 ? ["you haven't taken the Attack action this turn"] : []),
        ...(a.id.startsWith("shield-master") && !(live.current.character?.inventory ?? []).some((i) => i.equipped && registry.find(i.item, "item")?.category === "shield") ? ["you aren't holding a shield"] : []),
      ];
      if (why.length)
        return open(a.name, () => (
          <Choose
            question={`${a.name}: ${why.join(", and ")}.`}
            detail={a.note}
            options={[
              { label: "Cancel", onPick: () => close() },
              { label: "Use it anyway", onPick: () => openFeature(a, fromResource, onUseOverride, forWhom, true) },
            ]}
          />
        ));
    }
    // An opportunity attack: which melee weapon (it uses your reaction).
    if (a.id === "common-opportunity-attack") {
      const melee = (live.current.sheet?.attacks ?? []).filter((x) => x.action === "attack" && x.mode === "melee" && !x.offHand);
      return open(a.name, () => (
        <>
          <p className="note">{a.note}</p>
          {melee.length ? (
            <div className="group">
              {melee.map((x) => (
                <AttackRow key={`oa-${x.attackId}-${x.itemInstanceId ?? ""}`} a={x} openAttack={(w) => openAttack(w, { reaction: true })} />
              ))}
            </div>
          ) : (
            <p className="note warn">No melee weapon to attack with: an unarmed strike, or equip one in Items.</p>
          )}
        </>
      ));
    }
    // A free cast (Haunted: Invisibility) opens the spell itself, where the free use casts it.
    const free = a.spells?.[0] && live.current.sheet?.spells.find((x) => x.id === a.spells![0]!.id && x.list.id === a.spells![0]!.list);
    if (free) return openSpell(free);
    open(a.name, () => {
      const current = live.current.sheet?.actions.find((x) => x.id === a.id) ?? a;
      const feature = live.current.sheet?.features.find((f) => f.id === current.featureId);
      return (
        <FeaturePanel
          a={current}
          {...(!onUseOverride && (current.attack || featureDamage(current, current.roll?.types?.[0])) ? { damageRoll: true } : {})}
          {...(forWhom ? { defaultTarget: forWhom } : {})}
          beaconIds={[
            ...allTargets().filter((t) => t.effects.includes(BEACON_EFFECT)).map((t) => t.id),
            ...(live.current.sheet?.selfMaxHealing ? ["me"] : []),
          ]}
          {...(live.current.sheet?.selfMaxHealing && !live.current.character?.effects.some((e) => e.effect === BEACON_EFFECT) ? { maxLabels: { me: live.current.sheet.selfMaxHealing } } : {})}
          onMaxWith={(label, spends) => {
            if (spends) {
              const r = live.current.sheet?.resources.find((x) => x.id === spends.resource);
              live.current.act("spendResource", { resource: spends.resource, amount: spends.amount }, `${label}: ${r?.name ?? "use"} spent.`);
            }
            if (label === "Destructive Wrath") playFx({ kind: "wrath" });
          }}
          {...(fromResource
            ? {
                onJustSpend: () => {
                  live.current.act("spendResource", { resource: fromResource.resource, amount: current.cost?.amount ?? 1 }, `${fromResource.name} used (without its effect).`);
                  close();
                },
              }
            : {})}
          physical={live.current.character?.settings.physicalDice ?? true}
          text={feature?.text}
          {...(current.check
            ? {
                checks: current.check.skills.flatMap((sk) => {
                  const r = live.current.sheet?.skills[sk as Skill];
                  return r ? [{ skill: sk, name: SKILL_NAMES[sk as Skill], bonus: signed(r.total) }] : [];
                }),
              }
            : {})}
          {...(current.others || current.gives || current.spendAmount?.heals ? { targets: featureTargets(current) } : {})}
          {...(MULTI_TARGET[current.id] ? { multi: MULTI_TARGET[current.id] === "con" ? Math.max(1, live.current.sheet?.abilities.con.modifier ?? 1) : (MULTI_TARGET[current.id] as number) } : {})}
          {...(current.spendAmount?.cures
            ? {
                curable: (who: string) => curableOn(who),
                onCure: (who: string, keys: string[], others: number) => {
                  const n = keys.length + others;
                  const amount = n * current.spendAmount!.cures!.each;
                  const list = curableOn(who);
                  const names = keys.map((k) => list.find((x) => x.key === k)?.name ?? k);
                  guard({ name: current.name, economy: current.economy, actionId: current.id }, () => {
                    const whoName = who === "me" ? "you" : who === "other" ? "the creature you touched" : allTargets().find((t) => t.id === who)?.name ?? "it";
                    live.current.act("useAction", { action: current.id, amount, healSelf: false, onMe: who === "me" }, `${current.name}: ${amount} points to end ${[...names, ...(others ? [`${others} more`] : [])].join(", ")} on ${whoName}.`);
                    for (const k of keys) list.find((x) => x.key === k)?.end();
                    flashForFeature(current.id, { zenith: hasZenith(live.current.character) });
                    close();
                  });
                },
              }
            : {})}
          {...(current.recoversSlots || current.slotHeal
            ? {
                slots: live.current.sheet?.spellSlots ?? [],
                onSlots: (p: { slots?: number[]; slot?: number; rolled?: number }) =>
                  guard({ name: current.name, economy: current.economy, actionId: current.id }, () => {
                    const label = p.slots
                      ? `${current.name}: ${p.slots.map((l) => `level ${l}`).join(", ")} back.`
                      : `${current.name}: a level ${p.slot} slot for ${p.rolled ?? 0} hit points.`;
                    live.current.act("useAction", { action: current.id, ...(p.slots ? { slots: p.slots } : {}), ...(p.slot ? { slot: p.slot } : {}), ...(p.rolled !== undefined ? { rolled: p.rolled } : {}) }, label);
                    if (p.slot && p.rolled) live.current.act("heal", { amount: p.rolled }, `Healed ${p.rolled}.`);
                    flashForFeature(current.id, { zenith: hasZenith(live.current.character) });
                    close();
                  }),
              }
            : {})}
          onUse={function use(rolled, free, check, choice, spend, onMe, target): void {
            // A rider spent from Play (Fire Rune's 2d6 rolled now): its own way of being used.
            if (onUseOverride) {
              onUseOverride(rolled);
              return close();
            }
            // Readying a spell: pick it, then cast it now and hold it.
            if (choice === "Cast a Spell" && current.choose) return openReadySpell();
            if (a.id === "preserve-life") return openPreserveLife(!!free);
            if (a.id === "healer-kit") return openHealer();
            // Hound of Ill Omen: whom is it after?
            if (a.id === HOUND && choice === undefined) return openQuarry(current.name, (q) => use(rolled, free, check, q, spend, onMe, target));
            const payload = {
              action: a.id,
              ...(rolled === undefined ? {} : { rolled }),
              ...(free ? { free: true } : {}),
              ...(choice ? { choice } : {}),
              ...(spend ? { amount: spend.amount, healSelf: spend.healSelf } : {}),
              ...(onMe !== undefined ? { onMe } : {}),
            };
            // Damage rolled in the roll window (Booming Blade: the target moved): the use now, the dice there.
            const fd = rolled === undefined && !free && !spend && !onUseOverride ? featureDamage(current, choice ?? current.roll?.types?.[0]) : undefined;
            // A spell attack it makes (Tentacle of the Deeps): the use now, the attack and its damage in the roll window.
            const fa = rolled === undefined && !free && !spend && !onUseOverride && current.attack && current.roll ? current : undefined;
            const label = a.id === HOUND && choice
              ? `${a.name}: it's after ${choice.slice(choice.indexOf("|") + 1)}.`
              : fa
              ? `${a.name} used: its attack next.`
              : fd
              ? `${a.name}: ${fd.dice} ${fd.type} damage to roll.`
              : spend
              ? a.spendAmount?.tempHp
                ? `${a.name}.`
                : `${a.name}: ${spend.amount} ${spend.healSelf ? "hit points to yourself" : "points spent"}.`
              : choice && current.roll?.afterChoice && rolled !== undefined
              ? `${a.name}: ${choice}, ${rolled} ${current.roll.label}.`
              : choice && current.roll?.types?.includes(choice) && rolled !== undefined
              ? `${a.name}: ${rolled} ${choice} damage.`
              : choice && current.untilTurnStart && !current.choiceToggles
              ? `${a.name}: ${choice}. Use your reaction when the trigger happens.`
              : choice && current.untilTurnStart
              ? `${a.name}: ${choice}, until the start of your next turn.`
              : choice
              ? `${a.name}: ${choice.replace(/ \(not enough\)$/, "")}.`
              : free ? `${a.name} switched on (nothing spent).` : current.roll && rolled !== undefined ? `${a.name}: ${rolled} ${current.roll.label}.` : onMe === false ? `${a.name} used on another creature.` : `${a.name} used.`;
            if (free) {
              live.current.act("useAction", payload, label);
              if (current.id === "rage" && askFrenzy()) return;
              return close();
            }
            const go = () =>
              guard(
                {
                  name: current.name,
                  economy: current.asAttack ? "action" : current.economy,
                  ...(current.asAttack ? { attack: true } : current.anyTimes ? {} : { actionId: current.id }),
                  ...(current.notAfterMoving ? { notAfterMoving: true } : {}),
                },
                () => {
                  live.current.act("useAction", payload, label);
                  const intervention = INTERVENTIONS.has(current.id);
                  if (!intervention) noteEveryDays(current, rolled);
                  // Its effect on you (Bardic Inspiration on yourself, if your table allows it): the die it gives.
                  const die = current.gives && current.cost ? live.current.sheet?.resources.find((r) => r.id === current.cost!.resource)?.die : undefined;
                  if (current.gives && onMe) {
                    live.current.act("addEffect", { instanceId: crypto.randomUUID(), effect: current.gives.effect, ...(die ? { choice: die } : {}) }, `${current.name} on you${die ? ` (${die})` : ""}.`);
                  }
                  // On a companion or a summoned creature: its effect, or its healing.
                  // One creature, or several at once (Celestial Resilience: their ids joined by commas).
                  for (const one of (target ?? "").split(",").filter((x) => x && x !== "me" && x !== "other")) {
                    const healed = spend?.amount ?? (current.heal && rolled !== undefined ? rolled : undefined);
                    if (current.gives) giveEffectTo(one, current.gives.effect, die, current.name);
                    if (healed !== undefined && (current.heal || current.spendAmount?.heals)) healTarget(one, healed + (spend ? current.healBonus?.value ?? 0 : 0), current.name);
                    // A party member: what the feature does to them (temporary hit points, stabilized, a spell ended, or the feature itself on them).
                    if (one.startsWith("party:")) {
                      const pending = featureOnParty(current, one, rolled);
                      if (pending) return pending();
                    }
                  }
                  flashForFeature(current.id, { zenith: hasZenith(live.current.character) });
                  // Divine Intervention: when it was used, for the Backstory; then on as usual.
                  if (intervention) return askIntervention(current, rolled, () => followUp());
                  followUp();
                },
              );
            const followUp = () => {
                  // Path of the Berserker: frenzy too, as the rage starts?
                  if (current.id === "rage" && askFrenzy()) return;
                  // Its damage in the roll window: the total shows there, the dice in the damage type's look; with a save,
                  // who was in the area (party members asked, your own creatures tapped).
                  if (fa) return openFeatureAttack(fa);
                  if (fd) {
                    const fs = featureSave(current);
                    const what = current.roll!.label.replace(/^\w/, (x) => x.toUpperCase());
                    return openTraitRoll(current.name, fd.dice, fd.type, {
                      notes: [`${what}.`],
                      ...(fs ? { areaSave: { what: current.name, ability: fs.ability, dc: featureDc(fs), half: fs.half } } : {}),
                    });
                  }
                  // A feature that makes a creature save (Abjure Enemy, a Breath Weapon): which party members must, if any.
                  if (featureSave(current) && saveTargetList().length && !(target ?? "").startsWith("party:")) return openFeatureSaves(current, rolled);
                  // Hound of Ill Omen: straight to the companion it brought out.
                  if (current.summons) return openCompanion(current.summons.companion);
                  // Theros' Heammer Wisps: the summon's picker.
                  if (current.opensSummon && (!current.opensSummon.onChoice || current.opensSummon.onChoice === choice)) return openSummon(current.opensSummon.summon, 1);
                  const sk = check as Skill | undefined;
                  const base = sk && live.current.sheet?.skills[sk];
                  const grows = GROWING_AREAS[current.id];
                  if (grows) openGrowingArea(current.name, grows);
                  else if (current.id === "flurry-of-blows") openFlurry();
                  else if (sk && base) openRoll(`${current.name}: ${SKILL_NAMES[sk]}`, base, undefined, current.check?.dc !== undefined ? { dc: current.check.dc } : {});
                  else close();
            };
            if (current.cost && current.cost.remaining < current.cost.amount)
              open(current.name, () => (
                <Confirm
                  question="Are you sure?"
                  detail={`You have no ${current.cost!.name} left.`}
                  no="No, cancel"
                  yes={`Use ${current.name} anyway`}
                  onNo={close}
                  onYes={go}
                />
              ));
            else go();
          }}
        />
      );
    });
  };

  /** Whom a Hound of Ill Omen is sent after: it's gone when they drop, and they save worse with it beside them. */
  const openQuarry = (title: string, onPick: (choice: string) => void) =>
    open(title, () => (
      <>
        <p className="question">Whom is it after?</p>
        <p className="note">One creature you can see within 120 feet of you. While the hound is within 5 feet of it, it has disadvantage on saves against your spells; when it drops to 0 hit points, the hound is gone.</p>
        <div className="choice-grid">
          {saveTargetList().map((t) => (
            <button key={t.id} className="tag" onClick={() => onPick(quarryChoice(t))}>
              {t.name}
            </button>
          ))}
        </div>
        <button className="link" onClick={() => onPick(quarryChoice({ id: "", name: "someone the app doesn't know" }))}>
          Someone else (then the app can't tell when it falls)
        </button>
      </>
    ));
  /** Spells that can be readied: a casting time of 1 action. */
  const openReadySpell = () =>
    open("Ready a spell", () => {
      const list = (live.current.sheet?.spells ?? []).filter((sp) => castingEconomy(sp.castingTime) === "action" && sp.ready !== "not prepared");
      return (
        <>
          <p className="note">Only spells with a casting time of 1 action can be readied. It's cast now and held with your concentration.</p>
          <div className="group">
            {list.map((sp) => (
              <button className="row" key={`${sp.list.id}-${sp.id}`} onClick={() => sub(() => openSpell(sp, undefined, true))}>
                <div className="row-main">
                  <div className="row-title">{sp.name}</div>
                  <div className="row-sub">
                    {sp.level === 0 ? "Cantrip" : `Level ${sp.level}`}, {sp.list.label}
                    {sp.concentration ? ", concentration" : ""}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </>
      );
    });

  /** A wizard can copy a wizard spell (1st level or higher) from a scroll into the spellbook. */
  const copyable = (inst: { scroll?: { spell: string; stored?: boolean } | undefined }) => {
    // A Thinking Stone object isn't writing: nothing to copy.
    const d = inst.scroll && !inst.scroll.stored ? registry.find(inst.scroll.spell, "spell") : undefined;
    return !!d && d.level > 0 && d.classes.includes("wizard") && !!live.current.character?.classes.some((k) => k.class === "class:wizard");
  };
  const openCopyScroll = (instanceId: string) => {
    const inst = live.current.character?.inventory.find((i) => i.id === instanceId);
    const d = inst?.scroll ? registry.find(inst.scroll.spell, "spell") : undefined;
    if (!inst || !d) return;
    open(`Copy ${d.name}`, () => (
      <Composer
        title={`Arcana: copy ${d.name}`}
        base={live.current.sheet!.skills.arcana}
        dc={10 + d.level}
        dcLabel="Intelligence (Arcana) check"
        notes={[`Success: ${d.name} goes into your spellbook (${2 * d.level} hours, ${50 * d.level} gp from the spellbook fund). Either way the scroll is destroyed.`]}
        onOptionsUsed={recordOptions}
        onSpend={spendTicked}
        physical={live.current.character?.settings.physicalDice ?? true}
        onPhysicalChange={setPhysicalDice}
        onRolled={(r) => live.current.addRoll(r)}
        onCheck={(passed) => live.current.act("copyScroll", { instanceId, success: passed }, passed ? `${d.name}: copied.` : `${d.name}: not copied.`)}
      />
    ));
  };

  const openItem = (instanceId: string) => {
    const first = (live.current.character ?? c).inventory.find((i) => i.id === instanceId);
    if (!first) return;
    open(first.name ?? itemDef(effReg(), first.item).name, () => {
      const inst = live.current.character?.inventory.find((i) => i.id === instanceId);
      if (!inst) return <p className="note">This item has been removed.</p>;
      const scrollSpell = live.current.sheet?.spells.find((x) => x.list.id === `scroll-${inst.id}`);
      const custom = live.current.character?.customItems.find((x) => customItemId(x.id) === inst.item);
      const spells = [
        ...registry.list("spell").map((x) => ({ id: x.id, name: x.name, level: x.level, text: x.text, higher: x.higherLevels })),
        ...(live.current.character?.customSpells ?? []).map((x) => ({ id: customSpellId(x.id), name: x.name, level: x.level, text: x.description ? x.description.split(/\n{2,}/) : [] })),
      ];
      return (
        <ItemPanel
          inst={inst}
          def={itemDef(effReg(), inst.item)}
          bases={(itemDef(effReg(), inst.item).baseFrom ?? []).map((id) => ({ id, name: effReg().find(id, "item")?.name ?? id }))}
          {...(custom ? { custom, onEditCustom: () => sub(() => openCustomItem(custom.id, () => back())) } : {})}
          act={live.current.act}
          close={close}
          spells={spells}
          resources={live.current.sheet?.resources ?? []}
          holderPresent={(() => {
            const need = itemDef(effReg(), inst.item).storesSpells?.companion;
            return !need || !!live.current.character?.customCompanions.some((x) => x.from === need);
          })()}
          {...(() => {
            // Your best spellcasting's numbers, for a spell you store in an item (Ring of Spell Storing).
            const sc = [...(live.current.sheet?.spellcasting ?? [])].sort((a, b) => b.saveDc.total - a.saveDc.total)[0];
            return sc ? { mine: { dc: sc.saveDc.total, attack: sc.attack.total, name: live.current.character?.name ?? "" } } : {};
          })()}
          {...(scrollSpell ? { onRead: () => sub(() => openSpell(scrollSpell)) } : {})}
          {...(copyable(inst) ? { onCopy: () => sub(() => openCopyScroll(inst.id)) } : {})}
          onCustomSpell={() => sub(() => openCustomSpell(undefined, () => back()))}
          {...(inSession().length ? { giveTo: { mates: inSession().map((m) => ({ id: m.id, name: m.character.name })), onGive: (to: string, n: number) => void giveItem(inst.id, to, n) } } : {})}
          {...(itemDef(effReg(), inst.item).use ? { onUse: () => sub(() => openItemUse(inst.id)) } : {})}
          {...(pactFor(inst) ? { pact: pactFor(inst)! } : {})}
        />
      );
    });
  };

  /**
   * Effects that end when you attack or cast (Invisibility): ask before going
   * ahead. The roll still gets the effect's benefit (you were invisible when
   * you attacked); ending it is recorded right after.
   */
  const askEndsOn = (kind: "attack" | "cast", proceed: () => boolean | void, after?: () => void) => {
    const ending = live.current.sheet?.effects.filter((e) => e.endsOn?.includes(kind)) ?? [];
    const go = () => {
      if (proceed() !== false) after?.();
    };
    if (!ending.length) return go();
    const names = ending.map((e) => e.name).join(", ");
    open(names, () => (
      <Confirm
        question={`Does ${names} end?`}
        detail={`${names} ends for a target that ${kind === "attack" ? "attacks" : "casts a spell"}. You still have it for this ${kind === "attack" ? "attack" : "spell"}.`}
        no="No, keep it"
        yes={`Yes, end ${names}`}
        onNo={go}
        onYes={() => {
          go();
          for (const e of ending) {
            live.current.act("removeEffect", { instanceId: e.instanceId }, `${e.name} ended.`);
            if (e.concentration && live.current.character?.concentration?.name === e.name) live.current.act("endConcentration", {}, `Concentration on ${e.name} ended.`);
          }
        }}
      />
    ));
  };

  /**
   * What the roll should know about each optional modifier: Steady Aim already
   * used this turn starts ticked; with no bonus action left, after moving, or
   * with a bonus-action attack it warns; a once-per-turn option already used
   * (Sneak Attack) warns.
   */
  /**
   * Smites spend a slot you pick when the damage is rolled: Divine Smite any
   * spell slot (2d8, +1d8 a level above 1st, up to 5d8; +1d8 against undead or
   * fiends), Eldritch Smite a warlock slot (1d8 + 1d8 per slot level).
   */
  const smiteSlots = (label: string): OptionInfo["slots"] | undefined => {
    const divine = /^Divine Smite/.test(label);
    const eldritch = /^Eldritch Smite/.test(label);
    if (!divine && !eldritch) return undefined;
    const sh = live.current.sheet;
    const ch = live.current.character;
    if (!sh || !ch) return undefined;
    const choices: { key: string; label: string }[] = [];
    if (divine) for (const s of sh.spellSlots) if (s.total - s.used > 0) choices.push({ key: `slot:${s.level}`, label: `Level ${s.level} (${s.total - s.used} left)` });
    if (sh.pactSlots && sh.pactSlots.count - ch.pactSlotsUsed > 0) choices.push({ key: `pact:${sh.pactSlots.level}`, label: `Pact level ${sh.pactSlots.level} (${sh.pactSlots.count - ch.pactSlotsUsed} left)` });
    return {
      choices,
      ...(divine ? { extra: "Undead or fiend (+1d8)" } : {}),
      dice: (key, extra) => {
        const lvl = Number(key.split(":")[1]);
        const n = divine ? Math.min(5, 1 + lvl) + (extra ? 1 : 0) : 1 + lvl;
        return `${n}d8`;
      },
      onSpend: (key) => {
        const [kind, lvl] = key.split(":");
        live.current.act("spendSlot", { level: Number(lvl), pact: kind === "pact" }, `${divine ? "Divine Smite" : "Eldritch Smite"}: ${kind === "pact" ? "Pact" : `level ${lvl}`} slot spent.`);
      },
    };
  };

  /** Ki save DC: 8 + proficiency + Wisdom. */
  const kiDc = () => {
    const sh = live.current.sheet;
    return sh ? 8 + sh.proficiencyBonus + sh.abilities.wis.modifier : undefined;
  };

  /** Concentrating on it already (a foe marked with Favored Foe): its damage costs no other use. */
  const holdingOn = (f: ActionResult) => !!f.concentration && live.current.character?.concentration?.spell === `feature:${f.id}`;

  const optionInfoFor = (a: WeaponAttack) => {
    const cur = live.current;
    const cb = cur.character?.combat;
    const info: Record<string, OptionInfo> = {};
    const ECON = { action: "action", bonus: "bonus action", reaction: "reaction" } as const;
    for (const sg of [...a.attack.suggestions, ...a.damage.bonus.suggestions]) {
      const warnings: string[] = [];
      let preselect = false;
      const feature = cur.sheet?.actions.find((x) => x.name === sg.label && x.economy !== "free");
      if (feature && cb && feature.economy !== "free") {
        if (cb.usedThisTurn.includes(feature.id)) {
          preselect = true;
          if (feature.stopsMovement && cb.moved > 0) warnings.push(`You've moved ${cb.moved} ft this turn, but ${feature.name} sets your speed to 0: it only works if you stay put.`);
        } else {
          if (feature.notAfterMoving && cb.moved > 0) warnings.push(`You've moved ${cb.moved} ft this turn: ${feature.name} only works if you haven't moved.`);
          const used = feature.economy === "bonus" ? cb.bonus : feature.economy === "action" ? cb.action : cb.reaction;
          if (used > 0) warnings.push(`No ${ECON[feature.economy]} left this turn: you've already used it.`);
          else if (a.action === "bonus" && feature.economy === "bonus") warnings.push(`${feature.name} is a bonus action too, and ${a.name} uses your bonus action.`);
        }
      }
      if (sg.oncePerTurn && cb?.onceUsed.includes(sg.label)) warnings.push(`You've already used ${sg.label} this turn: it works once per turn.`);
      // Options that cost a resource (Stunning Strike, Hand of Harm: 1 ki).
      const costed = cur.sheet?.actions.find((x) => x.name === sg.label && x.cost);
      let sub: string | undefined;
      const holding = !!costed && holdingOn(costed);
      if (costed?.cost && costed.concentration) {
        // Favored Foe: marked already, and it costs nothing more; else ticking it marks the target.
        const conc = cur.character?.concentration;
        sub = holding
          ? `your marked foe, ${conc?.rounds ?? 0} rounds left: no use spent (a new target: mark it first, in Actions)`
          : `marks the target for 1 minute: spends 1 of ${costed.cost.remaining}, takes your concentration`;
        if (!holding && conc) warnings.push(`It ends your concentration on ${conc.name}.`);
        if (cb && !cb.myTurn) warnings.push(`${sg.label}'s damage is for hits on your own turn.`);
      }
      // Dread Ambusher: its die goes on the extra attack, the last of this Attack action, once.
      const first = cur.sheet?.firstTurnAttacks;
      if (cb && first?.label === sg.label && !cb.onceUsed.includes(sg.label)) {
        if (a.action !== "attack") warnings.push(`${sg.label}'s extra attack is part of the Attack action, not a ${a.action === "bonus" ? "bonus action" : a.action}.`);
        else if (cb.attacks >= (cur.sheet?.attacksPerAction ?? 1)) preselect = true;
      }
      if (costed?.cost && !holding && costed.cost.remaining < costed.cost.amount) warnings.push(`No ${costed.cost.name} left.`);
      if (warnings.length || preselect || sub) info[sg.label] = { ...(sub ? { sub } : {}), ...(warnings.length ? { warning: `${warnings.join(" ")} Keep it only if your DM allows.` } : {}), ...(preselect ? { preselect } : {}) };
      const slots = smiteSlots(sg.label);
      if (slots) info[sg.label] = { ...info[sg.label], slots };
    }
    return info;
  };

  /**
   * Weapon attacks on your turn use the Attack action (Extra Attack counts);
   * off your turn they're a reaction (opportunity attack). Nothing is spent
   * until the attack is actually rolled.
   */
  /** Shield Master's shove, when it's there, a shield is held and it isn't used yet this turn. */
  const shieldShove = () => {
    const sm = live.current.sheet?.actions.find((x) => x.id === "shield-master-shove");
    if (!sm) return undefined;
    const held = (live.current.character?.inventory ?? []).some((i) => i.equipped && registry.find(i.item, "item")?.category === "shield");
    const used = live.current.character?.combat?.usedThisTurn.includes(sm.id);
    return held && !used ? sm : undefined;
  };
  /** Reckless Attack's advantage on this attack roll. */
  const recklessly = (a: WeaponAttack): WeaponAttack => {
    const over = (b: WeaponAttack): WeaponAttack => (b.attack.advantage.includes("Reckless Attack") ? b : { ...b, attack: { ...b.attack, advantage: [...b.attack.advantage, "Reckless Attack"] } });
    const x = over(a);
    // Kept when the roll window reads the attack again from the sheet.
    attackOverlays.set(x, over);
    return x;
  };
  const openAttack = (a: WeaponAttack, extra: Parameters<typeof openRoll>[3] = {}, asked = false, lapsaAsked = false) => {
    const cb = live.current.character?.combat;
    // An opportunity attack: on someone else's turn, or picked from the Reaction menu.
    const reaction = (!!cb && !cb.myTurn && a.action === "attack") || !!extra.reaction;
    // Defender (and the Moonblade's defender rune): the first time you attack with it on your turn, move some of its bonus to AC?
    const shift = !asked && !reaction && a.itemInstanceId ? live.current.sheet?.actions.find((x) => x.beforeFirstAttack && x.itemInstanceId === a.itemInstanceId && x.choose?.options.length) : undefined;
    const moved = !!shift && !!live.current.character?.effects.some((e) => e.custom?.name.startsWith(`${shift.name}: `));
    const firstThisTurn = !cb || (!cb.usedThisTurn.includes(shift?.id ?? "") && !cb.attackedWith.some((w) => w.itemInstanceId === a.itemInstanceId));
    if (shift && !moved && firstThisTurn) {
      const most = shift.choose!.options.length;
      const again = (choice?: string) => {
        if (!choice) return openAttack(a, extra, true);
        live.current.act("useAction", { action: shift.id, choice }, `${shift.name}: ${choice}, until the start of your next turn.`);
        const want = shift.choiceToggles?.[choice] ?? [];
        // The attack with its new numbers, once the sheet has them.
        const go = (tries: number) => {
          const on = want.every((t) => live.current.character?.toggles.includes(t));
          const fresh = live.current.sheet?.attacks.find((x) => x.attackId === a.attackId && x.mode === a.mode && !!x.offHand === !!a.offHand);
          if ((on && fresh) || tries <= 0) return openAttack(fresh ?? a, extra, true);
          setTimeout(() => go(tries - 1), 60);
        };
        go(10);
      };
      return open(shift.name, () => (
        <Choose
          question={`Move some of ${a.name}'s +${most} to your AC before this attack?`}
          detail="Until the start of your next turn, while you hold it. What goes to AC comes off its attack and damage rolls."
          options={[
            { label: `No: keep +${most} on attack and damage`, onPick: () => again() },
            ...shift.choose!.options.map((o) => {
              const n = Number(/^\+(\d+)/.exec(o)?.[1] ?? 0);
              return { label: `${o} (+${most - n} to attack and damage)`, onPick: () => again(o) };
            }),
          ]}
        />
      ));
    }
    // Already reckless this turn: its advantage on this Strength melee attack too.
    if (!reaction && live.current.character?.toggles.includes("reckless") && a.mode === "melee" && a.ability === "str" && !a.attack.advantage.includes("Reckless Attack")) return openAttack(recklessly(a), extra, asked, lapsaAsked);
    // Battleaxe of Regina Lapsa: against a celestial, fiend, undead or royal blood, its d4 is rolled first, then put on the attack or kept for the damage.
    const lapsa = !lapsaAsked && !!a.itemInstanceId && live.current.character?.inventory.find((i) => i.id === a.itemInstanceId)?.item === LAPSA_ITEM;
    if (lapsa) {
      const label = "Battleaxe of Regina Lapsa";
      const go = (n?: number, to?: "attack" | "damage") => {
        if (!n || !to) return openAttack(a, extra, true, true);
        const part = { label: `${label}: its d4 (${n})`, value: n };
        const overlay = (b: WeaponAttack): WeaponAttack => ({
          ...b,
          attack: to === "attack" ? { ...b.attack, total: b.attack.total + n, parts: [...b.attack.parts, part] } : b.attack,
          damage: {
            ...b.damage,
            bonus: to === "damage" ? { ...b.damage.bonus, total: b.damage.bonus.total + n, parts: [...b.damage.bonus.parts, part] } : b.damage.bonus,
            // A critical hit: both d4s go to the damage (the first one already is, when it was kept for the damage).
            critAnyAdd: [...(to === "attack" ? [{ label: `${label}: its d4 (critical hit)`, flat: n }] : []), { label: `${label}: another 1d4 (critical hit)`, dice: { count: 1, sides: 4 } }],
          },
        });
        const withD4 = overlay(a);
        attackOverlays.set(withD4, overlay);
        openAttack(withD4, extra, true, true);
      };
      return open(label, () => (
        <Choose
          question="Is the target a celestial, a fiend, an undead, or a creature of undisputed royal lineage?"
          detail="Then roll the axe's d4 before the attack roll, and choose where it goes once you see it."
          options={[
            {
              label: "Yes: roll the d4",
              onPick: () =>
                open(label, () => (
                  <DiePick
                    sides={4}
                    what="Before the attack roll: the axe's d4."
                    source={label}
                    onPick={(n) =>
                      open(label, () => (
                        <Choose
                          question={`The d4 shows ${n}. Where does it go?`}
                          detail="On a critical hit, another 1d4 is rolled and both dice are added to the damage."
                          options={[
                            { label: `+${n} to the attack roll`, onPick: () => go(n, "attack") },
                            { label: `+${n} to the damage, if it hits`, onPick: () => go(n, "damage") },
                          ]}
                        />
                      ))
                    }
                  />
                )),
            },
            { label: "No", onPick: () => go() },
          ]}
        />
      ));
    }
    // Vigilant Defender (Cavalier 18th): off your turn, an opportunity attack that doesn't use your reaction (once per creature's turn: yours to keep).
    const vigilant = reaction && !!cb && !cb.myTurn && !!live.current.sheet?.features.some((f) => f.id === "feature:cavalier-vigilant-defender");
    const economy = vigilant ? "free" : reaction ? "reaction" : a.action === "bonus" ? "bonus" : "action";
    const melee = a.mode === "melee" || a.mode === "thrown";
    const light = a.properties.includes("light");
    const weapon: NonNullable<TurnIntent["weapon"]> = { attackId: a.attackId, light };
    if (a.itemInstanceId) weapon.itemInstanceId = a.itemInstanceId;
    if (a.offHand) weapon.offHand = true;
    if (a.requires) weapon.requires = a.requires;
    const perAction = live.current.sheet?.attacksPerAction ?? 1;
    const left = Math.max(1, perAction - (cb?.attacks ?? 0));
    const onCommit = () => {
      const now = live.current.character?.combat;
      if (!now) return;
      // Vigilant Defender: nothing spent (your reaction stays for the rest of the round).
      if (vigilant) return;
      const kind = economy === "action" ? "attack" : economy;
      const label = kind === "attack" ? `Attack ${now.attacks + 1} of ${perAction}.` : reaction ? "Reaction used (opportunity attack)." : "Bonus action used.";
      const attackWith: Record<string, unknown> = { attackId: a.attackId, melee, light };
      if (a.itemInstanceId) attackWith.itemInstanceId = a.itemInstanceId;
      live.current.act("useEconomy", { kind, attackWith }, label);
    };
    const onDamageOptions = (labels: string[]) => {
      const once = labels.filter((l) => a.damage.bonus.suggestions.some((sg) => sg.label === l && sg.oncePerTurn));
      if (once.length && live.current.character?.combat) live.current.act("markOnce", { labels: once }, `${once.join(", ")} used this turn.`);
      // Options that cost something are spent when the damage is rolled (Stunning Strike, Hand of Harm: 1 ki).
      for (const l of labels) {
        const f = live.current.sheet?.actions.find((x) => x.name === l && x.cost && x.economy === "free");
        if (!f || holdingOn(f)) continue;
        const dc = l === "Stunning Strike" ? kiDc() : undefined;
        live.current.act("useAction", { action: f.id }, `${f.concentration ? `${f.name}: marked for 1 minute, one use spent (concentration).` : `${f.name}: ${f.cost!.amount} ${f.cost!.name.toLowerCase()} spent.`}${dc ? ` The target makes a DC ${dc} Constitution save or is stunned until the end of your next turn.` : ""}`);
      }
    };
    askEndsOn("attack", () =>
      guard({ name: a.name, economy, attack: economy === "action", weapon }, () =>
        openRoll(a.name, a.attack, a, {
          ...extra,
          ...(reaction ? { reaction: true } : {}),
          ...(vigilant
            ? { notes: [...(extra.notes ?? []), "⚠ Vigilant Defender: this opportunity attack doesn't use your reaction, but it's only once on each creature's turn. Not a second time on the same creature's turn."] }
            : {}),
          optionInfo: () => optionInfoFor(a),
          onCommit,
          onDamageOptions,
          ...(economy === "action" && left > 1 ? { repeat: { count: left, what: "attacks" } } : {}),
          // Shield Master: a reminder that this Attack action can carry a shove too, until it's used this turn.
          ...(economy === "action" && shieldShove()
            ? {
                header: () => {
                  const sm = shieldShove();
                  return (
                    <>
                      {extra.header?.()}
                      {sm && (
                        <div className="reminder-box">
                          <p>
                            <b>Shield Master:</b> as part of this Attack action you can also shove a creature within 5 ft with your shield (not one of your attacks).
                          </p>
                          <button className="chip" onClick={() => sub(() => openFeature(sm, undefined, undefined, undefined, true))}>
                            Shove with the shield
                          </button>
                        </div>
                      )}
                    </>
                  );
                },
              }
            : {}),
        }),
      ),
    );
  };

  /** Initiative during a combat is kept on the combat card until the combat ends. */
  const rollInitiative = () =>
    openRoll("Initiative", live.current.sheet!.initiative, undefined, {
      onTotal: (n) => {
        if (live.current.character?.combat) live.current.act("setInitiative", { value: n }, `Initiative ${n}.`);
      },
    });

  /** Starting a fight: are you surprised? (Not asked when you can't be: Alert.) */
  const startCombat = () => {
    const can = live.current.sheet?.notSurprised;
    if (can) return beginCombat(false);
    open("Start combat", () => (
      <>
        <p className="note">Are you surprised? The DM says so when you didn't notice a threat before the fight began.</p>
        <div className="big-actions">
          <button className="big primary" onClick={() => beginCombat(false)}>
            Not surprised
          </button>
          <button className="big" onClick={() => beginCombat(true)}>
            Surprised
          </button>
        </div>
      </>
    ));
  };

  joinCombat.current = () => {
    live.current.setToast({ id: Date.now(), text: "⚔ Your DM started combat: roll initiative.", canUndo: false });
    startCombat();
  };
  const beginCombat = (surprised: boolean) => {
    s.act("startCombat", surprised ? { surprised: true } : {}, surprised ? "Combat started: you're surprised." : "Combat started.");
    // The app rolls the dice: companions and summoned creatures with their own initiative roll now too.
    // With your own dice, theirs wait for you (the turn order shows "?").
    // One throw for all of them (3D when it's on), each die labelled with whose it is.
    if (appRolls()) {
      const who: { label: string; set: (r: number) => void }[] = [];
      for (const comp of live.current.sheet?.companions ?? [])
        if (comp.turn === "own" && comp.form && !comp.away && comp.form.hp.current > 0 && !(comp.summonedBy && !comp.summonedBy.out)) who.push({ label: comp.name, set: (r) => setCompanionInit(comp.id, r) });
      const groups = new Map<string, NonNullable<typeof live.current.character>["summons"]>();
      for (const m of live.current.character?.summons ?? []) if (m.hp > 0) groups.set(m.group, [...(groups.get(m.group) ?? []), m]);
      for (const [group, ms] of groups) {
        const how = registry.list("summon").find((x) => (x.spell ?? x.id) === ms[0]!.spell)?.initiative;
        const name = (m: (typeof ms)[number]) => m.name ?? registry.find(m.creature, "creature")?.name ?? "Summoned";
        if (how === "yours") continue;
        if (how === "own") for (const m of ms) who.push({ label: name(m), set: (r) => setSummonInit(group, r, m.id) });
        else who.push({ label: name(ms[0]!), set: (r) => setSummonInit(group, r) });
      }
      if (who.length) void d20s(who.map((w) => w.label), true).then((faces) => faces.forEach((f, i) => who[i]!.set(f)));
    }
    rollInitiative();
  };

  const prompts: PlayPrompts = {
    spendResource: (r) => {
      if (r.pool) {
        open(r.name, () => {
          const cur = live.current.sheet?.resources.find((x) => x.id === r.id) ?? r;
          return (
            <>
              <p className="note">Pick the foretold roll you're using. Rolls you make in the roll screen offer them too.</p>
              <div className="pool">
                {(cur.pool?.values ?? []).map((v, i) => (
                  <button
                    key={i}
                    className="pool-value"
                    onClick={() => {
                      live.current.act("usePool", { resource: r.id, index: i }, `${r.name}: ${v} used.`);
                      close();
                    }}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <button
                className="link"
                onClick={() => {
                  live.current.act("spendResource", { resource: r.id }, `${r.name} used.`);
                  close();
                }}
              >
                Just spend one
              </button>
            </>
          );
        });
        return;
      }
      // Using a feature from Play asks first (a mis-tap is a tap outside away from nothing) and then does what
      // the Actions page does: its roll, its healing, its turn economy in combat (Action Surge's extra action).
      // Its uses only: "Use resource without effect".
      const uses = usesOf(live.current.sheet?.actions ?? [], r.id);
      const own = ownFeatureOf(live.current.sheet?.actions ?? [], r.id);
      const justSpend = () => {
        live.current.act("spendResource", { resource: r.id }, `${r.name} used (without its effect).`);
        close();
      };
      if (own || uses.length === 1) return openFeature(own ?? uses[0]!, { resource: r.id, name: r.name });
      // Spent by ticking extra damage on a hit (Fire Rune: invoke): roll it now, or tick it on the next damage roll.
      const rider = !r.die ? ridersOf(live.current.sheet, r.id)[0] : undefined;
      if (!uses.length && rider) {
        const amount = { dice: rider.apply.dice, flat: rider.apply.flat, text: rider.effect.replace(/^\+/, "") };
        const type = rider.apply.damageType ?? "";
        return openFeature(
          {
            id: `rider:${r.id}`,
            name: r.name,
            economy: "free",
            source: r.source,
            toggles: [],
            note: `${rider.reason ? `${rider.reason[0]!.toUpperCase()}${rider.reason.slice(1)}. ` : ""}It rides on a hit: roll it here, or tick "${rider.label}" on that hit's damage roll.`,
            cost: { resource: r.id, name: r.name, amount: rider.spends?.amount ?? 1, remaining: r.remaining },
            roll: { ...amount, label: `${type} damage`.trim() },
          },
          { resource: r.id, name: r.name },
          (rolled) => live.current.act("spendResource", { resource: r.id, amount: rider.spends?.amount ?? 1 }, `${r.name}: ${rolled ?? amount.text} ${type} damage.`.replace(/\s+\./, ".")),
        );
      }
      if (!uses.length) {
        const sheetNow = live.current.sheet;
        // A count, not a use (Relentless Rage's DC, Overchannel's damage): the app marks it; by hand only on request.
        if (r.tally)
          return open(r.name, () => (
            <>
              <p className="note">{r.tally}</p>
              <p className="note">
                {r.used} so far. It goes back to 0 when you finish a {r.reset === "short" ? "short or long" : "long"} rest.
              </p>
              <button className="big wide" onClick={justSpend}>
                Count one more by hand
              </button>
            </>
          ));
        // A free cast (Mystic Arcanum, Misty Wanderer, Star Map): the spell, where the free use casts it.
        const spells = freeSpellsOf(sheetNow, r.id);
        if (spells.length === 1) return openSpell(spells[0]!);
        if (spells.length > 1)
          return open(`Use ${r.name}?`, () => (
            <>
              <p className="note">
                {r.remaining} of {r.max} left. Which spell?
              </p>
              <div className="group">
                {spells.map((sp) => (
                  <button className="row" key={`${sp.list.id}-${sp.id}`} onClick={() => sub(() => openSpell(sp))}>
                    <div className="row-main">
                      <div className="row-title">{sp.name}</div>
                      <div className="row-sub">{sp.level === 0 ? "Cantrip" : `Level ${sp.cast.free?.level ?? sp.level}`}, free</div>
                    </div>
                  </button>
                ))}
              </div>
              <button className="big wide" onClick={justSpend}>
                Use resource without effect
              </button>
            </>
          ));
        // A free summon (the Drakewarden's drake): its card, where you pick the essence and summon it.
        const comp = sheetNow?.companions.find((x) => x.summon?.resource === r.id);
        if (comp) return openCompanion(comp.id);
        // Ticked on the roll it changes (Dark One's Own Luck): say where, and keep spending it by hand.
        const options = rollOptionsOf(sheetNow, r.id);
        if (options.length)
          return open(`Use ${r.name}?`, () => (
            <>
              <p className="note">
                {r.remaining} of {r.max} left. Tick it on the roll it changes, in the roll screen: the use is spent when you do.
              </p>
              <ul className="note">
                {options.map((o) => (
                  <li key={o.label}>
                    {o.label}: {o.effect}
                    {o.reason ? ` (${o.reason})` : ""}
                  </li>
                ))}
              </ul>
              <button className="big wide" onClick={justSpend}>
                Spend one anyway
              </button>
            </>
          ));
        // Its spell isn't here yet: say why, and keep spending it by hand.
        const missing = r.spellMissing;
        if (missing)
          return open(`Use ${r.name}?`, () => (
            <>
              <p className="note">
                {r.remaining} of {r.max} left.{" "}
                {missing.why === "pick"
                  ? `Its spell isn't picked yet: pick it for ${missing.feature} in Choices, and it's cast from here or the Spells tab.`
                  : `${missing.spell} comes from your book files, which aren't loaded on this device: cast it from the book, then spend the use.`}
              </p>
              <button className="big wide" onClick={justSpend}>
                Use resource without effect
              </button>
            </>
          ));
      }
      if (uses.length > 1)
        return open(`Use ${r.name}?`, () => (
          <>
            <p className="note">
              {r.remaining} of {r.max} left. Which use?
            </p>
            <div className="group">
              {uses.map((a) => (
                <button className="row" key={a.id} onClick={() => sub(() => openFeature(a, { resource: r.id, name: r.name }))}>
                  <div className="row-main">
                    <div className="row-title">{a.name}</div>
                    <div className="row-sub">
                      {a.economy === "free" ? "No action" : a.economy === "bonus" ? "Bonus action" : a.economy === "reaction" ? "Reaction" : "Action"}
                      {a.cost && a.cost.amount > 1 ? ` · ${a.cost.amount} uses` : ""}
                    </div>
                  </div>
                </button>
              ))}
            </div>
            <button className="big wide" onClick={justSpend}>
              Use resource without effect
            </button>
          </>
        ));
      if (!r.die)
        return open(r.name, () => (
          <Confirm
            question={`Use ${r.name}?`}
            detail={`${r.remaining} of ${r.max} left. One use is spent.`}
            no="No, cancel"
            yes={`Use ${r.name}`}
            onNo={close}
            onYes={() => {
              live.current.act("spendResource", { resource: r.id }, `${r.name} used.`);
              close();
            }}
          />
        ));
      open(r.name, () => (
        <SpendDiePanel
          r={r}
          physical={live.current.character?.settings.physicalDice ?? true}
          onRolled={(n) => live.current.act("spendResource", { resource: r.id }, `${r.name}: rolled ${n}.`)}
          onClose={close}
          onJustSpend={() => {
            live.current.act("spendResource", { resource: r.id }, `${r.name} used.`);
            close();
          }}
        />
      ));
    },
    spendSlot: (level, pact) =>
      open(pact ? "Pact Magic slot" : `Level ${level} slot`, () => (
        <SlotSpendPanel
          sheet={live.current.sheet!}
          level={level}
          pact={pact}
          onCast={(sp) => {
            castOnCompanions.current = [];
            castFlow(sp, level, pact ? "pact" : "slot", selfByDefault(sp));
          }}
          onJustSpend={() => {
            live.current.act("spendSlot", { level, pact }, pact ? "Pact slot spent." : `Level ${level} slot spent.`);
            close();
          }}
        />
      )),
    restore: (what, run) =>
      open("Get it back?", () => (
        <Confirm
          question="Are you trying to cheat?"
          detail={`You're restoring ${what} by hand.`}
          no="Yes, I am sorry..."
          yes="I am the master of my fate!"
          onNo={close}
          onYes={() => {
            run();
            close();
          }}
        />
      )),
    rest: (kind) =>
      kind === "long"
        ? open("Long rest", () => (
            <LongRestPanel
              hours={live.current.sheet?.longRest.hours ?? 8}
              {...(live.current.sheet?.longRest.why ? { why: live.current.sheet.longRest.why } : {})}
              tooSoon={!live.current.character?.story.calendar.campaign && live.current.character?.lastLongRestAt !== undefined && (live.current.character?.story.calendar.minutes ?? 0) - live.current.character!.lastLongRestAt! < 1440}
              campaignClock={!!live.current.character?.story.calendar.campaign}
              onCancel={close}
              onRest={(minutes, addDay) => {
                live.current.act("rest", { kind: "long", minutes, ...(addDay ? { addDay: true } : {}) }, `Long rest (${minutes / 60} hours${addDay ? ", and a new day" : ""}).`);
                close();
              }}
            />
          ))
        : open(kind === "short" ? "Short rest" : "Long rest", () => (
        <Confirm
          question="Are you still alive after the rest?"
          detail={
            kind === "short"
              ? `A short rest: short-rest features and Pact slots come back, and an hour passes. Short rests since your last long rest: ${live.current.character?.shortRests ?? 0} of 3.${(live.current.character?.shortRests ?? 0) >= 3 ? " ⚠ This would be one more than your table allows: fine if your DM agrees." : ""}`
              : "A long rest: full HP, spell slots, features and half your Hit Dice come back, and 8 hours pass. Your short rests count starts again."
          }
          no="Not yet, cancel"
          yes={kind === "short" ? "Yes, finish the short rest" : "Yes, finish the long rest"}
          onNo={close}
          onYes={() => {
            live.current.act("rest", { kind }, kind === "short" ? "Short rest." : "Long rest.");
            close();
          }}
        />
      )),
    setLeft: (r) =>
      open(r.name, () => (
        <LeftEntry
          name={r.name}
          left={r.remaining}
          max={r.max}
          onSave={(n) => {
            const diff = n - r.remaining;
            if (diff < 0) live.current.act("spendResource", { resource: r.id, amount: -diff }, `${r.name}: ${n} of ${r.max} left (set by hand).`);
            else if (diff > 0) live.current.act("restoreResource", { resource: r.id, amount: diff }, `${r.name}: ${n} of ${r.max} left (set by hand).`);
            close();
          }}
        />
      )),
    rollPool: (r) =>
      open(r.name, () => (
        <PoolRollPanel
          r={r}
          onDone={(values) => {
            live.current.act("setPool", { resource: r.id, values }, `${r.name}: ${values.join(", ")}.`);
            close();
          }}
        />
      )),
  };

  const openMove = () =>
    open("Movement", () => (
      <MovePanel
        character={live.current.character!}
        sheet={live.current.sheet!}
        act={live.current.act}
        onDash={(economy) =>
          guard({ name: "Dash", economy }, () => live.current.act("useEconomy", { kind: economy, dash: true }, "Dash: your speed again."), {
            cancelled: openMove,
            done: openMove,
          })
        }
      />
    ));

  const openCompanionHp = (id: string) =>
    open("Companion's hit points", () => (
      <HpPad
        onDamage={(amount, type) => {
          live.current.act("damage", { amount, companion: id, ...(type ? { damageType: type } : {}) }, `Companion took ${amount}${type ? ` ${type}` : ""} damage.`);
          openCompanion(id);
        }}
        onHeal={(amount) => {
          live.current.act("heal", { amount, companion: id }, `Companion healed ${amount}.`);
          openCompanion(id);
        }}
        onTemp={(amount) => {
          live.current.act("setTempHp", { amount, companion: id }, amount ? `Companion: ${amount} temporary HP.` : "Companion's temporary HP removed.");
          openCompanion(id);
        }}
        temp={live.current.sheet?.companions.find((x) => x.id === id)?.form?.hp.temp ?? 0}
      />
    ));

  /** The Companion Builder: a new companion of your own, or one to change (then back to its sheet). */
  const openCompanionBuilder = (customId?: string, bond?: boolean) => {
    const editing = customId ? live.current.character?.customCompanions.find((x) => x.id === customId) : undefined;
    const canBond = !!live.current.sheet?.features.some((f) => f.id === "feature:rangers-companion");
    open(editing ? `Change ${editing.name}` : bond ? "Your Ranger's Companion" : "Your own companion", () => (
      <CompanionBuilder
        reg={registry}
        act={live.current.act}
        {...(editing ? { editing } : {})}
        {...(bond ? { bond } : {})}
        canBond={canBond}
        done={(deleted) => (editing && !deleted ? openCompanion(customCompanionId(editing.id)) : close())}
      />
    ));
  };

  openBeside.current = (ref) => (ref.startsWith("s.") ? openSummonMember(ref.slice(2)) : ref.startsWith("c.") ? openCompanion(ref.slice(2)) : undefined);
  const openCompanion = (id: string) =>
    open(sheet.companions.find((x) => x.id === id)?.name ?? "Companion", () => {
      const comp = live.current.sheet?.companions.find((x) => x.id === id);
      if (!comp) return <p className="note">This companion is gone.</p>;
      // The feature's own command action (Primal Companion: bonus action; Ranger's Companion: your action).
      const economy = comp.command?.economy ?? "bonus";
      const command = live.current.sheet?.actions.find((a) => a.featureId && comp.source && a.economy === economy && a.source === comp.source);
      return (
        <CompanionPanel
          comp={comp}
          character={live.current.character!}
          sheet={live.current.sheet!}
          act={live.current.act}
          {...(comp.custom?.from === "creature:shield-guardian"
            ? {
                spellStoring: (() => {
                  // The Master's Amulet you wear: its stored spell is the guardian's.
                  const amulet = live.current.character!.inventory.find((i) => i.item === "item:masters-amulet" && i.equipped);
                  const st = amulet?.storedSpells?.[0];
                  const sp = st ? live.current.sheet!.spells.find((x) => x.cast.scroll?.entry === st.id) : undefined;
                  return {
                    wearing: !!amulet,
                    ...(st ? { stored: { name: sp?.name ?? registry.find(st.spell, "spell")?.name ?? st.spell, level: st.level, ...(st.dc !== undefined ? { dc: st.dc } : {}), ...(st.attack !== undefined ? { attack: st.attack } : {}) } } : {}),
                    ...(amulet ? { onOpenAmulet: () => openItem(amulet.id) } : {}),
                    ...(sp ? { onCast: () => openSpell(sp) } : {}),
                    onShield: () => live.current.act("guardianShield", { companion: id }, `${comp.name} shields you.`),
                    shieldOn: live.current.character!.effects.some((e) => e.effect === "effect:guardian-shield"),
                    reactionUsed: !!comp.used.reaction,
                  };
                })(),
              }
            : {})}
          open={open}
          openRoll={(t, b, a, uses) =>
            openRoll(t, b, a, {
              notMine: true,
              by: { name: comp.name, companion: id },
              back: { label: `Back to ${comp.name}`, to: () => openCompanion(id) },
              // An attack roll uses its Attack action (one of its attacks); a roll of its own (Infused Strikes) the part of its turn it says.
              ...(uses
                ? {
                    damageOnly: true,
                    ...(uses !== "free" ? { onCommit: () => live.current.act("companionEconomy", { companion: id, kind: uses, used: true }, `${comp.name}'s ${uses === "bonus" ? "bonus action" : uses} used.`) } : {}),
                  }
                : a
                  ? { onCommit: () => live.current.act("companionEconomy", { companion: id, kind: "attack", used: true }, `${comp.name} attacks.`) }
                  : {}),
            })
          }
          openHp={() => sub(() => openCompanionHp(id))}
          onBack={() => openCompanion(id)}
          onClose={close}
          onAddEffect={() =>
            push(`Effect on ${comp.name}`, () => (
              <AddEffectPanel
                registry={registry}
                act={live.current.act}
                close={() => openCompanion(id)}
                already={(live.current.sheet?.companions.find((x) => x.id === id)?.effects ?? []).map((e) => e.effect)}
                onPick={(d, choice, slotLevel) => {
                  live.current.act(
                    "companionEffect",
                    { companion: id, effect: d.id, add: true, ...(d.rounds ? { rounds: d.rounds } : d.minutes ? { rounds: d.minutes * 10 } : {}), ...(choice ? { choice } : {}), ...(slotLevel ? { slotLevel } : {}) },
                    `${d.name}${slotLevel ? ` (level ${slotLevel})` : ""} on ${comp.name}.`,
                  );
                  openCompanion(id);
                }}
              />
            ))
          }
          onRollInitiative={() => rollCompanionInit(id)}
          {...(comp.custom ? { onEdit: () => openCompanionBuilder(comp.custom!.id) } : {})}
          {...(comp.summonedBy
            ? {
                onSummon: () => {
                  const a = live.current.sheet?.actions.find((x) => x.id === comp.summonedBy!.action);
                  if (a) openFeature(a);
                },
              }
            : {})}
          onCommand={() =>
            guard(
              { name: `Command ${comp.name}`, economy },
              () => {
                if (command) live.current.act("useAction", { action: command.id }, `${comp.name} commanded.`);
                else live.current.act("useEconomy", { kind: economy }, `${comp.name} commanded.`);
                // It can take any action this turn (not only Dodge).
                live.current.act("companionEconomy", { companion: comp.id, commanded: "any" }, `${comp.name} can take any action this turn.`);
              },
              { cancelled: () => openCompanion(id), done: () => openCompanion(id) },
            )
          }
          onAttackInstead={() =>
            guard(
              { name: `${comp.name} attacks`, economy: "action", attack: true },
              () => {
                live.current.act("useEconomy", { kind: "attack" }, `${comp.name} attacks in place of one of your attacks.`);
                live.current.act("companionEconomy", { companion: comp.id, commanded: "attack" }, `${comp.name} can take the Attack action this turn.`);
              },
              { cancelled: () => openCompanion(id), done: () => openCompanion(id) },
            )
          }
        />
      );
    });

  /** Preserve Life: 5 × cleric level hit points shared among up to 30 creatures, none above half its maximum. */
  const openPreserveLife = (free: boolean) => {
    const pool = 5 * (c.classes.find((x) => x.class === "class:cleric")?.level ?? 0);
    open("Preserve Life", () => {
      const ch = live.current.character;
      const sh = live.current.sheet;
      const myMax = ch && sh ? Math.max(0, Math.floor(sh.hpMax.total / 2) - ch.hp.current) : 0;
      // You, party members in session, companions and summoned creatures: each up to half its maximum.
      const all = ch && sh ? allTargets() : [];
      const targets = all.map((t) => ({
        id: t.id,
        name: t.name,
        sub: `${t.hp} / ${t.max} HP`,
        cap: Math.max(0, Math.floor(t.max / 2) - t.hp),
        ...(/undead|construct/i.test(t.type ?? "") ? { warn: `${t.name} is ${/undead/i.test(t.type ?? "") ? "an undead" : "a construct"}: Preserve Life doesn't work on it.` } : {}),
      }));
      const capOf = (x: { target?: string; me?: boolean; amount: number }) => {
        const t = targets.find((y) => y.id === x.target);
        return t ? Math.min(x.amount, t.cap) : x.amount;
      };
      return (
        <DistributePanel
          pool={pool}
          what="hit points"
          note="Creatures within 30 feet; none above half its hit point maximum; not undead or constructs"
          myMax={myMax}
          targets={targets}
          onDone={(shares) => {
            const list = shares.map((x) => `${x.name} ${capOf(x)}`).join(", ");
            live.current.act("useAction", { action: "preserve-life", ...(free ? { free: true } : {}) }, `Preserve Life: ${list}.`);
            // Each one picked from the app's creatures gets it (up to half its maximum); someone else tracks it themselves.
            for (const x of shares) if (x.target && x.target !== "other" && capOf(x) > 0) healTarget(x.target, capOf(x), "Preserve Life");
            open("Preserve Life: who got what", () => (
              <>
                <div className="group">
                  {shares.map((x, i) => (
                    <div className="row" key={i}>
                      <div className="row-main row-title">{x.name}</div>
                      <span className="num">+{capOf(x)}</span>
                    </div>
                  ))}
                </div>
                <p className="note">Total {shares.reduce((t, x) => t + x.amount, 0)} of {pool}. Each creature regains these hit points, up to half its maximum.</p>
              </>
            ));
          }}
        />
      );
    });
  };

  /** Healer: patch someone up with a healer's kit (once per creature per rest). */
  const openHealer = () =>
    open("Healer: patch up", () => (
      <HealerPanel
        used={live.current.character?.healerUsed ?? []}
        physical={live.current.character?.settings.physicalDice ?? true}
        myHitDice={live.current.sheet?.level ?? 1}
        onDone={(who, total, me) => {
          live.current.act("useAction", { action: "healer-kit", choice: who, rolled: total }, `Healer: ${who} regains ${total} hit points.`);
          if (me) live.current.act("heal", { amount: total }, `You regain ${total} hit points.`);
          close();
        }}
      />
    ));

  /** An always-on feature (Aura of Protection): what it does now, and why it's off if it is. */
  const openFeatureTag = (id: string) =>
    open(sheet.featureTags.find((t) => t.id === id)?.name ?? "Feature", () => {
      const t = live.current.sheet?.featureTags.find((x) => x.id === id);
      const f = live.current.sheet?.features.find((x) => x.id === id);
      if (!t) return null;
      return (
        <>
          {t.curse ? <p className="warn">You're cursed by {t.curse.item}.</p> : <p className={t.active ? "pass" : "warn"}>{t.active ? "Working now." : `Off: ${t.why} It works again when that ends.`}</p>}
          <Reminders items={t.reminders} />
          {f && <BookText text={f.text} summary={f.summary} source={f.source} />}
          {t.curse && (
            <button
              className="big wide"
              style={{ marginTop: 12 }}
              onClick={() => {
                live.current.act("liftCurse", { instanceId: t.curse!.instanceId }, `${t.curse!.item}: Remove Curse.`);
                close();
              }}
            >
              Remove Curse (or similar magic) was cast on me
            </button>
          )}
        </>
      );
    });

  /** A state chip (Rage, Flame Tongue lit): what it is, then use it properly, switch it on for free, or switch it off. */
  const openToggle = (name: string) => {
    const t = sheet.toggles.find((x) => x.name === name);
    if (!t) return;
    // On until you switch it off (a rune you know): its text, and off or back on.
    if (t.inverted)
      return open(t.label, () => {
        const cur = live.current.sheet;
        const on = cur?.toggles.find((x) => x.name === name)?.on ?? true;
        const feature = cur?.features.find((f) => f.name === t.label);
        return (
          <>
            <p className="note">{on ? "Active: its benefits apply." : "Switched off: its benefits don't apply (the object isn't with you, or the rune isn't inscribed today)."}</p>
            {feature && <BookText text={feature.text} summary={feature.summary} />}
            <button
              className={`big wide${on ? " damage" : " primary"}`}
              style={{ marginTop: 12 }}
              onClick={() => {
                live.current.act("toggle", { name, on: on }, `${t.label} ${on ? "off" : "on"}.`);
                close();
              }}
            >
              {on ? "Switch it off" : "Switch it back on"}
            </button>
          </>
        );
      });
    open(t.label, () => {
      const cur = live.current.sheet;
      const on = cur?.toggles.find((x) => x.name === name)?.on ?? false;
      const action = cur?.actions.find((a) => a.toggles.includes(name));
      const feature = cur?.features.find((f) => f.id === action?.featureId) ?? cur?.features.find((f) => f.name === t.label);
      const timer = live.current.character?.effects.find((e) => e.toggles?.includes(name));
      return (
        <>
          {timer?.rounds !== undefined && (
            <div className="row timer-row">
              <div className="row-main row-title">
                {timer.rounds} {timer.rounds === 1 ? "round" : "rounds"} left
              </div>
              <div className="stepper">
                <button
                  aria-label="One round less"
                  onClick={() =>
                    timer.rounds! <= 1
                      ? live.current.act("removeEffect", { instanceId: timer.id }, `${t.label} ended.`)
                      : live.current.act("updateEffect", { instanceId: timer.id, rounds: timer.rounds! - 1 }, `${t.label}: ${timer.rounds! - 1} rounds.`)
                  }
                >
                  −
                </button>
                <button aria-label="One round more" onClick={() => live.current.act("updateEffect", { instanceId: timer.id, rounds: timer.rounds! + 1 }, `${t.label}: ${timer.rounds! + 1} rounds.`)}>
                  +
                </button>
              </div>
            </div>
          )}
          {timer && timer.rounds === undefined && timer.minutes !== undefined && (
            <div className="row timer-row">
              <div className="row-main row-title">
                {timer.minutes} {timer.minutes === 1 ? "minute" : "minutes"} left
              </div>
              <button className="link" onClick={() => live.current.act("updateEffect", { instanceId: timer.id, rounds: timer.minutes! * 10, minutes: null }, `${t.label}: ${timer.minutes! * 10} rounds.`)}>
                Count in rounds
              </button>
            </div>
          )}
          {t.reminders && <Reminders items={live.current.sheet?.toggles.find((x) => x.name === name)?.reminders ?? t.reminders} />}
          {on && name === "twilight-sanctuary" && (
            <div className="confirm" style={{ marginBottom: 12 }}>
              <button className="big primary" onClick={() => sub(() => openTwilightOther())}>
                Another creature ended its turn here
                <span className="sub">temporary hit points, or end a charm or fright on it</span>
              </button>
              <button className="big" onClick={() => sub(() => openTwilightTurn())}>
                My turn ended here
                <span className="sub">the same benefits, for you</span>
              </button>
            </div>
          )}
          {feature ? <BookText text={feature.text} summary={feature.summary} /> : action?.note && <p>{action.note}</p>}
          {on ? (
            <button
              className="big damage wide"
              style={{ marginTop: 12 }}
              onClick={() => {
                live.current.act("toggle", { name, on: false }, `${t.label} off.`);
                close();
              }}
            >
              Switch it off
            </button>
          ) : (
            <div className="confirm">
              {action && (
                <button className="big primary" onClick={() => sub(() => openFeature(action))}>
                  Use as normal
                  <span className="sub">
                    {[action.cost ? `spends ${action.cost.name}` : "", action.economy !== "free" ? `uses your ${action.economy === "bonus" ? "bonus action" : action.economy}` : ""].filter(Boolean).join(", ") || "no cost"}
                  </span>
                </button>
              )}
              <button
                className="big"
                onClick={() => {
                  if (action) live.current.act("useAction", { action: action.id, free: true }, `${t.label} switched on (nothing spent).`);
                  else live.current.act("toggle", { name, on: true }, `${t.label} on.`);
                  if (action?.id === "rage" && askFrenzy()) return;
                  close();
                }}
              >
                Just activate
                <span className="sub">forgot to switch it on: nothing is spent</span>
              </button>
            </div>
          )}
        </>
      );
    });
  };

  /** A condition's card, on top of whatever is open. */
  const showCondition = (id: string) => {
    const def = registry.find(id, "effect");
    if (!def) return;
    push(def.name, () => {
      const on = live.current.character?.effects.some((e) => e.effect === id);
      return (
        <>
          {def.summary && (
            <p>
              <RichText text={def.summary} />
            </p>
          )}
          {def.levelNotes && (
            <ol className="levels">
              {def.levelNotes.map((n) => (
                <li key={n} data-on="true">
                  {n}
                </li>
              ))}
            </ol>
          )}
          {def.reminders.length > 0 && (
            <ul className="reminders">
              {def.reminders.map((r) => (
                <li key={r}>
                  <RichText text={r} />
                </li>
              ))}
            </ul>
          )}
          {def.includes.length > 0 && (
            <p className="note">
              Also: <RichText text={def.includes.map((x) => registry.find(x, "effect")?.name ?? x).join(", ")} />
            </p>
          )}
          {!on && (
            <button
              className="big wide"
              style={{ marginTop: 12 }}
              onClick={() => {
                live.current.act("addEffect", { instanceId: crypto.randomUUID(), effect: id }, `${def.name}.`);
                back();
              }}
            >
              I'm {def.name.toLowerCase()} now
            </button>
          )}
        </>
      );
    });
  };

  const openTrait = (id: string) => {
    const f = sheet.features.find((x) => x.id === id);
    if (!f) return;
    open(f.name, () => {
      const x = live.current.sheet?.extras.find((e) => e.kind === "feat" && e.value === id);
      return (
        <>
          {x && <ExtraInline extra={x} act={live.current.act} />}
          {f.dc && <DcBig dc={f.dc} />}
          <BookText text={f.text} summary={f.summary} source={f.source} />
        </>
      );
    });
  };

  /** A backup of the whole spellbook (PHB p. 114): 1 hour and 10 gp per spell level, paid from the spellbook fund. */
  const backupNode = () => {
    if (!wizardListId || !c.classes.some((k) => k.class === "class:wizard")) return undefined;
    const b = backupCost(c, registry, wizardListId);
    if (!b.spells) return undefined;
    return (
      <div className="group backup">
        <div className="row">
          <div className="row-main">
            <div className="row-title">A backup spellbook</div>
            <div className="row-sub">
              {b.spells} spell{b.spells === 1 ? "" : "s"}: {b.gp} gp and {formatCopyTime(b.minutes)} (1 hour and 10 gp per spell level{b.savant ? `; ${b.savant}` : ""}{b.quill ? `; ${b.quill}: 2 minutes per level` : ""}). Spellbook materials: {c.spellbookFunds} gp.
            </div>
          </div>
          <button
            className="tag"
            onClick={() =>
              s.act("setSpellbookFunds", { gp: Math.max(0, c.spellbookFunds - b.gp) }, c.spellbookFunds < b.gp ? `Backup copied: ${b.gp} gp, the fund had ${c.spellbookFunds} gp; now 0.` : `Backup copied: ${b.gp} gp from the spellbook fund.`)
            }
          >
            Pay {b.gp} gp
          </button>
        </div>
      </div>
    );
  };
  /** The wizard's spellbook list, if there is one. */
  const wizardListId = registry.find("class:wizard", "class")?.spellcasting?.id;
  /** The casting classes, for the Spells tab's views. */
  const classLists: ClassList[] = c.classes.flatMap((cl) => {
    const def = registry.find(cl.class, "class");
    const sc = def?.spellcasting;
    if (!def || !sc || sc.progression === "none" || cl.level < (def.spellcastingFromLevel ?? 1)) return [];
    const kind: ClassList["kind"] = def.id === "class:wizard" ? "wizard" : def.spellPreparation === "prepared" ? "prepared" : "known";
    const list = spellListOf(c, registry, def.id);
    return [{ id: sc.id, className: def.name, kind, maxLevel: maxSpellLevel(def, cl.level), classes: list.classes, listName: list.name, extra: list.extra }];
  });

  /**
   * A wizard's spell on the wizard list: "Copy into the spellbook" (with what
   * it costs) and "Prepared today" (warned, never blocked, if it isn't in the book).
   * Once it's on the sheet, its own panel opens.
   */
  const bookChecksFor = (id: string, list: string) => {
    const ch = live.current.character;
    const d = registry.find(id, "spell");
    if (!ch || !d || d.level === 0) return undefined;
    const sp = live.current.sheet?.spells.find((x) => x.id === id && x.list.id === list);
    if (sp && (sp.fromFeature || sp.ready === "always")) return undefined;
    const reopen = () => {
      const now = live.current.sheet?.spells.find((x) => x.id === id && x.list.id === list);
      if (now) openSpell(now);
      else openSpellInfo(id, list);
    };
    return (
      <BookChecks
        name={d.name}
        inBook={!!sp && !sp.notInBook}
        prepared={sp?.ready === "prepared"}
        cost={copyCost(ch, registry, id)}
        fund={ch.spellbookFunds}
        onCopy={(gp) => {
          live.current.act("learnSpell", { spell: id, list, ...(gp ? { cost: gp } : {}) }, `${d.name} copied into your spellbook.`);
          if (!sp) reopen();
        }}
        onUncopy={() => {
          const keep = sp?.ready === "prepared";
          live.current.act("forgetSpell", { spell: id, list, ...(keep ? { keepPrepared: true } : {}) }, keep ? `${d.name} out of your spellbook, still prepared.` : `${d.name} taken out of your spellbook.`);
          if (!keep) reopen();
        }}
        onPrepare={(prepared) => {
          if (!sp) {
            live.current.act("learnSpell", { spell: id, list, notInBook: true, prepared: true }, `${d.name} prepared, not in your spellbook.`);
            return reopen();
          }
          live.current.act("setPrepared", { spell: id, list, prepared }, `${d.name} ${prepared ? "prepared" : "unprepared"}.`);
          if (!prepared && sp.notInBook) reopen();
        }}
      />
    );
  };

  /** A spell the character doesn't have: just its details (and, on the wizard list, copy it or prepare it). */
  const openSpellInfo = (id: string, list?: string) => {
    const d = registry.find(id, "spell");
    if (!d) return;
    open(d.name, () => (
      <>
        <p className="row-sub">
          {d.level === 0 ? `${d.school} cantrip` : `Level ${d.level} ${d.school.toLowerCase()}`} · {d.castingTime} · {d.range} · {d.duration}
        </p>
        {list && bookChecksFor(id, list)}
        <BookText text={d.text} summary={d.summary} source={[d.source.book, d.source.page ? `p. ${d.source.page}` : ""].filter(Boolean).join(" ") || d.source.pack} />
      </>
    ));
  };

  /** Something the table gave beyond the rules. */
  const openAddExtra = () => open("Add something extra", () => (live.current.sheet ? <AddExtraPanel sheet={live.current.sheet} reg={registry} act={live.current.act} done={close} /> : null));
  const openExtra = (id: string) =>
    open("Beyond the rules", () => {
      const x = live.current.sheet?.extras.find((e) => e.id === id);
      return x ? <ExtraEditor extra={x} act={live.current.act} done={close} /> : <p className="note">It's gone.</p>;
    });
  const openSkill = (sk: Skill) =>
    openRoll(SKILL_NAMES[sk], sheet.skills[sk], undefined, {
      header: () => {
        const x = live.current.sheet && skillExtra(live.current.sheet, sk);
        return x ? <ExtraInline extra={x} act={live.current.act} /> : null;
      },
    });

  /** A tool or instrument check: what it's good for, which ability (the DM says which fits), then the roll. */
  const openTool = (name?: string) =>
    open(name ?? "Another tool or instrument", () => {
      const sh = live.current.sheet;
      if (!sh) return null;
      const t = name ? sh.tools.find((x) => x.name === name) : undefined;
      const checks = t?.checks ?? sh.anyTool;
      return <ToolCheck name={name} proficiency={t?.proficiency ?? 0} doubledBy={t?.doubledBy} checks={checks} onRoll={(title, ab) => openRoll(title, checks[ab], undefined, { check: true })} />;
    });

  const openBooks = () => open("Book text", <BooksPanel report={bookReport} />);

  /** Everything left to choose for this character, and what's chosen. */
  const openBuild = () =>
    open("Choices", () => <BuildPanel get={() => live.current.character} reg={registry} push={push} act={live.current.act} back={back} onLevelUp={openLevelUp} onAddExtra={openAddExtra} onOpenExtra={openExtra} extras={live.current.sheet?.extras ?? []} />);

  const openLevelUp = () =>
    open("Level up", () =>
      live.current.character && live.current.sheet ? (
        <LevelUpPanel
          character={live.current.character}
          sheet={live.current.sheet}
          reg={registry}
          onLevel={(cls, hpRoll) => {
            live.current.act("levelUp", { class: cls, ...(hpRoll !== undefined ? { hpRoll } : {}) }, hpRoll !== undefined ? `Level up: rolled ${hpRoll} for hit points.` : "Level up.");
            openBuild();
          }}
          onLevelDown={(cls) => live.current.act("levelDown", { class: cls }, `${registry.find(cls, "class")?.name ?? "Class"} level removed.`)}
        />
      ) : null,
    );

  /** On the account, at the limit: no new character (created or imported); says so instead. */
  const atLimit = (what: string): boolean => {
    const a = s.account;
    if (a.kind !== "cloud" || a.me.limit === null || s.roster.length < a.me.limit) return false;
    open(what, <p className="note">You've reached your limit of {a.me.limit} characters. Delete one, or ask your DM for more.</p>);
    return true;
  };

  const openNewCharacter = () =>
    !atLimit("New character") &&
    open(
      "New character",
      <NewCharacterPanel
        reg={registry}
        onCreate={async (input: NewCharacterInput) => {
          if (await s.create(newCharacter({ ...input, id: crypto.randomUUID() }, registry))) openBuild();
          else openRoster();
        }}
      />,
    );

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    // A whole backup may hold some already here: those don't count; the rest stop at the limit one by one.
    if (filesIn(await file.text()).length === 1 && !s.readImport(await file.text()).exists && atLimit("Import")) return;
    const text = await file.text();
    const files = filesIn(text);
    // A full backup: every character in it, after one question if any are already here.
    if (files.length > 1 || (files[0] !== text)) {
      const read = files.map((f) => s.readImport(f));
      const ok = read.filter((r) => r.character);
      const bad = read.length - ok.length;
      const restore = async () => {
        for (const r of ok) await s.create(r.character!, `${r.character!.name} restored.`);
        open("Backup restored", <p className="note">{ok.length} character{ok.length === 1 ? "" : "s"} restored{bad ? `; ${bad} couldn't be read` : ""}.</p>);
      };
      const existing = ok.filter((r) => r.exists).map((r) => r.character!.name);
      if (!existing.length) return void restore();
      return open("Restore a backup", () => (
        <Confirm
          question={`Restore ${ok.length} character${ok.length === 1 ? "" : "s"}?`}
          detail={`${existing.join(", ")} ${existing.length === 1 ? "is" : "are"} already on this device: the backup's version replaces ${existing.length === 1 ? "it" : "them"}, and the change history here is lost.`}
          no="No, keep what's here"
          yes="Restore"
          onNo={close}
          onYes={() => void restore()}
        />
      ));
    }
    const res = s.readImport(text);
    if (!res.character) return open("Import", <p className="note danger-text">{res.error}</p>);
    const ch = res.character;
    if (!res.exists) {
      await s.create(ch, `${ch.name} imported.`);
      return close();
    }
    open("Import", () => (
      <Confirm
        question={`Replace ${ch.name}?`}
        detail={`${ch.name} is already on this device. The file's version replaces it, and its change history here is lost.`}
        no="No, keep this one"
        yes="Replace it"
        onNo={close}
        onYes={async () => {
          await s.create(ch, `${ch.name} replaced from the file.`);
          close();
        }}
      />
    ));
  };

  const confirmDelete = () =>
    open(c.name, () => (
      <Confirm
        question={`Delete ${c.name}?`}
        detail={s.account.kind === "cloud" ? "Their file is downloaded first (import it to bring them back), then they're deleted from your account for good." : "They move to Deleted characters, with everything they had, and you can restore them from there."}
        no="No, keep them"
        yes={`Delete ${c.name}`}
        onNo={openRoster}
        onYes={async () => {
          await s.remove(c.id);
          close();
        }}
      />
    ));

  const openAdd = () => open("Add an item", <AddItemPanel registry={effReg()} act={s.act} close={close} onCustom={() => openCustomItem()} />);

  const openCoin = (coin: "cp" | "sp" | "ep" | "gp" | "pp", label: string) =>
    open(label, () => <CoinPanel coin={coin} label={label} have={live.current.character?.currency[coin] ?? 0} act={live.current.act} />);

  const openEffect = (e: EffectResult) =>
    open(e.name, () => {
      const current = live.current.sheet?.effects.find((x) => x.instanceId === e.instanceId);
      if (!current) return <p className="note">{e.name} has ended.</p>;
      const release = current.release
        ? () =>
            guard({ name: current.name, economy: "reaction", releasesReadied: true }, () => {
              live.current.act("releaseReadied", { instanceId: current.instanceId }, current.release!.spell ? `${current.name.replace("Ready: ", "")} released.` : `${current.name}: done.`);
              const r = current.release!.spell;
              const sp = r && live.current.sheet?.spells.find((x) => x.id === r.id && x.list.id === r.list);
              // Who it lands on (a party member, your creatures), as for a cast: it was cast when readied.
              if (sp) openSpell(sp, undefined, false, false, { from: "your reaction", level: r.level, readied: true });
              else close();
            })
        : undefined;
      // Its spell's attack (Spiritual Weapon): straight from the tag.
      const attackAction = live.current.sheet?.actions.find((x) => x.rollsSpell && x.effectInstanceId === current.instanceId);
      // Its other uses (Booming Blade: the target moved; Green-Flame Blade: the flame leaps): rolled from the tag too.
      const uses = (live.current.sheet?.actions ?? []).filter((x) => !x.rollsSpell && x.effectInstanceId === current.instanceId);
      // What a written spell holds: set it off from here (Glyph of Warding, Symbol, Contingency).
      const ins = live.current.character?.effects.find((x) => x.id === current.instanceId)?.inscribed;
      const heldSpell = ins?.spell ? live.current.sheet?.spells.find((x) => x.id === ins.spell!.spell && x.list.id === ins.spell!.list) ?? live.current.sheet?.spells.find((x) => x.id === ins.spell!.spell) : undefined;
      const symbolDef = ins?.symbol ? SYMBOLS.find((x) => x.name === ins.symbol!.name) : undefined;
      // The spell that wrote it ("Glyph of Warding: Fireball" → Glyph of Warding).
      const holder = current.name.split(":")[0]!.trim();
      return (
        <>
          {ins?.spell && (
            <button
              className="big primary wide"
              style={{ marginBottom: 10 }}
              onClick={() => {
                live.current.act("removeEffect", { instanceId: current.instanceId }, `${current.name}: it goes off, and the spell ends.`);
                endSpellTimer(holder);
                // Who it lands on (the creature that set it off, party members in its area), with no slot: then its dice.
                if (heldSpell) openSpell(heldSpell, undefined, false, false, { from: holder, level: ins.spell!.level });
                else close();
              }}
            >
              It goes off: {heldSpell?.name ?? "the stored spell"}
              <span className="sub">level {ins.spell.level}, no slot spent now: pick who it lands on; then this tag goes</span>
            </button>
          )}
          {ins?.runes && (
            <button
              className="big primary wide"
              style={{ marginBottom: 10 }}
              onClick={() => {
                live.current.act("removeEffect", { instanceId: current.instanceId }, `${current.name}: the runes explode, and the spell ends.`);
                endSpellTimer(holder);
                openTraitRoll("Glyph of Warding: explosive runes", `${5 + Math.max(0, ins.runes!.level - 3)}d8`, ins.runes!.type, {
                  notes: [`Each creature within 20 ft of the glyph: Dexterity save DC ${ins.runes!.dc}, half damage on a success. After the roll, pick who was in the area.`],
                  areaSave: { what: "Glyph of Warding", ability: "dex", dc: ins.runes!.dc, half: true, magical: true, spell: { id: "spell:glyph-of-warding", name: "Glyph of Warding", level: ins.runes!.level } },
                });
              }}
            >
              It goes off: explosive runes
              <span className="sub">
                roll {5 + Math.max(0, ins.runes.level - 3)}d8 {ins.runes.type}, Dexterity save DC {ins.runes.dc} for half; then this tag goes
              </span>
            </button>
          )}
          {ins?.symbol && symbolDef && (
            <button
              className="big primary wide"
              style={{ marginBottom: 10 }}
              onClick={() => {
                // Once it goes off: 10 minutes of dim light, targeting whoever is in it, then it ends.
                live.current.act("updateEffect", { instanceId: current.instanceId, minutes: 10, rounds: null }, `${current.name} goes off: ${symbolDef.ability} save DC ${ins.symbol!.dc} for each creature in the 60-ft sphere (and those entering it or ending their turn there) for 10 minutes.`);
                if (symbolDef.damage)
                  openTraitRoll(`Symbol: ${symbolDef.name}`, symbolDef.damage, "necrotic", {
                    notes: [`${symbolDef.ability} save DC ${ins.symbol!.dc}: half on a success. After the roll, pick who was in the sphere.`],
                    areaSave: { what: `Symbol (${symbolDef.name})`, ability: symbolAbility(symbolDef.ability), dc: ins.symbol!.dc, half: true, magical: true, spell: { id: "spell:symbol", name: "Symbol", level: 7 } },
                  });
                // Its other kinds (Fear, Sleep, Stunning): party members in the sphere are asked to save; a failure puts it on them.
                else if (saveTargetList().length) openSymbolSaves(symbolDef, ins.symbol!.dc);
                else close();
              }}
            >
              It goes off: {symbolDef.name}
              <span className="sub">
                {symbolDef.ability} save DC {ins.symbol.dc}; {symbolDef.damage ? `roll ${symbolDef.damage} necrotic` : symbolDef.text}
              </span>
            </button>
          )}
          {uses.map((u) => (
            <button key={u.id} className="big primary wide" style={{ marginBottom: 10 }} onClick={() => sub(() => openFeature(u))}>
              {u.name}
              <span className="sub">{u.roll ? `roll ${[...u.roll.dice, ...(u.roll.flat ? [String(u.roll.flat)] : [])].join(" + ")}${u.roll.label ? `: ${u.roll.label}` : ""}` : u.note ?? "use it"}</span>
            </button>
          ))}
          {attackAction && (
            <button className="big primary wide" style={{ marginBottom: 10 }} onClick={() => rollEffectSpell(attackAction)}>
              {attackAction.name}
              <span className="sub">{attackAction.economy === "bonus" ? "your bonus action" : attackAction.economy}: roll the attack and damage</span>
            </button>
          )}
          <EffectPanel e={current} act={live.current.act} close={close} {...(ins ? { written: true } : {})} {...(release ? { onRelease: release } : {})} {...(current.turn ? { onTurn: () => openTurnEffects(current.turn!.when, [current.instanceId]) } : {})} />
        </>
      );
    });

  const openAddEffect = () =>
    open(
      "Add an effect",
      <AddEffectPanel registry={registry} act={s.act} close={close} onTransform={(d) => openTransform(shapeKindOf(d.transform!), { addEffect: d.id })} onSpecial={{ "other:sending-received": openSendingReceived }} />,
    );

  /** Constitution save against a DC; a failure ends concentration (undo is one tap away). */
  const openConcentrationCheck = (dc: number) => {
    const name = live.current.character?.concentration?.name ?? "your spell";
    open(`Concentration: ${name}`, () => (
      <Composer
        title={`Concentration on ${name}`}
        base={live.current.sheet!.saves.con}
        dc={dc}
        dcLabel="Constitution saving throw"
        afterRoll={afterRollFor()}
        saveRoll
        onOptionsUsed={recordOptions}
        onSpend={spendTicked}
        physical={live.current.character?.settings.physicalDice ?? true}
        onPhysicalChange={setPhysicalDice}
        onRolled={(r) => live.current.addRoll(r)}
        onCheck={(passed) => {
          // The result decides; the effect only follows it (played before the chip goes away).
          playFx({ kind: "concentration", kept: passed });
          if (!passed) live.current.act("endConcentration", {}, "Concentration check failed.");
        }}
      />
    ));
  };

  const openConcentration = () => {
    const conc = c.concentration;
    if (!conc) return;
    open(`Concentrating on ${conc.name}`, () => {
      const cur = live.current.character?.concentration;
      const sp = live.current.sheet?.spells.find((x) => x.id === cur?.spell && (x.damage || x.heal));
      const level = cur?.level ?? sp?.level ?? 0;
      const timer = cur?.rounds !== undefined ? `${cur.rounds} ${cur.rounds === 1 ? "round" : "rounds"} left.` : cur?.minutes !== undefined ? `${formatMinutes(cur.minutes)} left.` : "";
      const step = cur?.rounds !== undefined ? 1 : cur?.minutes !== undefined && cur.minutes > 60 ? 60 : 10;
      const adjust = cur && (cur.rounds !== undefined || cur.minutes !== undefined)
        ? (dir: 1 | -1) =>
            cur.rounds !== undefined
              ? live.current.act("setConcentration", { rounds: Math.max(0, cur.rounds + dir * step) }, `${cur.name}: ${Math.max(0, cur.rounds + dir * step)} rounds.`)
              : live.current.act("setConcentration", { minutes: Math.max(0, cur.minutes! + dir * step) }, `${cur.name}: ${formatMinutes(Math.max(0, cur.minutes! + dir * step))}.`)
        : undefined;
      return (
        <ConcentrationPanel
          {...(adjust ? { adjust } : {})}
          timer={timer}
          {...(sp ? { onDamage: () => rollSpell(sp, level, true, true), damageLabel: `Roll ${sp.name} ${sp.heal && !sp.damage ? "healing" : "damage"}${level > sp.level ? ` (level ${level})` : ""}` } : {})}
          onCheck={openConcentrationCheck}
          onEnd={() => {
            live.current.act("endConcentration", {}, "Concentration ended.");
            close();
          }}
        />
      );
    });
  };

  /** Attack or damage for a spell at a slot level; beams and portent come along. */
  /** `again`: a later use while it lasts (from the concentration chip), for the spell's effects. */
  /**
   * Using up an item (a potion): its healing rolled (3D dice or yours), then who drinks it: you, a companion,
   * a summoned creature, or someone the app doesn't track. One fewer in the inventory either way.
   */
  const openItemUse = (instanceId: string) => {
    const inst = live.current.character?.inventory.find((i) => i.id === instanceId);
    if (!inst) return;
    const def = itemDef(effReg(), inst.item);
    const use = def.use;
    if (!use) return;
    if (!use.heal) return openPotionEffect(instanceId);
    const name = inst.name ?? def.name;
    const emptyRoll = { total: 0, parts: [], dice: [], advantage: [], disadvantage: [], suggestions: [] };
    const attack: WeaponAttack = {
      attackId: def.id,
      name,
      mode: "ranged",
      action: "attack",
      ability: "con",
      proficient: false,
      attack: emptyRoll,
      damage: { dice: use.heal.dice, type: "healing", bonus: { ...emptyRoll, total: use.heal.bonus, parts: use.heal.bonus ? [{ label: name, value: use.heal.bonus }] : [] }, onCrit: [], critExtraDice: [] },
      properties: [],
    };
    const all = allTargets();
    const b = withBeacon(attack, all);
    open(name, () => (
      <Composer
        title={name}
        base={live.current.sheet!.saves.con}
        attack={b.attack}
        optionInfo={b.optionInfo}
        damageOnly
        healing
        healTargets={{
          targets: [
            ...all.map((t) => ({ id: t.id, name: t.name, sub: `${t.hp} / ${t.max} HP${t.kind === "me" ? "" : ` · ${t.type}`}`, warnings: t.hp === 0 && t.kind !== "me" ? targetWarnings(t, {}, name) : [], ...beaconFlag(t) })),
            { id: "other", name: "Someone else", sub: "They track it on their own sheet", warnings: [], ...otherBeaconFlag() },
          ],
          max: 1,
          onHeal: (ids, rolled, per) => {
            const id = ids[0] ?? "me";
            const n = per?.[id] ?? rolled;
            live.current.act("useItem", { instanceId, ...(id !== "me" ? { given: true } : {}) }, id === "me" ? `${name}: ${def.category === "consumable" ? "drunk" : "used"}.` : id === "other" ? `${name}: given, ${n} hit points to that creature.` : `${name}: given.`);
            if (id !== "other") healTarget(id, n, name);
            const t = allTargets().find((x) => x.id === id);
            if (t) itemCures(t, use);
            close();
          },
        }}
        physical={live.current.character?.settings.physicalDice ?? true}
        onPhysicalChange={setPhysicalDice}
        onRolled={(r) => live.current.addRoll(r)}
      />
    ));
  };

  /**
   * A potion without healing dice: who drinks it, a pick if it has one, then its damage (Poison), its effect
   * for its time (rolled hours: Growth), what it ends (Vitality), or a new form (Dragon's Majesty).
   */
  const openPotionEffect = (instanceId: string) => {
    const inst = live.current.character?.inventory.find((i) => i.id === instanceId);
    if (!inst) return;
    const def = itemDef(effReg(), inst.item);
    const use = def.use!;
    const name = inst.name ?? def.name;
    const all = allTargets();
    open(name, () => (
      <ItemUsePanel
        summary={def.summary}
        targets={[
          ...all.map((t) => ({ id: t.id, name: t.name, sub: `${t.hp} / ${t.max} HP${t.kind === "me" ? "" : ` · ${t.type}`}`, warnings: use.transform && t.kind !== "me" ? ["The app changes only your own form; give it and the DM runs theirs."] : [] })),
          { id: "other", name: "Someone else", sub: "They track it on their own sheet", warnings: [] },
        ]}
        options={use.options}
        verb={use.permanent ? "study" : def.category === "consumable" ? "drink" : "use"}
        onUse={(target, option) => {
          const t = all.find((x) => x.id === target);
          const who = target === "me" ? "you" : t?.name ?? "them";
          live.current.act("useItem", { instanceId, ...(target !== "me" ? { given: true } : {}) }, target === "me" ? `${name}: ${use.permanent ? "studied" : def.category === "consumable" ? "drunk" : "used"}.` : `${name}: given to ${who}.`);
          if (!t) return close();
          // For good (a manual or tome): the score and its maximum go up.
          if (use.permanent && t.kind === "me") {
            const ab = use.permanent.ability;
            const max = live.current.sheet?.abilities[ab].max ?? 20;
            live.current.act("setAbilityAdjust", { ability: ab, addPermanent: { amount: use.permanent.amount, from: name, newMax: max + use.permanent.amount } }, `${name}: +${use.permanent.amount} ${ab.toUpperCase()}, and its maximum is ${max + use.permanent.amount}.`);
          }
          const hours = use.hours ? rollDice(use.hours).total : undefined;
          const minutes = hours !== undefined ? hours * 60 : undefined;
          const choice = option ?? use.choice;
          if (use.damage) {
            const n = rollDice(use.damage.dice).total;
            if (t.kind === "me") live.current.act("damage", { amount: n, damageType: use.damage.type }, `${name}: ${n} ${use.damage.type} damage to you.`);
            else if (t.kind === "party") toParty(t.id, [{ type: "damage", payload: { amount: n, damageType: use.damage.type } }], `${name}: ${n} ${use.damage.type} damage to ${t.name}.`);
            else if (t.kind === "companion") live.current.act("damage", { amount: n, damageType: use.damage.type, companion: t.id }, `${name}: ${n} ${use.damage.type} damage to ${t.name}.`);
            else live.current.act("summonHp", { id: t.id.slice(7), damage: n, type: use.damage.type }, `${name}: ${n} ${use.damage.type} damage to ${t.name}.`);
          }
          itemCures(t, use);
          if (use.effect) {
            const eff = effReg().find(use.effect, "effect");
            const label = `${eff?.name ?? name}${choice ? ` (${choice})` : ""}${hours !== undefined ? `: ${hours} hour${hours === 1 ? "" : "s"}` : ""}`;
            const rounds = minutes !== undefined ? minutes * 10 : eff?.rounds ?? (eff?.minutes ? eff.minutes * 10 : undefined);
            if (t.kind === "me") live.current.act("addEffect", { instanceId: crypto.randomUUID(), effect: use.effect, ...(choice ? { choice } : {}), ...(minutes !== undefined ? { minutes } : {}) }, `${label} on you.`);
            else if (t.kind === "party") toParty(t.id, [{ type: "addEffect", payload: { instanceId: crypto.randomUUID(), effect: use.effect, from: `${live.current.character?.name}'s ${name}`, ...(choice ? { choice } : {}), ...(minutes !== undefined ? { minutes } : {}) } }], `${label} on ${t.name}.`);
            else if (t.kind === "companion") live.current.act("companionEffect", { companion: t.id, effect: use.effect, add: true, ...(rounds ? { rounds } : {}), ...(choice ? { choice } : {}) }, `${label} on ${t.name}.`);
            else live.current.act("summonEffect", { id: t.id.slice(7), effect: use.effect, add: true, ...(rounds ? { rounds } : {}), ...(choice ? { choice } : {}) }, `${label} on ${t.name}.`);
          }
          // Dragon's Majesty: your new form, tied to the potion's hour.
          if (use.transform && t.kind === "me" && use.effect) return openTransform("truepolymorph", { forEffect: use.effect, only: use.transform.match });
          close();
        }}
      />
    ));
  };

  /**
   * What an item's use ends on whoever gets it: its effects (Vitality: exhaustion, poisoned), and any disease when it
   * cures them (Keoghtom's Ointment); a disease ordinary cures only hold back is suppressed instead.
   */
  const itemCures = (t: { id: string; kind: string; name: string }, use: { removes?: string[] | undefined; curesDisease?: boolean | undefined }) => {
    for (const gone of use.removes ?? []) {
      if (t.kind === "me") for (const e of live.current.character?.effects.filter((x) => x.effect === gone) ?? []) live.current.act("removeEffect", { instanceId: e.id }, `${registry.find(gone, "effect")?.name ?? gone} ends.`);
      else if (t.kind === "party") toParty(t.id, partyEffects(t.id, gone).map((x) => ({ type: "removeEffect" as const, payload: { instanceId: x.id } })), `${registry.find(gone, "effect")?.name ?? gone} ends on ${t.name}.`);
      else if (t.kind === "companion") live.current.act("companionEffect", { companion: t.id, effect: gone, add: false }, `${registry.find(gone, "effect")?.name ?? gone} ends on ${t.name}.`);
      else live.current.act("summonEffect", { id: t.id.slice(7), effect: gone, add: false }, `${registry.find(gone, "effect")?.name ?? gone} ends on ${t.name}.`);
    }
    if (!use.curesDisease) return;
    const isDisease = (e: { effect: string; custom?: { disease?: boolean } | undefined }) => !!e.custom?.disease || !!(registry.find(registry.effectId(e.effect), "effect") as { disease?: boolean } | undefined)?.disease;
    const nameOf = (e: { effect: string; custom?: { name: string } | undefined }) => e.custom?.name ?? registry.find(registry.effectId(e.effect), "effect")?.name ?? e.effect;
    if (t.kind === "me") {
      const ill = live.current.character?.effects.filter(isDisease) ?? [];
      for (const e of ill) {
        const sup = (registry.find(registry.effectId(e.effect), "effect") as { resistsCures?: { suppression: string } } | undefined)?.resistsCures?.suppression;
        const supDef = sup ? registry.find(sup, "effect") : undefined;
        if (sup) live.current.act("addEffect", { instanceId: crypto.randomUUID(), effect: sup, ...(supDef?.minutes ? { minutes: supDef.minutes } : {}) }, `${nameOf(e)} suppressed${supDef?.minutes ? ` for ${Math.round(supDef.minutes / 1440)} days` : ""}: only a stronger cure ends it.`);
        else live.current.act("removeEffect", { instanceId: e.id }, `${nameOf(e)} cured.`);
      }
    } else if (t.kind === "party") {
      const m = live.current.party.find((p) => `party:${p.id}` === t.id);
      const ill = (m?.character.effects ?? []).filter(isDisease);
      if (ill.length) toParty(t.id, ill.map((e) => ({ type: "removeEffect" as const, payload: { instanceId: e.id } })), `${ill.map(nameOf).join(", ")} cured on ${t.name}.`);
    }
  };
  /** Who a feature can go to: you, companions, summoned creatures, or someone the app doesn't track. */
  /**
   * The Iron Flask: trap a creature (picked from the app's creatures, or named when it isn't there: a homebrew one),
   * kept on the flask; release it later as a summoned creature (a named one is only said). One at a time.
   */
  function openIronFlask(a: ActionResult) {
    const inst = live.current.character?.inventory.find((i) => i.id === a.itemInstanceId) ?? live.current.character?.inventory.find((i) => i.item === "item:iron-flask");
    if (!inst) return;
    const label = a.name;
    if (a.id === "iron-flask-release") {
      const held = inst.holds;
      if (!held) return open(label, () => <p className="note">The flask is empty. Trap a creature in it first.</p>);
      return open(label, () => (
        <Confirm
          question={`Release ${held.name}?`}
          detail={`It appears within 30 ft of you, friendly to you and your companions for 1 hour, obeying your commands; then it acts as it normally would.${held.creature ? "" : " It isn't on the app's list: track it by hand (or make it a companion of your own)."}`}
          no="Not now"
          yes="Release it (an action)"
          onNo={close}
          onYes={() =>
            guard({ name: label, economy: "action", actionId: a.id }, () => {
              live.current.act("useAction", { action: a.id }, `${label}: ${held.name} is out.`);
              if (held.creature) live.current.act("summon", { spell: "summon:iron-flask", group: crypto.randomUUID(), creatures: [{ creature: held.creature, count: 1 }] }, `${held.name}, released from the Iron Flask.`);
              live.current.act("setItem", { instanceId: inst.id, holds: null }, "The Iron Flask is empty.");
              close();
            })
          }
        />
      ));
    }
    open(label, () => <FlaskTrap reg={registry} holding={inst.holds?.name} onPick={(holds) =>
      guard({ name: label, economy: "action", actionId: a.id }, () => {
        live.current.act("useAction", { action: a.id }, `${label}: DC 17 Wisdom save.`);
        live.current.act("setItem", { instanceId: inst.id, holds }, `${holds.name} is trapped in the Iron Flask.`);
        close();
      })
    } />);
  }

  /** What Lay on Hands' cure can end on a target: poisons (the condition, or an effect that includes it) and anything named a poison or disease. */
  const curableOn = (who: string): { key: string; name: string; end: () => void }[] => {
    const isCurable = (effect: string, name: string) => {
      if (effect === "condition:poisoned") return true;
      const def = registry.find(effect, "effect") as { includes?: string[]; disease?: boolean } | undefined;
      return !!def?.disease || !!def?.includes?.includes("condition:poisoned") || /poison|disease|plague|fever|sickness|\brot\b|venom/i.test(name);
    };
    const nameOf = (e: { effect: string; custom?: { name: string } | undefined; choice?: string | undefined }) => `${e.custom?.name ?? registry.find(e.effect, "effect")?.name ?? e.effect}${e.choice ? ` (${e.choice})` : ""}`;
    const ch = live.current.character;
    if (!ch) return [];
    if (who === "me")
      return ch.effects
        .filter((e) => !!e.custom?.disease || isCurable(e.effect, nameOf(e)))
        .map((e) => {
          // A disease ordinary cures only hold back (Aleriasa): its suppression goes on instead.
          const sup = (registry.find(e.effect, "effect") as { resistsCures?: { suppression: string } } | undefined)?.resistsCures?.suppression;
          const supDef = sup ? registry.find(sup, "effect") : undefined;
          return {
            key: e.id,
            name: nameOf(e),
            end: () =>
              sup
                ? live.current.act("addEffect", { instanceId: crypto.randomUUID(), effect: sup, ...(supDef?.minutes ? { minutes: supDef.minutes } : {}) }, `${nameOf(e)} suppressed${supDef?.minutes ? ` for ${Math.round(supDef.minutes / 1440)} days` : ""}: only a stronger cure ends it.`)
                : live.current.act("removeEffect", { instanceId: e.id }, `${nameOf(e)} ends.`),
          };
        });
    if (who.startsWith("party:")) {
      const m = live.current.party.find((p) => `party:${p.id}` === who);
      return (m?.character.effects ?? [])
        .filter((e) => !!e.custom?.disease || isCurable(e.effect, nameOf(e)))
        .map((e) => ({ key: e.id, name: nameOf(e), end: () => toParty(who, [{ type: "removeEffect", payload: { instanceId: e.id } }], `${nameOf(e)} ends on ${m!.name}.`) }));
    }
    if (who.startsWith("summon:")) {
      const m = ch.summons.find((x) => `summon:${x.id}` === who);
      return (m?.effects ?? [])
        .filter((e) => isCurable(e.effect, nameOf(e)))
        .map((e) => ({ key: e.id, name: nameOf(e), end: () => live.current.act("summonEffect", { id: m!.id, effect: e.effect, instance: e.id, add: false }, `${nameOf(e)} ends.`) }));
    }
    const comp = ch.companions[who];
    return (comp?.effects ?? [])
      .filter((e) => isCurable(e.effect, nameOf(e)))
      .map((e) => ({ key: e.id, name: nameOf(e), end: () => live.current.act("companionEffect", { companion: who, effect: e.effect, instance: e.id, add: false }, `${nameOf(e)} ends.`) }));
  };
  const featureTargets = (a: ActionResult) => {
    const rule = ACTION_TARGETS[a.id];
    const all = allTargets();
    return [
      ...all.map((t) => ({ id: t.id, name: t.name, sub: `${t.hp} / ${t.max} HP${t.kind === "me" ? "" : ` · ${t.type}`}`, warnings: targetWarnings(t, rule, a.name) })),
      { id: "other", name: "Someone else", sub: "They track it on their own sheet", warnings: [] as string[] },
    ];
  };
  /** Hit points to a companion or a summoned creature (capped at its maximum). */
  const healTarget = (id: string, n: number, what: string) => {
    const t = allTargets().find((x) => x.id === id);
    if (!t) return;
    if (t.kind === "me") live.current.act("heal", { amount: n }, `${what}: healed ${n}.`);
    else if (t.kind === "party") toParty(t.id, [{ type: "heal", payload: { amount: n } }], `${what}: ${t.name} healed ${n}.`);
    else if (t.kind === "companion") live.current.act("heal", { amount: n, companion: t.id }, `${what}: ${t.name} healed ${n}.`);
    else {
      const m = live.current.character?.summons.find((x) => `summon:${x.id}` === id);
      if (m) live.current.act("summonHp", { id: m.id, hp: Math.min(t.max, m.hp + n) }, `${what}: ${t.name} healed ${Math.min(n, t.max - m.hp)}.`);
    }
  };
  /** An effect a feature gives (Bardic Inspiration's die) on a companion or a summoned creature. */
  const giveEffectTo = (id: string, effect: string, choice: string | undefined, what: string) => {
    const eff = effReg().find(effect, "effect");
    const rounds = eff?.rounds ?? (eff?.minutes ? eff.minutes * 10 : undefined);
    if (id.startsWith("party:")) {
      const to = allTargets().find((t) => t.id === id)?.name ?? "them";
      toParty(id, [{ type: "addEffect", payload: { instanceId: crypto.randomUUID(), effect, from: `${live.current.character?.name}'s ${what}`, ...(choice ? { choice } : {}) } }], `${what} on ${to}${choice ? ` (${choice})` : ""}.`);
      return;
    }
    if (id.startsWith("summon:")) {
      const m = live.current.character?.summons.find((x) => `summon:${x.id}` === id);
      if (m) live.current.act("summonEffect", { id: m.id, effect, add: true, ...(rounds ? { rounds } : {}), ...(choice ? { choice } : {}) }, `${what} on ${m.name ?? registry.find(m.creature, "creature")?.name ?? "your creature"}${choice ? ` (${choice})` : ""}.`);
      return;
    }
    const name = live.current.sheet?.companions.find((x) => x.id === id)?.name ?? "your companion";
    live.current.act("companionEffect", { companion: id, effect, add: true, ...(rounds ? { rounds } : {}), ...(choice ? { choice } : {}) }, `${what} on ${name}${choice ? ` (${choice})` : ""}.`);
  };

  /**
   * Who a healing spell can go to (you, companions out now, summoned creatures), with what its rules warn about,
   * and how it's applied: each one healed by the roll; you regain Blessed Healer's when someone else is.
   */
  /** Beacon of Hope on a heal target, and the question for someone else while you concentrate on it. */
  const beaconFlag = (t: { id: string; effects: string[] }) => {
    if (t.effects.includes(BEACON_EFFECT)) return { beacon: true };
    // Gift of the Ever-Living Ones: your own healing of yourself, with the familiar near.
    const gift = live.current.sheet?.selfMaxHealing;
    return t.id === "me" && gift ? { beacon: true, maxLabel: gift } : {};
  };
  const otherBeaconFlag = () => (live.current.character?.concentration?.spell === "spell:beacon-of-hope" ? { askBeacon: true } : {});
  /**
   * A healing roll with Beacon of Hope's maximum as an option, when it can matter (someone you could heal is
   * under it, or you concentrate on it): ticked when you are under it. Ticked, the dice are its emerald-gold.
   */
  const withBeacon = (attack: WeaponAttack, all: { id: string; effects: string[] }[]): { attack: WeaponAttack; optionInfo: Record<string, OptionInfo> } => {
    const meUnder = all.some((t) => t.id === "me" && t.effects.includes(BEACON_EFFECT));
    const gift = live.current.sheet?.selfMaxHealing;
    const relevant = all.some((t) => t.effects.includes(BEACON_EFFECT)) || !!otherBeaconFlag().askBeacon;
    const sgs: RollBreakdown["suggestions"] = [];
    if (relevant) sgs.push({ label: "Beacon of Hope", effect: "maximum healing", reason: "the creature you heal is under Beacon of Hope", apply: { flat: 0, dice: [], maximize: true } });
    // Gift of the Ever-Living Ones: healing yourself, with your familiar within 100 ft.
    if (gift && !meUnder && all.some((t) => t.id === "me")) sgs.push({ label: gift, effect: "maximum healing", reason: "healing yourself, with your familiar within 100 ft", apply: { flat: 0, dice: [], maximize: true } });
    // Circle of Mortality (Grave Domain): healing a creature at 0 hit points is the maximum.
    if (live.current.sheet?.features.some((f) => f.id === "feature:grave-domain-circle-of-mortality"))
      sgs.push({ label: "Circle of Mortality", effect: "maximum healing", reason: "the creature you heal has 0 hit points", apply: { flat: 0, dice: [], maximize: true } });
    if (!sgs.length) return { attack, optionInfo: {} };
    return {
      attack: { ...attack, damage: { ...attack.damage, bonus: { ...attack.damage.bonus, suggestions: [...attack.damage.bonus.suggestions, ...sgs] } } },
      optionInfo: meUnder ? { "Beacon of Hope": { preselect: true } } : {},
    };
  };

  const healTargetsFor = (sp: SpellResult, level: number) => {
    const ch = live.current.character!;
    const sh = live.current.sheet!;
    const key = sp.level === 0 ? 0 : level;
    const rule = SPELL_TARGETS[sp.id];
    const all = allTargets();
    const back = sp.heal?.selfIfOthers?.[key];
    const selfBack = back?.length ? { label: back.map((b) => b.label).join(", "), value: back.reduce((n, b) => n + b.value, 0) } : undefined;
    return {
      targets: [
        ...all.map((t) => ({ id: t.id, name: t.name, sub: `${t.hp} / ${t.max} HP${t.kind === "me" ? "" : ` · ${t.type}`}`, warnings: targetWarnings(t, rule, sp.name), ...beaconFlag(t) })),
        // A party member or anyone the app doesn't track: they add it on their own sheet (Blessed Healer still counts it).
        { id: "other", name: "Someone else", sub: "Not in the app: they track it themselves", warnings: [] as string[], ...otherBeaconFlag() },
      ],
      max: rule?.max ?? 1,
      ...(selfBack ? { selfBack } : {}),
      onHeal: (ids: string[], rolled: number, per?: Record<string, number>) => {
        for (const id of ids) {
          const n = per?.[id] ?? rolled;
          if (id === "other") {
            continue;
          }
          const t = all.find((x) => x.id === id);
          if (!t) continue;
          if (t.kind === "me") live.current.act("heal", { amount: n }, `${sp.name}: healed ${n}.`);
          else if (t.kind === "party") toParty(t.id, [{ type: "heal", payload: { amount: n } }], `${sp.name}: ${t.name} healed ${n}.`);
          else if (t.kind === "companion") live.current.act("heal", { amount: n, companion: t.id }, `${sp.name}: ${t.name} healed ${n}.`);
          else {
            const now = live.current.character?.summons.find((m) => `summon:${m.id}` === t.id);
            if (now) live.current.act("summonHp", { id: now.id, hp: Math.min(t.max, now.hp + n) }, `${sp.name}: ${t.name} healed ${Math.min(n, t.max - now.hp)}.`);
          }
        }
        if (selfBack && ids.some((id) => id !== "me"))
          live.current.act("heal", { amount: selfBack.value }, `${ids.includes("other") ? `${sp.name}: ${per?.other ?? rolled} to someone else. ` : ""}${selfBack.label}: you regain ${selfBack.value}.`);
        close();
      },
    };
  };

  /**
   * Warnings on a spell's options: Overchannel (its backlash this time, a non-wizard spell, above 5th level) and
   * Empowered Evocation (a non-wizard spell, already added this casting).
   */
  const spellOptionInfo = (sp: SpellResult, level: number): Record<string, OptionInfo> => {
    const info: Record<string, OptionInfo> = {};
    const labels = sp.damageBonus?.suggestions.map((x) => x.label) ?? [];
    const notWizard = sp.list.id !== "wizard" ? `${sp.name} is cast as a ${sp.list.label} spell: it works with wizard spells.` : "";
    if (labels.includes("Overchannel")) {
      const oc = live.current.sheet?.resources.find((r) => r.id === "overchannel");
      const used = oc?.used ?? 0;
      const w = [
        used > 0 ? `Use ${used + 1} since your long rest: right after the spell you take ${(used + 1) * level}d12 necrotic (${used + 1}d12 per spell level), ignoring resistance and immunity.` : "",
        level > 5 ? `Cast at level ${level}: Overchannel works on spells of 1st to 5th level.` : "",
        notWizard,
      ].filter(Boolean);
      if (w.length) info.Overchannel = { warning: w.join(" ") };
    }
    if (labels.includes("Empowered Evocation")) {
      const e = empowered.current;
      const again = e.seq === castSeq.current && e.spell === sp.id && e.used > 0;
      const w = [again ? `Already added to one damage roll of this casting of ${sp.name}: it adds to one roll per casting (one ray of Scorching Ray, one of a spell's damage rolls).` : "", notWizard].filter(Boolean);
      if (w.length) info["Empowered Evocation"] = { warning: `${w.join(" ")} Keep it only if your DM allows.` };
    }
    return info;
  };

  /** Overchannel's backlash: rolled here (or from your dice), then taken only if you say so. */
  const openOverchannelBacklash = (spell: string, level: number, perLevel: number) => {
    const n = perLevel * level;
    const take = (total: number) =>
      open("Overchannel", () => (
        <Confirm
          question={`Overchannel: ${total} necrotic damage (${n}d12) for ${spell}. Take it?`}
          detail="It ignores resistance and immunity. Temporary hit points still take it first."
          no="Don't take it"
          yes={`Take ${total}`}
          onNo={close}
          onYes={() => takeDamage(total)}
        />
      ));
    // On top of the spell's roll, which stays underneath.
    push(
      `Overchannel: ${n}d12 necrotic`,
      <>
        <p className="note">
          You've overchanneled before since your long rest: {perLevel}d12 per spell level, {n}d12 at level {level}. Roll it, or type the total of your dice.
        </p>
        <TotalPad onDone={take} />
        <button className="big primary wide" style={{ marginTop: 10 }} onClick={() => void rollOrThrow(`${n}d12`, true, undefined, { source: "Overchannel" }).then((r) => take(r.total))}>
          Roll for me
        </button>
      </>,
    );
  };

  const rollSpell = (spIn: SpellResult, level: number, damageOnly: boolean, again = false, alt = false) => {
    // Magic Missile: one roll of a dart's damage, dealt by every dart (Empowered Evocation's bonus is in that roll, so on each dart).
    const sp: SpellResult = spIn;
    const dartCount = sp.darts?.byLevel[level];
    // Healing spells: Beacon of Hope's maximum, ticked when you're under it.
    const healB = sp.heal && !sp.damage ? withBeacon(spellAsAttack(sp, level, alt), allTargets()) : undefined;
    const beams = sp.beams?.byLevel[sp.level === 0 ? 0 : level];
    // Twinned Spell on a spell attack: two attacks, one at each creature, each with its own damage roll.
    const twinned = !!sp.attack && !damageOnly && castMeta.current?.spell === sp.id && !!castMeta.current.twinned;
    const notes = beams && beams > 1 ? [`${beams} ${sp.beams!.what}, each its own attack: they can hit the same target or different ones. The app takes you through them one by one.`] : [];
    if (twinned) notes.push("Twinned Spell: one attack at each of the two creatures, each with its own attack roll and damage roll. The app takes you through them one by one.");
    if (sp.darts && dartCount) notes.push(`${dartCount} ${sp.darts.what}: ${sp.darts.dice} is rolled once and every ${sp.darts.what.replace(/s$/, "")} deals that. They can hit one creature or several.`);
    const portent = portentFor();
    open(sp.name, () => (
      <Composer
        title={sp.name}
        base={sp.attack ?? live.current.sheet!.saves.con}
        attack={healB?.attack ?? spellAsAttack(sp, level, alt)}
        damageOnly={damageOnly}
        // After the attack roll: Seeking Spell on a miss, and what any attack roll can have (Lucky, Favored by the Gods).
        {...(!damageOnly && sp.attack ? { afterRoll: afterRollFor(spellAsAttack(sp, level, alt)) } : {})}
        notes={notes}
        {...(sp.darts && dartCount ? { darts: { count: dartCount, what: sp.darts.what } } : {})}
        typeChoices={(sp.typeChoices ?? []).flatMap((tc) => {
          // Awakened Spellbook: only when the spell was cast with a slot (not as a ritual, from a scroll or for free).
          const noSlot = tc.kind === "awakened" && lastCastUsing.current?.spell === sp.id && !["slot", "pact"].includes(lastCastUsing.current.using);
          const options = tc.kind === "awakened" ? (noSlot ? [] : tc.byLevel?.[level] ?? []) : tc.options;
          if (!options.length) return [];
          return [
            {
              label: tc.label,
              options,
              ...(tc.kind === "awakened" ? { note: "A damage type from another spell of this slot's level in your spellbook." } : {}),
              ...(tc.cost ? { onUse: () => live.current.act("spendResource", { resource: tc.cost!.resource, amount: tc.cost!.amount, ...(tc.kind === "transmuted" ? { for: "transmuted-spell" } : {}) }, `${tc.label.split(",")[0]}: ${tc.cost!.amount} point spent.`) } : {}),
            },
          ];
        })}
        optionInfo={{ ...optionInfoFor(spellAsAttack(sp, level, alt)), ...spellOptionInfo(sp, level), ...(healB?.optionInfo ?? {}) }}
        onOptionsUsed={recordOptions}
        onDamageOptions={(labels) => {
          // Once per turn, with a spell too (Genie's Wrath, Blessed Strikes).
          const sgs = spellAsAttack(sp, level, alt).damage.bonus.suggestions;
          const once = labels.filter((l) => sgs.some((sg) => sg.label === l && sg.oncePerTurn));
          if (once.length && live.current.character?.combat) live.current.act("markOnce", { labels: once }, `${once.join(", ")} used this turn.`);
          // Empowered Evocation: counted per casting.
          if (!labels.includes("Empowered Evocation")) return;
          const e = empowered.current;
          empowered.current = e.seq === castSeq.current && e.spell === sp.id ? { ...e, used: e.used + 1 } : { seq: castSeq.current, spell: sp.id, used: 1 };
        }}
        onSpend={(used) => {
          for (const u of used) {
            if (!u.spends) continue;
            const r = live.current.sheet?.resources.find((x) => x.id === u.spends!.resource);
            live.current.act("spendResource", { resource: u.spends.resource, amount: u.spends.amount, ...forUse(u.label) }, `${u.label}: ${r?.name ?? "use"} spent.`);
            // Overchannel after its free use: roll the backlash and ask before it's taken.
            if (u.spends.resource === "overchannel" && r && r.used > 0) {
              const perLevel = r.used + 1;
              setTimeout(() => openOverchannelBacklash(sp.name, level, perLevel), 1200);
            }
          }
        }}
        {...(twinned ? { repeat: { count: 2, what: "targets", newTarget: true } } : beams && beams > 1 ? { repeat: { count: beams, what: sp.beams!.what } } : {})}
        {...(portent && !damageOnly ? { portent } : {})}
        healing={!!sp.heal && !sp.damage}
        {...(sp.heal && !sp.damage ? { healTargets: healTargetsFor(sp, level) } : {})}
        {...(() => {
          // A party member as the target: a spell attack is read against their AC (they can react); a save is asked of them.
          // Magic Missile: darts at party members; each one's Shield can stop theirs.
          if (sp.darts) {
            const ch = live.current.character;
            const asked = ch ? saveTargetList() : [];
            if (!ch || !asked.length) return {};
            const castAt = sp.level === 0 ? 0 : level;
            return {
              askMissile: {
                targets: asked,
                onFire: (darts: Record<string, number>, each: number) => void fireMissiles(sp, castAt, darts, each),
              },
            };
          }
          if (!sp.damage) return {};
          const castAt = sp.level === 0 ? 0 : level;
          if (sp.attack) {
            const v = vsFor(spellAsAttack(sp, level, alt), { id: sp.id, name: sp.name, level: castAt, range: sp.range });
            return v ? { vsTargets: v } : {};
          }
          const ch = live.current.character;
          const mates = ch ? harmable() : [];
          if (!sp.save) return {};
          const save = sp.save;
          // You and your own creatures in the area (a Fireball over your wolf): their saves tapped, the damage on their sheets.
          // (Not for a spell of one target, Sacred Flame's: that one is aimed, not caught.)
          const local = spellTargetCount(sp, castAt) === 1 ? [] : localTargets();
          const localDamage = local.length
            ? { localDamage: { targets: local, label: `DC ${save.dc} ${ABILITY_NAMES[save.ability]}${save.onSuccess === "half" ? ", half on a success" : ""}`, half: save.onSuccess === "half", onApply: (id: string, parts: { amount: number; type?: string }[]) => damageLocal(id, parts, sp.name, true) } }
            : {};
          const asked = saveTargetList();
          if (!asked.length) return localDamage;
          return {
            ...localDamage,
            askSave: {
              targets: asked,
              spell: sp.name,
              ...(castMeta.current?.spell === sp.id && !castMeta.current.asked ? { ...(castMeta.current.careful !== undefined ? { careful: castMeta.current.careful } : {}), ...(castMeta.current.heightened ? { heightened: true } : {}) } : {}),
              ...(foesPicked.current?.spell === sp.id ? { picked: foesPicked.current.ids.filter((id) => asked.some((x) => x.id === id)) } : {}),
              ...(targetMax(sp, castAt) !== undefined ? { max: targetMax(sp, castAt)!, reach: reachIn(sp.range, true) } : {}),
              ...(ch ? { from: ch.id } : {}),
              label: `DC ${save.dc} ${ABILITY_NAMES[save.ability]}`,
              onAsk: (ids: string[], parts: { amount: number; type?: string }[], meta?: { careful: string[]; heightened?: string }) => {
                if (meta && castMeta.current) castMeta.current.asked = true;
                void askSaves(ids, { what: sp.name, ability: save.ability, dc: save.dc, spell: { id: sp.id, name: sp.name, level: castAt }, damage: parts, onSuccess: save.onSuccess, magical: true, ...withCaster(SAVE_DAMAGE_RULES[sp.id], ch?.name), ...(spellEffect(sp.id) ? { effect: saveEffect(sp, level) } : {}) }, `${sp.name}: the saves`, meta);
              },
            },
          };
        })()}
        physical={live.current.character?.settings.physicalDice ?? true}
        onPhysicalChange={setPhysicalDice}
        onRolled={(r) => live.current.addRoll({ ...r, spell: sp.id, ...(again ? { again: true } : {}) })}
      />
    ));
  };

  /**
   * Casting, from the spell sheet or from a slot on Play: effects that end on
   * casting ask first, the turn rules warn, free uses with none left ask
   * "Are you sure?", and the spell sheet comes back showing it was cast.
   */
  const castFlow = (sp: SpellResult, level: number, using: "slot" | "pact" | "free" | "ritual" | "none" | "extra" | "scroll" | "points" | "charges", selfEffect: boolean, readying = false, castingTime?: string, targetAsked = false) => {
    // Going off from a glyph: it lasts its duration without your concentration; nothing is written or timed now.
    const rel = releaseFor.current;
    if (rel && !rel.readied && sp.concentration) sp = { ...sp, concentration: false };
    // A spell that changes a creature's form: Shapechange is always you; Polymorph and True Polymorph ask who, every time.
    const transform = readying ? undefined : effReg().find(sp.id.replace(/^spell:/, "effect:"), "effect")?.transform;
    // Shapechange is always you; so is the Transmutation wizard's Shapechanger (Polymorph on yourself, once per short rest).
    const selfOnly = transform === "shapechange" || (using === "free" && sp.cast.free?.resource === "shapechanger");
    if (selfOnly && !selfEffect) return castFlow(sp, level, using, true, readying, castingTime, true);
    if (transform && !selfOnly && !targetAsked)
      return open(sp.name, () => (
        <Choose
          question={`Who are you casting ${sp.name} on?`}
          detail={transform === "beast" ? "On yourself, you pick the beast next." : "On yourself, you pick the creature next."}
          options={[
            { label: "Me", onPick: () => castFlow(sp, level, using, true, readying, castingTime, true) },
            { label: "Another creature", onPick: () => castFlow(sp, level, using, false, readying, castingTime, true) },
          ]}
        />
      ));
    // A spell that puts something in writing (Illusory Script's message, Glyph of Warding's trigger and what it holds):
    // written first, then cast; it goes on you as a tag with all of it.
    if (INSCRIBE[sp.id] && !readying && !targetAsked && !rel) {
      const sh = live.current.sheet!;
      const dc = sh.spellcasting.find((x) => x.id === sp.list.id)?.saveDc.total ?? sh.spellcasting[0]?.saveDc.total ?? 10;
      const store = sh.spells
        .filter((x) => x.level >= 1 && x.id !== sp.id && x.ready !== "not prepared" && !x.stores && !x.cast.scroll && x.cast.slotLevels.length)
        .map((x) => ({ id: x.id, list: x.list.id, name: x.name, level: x.level, castingTime: x.castingTime, minLevel: x.level, maxLevel: Math.max(...x.cast.slotLevels) }));
      return open(sp.name, () => (
        <InscribePanel
          spellId={sp.id}
          spellName={sp.name}
          level={level}
          dc={dc}
          spells={store}
          onDone={(r) => {
            inscribeFor.current = r;
            castFlow(sp, level, using, selfEffect, readying, castingTime, true);
          }}
          onCancel={() => openSpell(sp)}
        />
      ));
    }
    // Bringing someone back (Revivify on the dead, Spare the Dying on the dying): who, among the party in session.
    const rv = REVIVE[sp.id];
    if (rv && !readying && !targetAsked && inSession().length) {
      const fits = inSession().filter((p) => (rv.stabilize ? p.character.hp.current === 0 && p.character.deathSaves.failures < 3 && !p.sheet.effects.some((e) => e.id === "other:stable") : p.character.deathSaves.failures >= 3));
      const rest = inSession().filter((p) => !fits.includes(p));
      const pick = (p: (typeof fits)[number]) => () => {
        reviveFor.current = { target: `party:${p.id}`, name: p.character.name };
        castFlow(sp, level, using, false, readying, castingTime, true);
      };
      return open(sp.name, () => (
        <Choose
          question={`Who are you casting ${sp.name} on?`}
          detail={`${rv.stabilize ? "A party member at 0 hit points" : "A party member who has died"} (${rv.note}).${!fits.length ? ` No one in the party is ${rv.stabilize ? "dying" : "dead"} right now.` : ""}`}
          options={[
            ...fits.map((p) => ({ label: p.character.name, onPick: pick(p) })),
            // Not dead or dying by the app's count: still yours to pick (your DM's call).
            ...rest.map((p) => ({ label: `${p.character.name} (${p.character.hp.current} HP)`, onPick: pick(p) })),
            { label: "Someone else", onPick: () => castFlow(sp, level, using, selfEffect, readying, castingTime, true) },
          ]}
        />
      ));
    }
    // Its effect asks for something first (Hex: which ability; Lesser Restoration: what it ends), on you or on
    // whoever else it goes on.
    const eff = selfEffect || castOnCompanions.current.length ? effReg().find(sp.id.replace(/^spell:/, "effect:"), "effect") : undefined;
    // A scroll needs no material components.
    const go = (choice?: string) =>
      using === "scroll" || rel ? castFlowAfterComponent(sp, level, using, selfEffect, readying, false, choice, castingTime) : withComponent(sp, (consume) => castFlowAfterComponent(sp, level, using, selfEffect, readying, consume, choice, castingTime));
    // A scroll above the level you can cast: your spellcasting ability check first (DC 10 + the spell's level).
    const check = using === "scroll" ? sp.cast.scroll?.check : undefined;
    if (check && !scrollChecked.current) {
      const ab = ABILITY_NAMES[check.ability];
      return open(`${sp.name}: read the scroll`, () => (
        <Composer
          title={`${ab} check to read ${sp.name}`}
          base={{ total: check.bonus, parts: [{ label: `${ab} modifier`, value: check.bonus }], dice: [], advantage: [], disadvantage: [], suggestions: [] }}
          dc={check.dc}
          dcLabel={`${ab} check (your spellcasting ability)`}
          notes={["A failure: the spell fades from the scroll with no effect, and the scroll is gone."]}
          physical={live.current.character?.settings.physicalDice ?? true}
          onPhysicalChange={setPhysicalDice}
          onRolled={(r) => live.current.addRoll(r)}
          onCheck={(passed) => {
            if (!passed) {
              live.current.act("castSpell", { spell: sp.id, list: sp.list.id, level, using: "scroll", failed: true }, `${sp.name}: the check failed.`);
              return;
            }
            scrollChecked.current = true;
            setTimeout(() => {
              castFlow(sp, level, using, selfEffect, readying, castingTime, true);
              scrollChecked.current = false;
            }, 600);
          }}
        />
      ));
    }
    // A rolled number (Heroes' Feast's 2d10): roll it here, or pick what your own dice showed.
    const rolled = eff?.choice?.roll;
    if (eff?.choice && rolled && !readying)
      return open(sp.name, () => (
        <Choose
          question={`${eff.choice!.label}: roll ${rolled}, or pick what your dice showed.`}
          options={[
            { label: `Roll ${rolled}`, onPick: () => void rollOrThrow(rolled, true, undefined, { source: sp.name }).then((r) => go(String(Math.max(Number(eff.choice!.options[0]), Math.min(Number(eff.choice!.options.at(-1)), r.total))))) },
            ...eff.choice!.options.map((o) => ({ label: o, onPick: () => go(o) })),
          ]}
        />
      ));
    if (eff?.choice && !readying)
      return open(sp.name, () => (
        <Choose
          question={selfEffect ? eff.choice!.label : eff.choice!.label.replace(/\bon you\b/, "on them").replace(/\byour\b/, "their")}
          options={eff.choice!.options.map((o) => ({ label: ABILITY_NAMES[o as keyof typeof ABILITY_NAMES] ?? o, onPick: () => go(o) }))}
        />
      ));
    return go();
  };

  /**
   * A costly or consumed material component (PHB p. 203): a focus or pouch
   * can't stand in for it. Not ticked on the Items page: ask if they have it
   * (casting anyway is fine, the app just says so). Consumed: ask whether this
   * cast uses it up.
   */
  const withComponent = (sp: SpellResult, go: (consume: boolean) => void) => {
    const need = materialNeed(sp.material);
    if (!need) return go(false);
    const have = live.current.sheet?.components.find((x) => x.spell === sp.id)?.have ?? false;
    const askConsume = () =>
      need.consumed
        ? open(sp.name, () => (
            <Choose
              question="Use up the material component?"
              detail={`${sp.material} The spell consumes it.`}
              options={[
                { label: "Cancel", onPick: () => openSpell(sp) },
                { label: "Cast without using it up", onPick: () => go(false) },
                { label: "Use it up and cast", onPick: () => go(true) },
              ]}
            />
          ))
        : go(false);
    if (have) return askConsume();
    open(sp.name, () => (
      <Choose
        question="Do you have the material component?"
        detail={`${sp.name} needs ${(sp.material ?? "").replace(/\.$/, "")}. A component pouch or spellcasting focus can't replace a component with a cost${need.consumed ? " or one the spell consumes" : ""}.`}
        options={[
          { label: "Cancel", onPick: () => openSpell(sp) },
          { label: "No, cast it anyway", onPick: () => go(false) },
          {
            label: "Yes, I have it",
            onPick: () => {
              live.current.act("setComponent", { spell: sp.id, have: true }, `${sp.name}: material component ticked on your Items page.`);
              askConsume();
            },
          },
        ]}
      />
    ));
  };

  /** What was written for the spell (Glyph of Warding, Illusory Script): its tag on you, with all of it on the card. */
  const sendInscribed = () => {
    const r = inscribeFor.current;
    inscribeFor.current = null;
    if (!r) return;
    live.current.act("addEffect", { instanceId: crypto.randomUUID(), effect: "custom", custom: { name: r.name, modifiers: [], text: r.text.slice(0, 2000) }, ...(r.minutes ? { minutes: r.minutes } : {}), inscribed: r.inscribed ?? {} }, `${r.name}: on its tag.`);
    // Contingency: the contingent spell is cast with it, with its own slot.
    if (r.spendSlot) live.current.act("spendSlot", { level: r.spendSlot }, `Level ${r.spendSlot} slot spent for the contingent spell.`);
  };
  /** Revivify and the rest: what it does, on the party member picked for it. */
  const sendRevive = (sp: SpellResult) => {
    sendInscribed();
    const t = reviveFor.current;
    reviveFor.current = null;
    const rv = REVIVE[sp.id];
    if (!t || !rv) return;
    const by = `${live.current.character?.name}'s ${sp.name}`;
    if (rv.stabilize) toParty(t.target, [{ type: "stabilize", payload: { how: by } }], `${sp.name}: ${t.name} is stable.`);
    else toParty(t.target, [{ type: "revive", payload: { how: by, ...(rv.full ? { full: true } : { hp: rv.hp ?? 1 }), ...(rv.penalty ? { penalty: true } : {}) } }], `${sp.name}: ${t.name} returns to life${rv.full ? " with all their hit points" : " with 1 hit point"}${rv.penalty ? " (−4 to attacks, saves and checks, one less each long rest)" : ""}.`);
  };
  const castFlowAfterComponent = (
    sp: SpellResult,
    level: number,
    using: "slot" | "pact" | "free" | "ritual" | "none" | "extra" | "scroll" | "points" | "charges",
    selfEffect: boolean,
    readying: boolean,
    consume: boolean,
    choice?: string,
    castingTime?: string,
  ) => {
    const fast = using === "ritual" && fastRitual.current;
    fastRitual.current = false;
    const comp = { ...(consume ? { consumeComponent: true } : {}), ...(fast ? { fastRitual: true } : {}) };
    const mm = releaseFor.current ? [] : metaPick.current;
    const mmPayload = () => (mm.length ? { metamagic: mm } : {});
    if (readying)
      return guard(
        { name: `Ready ${sp.name}`, economy: "action", spell: { level: sp.level, concentration: true } },
        () => {
          live.current.act("castSpell", { spell: sp.id, list: sp.list.id, level, using, readied: true, ...comp, ...mmPayload() }, `${sp.name} readied.`);
          close();
        },
      );
    let transformed = false;
    // A ritual (+10 minutes) or a casting of minutes or hours takes its time: started now, cast when it's done.
    const rel = releaseFor.current;
    if (rel && !rel.readied && sp.concentration) sp = { ...sp, concentration: false };
    const minutes = rel ? 0 : castingMinutes(castingTime ?? sp.castingTime, using === "ritual" && !fast);
    if (minutes >= 1) {
      const payload = { spell: sp.id, list: sp.list.id, level, using, selfEffect, ...comp, ...(choice ? { choice } : {}), ...(castingTime ? { castingTime } : {}), ...mmPayload() };
      const name = `${sp.name}${using === "ritual" ? (fast ? " (ritual, Awakened Spellbook)" : " (ritual)") : ""}`;
      return open(name, () => (
        <TimedPanel
          name={name}
          minutes={minutes}
          inCombat={!!live.current.character?.combat}
          ritual={using === "ritual" && !fast}
          {...(fast ? { fast: true } : {})}
          onNow={() => {
            live.current.act("startTimed", { name, minutes, cast: payload }, `${name} started.`);
            sendRevive(sp);
            finishTimed();
          }}
          onLater={() => {
            live.current.act("startTimed", { name, minutes, cast: payload }, `${name} started.`);
            sendRevive(sp);
            close();
          }}
          onCancel={() => {
            inscribeFor.current = null;
            openSpell(sp);
          }}
        />
      ));
    }
    const castIt = () =>
      askEndsOn(
        "cast",
        () =>
          guard(
            { name: sp.name, economy: rel || (using === "ritual" && !fast) ? "free" : mm.includes("quickened") && castingEconomy(castingTime ?? sp.castingTime) === "action" ? "bonus" : castingEconomy(castingTime ?? sp.castingTime), spell: { level: sp.level, concentration: sp.concentration } },
            () => {
              castSeq.current += 1;
              releaseFor.current = null;
              // Careful and Heightened Spell: picked when its saves are asked.
              castMeta.current = mm.some((x) => x === "careful" || x === "heightened" || x === "twinned") ? { spell: sp.id, ...(mm.includes("careful") ? { careful: Math.max(1, live.current.sheet?.metamagic?.chaMod ?? 1) } : {}), ...(mm.includes("heightened") ? { heightened: true } : {}), ...(mm.includes("twinned") ? { twinned: true } : {}) } : null;
              metaPick.current = [];
              // Released with your reaction: already cast (and released) when it was readied; only who it lands on now.
              if (rel?.readied) live.current.setToast({ id: Date.now(), text: `${sp.name}: released.`, canUndo: false });
              else
                live.current.act(
                  "castSpell",
                  { spell: sp.id, list: sp.list.id, level, using: rel ? "none" : using, selfEffect, ...comp, ...(choice ? { choice } : {}), ...(castingTime ? { castingTime } : {}), ...(using === "charges" && chargeOptionRef.current !== undefined ? { chargeOption: chargeOptionRef.current } : {}), ...(rel ? { released: rel.from } : {}), ...mmPayload() },
                  rel ? `${sp.name}: it goes off.` : `${sp.name} cast${castingTime ? ` (${castingTime})` : ""}${mm.length ? ` with ${mm.map(metamagicName).join(" + ")}` : ""}${choice ? `: ${ABILITY_NAMES[choice as keyof typeof ABILITY_NAMES] ?? choice}` : ""}.`,
                );
              sendRevive(sp);
              if (!sp.stores) flashForSpell(sp.id, level);
              // Lasting a day or more: a note in the Backstory with the day it ends.
              if (!sp.stores) noteSpellDays(sp.name, sp.duration);
              // Stored in an object (Thinking Stone): nothing more happens now; the object is used later.
              if (sp.stores) {
                castOnCompanions.current = [];
                openSpell(sp, level);
                return;
              }
              // Its effect on companions too (Bless on your wolf), for as long as it lasts; with your concentration.
              const onComps = castOnCompanions.current;
              castOnCompanions.current = [];
              const compEff = onComps.length ? effReg().find(sp.id.replace(/^spell:/, "effect:"), "effect") : undefined;
              // Those of the DM's monsters picked on the spell's page: their saves, all at once.
              const caught = onComps.filter((x) => x.startsWith("m:"));
              foesPicked.current = caught.length ? { spell: sp.id, ids: caught } : null;
              if (caught.length && sp.save && savesAtCast(sp)) {
                transformed = true;
                const mates = onComps.filter((x) => x.startsWith("party:")).map((x) => x.slice(6));
                void askSaves([...caught, ...mates], { what: sp.name, ability: sp.save.ability, dc: sp.save.dc, spell: { id: sp.id, name: sp.name, level: sp.level === 0 ? 0 : level }, magical: true, effect: saveEffect(sp, level, choice) }, `${sp.name}: the saves`);
              }
              if (compEff)
                for (const cid of onComps) {
                  if (cid.startsWith("m:") || (caught.length && savesAtCast(sp) && cid.startsWith("party:"))) continue;
                  // A party member (Bless on a friend): on their sheet, and ended with your concentration.
                  if (cid.startsWith("party:")) {
                    const instance = crypto.randomUUID();
                    const to = allTargets().find((t) => t.id === cid)?.name ?? "them";
                    // A spell with a save (Hold Person, Bane): their player rolls it first; the effect lands on a failure.
                    if (sp.save) {
                      const ch = live.current.character!;
                      void asksLive.current
                        .create(ch.id, cid.replace(/^party:/, ""), {
                          kind: "save",
                          what: sp.name,
                          ability: sp.save.ability,
                          dc: sp.save.dc,
                          spell: { id: sp.id, name: sp.name, level: sp.level === 0 ? 0 : level },
                          magical: true,
                          effect: { instanceId: instance, effect: compEff.id, name: compEff.name, from: `${ch.name}'s ${sp.name}`, ...(compEff.upcast && level >= compEff.upcast.baseLevel ? { castLevel: level } : {}), ...(choice ? { choice } : {}), ...(sp.concentration ? { concentration: true } : {}) },
                        })
                        .then((r) => live.current.setToast({ id: Date.now(), text: typeof r === "string" ? `${to} wasn't asked: ${r}` : `${to} is asked for a ${ABILITY_NAMES[sp.save!.ability]} save against ${sp.name} (20 seconds).`, canUndo: false }));
                      continue;
                    }
                    toParty(
                      cid,
                      [{ type: "addEffect", payload: { instanceId: instance, effect: compEff.id, from: `${live.current.character?.name}'s ${sp.name}`, ...(compEff.upcast && level >= compEff.upcast.baseLevel ? { castLevel: level } : {}), ...(choice ? { choice } : {}), ...(sp.concentration ? { timedBy: `${live.current.character?.name}'s ${sp.name}` } : {}) } }],
                      `${compEff.name} on ${to}.`,
                    );
                    if (sp.concentration) live.current.act("partyLink", { add: { target: cid, instance, spell: sp.id, name: compEff.name } }, `${compEff.name} on ${to}: it ends with your concentration.`);
                    continue;
                  }
                  // A summoned creature (Bless on your conjured wolf): its own effects, until they run out.
                  if (cid.startsWith("summon:")) {
                    const m = live.current.character?.summons.find((x) => `summon:${x.id}` === cid);
                    if (m)
                      live.current.act(
                        "summonEffect",
                        {
                          id: m.id,
                          effect: compEff.id,
                          add: true,
                          ...(compEff.rounds ? { rounds: compEff.rounds } : compEff.minutes ? { rounds: compEff.minutes * 10 } : {}),
                          ...(compEff.upcast && level >= compEff.upcast.baseLevel ? { slotLevel: level } : {}),
                          ...(sp.concentration ? { concentration: true } : {}),
                          ...(choice ? { choice } : {}),
                        },
                        `${compEff.name} on ${m.name ?? registry.find(m.creature, "creature")?.name ?? "your creature"}.`,
                      );
                    continue;
                  }
                  const cname = live.current.sheet?.companions.find((x) => x.id === cid)?.name ?? "your companion";
                  live.current.act(
                    "companionEffect",
                    {
                      companion: cid,
                      effect: compEff.id,
                      add: true,
                      ...(compEff.rounds ? { rounds: compEff.rounds } : compEff.minutes ? { rounds: compEff.minutes * 10 } : {}),
                      ...(compEff.upcast && level >= compEff.upcast.baseLevel ? { slotLevel: level } : {}),
                      ...(sp.concentration ? { concentration: true } : {}),
                      ...(choice ? { choice } : {}),
                    },
                    `${compEff.name} on ${cname}.`,
                  );
                }
              // Polymorph, True Polymorph or Shapechange on yourself: which creature? (Its effect is found when you pick.)
              const eff = selfEffect ? effReg().find(sp.id.replace(/^spell:/, "effect:"), "effect") : undefined;
              // Time Stop: its 1d4 + 1 turns, rolled now (3D dice when they're on), and counted down on its card.
              if (eff?.counter?.startRoll) {
                const m = /^(\d*d\d+)([+-]\d+)?$/.exec(eff.counter.startRoll.replace(/\s+/g, ""));
                if (m)
                  void rollOrThrow(m[1]!.startsWith("d") ? `1${m[1]}` : m[1]!, true, undefined, { source: eff.name }).then((r) => {
                    const n = r.total + Number(m[2] ?? 0);
                    // The effect the cast just put on, once the sheet has caught up with the cast.
                    const set = (tries: number) => {
                      const inst = [...(live.current.character?.effects ?? [])].reverse().find((e) => e.effect === eff.id);
                      if (!inst) return void (tries > 0 && setTimeout(() => set(tries - 1), 60));
                      live.current.act("updateEffect", { instanceId: inst.id, count: n }, `${eff.name}: ${n} ${eff.counter!.label.toLowerCase()} (${eff.counter!.startRoll}).`);
                    };
                    set(10);
                  });
              }
              if (eff?.transform) {
                transformed = true;
                openTransform(shapeKindOf(eff.transform), { forEffect: eff.id, ...(using === "free" && sp.cast.free?.resource === "shapechanger" ? { maxCr: 1 } : {}) });
              }
              // Spells that summon, create or animate creatures: which ones?
              const sum = registry.list("summon").find((x) => x.spell === sp.id);
              if (sum) {
                transformed = true;
                // A spirit's attacks use your spell attack and DC (the spellcasting this spell is cast with).
                const sc = live.current.sheet?.spellcasting.find((x) => x.id === sp.list.id) ?? live.current.sheet?.spellcasting[0];
                openSummon(sum.id, level, sc ? { attack: sc.attack.total, dc: sc.saveDc.total } : undefined);
              }
              // Untamed Flame: cast as a bonus action through a feature; its d10 for the slot, and Zenith's AC.
              const alt = sp.altCasts?.find((x) => castingTime === `${x.time} (${x.label})`);
              if (alt) {
                if (alt.effect) live.current.act("addEffect", { instanceId: crypto.randomUUID(), effect: alt.effect, rounds: 1, untilTurnStart: true }, `${alt.label}: ${effReg().find(alt.effect, "effect")?.name ?? "effect"} until your next turn.`);
                if (alt.keepSlotOn && using === "slot") {
                  const settle = (face: number) => {
                    if (face >= alt.keepSlotOn!) live.current.act("restoreSlot", { level, pact: false }, `${alt.label}: d10 shows ${face}, the level ${level} slot isn't spent.`);
                    else live.current.setToast({ id: Date.now(), text: `${alt.label}: d10 shows ${face}, the slot is spent.`, canUndo: false });
                  };
                  // Your own dice: the d10 is yours to roll.
                  if (live.current.character?.settings.physicalDice ?? true) {
                    transformed = true;
                    open(alt.label, () => (
                      <DiePick
                        sides={10}
                        source={alt.label}
                        what={`${sp.name} cast through ${alt.label}: on a ${alt.keepSlotOn} the level ${level} slot isn't spent.`}
                        onPick={(face) => {
                          settle(face);
                          openSpell(sp, level);
                        }}
                      />
                    ));
                  } else void rollOrThrow("1d10", true, undefined, { source: alt.label }).then((r) => settle(r.total));
                }
              }
              // Theros after Plant Growth over 8 hours: offered now.
              if (offerAfterCast(sp.id, level, castingTime ?? sp.castingTime)) transformed = true;
              // Counterspell, Dispel Magic: is the spell higher than the slot? Then the check.
              if (sp.check) {
                transformed = true;
                openSpellCheck(sp, level);
              }
              // Wish: a spell duplicated, or something else and its stress.
              if (sp.id === "spell:wish") {
                transformed = true;
                openWish();
              }
              // A spell with a save and no damage roll (Command, Zone of Truth): which party members must save.
              if (sp.save && savesAtCast(sp) && !selfEffect && !sp.stores && saveTargetList().length && !onComps.some((x) => x.startsWith("party:") || x.startsWith("m:"))) {
                transformed = true;
                openSaveTargets(sp, level, choice);
              }
              // Sending: the message, then it's saved in your notes.
              if (sp.id === "spell:sending") {
                transformed = true;
                openSending();
              }
            },
            {
              cancelled: () => {
                releaseFor.current = null;
                openSpell(sp);
              },
              done: () => (transformed ? undefined : openSpell(sp, level)),
            },
          ),
        () => (transformed ? undefined : openSpell(sp, level)),
      );
    if (using === "free" && sp.cast.free && sp.cast.free.remaining <= 0)
      open(sp.name, () => (
        <Confirm
          question="Are you sure?"
          detail={`You have no ${sp.cast.free!.name} left.`}
          no="No, cancel"
          yes={`Cast ${sp.name} anyway`}
          onNo={() => openSpell(sp)}
          onYes={castIt}
        />
      ));
    else castIt();
  };

  /**
   * The timed action under way is done: its time passes, then its spell is cast
   * (the slot spent then), with what a cast brings (a summoning, a transformation).
   */
  const finishTimed = (tries = 10) => {
    const t = live.current.character?.timed;
    // "Cast it now" right after starting it: the sheet may not have caught up with the start yet.
    if (!t && tries > 0) return void setTimeout(() => finishTimed(tries - 1), 60);
    if (!t) return close();
    const prompts = live.current.act("finishTimed", {}, `${t.name}: done.`);
    const sp = t.cast && live.current.sheet?.spells.find((x) => x.id === t.cast!.spell && x.list.id === t.cast!.list);
    if (!sp || !t.cast) return close();
    flashForSpell(sp.id, t.cast.level);
    noteSpellDays(sp.name, sp.duration);
    const eff = t.cast.selfEffect ? effReg().find(sp.id.replace(/^spell:/, "effect:"), "effect") : undefined;
    if (eff?.transform) return openTransform(shapeKindOf(eff.transform), { forEffect: eff.id });
    const sum = registry.list("summon").find((x) => x.spell === sp.id);
    if (sum) return openSummon(sum.id, t.cast.level);
    const check = prompts.find((p) => p.kind === "concentration");
    if (check) return openConcentrationCheck(check.dc);
    // Theros after Plant Growth's 8 hours: offered now.
    if (offerAfterCast(sp.id, t.cast.level, t.cast.castingTime ?? sp.castingTime)) return;
    openSpell(sp, t.cast.level);
  };
  /** Broken off: nothing is cast or spent; the player says how many minutes did pass. */
  const interruptTimed = () =>
    open("Interrupted", () => <InterruptPanel name={live.current.character?.timed?.name ?? ""} max={live.current.character?.timed?.minutes ?? 1} onDone={(m) => { live.current.act("cancelTimed", m ? { minutes: m } : {}, "Interrupted."); close(); }} />);

  /** Spells cast on yourself put their effect on you unless you say otherwise. */
  const selfByDefault = (sp: SpellResult) => {
    const eff = effReg().find(sp.id.replace(/^spell:/, "effect:"), "effect");
    // Cast on yourself or what you touch (Shillelagh); the caster's side of Hex and Hunter's Mark is always tracked.
    return !!eff && (!!eff.selfOnly || /^(self|touch)/i.test(sp.range));
  };

  /** asReaction: cast with your reaction instead of its casting time (War Caster's opportunity-attack spell). */
  /** release: going off from what held it (Glyph of Warding, a readied spell): who it lands on, with no slot. */
  const openSpell = (first: SpellResult, castAt?: number, readying = false, asReaction = false, release?: Release) =>
    open(first.name, () => {
      const sp = live.current.sheet?.spells.find((x) => x.id === first.id && x.list.id === first.list.id) ?? first;
      const roller = (level: number, damageOnly: boolean, alt = false) => rollSpell(sp, level, damageOnly, false, alt);
      const extra = live.current.sheet?.extras.find((x) => x.kind === "spell" && x.value === sp.id);
      return (
        <>
        {extra && <ExtraInline extra={extra} act={live.current.act} />}
        {asReaction && <p className="note">War Caster: cast as your reaction, at the creature that provoked the opportunity attack.</p>}
        <SpellPanel
          sp={sp}
          sheet={live.current.sheet!}
          // A form-changing spell asks who it's on when cast (Shapechange is always you): no switch.
          hasSelfEffect={effReg().has(sp.id.replace(/^spell:/, "effect:")) && !effReg().find(sp.id.replace(/^spell:/, "effect:"), "effect")?.transform}
          selfDefault={selfByDefault(sp)}
          casterSide={!!effReg().find(sp.id.replace(/^spell:/, "effect:"), "effect")?.selfOnly}
          casterDamage={!!effReg().find(sp.id.replace(/^spell:/, "effect:"), "effect")?.modifiers.some((m) => m.selector.startsWith("roll.damage"))}
          initialCast={castAt}
          {...(release ? { released: release } : {})}
          {...(bladeSpell(sp.id)
            ? {
                weaponAttacks: bladeWeapons().map((a) => ({ key: a.attackId + (a.itemInstanceId ?? ""), name: a.name, detail: `${a.attack.total >= 0 ? "+" : ""}${a.attack.total} to hit · ${a.damage.dice}${a.damage.bonus.total ? ` + ${a.damage.bonus.total}` : ""} ${a.damage.type}` })),
                onWeaponAttack: (key: string) => {
                  const a = bladeWeapons().find((x) => x.attackId + (x.itemInstanceId ?? "") === key);
                  if (a) openSpellWeaponAttack(a, sp.id, sp.name);
                },
              }
            : {})}
          {...(sp.stores
            ? {
                onOpenStored: () => {
                  // The newest object holding it (the one just stored).
                  const obj = [...(live.current.character?.inventory ?? [])].reverse().find((i) => i.scroll?.stored && i.scroll.spell === sp.id);
                  if (obj) sub(() => openItem(obj.id));
                },
              }
            : {})}
          readying={readying}
          concentrating={live.current.character?.concentration?.spell ?? ""}
          companions={allTargets()
            // A party member at 0 HP is unconscious, not gone: still a target (Shield of Faith on a fallen friend).
            // The dead aren't.
            .filter((t) => t.kind !== "me" && (t.hp > 0 || (t.kind === "party" && (live.current.party.find((p) => `party:${p.id}` === t.id)?.character.deathSaves.failures ?? 0) < 3)))
            // Friendly fire off: a harmful spell (an attack or a save) can't go on another player's character.
            .filter((t) => t.kind !== "party" || !(sp.save || sp.attack) || harmable().some((p) => `party:${p.id}` === t.id))
            .map((t) => ({ id: t.id, name: t.name, warnings: targetWarnings(t, SPELL_TARGETS[sp.id], sp.name), ...(t.kind === "party" ? { party: true } : {}), ...(t.effects.includes(sp.id.replace(/^spell:/, "effect:")) ? { already: true } : {}) }))}
          // A spell with a save: the DM's monsters can be picked here. With damage, they're picked already when it's rolled.
          foesLater={!savesAtCast(sp)}
          foes={sp.save && !sp.attack ? foes().map((f) => ({ id: f.key, name: f.name })) : []}
          targetCount={(level) => spellTargetCount(sp, level)}
          nearFrom={live.current.character?.id}
          // Twinned Spell known, with points for it: a second creature can be picked for a spell of one.
          twin={!!live.current.sheet?.metamagic?.options.some((o) => o.id === "twinned") && (live.current.sheet?.metamagic?.pools.reduce((n, p) => n + p.remaining, 0) ?? 0) > 0 && !/^self\b/i.test(sp.range.trim())}
          onCast={(level, using, selfEffect, castingTime, onCompanions, chargeOption) => {
            castOnCompanions.current = onCompanions ?? [];
            releaseFor.current = release ?? null;
            chargeOptionRef.current = using === "charges" ? chargeOption : undefined;
            lastCastUsing.current = { spell: sp.id, using };
            // Awakened Spellbook's ritual at its normal time: a ritual (no slot) that spends that use.
            fastRitual.current = using === "fast-ritual";
            metaPick.current = [];
            const go = () => castFlow(sp, level, using === "fast-ritual" ? "ritual" : using, selfEffect, readying, asReaction ? WAR_CASTER_TIME : castingTime);
            // Metamagic: asked once the slot is picked, when an option fits and points are left.
            const mmChoices = release ? [] : metamagicChoices(live.current.sheet!, sp, level, { ...(castingTime ? { castingTime } : {}), readying, asReaction });
            if (!mmChoices.length) return go();
            const pts = live.current.sheet?.metamagic?.pools.reduce((n, p) => n + p.remaining, 0) ?? 0;
            // Two creatures picked for a spell of one: Twinned Spell, ticked already.
            const twin = (onCompanions?.length ?? 0) + (selfEffect ? 1 : 0) === 2 && spellTargetCount(sp, level) === 1;
            open(sp.name, () => (
              <MetamagicStep
                spell={sp.name}
                level={sp.level === 0 ? 0 : level}
                choices={mmChoices}
                points={pts}
                preset={twin ? ["twinned"] : []}
                onDone={(ids) => {
                  metaPick.current = ids;
                  go();
                }}
              />
            ));
          }}
          onPrepare={(prepared) => live.current.act("setPrepared", { spell: sp.id, list: sp.list.id, prepared }, `${sp.name} ${prepared ? "prepared" : "unprepared"}.`)}
          bookChecks={wizardListId && sp.list.id === wizardListId ? bookChecksFor(sp.id, sp.list.id) : undefined}
          onRollAttack={(level) => roller(level, false)}
          onRollDamage={(level, alt) => roller(level, true, alt)}
        />
        {sp.check && (
          <button className="big wide" style={{ marginTop: 8 }} onClick={() => sub(() => openSpellCheck(sp, castAt ?? sp.level))}>
            {ABILITY_NAMES[sp.check.ability]} check against a higher-level spell
          </button>
        )}
        </>
      );
    });

  /**
   * Counterspell, Dispel Magic: against a spell of a higher level than the slot, an ability check with your
   * spellcasting ability, DC 10 + that spell's level (Improved Abjuration's bonus is in it).
   */
  const openSpellCheck = (sp: SpellResult, slot: number) => {
    const ck = sp.check;
    if (!ck) return;
    const ab = ABILITY_NAMES[ck.ability];
    const levels = Array.from({ length: Math.max(0, 9 - slot) }, (_, i) => slot + 1 + i);
    open(`${sp.name}: a higher-level spell?`, () => (
      <Choose
        question={`${ck.text} Its level?`}
        options={[
          ...levels.map((l) => ({
            label: `Level ${l}: DC ${10 + l}`,
            onPick: () =>
              open(`${sp.name}: ${ab} check`, () => (
                <Composer
                  title={`${sp.name}: ${ab} check`}
                  base={ck.roll}
                  dc={10 + l}
                  dcLabel={`a level ${l} spell`}
                  physical={live.current.character?.settings.physicalDice ?? true}
                  onPhysicalChange={setPhysicalDice}
                  onRolled={(r) => live.current.addRoll(r)}
                  onOptionsUsed={recordOptions}
                  onSpend={spendTicked}
                />
              )),
          })),
          { label: `No: level ${slot} or lower, it simply works`, onPick: () => openSpell(sp, slot) },
        ]}
      />
    ));
  };

  /** Long-press on a combat pill: what you can do with your action, bonus action or reaction. */
  const openEconomyMenu = (kind: EconomyKind) =>
    open(kind === "action" ? "Your action" : kind === "bonus" ? "Your bonus action" : "Your reaction", () =>
      live.current.sheet && live.current.character ? (
        <EconomyMenu
          kind={kind}
          sheet={live.current.sheet}
          character={live.current.character}
          openAttack={(a, reaction) => openAttack(a, reaction ? { reaction: true } : {})}
          openFeature={openFeature}
          openSpell={(sp) => openSpell(sp, undefined, false, kind === "reaction" && castingEconomy(sp.castingTime) !== "reaction")}
          openEffect={openEffect}
        />
      ) : null,
    );
  /** The Reaction pill marks it used through the turn checks: with something readied, it asks first. */
  const spendReaction = () => guard({ name: "Reaction", economy: "reaction" }, () => live.current.act("useEconomy", { kind: "reaction", amount: 1 }, "Reaction used."));

  const openRollHistory = () =>
    open("Rolls", () => (
      <>
        {shownRolls().length === 0 && <p className="note">Rolls you make appear here, newest first, with what other characters do to you (and you to them).</p>}
        {shownRolls().map((r) => (
          <details className="history" key={r.id}>
            <summary>
              <span className="row-main">
                <span className="row-title">{r.title}</span>
                <span className="row-sub"> {new Date(r.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
              </span>
              {r.kind === "event" && !r.total ? <span className="event-mark" aria-hidden="true">⇄</span> : <b className={r.crit ? "crit-text" : r.fumble ? "danger-text" : ""}>{r.total}</b>}
            </summary>
            <ResultView r={r} />
          </details>
        ))}
      </>
    ));

  const openDeleted = () => open("Deleted characters", () => <DeletedPanel list={live.current.deleted} restore={async (id) => { await live.current.restore(id); close(); }} purge={live.current.purge} />);

  const playerOwner = s.playerOf(s.selectedId);
  /** L7: the DM: the campaign a character is in, with its sessions and members. */
  const campOf = (id: string) => recapsNow.current.campaigns.find((x) => x.characters.includes(id));
  /** L7: a recap opened to change (the DM), from the notes or while reading it. */
  const editRecap = (noteId: string) => {
    const at = recapsNow.current.campaigns.flatMap((x) => x.sessions.map((ses) => ({ x, ses }))).find(({ ses }) => ses.id === sessionIdOf({ id: noteId }));
    if (!at) return;
    const told = (text: string) => {
      live.current.setToast({ id: Date.now(), text, canUndo: false });
      close();
    };
    open(`Recap of session ${at.ses.number}`, <SessionEditor campaign={at.x.campaign} members={at.x.members ?? []} s={at.ses} onDone={(_, said) => told(said)} onDeleted={() => told("The recap is deleted.")} onClose={close} />);
  };
  /** L7: a note open to read; Edit from there. */
  const openNote = (id: string) => {
    const find = () => {
      const ch = live.current.character;
      return ch ? [...ch.notes, ...recapNotes(recapsNow.current.campaigns, ch.id)].find((x) => x.id === id) : undefined;
    };
    const n0 = find();
    if (!n0) return;
    if (isRecap(n0)) recaps.markRead(id);
    open(n0.title || "Untitled", () => {
      const n = find();
      const ch = live.current.character;
      if (!n || !ch) return <p className="note">This note is gone.</p>;
      const camp = isDm ? campOf(ch.id) : undefined;
      const edit = isRecap(n)
        ? isDm
          ? () => editRecap(id)
          : undefined
        : () => {
            close();
            setNoteEdit({ id, at: Date.now() });
          };
      return (
        <NoteView
          n={n}
          {...(edit ? { edit } : {})}
          {...(camp ? { camp } : {})}
          onSent={(text) => {
            live.current.setToast({ id: Date.now(), text, canUndo: false });
            close();
          }}
        />
      );
    });
  };

  /** V1: the rolls with what other characters (and the DM) did to this one, newest first. */
  const shownRolls = () => {
    const ch = live.current.character;
    return withReceived(live.current.rolls, live.current.history, {
      effectName: (e) => registry.find(registry.effectId(e), "effect")?.name,
      ...(ch ? { self: { id: ch.id, name: ch.name } } : {}),
      // A party member, one of this phone's characters, or a monster in a combat.
      sourceName: (src) =>
        live.current.party.find((p) => p.id === src || `party:${p.id}` === src)?.character.name ??
        live.current.roster.find((r) => r.id === src)?.name ??
        encsLive.current.encounters.flatMap((e) => e.order).find((o) => o.key === src)?.name,
    });
  };

  /** N1: one of the DM's characters by id (worked out once a drawing). */
  const dmPcOf = () => {
    const all = new Map(dmPcs().map((p) => [p.id, p]));
    return (id: string) => all.get(id);
  };
  /** N1: every campaign's characters, one tap each (from the bar's ☰). */
  const openDmCharacters = () => open("Characters", () => <DmCharacters list={dmPcs()} currentId={live.current.selectedId} fights={dmFights()} onPick={(id) => void pickDm(id)} />);
  const pickDm = async (id: string) => {
    const err = await openPlayers(id);
    if (err) live.current.setToast({ id: Date.now(), text: err, canUndo: false });
  };

  /** V1: the DM's Combat page (from the menu or the combat bubble): a character's sheet opens from it. */
  const openCombat = () => open("Combat", () => <DmCombat tools={dmTools} ma={maNow.current} openSheet={openPlayers} send={live.current.dmSend} pc={dmPcOf()} />);
  const openMonster = (enc: string, key: string) => open("Combat", () => <DmCombat key={`${enc}:${key}`} start={{ enc, key }} tools={dmTools} ma={maNow.current} openSheet={openPlayers} send={live.current.dmSend} pc={dmPcOf()} />);

  /** The DM opens a player's character from the admin page: all sheets close on it. */
  const openPlayers = async (id: string) => {
    const err = await live.current.openPlayers(id);
    if (!err) close();
    return err;
  };

  const openMessages = () =>
    open("Messages", () => (isDm ? <DmMessages onChange={() => void inbox.refresh()} /> : <PlayerMessages readers={deviceReaders()} onChange={() => void inbox.refresh()} />));
  /** This device's characters as readers of a message in a language (their languages, Comprehend Languages and the like). */
  const deviceReaders = () => liveReaders(live.current.roster, live.current.sheetOf);

  /** This character's party members whose campaign the DM has in session: the only ones it can target. */
  function inSession() {
    const ch = live.current.character;
    return ch ? live.current.party.filter((p) => p.with.includes(ch.id) && p.active) : [];
  }
  /**
   * Party members in session who can be harmed: friendly fire on in their campaign (the DM can turn it off: then
   * attacks, damage spells and forced saves can't pick them; healing and buffs still can). The DM's own characters
   * too (L2): only the DM's monsters may.
   */
  function harmable() {
    return inSession().filter((p) => p.friendlyFire);
  }
  /** Who a save can be asked of: the DM's monsters in this character's combat (C4: the DM settles theirs), then party members. */
  function saveTargetList() {
    return [...foes().map((f) => ({ id: f.key, name: f.name })), ...harmable().map((m) => ({ id: m.id, name: m.character.name }))];
  }
  /** You, your companions and the creatures you summoned that still stand: who can be caught in your own area of effect. */
  function localTargets() {
    return allTargets()
      .filter((t) => t.kind !== "party" && (t.kind === "me" || t.hp > 0))
      .map((t) => ({ id: t.id, name: t.kind === "me" ? `${t.name} (you)` : t.name, ...(live.current.character ? { at: t.kind === "me" ? live.current.character.id : pickedAs(live.current.character.id, t) } : {}) }));
  }
  /** Damage on you, a companion or a summoned creature, from your own spell or feature (Glyph of Warding's runes). */
  function damageLocal(id: string, parts: { amount: number; type?: string }[], what: string, magical: boolean) {
    const t = allTargets().find((x) => x.id === id);
    if (!t) return;
    for (const p of parts.filter((x) => x.amount > 0)) {
      const said = `${what}: ${p.amount}${p.type ? ` ${p.type}` : ""} damage to ${t.kind === "me" ? "you" : t.name}.`;
      if (t.kind === "me") {
        const prompts = live.current.act("damage", { amount: p.amount, ...(p.type ? { damageType: p.type } : {}), ...(magical ? { magical: true, fromSpell: true } : {}) }, said) as { kind: string; reason?: string }[];
        const dead = prompts.find((x) => x.kind === "dead");
        if (dead) return openDead(dead.reason ?? "");
      } else if (t.kind === "companion") live.current.act("damage", { amount: p.amount, companion: t.id, ...(p.type ? { damageType: p.type } : {}), ...(magical ? { magical: true } : {}) }, said);
      else if (t.kind === "summon") live.current.act("summonHp", { id: t.id.replace(/^summon:/, ""), damage: p.amount, ...(p.type ? { type: p.type } : {}), ...(magical ? { magical: true } : {}) }, said);
    }
    if (!parts.some((x) => x.amount > 0)) live.current.setToast({ id: Date.now(), text: `${what}: ${t.kind === "me" ? "you take" : `${t.name} takes`} no damage.`, canUndo: false });
  }
  /**
   * A save for half (or none) by each creature in an area of yours (Glyph of Warding's runes, Symbol, a Breath
   * Weapon): party members are asked (they roll their own save, their reactions come up); you and your creatures
   * are tapped, failed or saved, and the damage goes on their sheet.
   */
  function areaSaveProps(as: AreaSave) {
    const asked = saveTargetList();
    const label = `DC ${as.dc} ${ABILITY_NAMES[as.ability]}${as.half ? ", half on a success" : ""}`;
    const local = localTargets();
    return {
      ...(asked.length
        ? {
            askSave: {
              targets: asked,
              label,
              ...(live.current.character ? { from: live.current.character.id } : {}),
              onAsk: (ids: string[], parts: { amount: number; type?: string }[]) =>
                void askSaves(ids, { what: as.what, ability: as.ability, dc: as.dc, damage: parts, onSuccess: as.half ? ("half" as const) : ("none" as const), ...(as.magical ? { magical: true } : {}), ...(as.spell ? { spell: as.spell } : {}) }, `${as.what}: the saves`),
            },
          }
        : {}),
      ...(local.length ? { localDamage: { targets: local, label, half: as.half, onApply: (id: string, parts: { amount: number; type?: string }[]) => damageLocal(id, parts, as.what, !!as.magical) } } : {}),
    };
  }
  /** You, your companions and summoned creatures, and the rest of this character's party. */
  function allTargets() {
    const ch = live.current.character!;
    return friendlyTargets(ch, live.current.sheet!, registry, inSession().map((p) => p.target));
  }
  /** Changes to a party member's sheet ("party:<id>"), sent from this character; said when it fails. */
  function toParty(target: string, ops: { type: OperationType; payload: unknown }[], said?: string) {
    const ch = live.current.character;
    if (!ch) return;
    // Healing a party member: kept for the end-of-combat summary.
    const healed = ops.filter((o) => o.type === "heal").reduce((n, o) => n + ((o.payload as { amount?: number }).amount ?? 0), 0);
    if (healed && ch.combat) partyHeals.current.push({ name: live.current.party.find((p) => `party:${p.id}` === target || p.id === target)?.character.name ?? "a party member", amount: healed, at: Date.now() });
    void live.current.partySend(ch.id, target.replace(/^party:/, ""), ops).then((err) => {
      live.current.setToast({ id: Date.now(), text: err ? `Not sent to your party member: ${err}` : said ?? "Sent.", canUndo: false });
    });
  }
  /** A party member's effect instances of one kind (to end it there: Lay on Hands' cure, Twilight Sanctuary). */
  function partyEffects(target: string, effect: string) {
    const m = live.current.party.find((p) => `party:${p.id}` === target);
    return (m?.character.effects ?? []).filter((e) => registry.effectId(e.effect) === effect);
  }

  /** This phone answers an ask to one of its characters: the roll recorded, and a failed save's damage and effect taken. */
  /** The effect a spell puts on its targets (Bestow Curse's is named apart from the spell). */
  function spellEffect(id: string) {
    return effReg().find(SPELL_EFFECT_ALIAS[id] ?? id.replace(/^spell:/, "effect:"), "effect");
  }
  /** A save spell's effect on a party member who fails: the app's own, or the spell itself for its time when there's none. */
  function saveEffect(sp: SpellResult, level: number, choice?: string): NonNullable<AskSave["effect"]> {
    const ch = live.current.character!;
    const eff = spellEffect(sp.id);
    const base = { instanceId: crypto.randomUUID(), from: `${ch.name}'s ${sp.name}`, ...(sp.concentration ? { concentration: true } : {}), ...(choice ? { choice } : {}) };
    if (eff) return { ...base, effect: eff.id, name: eff.name, ...(eff.upcast && level >= eff.upcast.baseLevel ? { castLevel: level } : {}) };
    return { ...base, effect: "custom", name: sp.name, custom: { name: sp.name, ...(sp.summary || sp.text[0] ? { text: sp.summary ?? sp.text[0]! } : {}) }, ...(sp.timer?.rounds ? { rounds: sp.timer.rounds } : sp.timer?.minutes ? { minutes: sp.timer.minutes } : {}) };
  }
  /** After casting a save spell without a damage roll: who in the party must save. */
  function openSaveTargets(sp: SpellResult, level: number, choice?: string) {
    const save = sp.save!;
    open(sp.name, () => (
      <SaveTargets
        {...(live.current.character ? { from: live.current.character.id } : {})}
        spell={sp.name}
        save={`DC ${save.dc} ${ABILITY_NAMES[save.ability]} saving throw`}
        mates={saveTargetList()}
        {...(targetMax(sp, level) !== undefined ? { max: targetMax(sp, level)! } : {})}
        onNone={() => openSpell(sp, level)}
        onAsk={(ids) =>
          void askSaves(ids.map((id) => id), { what: sp.name, ability: save.ability, dc: save.dc, spell: { id: sp.id, name: sp.name, level: sp.level === 0 ? 0 : level }, magical: true, effect: saveEffect(sp, level, choice) }, `${sp.name}: the saves`)
        }
      />
    ));
  }

  /**
   * An item handed to a party member: it goes into their inventory as it is (its charges used, what it holds, its
   * spell, a player's own item with its definition), then leaves yours, or some of a stack does.
   */
  async function giveItem(instanceId: string, to: string, n: number) {
    const ch = live.current.character;
    const inst = ch?.inventory.find((i) => i.id === instanceId);
    const m = live.current.party.find((p) => p.id === to);
    if (!ch || !inst || !m) return;
    const id = crypto.randomUUID();
    const custom = ch.customItems.find((x) => x.id === inst.item);
    const name = inst.name ?? effReg().find(inst.item, "item")?.name ?? "the item";
    const ops: { type: OperationType; payload: unknown }[] = [
      custom ? { type: "setCustomItem", payload: { item: custom, instanceId: id, quantity: n } } : { type: "addItem", payload: { instanceId: id, item: inst.item, quantity: n, ...(inst.name ? { name: inst.name } : {}) } },
    ];
    const state = {
      ...(custom && inst.name ? { name: inst.name } : {}),
      ...(inst.holds ? { holds: inst.holds } : {}),
      ...(inst.amount !== undefined ? { amount: inst.amount } : {}),
      ...(inst.scroll ? { scroll: { spell: inst.scroll.spell, ...(inst.scroll.level !== undefined ? { level: inst.scroll.level } : {}), ...(inst.scroll.dc !== undefined ? { dc: inst.scroll.dc } : {}), ...(inst.scroll.attack !== undefined ? { attack: inst.scroll.attack } : {}), ...(inst.scroll.stored ? { stored: true } : {}), ...(inst.scroll.by ? { by: inst.scroll.by } : {}) } } : {}),
      ...(inst.base ? { base: inst.base } : {}),
      ...(inst.picks?.length ? { picks: inst.picks } : {}),
      ...(inst.storedSpells?.length ? { storedSpells: inst.storedSpells } : {}),
      // A warlock's pact item stays theirs (the talisman's uses, a pact weapon's bond).
      ...(inst.pact ? { pact: inst.pact } : {}),
    };
    if (Object.keys(state).length) ops.push({ type: "setItem", payload: { instanceId: id, ...state } });
    if (inst.chargesUsed) ops.push({ type: "useCharge", payload: { instanceId: id, amount: inst.chargesUsed } });
    const err = await live.current.partySend(ch.id, to, ops);
    if (err) return live.current.setToast({ id: Date.now(), text: `Not given: ${err}`, canUndo: false });
    if (n >= inst.quantity) live.current.act("removeItem", { instanceId }, `${n > 1 ? `${n} ` : ""}${name} given to ${m.character.name}. (Undo here doesn't take it back from them.)`);
    else live.current.act("setItem", { instanceId, quantity: inst.quantity - n }, `${n} ${name} given to ${m.character.name}. (Undo here doesn't take them back.)`);
    close();
  }
  /** A feature whose text has a creature make a save (not one that only helps): the ability, and the DC when it says. */
  function featureSave(a: ActionResult): { ability: Ability; dc?: number; half: boolean; type?: string } | undefined {
    if (a.others || a.gives || a.economy === "reaction" || !a.note || NOT_ON_OTHERS.has(a.id)) return undefined;
    const m = /\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) (?:save|saving throw)/.exec(a.note);
    if (!m) return undefined;
    const ability = (Object.entries(ABILITY_NAMES).find(([, n]) => n === m[1])?.[0] ?? "wis") as Ability;
    const dcText = /\bDC (\d+)\b/.exec(a.note);
    // "DC 8 + Con + proficiency": worked out from this sheet.
    const formula = /\bDC 8 \+ ([^)]{0,40})/.exec(a.note)?.[1];
    const sh = live.current.sheet;
    const fromFormula =
      formula && sh
        ? 8 +
          (/prof/i.test(formula) ? sh.proficiencyBonus : 0) +
          (["str", "dex", "con", "int", "wis", "cha"] as const).filter((ab) => new RegExp(`\\b${ab}`, "i").test(formula)).reduce((n, ab) => n + sh.abilities[ab].modifier, 0)
        : undefined;
    const type = /\b(acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder|bludgeoning|piercing|slashing) damage/.exec(a.note)?.[1];
    return { ability, ...(a.dc ? { dc: a.dc.value } : fromFormula !== undefined ? { dc: fromFormula } : dcText ? { dc: Number(dcText[1]) } : {}), half: /half/i.test(a.note), ...(type ? { type } : {}) };
  }
  /** A feature's save DC: its own, or the app's guess (your best spell save DC, else 8 + proficiency + your best modifier). */
  function featureDc(fs: { dc?: number }) {
    const sh = live.current.sheet!;
    const best = [...sh.spellcasting].sort((x, y) => y.saveDc.total - x.saveDc.total)[0]?.saveDc.total;
    return fs.dc ?? best ?? 8 + sh.proficiencyBonus + Math.max(...Object.values(sh.abilities).map((x) => x.modifier));
  }
  /**
   * A feature's spell attack (Tentacle of the Deeps, Starry Form's Luminous Arrow): the attack roll with your spell
   * attack bonus, then its damage on a hit, in the roll window; a party member can be the target (their AC, their reactions).
   */
  function openFeatureAttack(a: ActionResult) {
    const at = a.attack!;
    const r = a.roll!;
    const empty = { total: 0, parts: [], dice: [], advantage: [], disadvantage: [], suggestions: [] };
    const weapon: WeaponAttack = {
      attackId: `feature:${a.id}`,
      name: a.name,
      mode: at.kind,
      action: a.economy === "bonus" ? "bonus" : "attack",
      ability: at.ability,
      proficient: true,
      attack: at.roll,
      damage: {
        dice: r.dice.join("+") || "0",
        type: at.damageType,
        bonus: r.flat ? { ...empty, total: r.flat, parts: [{ label: "Bonus", value: r.flat }] } : empty,
        onCrit: [],
        critExtraDice: [],
      },
      properties: [],
    };
    openRoll(a.name, at.roll, weapon, { notes: [`${at.kind === "melee" ? "Melee" : "Ranged"} spell attack. Damage: ${r.dice.join(" + ")}${r.flat ? ` + ${r.flat}` : ""} ${r.label}.`] });
  }
  /** The warlock whose talisman this character wears, in session, with Rebuke of the Talisman (not the wearer themselves). */
  function rebukerFor(wearer: Character) {
    const t = wearer.inventory.find((i) => i.pact?.kind === "talisman" && i.equipped && i.pact.owner !== wearer.id);
    if (!t) return undefined;
    return inSession().find((p) => p.id === t.pact!.owner && p.sheet.actions.some((a) => a.id === "rebuke-of-the-talisman"));
  }
  /**
   * Rebuke of the Talisman: the one wearing a warlock's talisman was hit by an attack; that warlock is asked for
   * their reaction (psychic damage to the attacker and a push). Asked on its own: the damage isn't held for it.
   */
  function askRebuke(wearer: Character, by: string | undefined, what: string, total: number) {
    const w = rebukerFor(wearer);
    const ch = live.current.character;
    if (!w || !ch) return;
    void asksLive.current.create(ch.id, w.id, { kind: "help", group: crypto.randomUUID(), stage: "damage", forId: wearer.id, forName: wearer.name, options: ["rebuke-of-the-talisman"], what, parts: [{ amount: total }], ...(by ? { by } : {}) }).then((r) => {
      if (typeof r !== "string") live.current.setToast({ id: Date.now(), text: `${w.character.name} is asked: Rebuke of the Talisman.`, canUndo: false });
    });
  }
  /**
   * A warlock's pact item in your Items: whose it is, and what you can do with it here. Bond of the Talisman: the
   * wearer of another's talisman teleports to that warlock (an action, from the warlock's uses). Pact of the Blade:
   * bind a magic weapon by the 1-hour ritual, break the bond, or dismiss a pact weapon.
   */
  function pactFor(inst: Character["inventory"][number]): { note: string; actions: { label: string; sub?: string; onClick: () => void }[] } | undefined {
    const ch = live.current.character;
    const sh = live.current.sheet;
    if (!ch || !sh) return undefined;
    const def = effReg().find(inst.item, "item");
    const mine = inst.pact?.owner === ch.id;
    const actions: { label: string; sub?: string; onClick: () => void }[] = [];
    const bladeWarlock = sh.actions.some((a) => a.id === "pact-weapon");
    if (!inst.pact) {
      // Pact of the Blade's ritual: a magic weapon you hold becomes your pact weapon (not an artifact or a sentient one).
      if (bladeWarlock && def?.weapon && def.magic)
        actions.push({
          label: "Make it my pact weapon",
          sub: "the 1-hour ritual (a short rest will do); not for an artifact or a sentient weapon",
          onClick: () => {
            live.current.act("setItem", { instanceId: inst.id, pact: { kind: "blade", owner: ch.id, ownerName: ch.name } }, `${displayItemName(inst)} is your pact weapon now.`);
            close();
          },
        });
      return actions.length ? { note: "", actions } : undefined;
    }
    const k = inst.pact.kind;
    const what = k === "talisman" ? "talisman" : k === "tome" ? "Book of Shadows" : "pact weapon";
    const note = mine
      ? k === "talisman"
        ? inst.equipped
          ? "Your talisman, around your neck. Give it to a party member and they add its d4 from your uses."
          : "Your talisman, not worn: wear it (equip), or give it to a party member."
        : k === "tome"
          ? "Your Book of Shadows: while it's on you, you cast its cantrips at will."
          : `Your pact weapon: you're proficient with it, and it counts as magical.${def?.magic ? " Bound by the ritual: it comes back when you create your pact weapon." : ""}`
      : `${inst.pact.ownerName}'s ${what}.${k === "talisman" ? (inst.equipped ? ` You add its d4 to a failed check from ${inst.pact.ownerName}'s uses.` : " Wear it (equip) to use it.") : ""}`;
    if (k === "talisman" && !mine && inst.equipped) {
      const owner = live.current.party.find((p) => p.id === inst.pact!.owner);
      const bond = owner?.sheet.resources.find((r) => r.id === "bond-of-the-talisman");
      if (owner && bond)
        actions.push({
          label: `Teleport to ${owner.character.name}`,
          sub: `Bond of the Talisman: an action, to the unoccupied space closest to them · ${bond.remaining} of ${bond.max} of their uses left`,
          onClick: () =>
            guard({ name: "Bond of the Talisman", economy: "action" }, () => {
              if (bond.remaining <= 0) live.current.setToast({ id: Date.now(), text: `${owner.character.name} has no Bond of the Talisman use left: used anyway.`, canUndo: false });
              toParty(`party:${owner.id}`, [{ type: "spendResource", payload: { resource: "bond-of-the-talisman", amount: 1 } }], `Bond of the Talisman: you teleport to ${owner.character.name} (one of their uses).`);
              if (live.current.character?.combat) live.current.act("useEconomy", { kind: "action", amount: 1 }, "Action: Bond of the Talisman.");
              close();
            }),
        });
    }
    if (k === "blade" && mine) {
      if (def?.magic)
        actions.push({
          label: "Break the bond",
          sub: "the 1-hour ritual: it's an ordinary magic weapon again",
          onClick: () => {
            live.current.act("setItem", { instanceId: inst.id, pact: null }, `${displayItemName(inst)} is no longer your pact weapon.`);
            close();
          },
        });
      else
        actions.push({
          label: "Dismiss it",
          sub: "no action: it vanishes (it also goes if it's more than 5 ft from you for a minute)",
          onClick: () => {
            live.current.act("removeItem", { instanceId: inst.id }, `${displayItemName(inst)} dismissed.`);
            close();
          },
        });
    }
    return { note, actions };
  }
  const displayItemName = (inst: Character["inventory"][number]) => inst.name ?? effReg().find(inst.item, "item")?.name ?? "The item";
  /**
   * The talismans you wear (Pact of the Talisman) and their warlocks' uses: your own (`mine`), or a party member's
   * (their sheet as last synced). A talisman warlock with no talisman in their Items at all counts as wearing it (`legacy`).
   */
  function wornTalismans(): { owner: string; ownerName: string; mine: boolean; legacy?: boolean; resources: DerivedSheet["resources"] }[] {
    const ch = live.current.character;
    const sh = live.current.sheet;
    if (!ch || !sh) return [];
    const out: { owner: string; ownerName: string; mine: boolean; legacy?: boolean; resources: DerivedSheet["resources"] }[] = [];
    for (const i of ch.inventory) {
      if (i.pact?.kind !== "talisman" || !i.equipped || out.some((x) => x.owner === i.pact!.owner)) continue;
      if (i.pact.owner === ch.id) out.push({ owner: ch.id, ownerName: ch.name, mine: true, resources: sh.resources });
      else {
        const m = live.current.party.find((p) => p.id === i.pact!.owner);
        if (m) out.push({ owner: m.id, ownerName: m.character.name, mine: false, resources: m.sheet.resources });
      }
    }
    const given = live.current.party.some((p) => p.character.inventory.some((i) => i.pact?.kind === "talisman" && i.pact.owner === ch.id));
    if (sh.resources.some((r) => r.id === "pact-of-the-talisman") && !given && !ch.inventory.some((i) => i.pact?.kind === "talisman" && i.pact.owner === ch.id) && !out.some((x) => x.mine))
      out.push({ owner: ch.id, ownerName: ch.name, mine: true, legacy: true, resources: sh.resources });
    return out;
  }
  /** A written spell gone off: its "until dispelled" timer tag goes too (one of them, if there are several alike). */
  function endSpellTimer(name: string) {
    const t = live.current.character?.effects.find((e) => e.id.endsWith("-timer") && (e.custom?.name === name || e.custom?.name === `${name} (on another creature)`));
    if (t) live.current.act("removeEffect", { instanceId: t.id }, `${name}: its timer ends.`);
  }
  /** Symbol gone off (not Death): which party members in the sphere save, and on a failure what it does to them. */
  function openSymbolSaves(sy: { name: string; ability: string; text: string }, dc: number) {
    const ch = live.current.character!;
    const ability = symbolAbility(sy.ability);
    open(`Symbol: ${sy.name}`, () => (
      <SaveTargets
        spell={`Symbol (${sy.name})`}
        save={`DC ${dc} ${sy.ability} saving throw`}
        mates={saveTargetList()}
        onNone={close}
        onAsk={(ids) =>
          void askSaves(
            ids,
            {
              what: `Symbol (${sy.name})`,
              ability,
              dc,
              spell: { id: "spell:symbol", name: "Symbol", level: 7 },
              magical: true,
              effect: { instanceId: crypto.randomUUID(), effect: "custom", name: `Symbol: ${sy.name}`, from: `${ch.name}'s Symbol`, custom: { name: `Symbol: ${sy.name}`, text: `On a failed ${sy.ability} save: ${sy.text}` }, rounds: 10 },
            },
            `Symbol (${sy.name}): the saves`,
          )
        }
      />
    ));
  }
  /** After such a feature: who in the party must save, at what DC (prefilled; yours to change), and what a failure does. */
  function openFeatureSaves(a: ActionResult, rolled?: number) {
    const fs = featureSave(a)!;
    const guess = featureDc(fs);
    const damaging = rolled !== undefined && !!a.roll && (!!a.roll.types?.length || /damage/i.test(a.roll.label) || !!fs.type);
    const ch = live.current.character!;
    open(a.name, () => (
      <SaveTargets
        spell={a.name}
        save={`DC ${guess} ${ABILITY_NAMES[fs.ability]} saving throw`}
        dc={{ value: guess, note: fs.dc ? "From the feature." : "The app's guess (your best DC): set it to the feature's." }}
        mates={saveTargetList()}
        {...(targetCountFromText("", [a.note ?? ""])?.max !== undefined ? { max: targetCountFromText("", [a.note ?? ""])!.max } : {})}
        onNone={close}
        onAsk={(ids, dc) =>
          void askSaves(
            ids,
            {
              what: a.name,
              ability: fs.ability,
              dc: dc ?? guess,
              ...(damaging
                ? { damage: [{ amount: rolled!, ...(fs.type ?? a.roll?.types?.[0] ? { type: fs.type ?? a.roll!.types![0]! } : {}) }], onSuccess: fs.half ? ("half" as const) : ("none" as const) }
                : {
                    effect: {
                      instanceId: crypto.randomUUID(),
                      effect: "custom",
                      name: a.name,
                      from: `${ch.name}'s ${a.name}`,
                      custom: { name: a.name, text: a.note ?? "" },
                      ...(a.duration?.rounds ? { rounds: a.duration.rounds } : a.duration?.minutes ? { minutes: a.duration.minutes } : {}),
                    },
                  }),
            },
            `${a.name}: the saves`,
          )
        }
      />
    ));
  }

  /**
   * A feature used on a party member: temporary hit points (Celestial Resilience), stabilized (Medicine at 0 HP),
   * a spell on them ended (Cleansing Touch: which one is asked), or, for one that only helps them (Help, Blessing of the
   * Trickster, Call the Hunt, Vigilant Blessing), the feature itself on their sheet for its time. Returns a step
   * still to take (a question), if any.
   */
  function featureOnParty(a: ActionResult, target: string, rolled?: number): (() => void) | undefined {
    const ch = live.current.character;
    const m = live.current.party.find((p) => `party:${p.id}` === target);
    if (!ch || !m) return undefined;
    const who = m.character.name;
    if (a.id === "cleansing-touch") {
      const spells = m.sheet.effects.filter((e) => e.category === "spell");
      return () =>
        open(a.name, () => (
          <Choose
            question={spells.length ? `Which spell on ${who} ends?` : `${who} has no spell on them that the app knows of.`}
            options={[
              ...spells.map((e) => ({ label: e.name, onPick: () => (toParty(target, [{ type: "removeEffect", payload: { instanceId: e.instanceId } }], `${a.name}: ${e.name} ends on ${who}.`), close()) })),
              { label: spells.length ? "None of these" : "Close", onPick: close },
            ]}
          />
        ));
    }
    if (a.id === "common-stabilize-a-creature") {
      if (m.character.hp.current > 0) live.current.setToast({ id: Date.now(), text: `${who} isn't at 0 hit points: nothing to stabilize.`, canUndo: false });
      else toParty(target, [{ type: "stabilize", payload: { how: `${ch.name}'s first aid` } }], `${who} is stable.`);
      return undefined;
    }
    if (a.tempHp && !a.heal) {
      const amount = rolled ?? a.tempHp.flat;
      toParty(target, [{ type: "setTempHp", payload: { amount } }], `${a.name}: ${amount} temporary hit points for ${who} (the higher stays).`);
      return undefined;
    }
    if (!a.gives && !a.heal && !a.spendAmount) {
      const d = a.duration;
      toParty(
        target,
        [{ type: "addEffect", payload: { instanceId: crypto.randomUUID(), effect: "custom", custom: { name: a.name, modifiers: [], ...(a.note ? { text: a.note.slice(0, 2000) } : {}) }, from: `${ch.name}'s ${a.name}`, ...(d?.rounds ? { rounds: d.rounds } : d?.minutes ? { minutes: d.minutes } : {}) } }],
        `${a.name} on ${who}.`,
      );
    }
    return undefined;
  }

  /** Magic Missile's darts at party members: those with Shield (or Counterspell) get their moment; the rest take them now. */
  async function fireMissiles(sp: SpellResult, level: number, darts: Record<string, number>, each: number) {
    const ch = live.current.character;
    if (!ch) return;
    const made: string[] = [];
    for (const [id, n] of Object.entries(darts)) {
      if (!n) continue;
      // C4: darts at a monster: their force damage, for the DM to apply (its Shield comes with C5).
      if (id.startsWith("m:")) {
        const r = await asksLive.current.create(ch.id, id, { kind: "damage", what: `${sp.name} (${n} dart${n === 1 ? "" : "s"})`, parts: [{ amount: n * each, type: "force" }], magical: true, fromSpell: true, spell: { id: sp.id, name: sp.name, level } });
        if (typeof r === "string") live.current.setToast({ id: Date.now(), text: `Not fired: ${r}`, canUndo: false });
        else made.push(r.id);
        continue;
      }
      const m = live.current.party.find((p) => p.id === id);
      if (!m) continue;
      const body: AskBody = { kind: "attack", what: sp.name, ac: 0, missile: true, darts: n, damage: [{ amount: n * each, type: "force" }], spell: { id: sp.id, name: sp.name, level } };
      const moves = [{ kind: "roll" as const, roll: { total: 0, natural: 0, d20s: [], crit: false, critAt: 20 } }];
      if (!exchangeOptions(m.sheet, probeAsk(body, moves.map((x) => ({ ...x, side: "from" as const }))), "target").length && !castLevels(m.sheet, "spell:counterspell").length) {
        toParty(`party:${id}`, [{ type: "damage", payload: { amount: n * each, damageType: "force", magical: true, fromSpell: true, source: ch.id } }], `${sp.name}: ${n} dart${n === 1 ? "" : "s"}, ${n * each} force damage to ${m.character.name}.`);
        continue;
      }
      const r = await asksLive.current.create(ch.id, id, body, moves);
      if (typeof r === "string") live.current.setToast({ id: Date.now(), text: `Not fired at ${m.character.name}: ${r}`, canUndo: false });
      else made.push(r.id);
    }
    if (made.length) push(`${sp.name}: the darts`, () => <AskWait asks={made.map(findAsk)} skew={asksLive.current.skew} />);
  }
  /**
   * The others in the party who could step in for the one attacked (Protection, Interception…): asked all at once,
   * the first one used counts. Waits for them (up to their 20 seconds), saying so meanwhile.
   */
  async function runHelpers(
    stage: "before" | "after" | "damage",
    forMate: { id: string; character: { name: string } },
    ctx: { what: string; total?: number; ac?: number; crit?: boolean; parts?: { amount: number; type?: string }[]; melee?: boolean; ranged?: boolean; by?: string },
  ): Promise<{ use: HelpUse; helperId: string; helperName: string } | undefined> {
    const ch = live.current.character;
    if (!ch) return undefined;
    const helpers = inSession()
      .filter((p) => p.id !== forMate.id)
      .map((p) => ({ p, options: helperOptions(p.sheet, stage, { ...(ctx.crit ? { crit: true } : {}), toggles: p.character.toggles ?? [] }) }))
      .filter((x) => x.options.length);
    if (!helpers.length) return undefined;
    const group = crypto.randomUUID();
    const ids: string[] = [];
    for (const r of await Promise.all(helpers.map((h) => asksLive.current.create(ch.id, h.p.id, { kind: "help", group, stage, forId: forMate.id, forName: forMate.character.name, options: h.options, ...ctx })))) if (typeof r !== "string") ids.push(r.id);
    if (!ids.length) return undefined;
    setHelpWait(`${helpers.map((h) => h.p.character.name).join(", ")} can step in for ${forMate.character.name}: waiting for them…`);
    try {
      for (let tick = 1; ; tick++) {
        await new Promise((r) => setTimeout(r, 500));
        // Fetched more often than the usual 3 seconds while waiting, so a quick answer counts at once.
        if (tick % 2 === 0) void asksLive.current.refresh();
        const asks = ids.map(findAsk);
        const won = asks.find((a) => a?.answer?.use);
        if (won?.answer?.use) return { use: won.answer.use, helperId: won.targetId, helperName: won.targetName };
        if (asks.every((a) => a?.answer)) return undefined;
        const last = Math.max(...asks.map((a) => a?.deadline ?? 0));
        // Until a helper's prompt appears, the time for their app to show it; then their 12 seconds from that moment
        // (fetched again here), and a little more for the answer to come in.
        if (Date.now() + asksLive.current.skew > last + 2500) {
          // Time's up: each one still open is closed here, so an answer still on its way can't also count (it
          // would be spent on their side while the damage went to the one attacked). One that got in first wins.
          let late: { use: HelpUse; helperId: string; helperName: string } | undefined;
          let open = false;
          for (const a of asks) {
            if (!a || a.answer) continue;
            const r = await asksLive.current.answer(a.id, "from", { used: [], late: true });
            if (typeof r === "string") {
              // Not closed (the server's clock says there's still time): look again in a moment.
              if (/still time/i.test(r)) open = true;
              continue;
            }
            if (!r.accepted && r.ask.answer?.use && !late) late = { use: r.ask.answer.use, helperId: r.ask.targetId, helperName: r.ask.targetName };
          }
          if (late) return late;
          if (!open) return undefined;
        }
      }
    } finally {
      setHelpWait(null);
    }
  }

  /** The auras of the others in the party (not the one asking) that could be around you for this save. */
  function aurasFor(a: Ask) {
    return myAuras(a.fromId);
  }
  /**
   * The auras of the others in the party in session (not `except`: the one asking) you may be inside: their
   * features while conscious, and their aura spells. One already on your own sheet as an effect isn't offered again.
   */
  function myAuras(except?: string) {
    const mine = live.current.sheet;
    const own = new Set((mine?.effects ?? []).map((e) => e.name));
    return partyAuras(
      inSession()
        .filter((p) => p.id !== except)
        .map((p) => ({
          name: p.character.name,
          hp: p.character.hp.current,
          paladinLevel: p.character.classes.find((c) => c.class === "class:paladin")?.level ?? 0,
          cha: p.sheet.abilities.cha.modifier,
          features: p.sheet.features.map((f) => f.id),
          effects: p.sheet.effects.map((e) => e.id),
          toggles: p.character.toggles ?? [],
        })),
    ).filter((x) => !own.has(x.name));
  }

  /** A melee hit on this party member: what their magic does back to you (Armor of Agathys, Fire Shield, the Tale of the Avenger), taken here. */
  function takeReturns(m: { character: { name: string; hp: { temp: number } }; sheet: DerivedSheet }, by?: { name: string; summon?: string; companion?: string }): string {
    let said = "";
    for (const r of passiveReturns(m.sheet, m.character.hp.temp)) {
      const amount = r.amount ?? rollAmount({ dice: [r.dice!], flat: 0 }).total;
      // The one that hit takes it: you, or your summoned creature or companion.
      const text = `${m.character.name}'s ${r.name}: ${by ? by.name : "you"} take${by ? "s" : ""} ${amount} ${r.type} damage.`;
      if (by?.summon) live.current.act("summonHp", { id: by.summon, damage: amount, type: r.type }, text);
      else if (by?.companion) live.current.act("damage", { amount, damageType: r.type, magical: true, companion: by.companion }, text);
      else live.current.act("damage", { amount, damageType: r.type, magical: true }, text);
      said += ` ${text}`;
    }
    return said;
  }
  /**
   * Hitting back on taking damage: Hellish Rebuke (the spell, or a tiefling's) or Wrath of the Storm, cast or used
   * now; the attacker or caster is asked for its Dexterity save, half on a success.
   */
  async function hitBack(toId: string, id: "hellish-rebuke" | "wrath-of-the-storm" | "sun-shield", choice?: string) {
    const ch = live.current.character;
    const sh = live.current.sheet;
    if (!ch || !sh) return;
    // Sun Shield: its radiant damage straight to the attacker (no save).
    if (id === "sun-shield") {
      const ax = sh.actions.find((x) => x.id === "sun-shield");
      live.current.act("useAction", { action: "sun-shield" }, "Sun Shield used.");
      const r = rollAmount(ax?.roll ?? { dice: [], flat: 5 });
      // On the DM's monster: damage for the DM to settle.
      if (toId.startsWith("m:")) {
        const made = await asksLive.current.create(ch.id, toId, { kind: "damage", what: "Sun Shield", parts: [{ amount: r.total, type: "radiant" }], magical: true });
        live.current.setToast({ id: Date.now(), text: typeof made === "string" ? `Sun Shield not sent: ${made}` : `Sun Shield: ${r.total} radiant damage to ${made.targetName}, for your DM to apply.`, canUndo: false });
        return;
      }
      const to = live.current.party.find((p) => p.id === toId)?.character.name ?? "them";
      const err = await live.current.partySend(ch.id, toId, [{ type: "damage", payload: { amount: r.total, damageType: "radiant", magical: true } }]);
      live.current.setToast({ id: Date.now(), text: err ? `Sun Shield not sent: ${err}` : `Sun Shield: ${r.total} radiant damage to ${to}.`, canUndo: false });
      return;
    }
    let what = "";
    let dice = "";
    let dc = 0;
    let type = "fire";
    let spell: { id: string; name: string; level: number } | undefined;
    if (id === "hellish-rebuke") {
      const way = castLevels(sh, "spell:hellish-rebuke")[0];
      const sp = sh.spells.find((x) => x.id === "spell:hellish-rebuke" && x.list.id === way?.list) ?? sh.spells.find((x) => x.id === "spell:hellish-rebuke");
      if (sp && way) {
        live.current.act("castSpell", { spell: sp.id, list: way.list, level: way.level, using: way.using, selfEffect: false, castingTime: "1 reaction" }, "Hellish Rebuke cast.");
        dice = sp.damage?.byLevel[way.level] ?? "2d10";
        dc = sp.save?.dc ?? 8 + sh.proficiencyBonus + sh.abilities.cha.modifier;
        spell = { id: sp.id, name: sp.name, level: way.level };
      } else {
        live.current.act("useAction", { action: "hellish-rebuke" }, "Hellish Rebuke used.");
        dice = "3d10";
        dc = 8 + sh.proficiencyBonus + sh.abilities.cha.modifier;
        spell = { id: "spell:hellish-rebuke", name: "Hellish Rebuke", level: 2 };
      }
      what = "Hellish Rebuke";
    } else {
      const ax = sh.actions.find((x) => x.id === id);
      live.current.act("useAction", { action: id }, `${ax?.name ?? "Wrath of the Storm"} used.`);
      dice = ax?.roll?.dice.join(" + ") || "2d8";
      dc = sh.spellcasting[0]?.saveDc.total ?? 8 + sh.proficiencyBonus + sh.abilities.wis.modifier;
      type = choice ?? "lightning";
      what = ax?.name ?? "Wrath of the Storm";
    }
    const amount = rollAmount({ dice: dice.split(/\s*\+\s*/).filter((d) => /d/.test(d)), flat: 0 }).total;
    const r = await asksLive.current.create(ch.id, toId, await hounded(ch, toId, { kind: "save", what, ability: "dex", dc, damage: [{ amount, type }], onSuccess: "half", magical: true, ...(spell ? { spell } : {}) }));
    // A party member, or the DM's monster (C4: its save is the DM's to settle).
    const to = live.current.party.find((p) => p.id === toId)?.character.name ?? (typeof r === "string" ? undefined : r.targetName) ?? "the attacker";
    live.current.setToast({ id: Date.now(), text: typeof r === "string" ? `${what}: ${to} wasn't asked (${r}).` : `${what}: ${amount} ${type} damage, ${to} makes a DC ${dc} Dexterity save (half on a success)${toId.startsWith("m:") ? ": your DM rolls it" : ""}.`, canUndo: false });
  }
  /** Asks a party member to save (Sacred Flame) and shows the answers as they come. */
  async function askSaves(targets: string[], body: Omit<AskSave, "kind">, title: string, meta?: { careful: string[]; heightened?: string }, formLater = false) {
    const ch = live.current.character;
    if (!ch) return;
    // R1: a spell that changes their form (Polymorph): the caster picks which creature, before they roll.
    const into = body.effect && !body.effect.form && !formLater ? effReg().find(body.effect.effect, "effect")?.transform : undefined;
    if (into && live.current.sheet) {
      const names = saveTargetList();
      const who = targets.map((id) => names.find((x) => x.id === id)?.name ?? "them").join(", ");
      const kind = shapeKindOf(into);
      return void open(body.what, () => (
        <>
          <TransformPanel
            kind={kind}
            of={who}
            sheet={live.current.sheet!}
            reg={registry}
            character={{} as Character}
            onPick={(_k, d) => void askSaves(targets, { ...body, effect: { ...body.effect!, form: { creature: d.id, name: d.name, kind } } }, title, meta)}
          />
          <button
            className="link"
            onClick={() => void askSaves(targets, body, title, meta, true)}
          >
            Your DM picks the form later
          </button>
        </>
      ));
    }
    // Careful or Heightened Spell on this casting: who, among those asked, first.
    const cm = castMeta.current;
    if (!meta && cm && body.spell?.id === cm.spell && !cm.asked && (cm.careful !== undefined || cm.heightened)) {
      cm.asked = true;
      const names = saveTargetList();
      return void open(body.what, () => (
        <MetamagicTargets
          spell={body.what}
          others={cm.careful !== undefined ? names.filter((x) => !x.id.startsWith("m:") && !targets.includes(x.id) && !targets.includes(`party:${x.id}`)) : []}
          targets={targets.map((id) => ({ id, name: names.find((x) => x.id === id)?.name ?? live.current.party.find((p) => p.id === id || `party:${p.id}` === id)?.character.name ?? "them" }))}
          {...(cm.careful !== undefined ? { careful: cm.careful } : {})}
          {...(cm.heightened ? { heightened: true } : {})}
          onDone={(r) => void askSaves([...targets, ...r.careful.filter((id) => !targets.includes(id))], body, title, r, formLater)}
        />
      ));
    }
    const made: string[] = [];
    for (const t of targets) {
      const r = await asksLive.current.create(ch.id, t, await hounded(ch, t, { kind: "save", ...body, ...(meta?.careful.includes(t) ? { careful: true } : {}), ...(meta?.heightened === t ? { heightened: true } : {}) }));
      if (typeof r === "string") live.current.setToast({ id: Date.now(), text: `Not asked: ${r}`, canUndo: false });
      else made.push(r.id);
    }
    if (made.length) push(title, () => <AskWait asks={made.map(findAsk)} skew={asksLive.current.skew} />);
  }
  function findAsk(id: string): Ask | undefined {
    return asksLive.current.asks.find((x) => x.id === id) ?? askCache.current.get(id);
  }

  /** What attacks against one of the DM's monsters have: as the server tells a player, or by its own conditions on the DM's page. */
  function againstFoe(f: { against?: Against; conditions?: string[]; effects?: { name?: string; mods?: { attackers?: "advantage" | "disadvantage" } }[] }): { against?: Against; why?: (near: boolean) => Record<"advantage" | "disadvantage", string[]> } {
    const is = f.against ?? against(f);
    return is ? { against: is, ...(f.against ? {} : { why: (near: boolean) => againstWhy(f, near) }) } : {};
  }
  /** An attack's party targets: read against their AC, their player gets to react, and the damage goes to their sheet. */
  function vsFor(attack: WeaponAttack & { note?: string }, spell?: { id: string; name: string; level: number; range?: string }, by?: { name: string; summon?: string; companion?: string }) {
    const ch = live.current.character;
    const mates = ch ? harmable() : [];
    // C4: the DM's monsters in this character's combat (not those down): the DM says hit or miss.
    const fs = foes();
    if (!ch || (!mates.length && !fs.length)) return undefined;
    /** Shocking Grasp: advantage against a party member in metal armor, from what they wear. */
    const metalFor = (t: DerivedSheet): { options?: Record<string, boolean>; note?: string } => {
      if (spell?.id !== "spell:shocking-grasp") return {};
      const w = t.wornArmor;
      if (!w) return { options: { [SHOCKING_METAL]: false }, note: "No armor on their sheet: no advantage." };
      if (w.metal === undefined) return { note: `${w.name}: the app can't tell if it's metal. Tick "${SHOCKING_METAL}" if your DM says it is.` };
      return w.metal ? { options: { [SHOCKING_METAL]: true }, note: `${w.name} is metal: advantage on the attack roll.` } : { options: { [SHOCKING_METAL]: false }, note: `${w.name} isn't metal: no advantage.` };
    };
    return {
      targets: [
        ...fs.map((f) => ({ id: f.key, name: f.name, ac: 0, foe: true, sub: f.health ?? "the DM's", ...againstFoe(f) })),
        ...mates.map((m) => ({ id: m.id, name: m.character.name, ac: m.sheet.ac.total, ...(againstSheet(m.sheet) ? { against: againstSheet(m.sheet)!, why: (near: boolean) => againstSheetWhy(m.sheet, near) } : {}), ...(coverOn(m.sheet) ? { cover: coverOn(m.sheet) } : {}), ...metalFor(m.sheet) })),
      ],
      range: spell ? (spell.range ? `range (${spell.range})` : "range") : attackReach(attack).range,
      // A creature of yours attacks from where it stands, by its own token.
      from: standsAs(ch.id, by),
      ...((q) => (by?.companion === HOUND && q && fs.some((f) => f.key === q.id) ? { first: q.id } : {}))(quarryOf(ch)),
      reach: spell ? reachIn(spell.range, attack.mode !== "melee") : attackReach(attack).reach,
      ...(spell?.id === "spell:spiritual-weapon" ? weaponStands(ch.id) : {}),
      onDamage: (id: string, parts: { amount: number; type?: string }[], crit: boolean, flair?: "sneak" | "smite") => {
        if (id.startsWith("m:")) {
          // C4: on a monster: the DM applies it (its resistances and immunities are theirs).
          const inst = live.current.character?.inventory.find((i) => i.id === attack.itemInstanceId);
          const def = inst ? registry.find(inst.item, "item") : undefined;
          const isSpell = !!spell || attack.attackId.startsWith("spell:");
          const magical = isSpell || !!(def as { magic?: unknown } | undefined)?.magic || inst?.pact?.kind === "blade";
          const clean = parts.map((p) => ({ amount: p.amount, ...(p.type ? { type: p.type } : {}) }));
          const foe = fs.find((f) => f.key === id)?.name ?? "it";
          void asksLive.current
            .create(ch.id, id, { kind: "damage", what: attack.name, ...(flair ? { flair } : {}), parts: clean, ...(magical ? { magical: true } : {}), ...(isSpell ? { fromSpell: true } : {}), ...(attack.mode === "melee" ? { melee: true } : isSpell ? {} : { ranged: true }), ...(crit ? { crit: true } : {}), ...(spell ? { spell: { id: spell.id, name: spell.name, level: spell.level } } : {}) })
            .then((r) => live.current.setToast({ id: Date.now(), text: typeof r === "string" ? `Not sent: ${r}` : `${attack.name}: ${clean.reduce((n, p) => n + p.amount, 0)} damage to ${foe}, for your DM to apply.`, canUndo: false }));
          return;
        }
        const name = mates.find((m) => m.id === id)?.character.name ?? "them";
        // A magic weapon or a spell: resistance to nonmagical attacks doesn't apply.
        const inst = live.current.character?.inventory.find((i) => i.id === attack.itemInstanceId);
        const def = inst ? registry.find(inst.item, "item") : undefined;
        const isSpell = !!spell || attack.attackId.startsWith("spell:");
        // A pact weapon counts as magical (Pact of the Blade).
        const magical = isSpell || !!(def as { magic?: unknown } | undefined)?.magic || inst?.pact?.kind === "blade";
        const m = mates.find((x) => x.id === id);
        // A ranged weapon attack (thrown too: Deflect Missiles); a melee attack, a weapon's or a spell's (Shocking Grasp, Inflict Wounds).
        const ranged = !isSpell && attack.mode !== "melee";
        const clean = parts.map((p) => ({ amount: p.amount, ...(p.type ? { type: p.type } : {}) }));
        const melee = attack.mode === "melee";
        // A melee hit on someone whose magic hits back (Armor of Agathys, Fire Shield): you take it, by itself.
        const back = m && melee ? takeReturns(m, by) : "";
        // Wearing a warlock's talisman: that warlock may rebuke you (Rebuke of the Talisman), unless it's theirs you attack with.
        if (m && rebukerFor(m.character)?.id !== live.current.character?.id) askRebuke(m.character, by?.name ?? live.current.character?.name, attack.name, clean.reduce((n, p) => n + p.amount, 0));
        void (async () => {
        // Someone nearby can step in first (Interception, Projected Ward, Aura of the Guardian): the first one counts.
        let parts2 = clean;
        let helped = "";
        if (m) {
          const h = await runHelpers("damage", m, { what: attack.name, parts: clean, ...(ranged ? { ranged: true } : {}), ...(melee ? { melee: true } : {}) });
          if (h?.use.take) {
            // All of it to the helper instead (Protective Bond: with resistance, so half).
            const to = h.use.take === "half" ? damageAfter(clean, { halve: "all" }) : clean;
            // Aura of the Guardian: it can't be reduced in any way.
            toParty(`party:${h.helperId}`, to.map((p) => ({ type: "damage" as const, payload: { amount: p.amount, ...(p.type ? { damageType: p.type } : {}), ...(magical ? { magical: true } : {}), ...(isSpell ? { fromSpell: true } : {}), ...(h.use.take === "all" ? { unreduced: true } : {}), source: ch.id } })), `${h.helperName}'s ${h.use.name}: ${to.reduce((n, p) => n + p.amount, 0)} damage to ${h.helperName} instead of ${name}.${back}`);
            return;
          }
          if (h?.use.reduce || h?.use.minus) {
            parts2 = damageAfter(clean, { off: (h.use.reduce ?? 0) + (h.use.minus ?? 0) });
            helped = ` ${h.helperName}'s ${h.use.name}: ${h.use.said}.`;
          }
          if (!parts2.length) return live.current.setToast({ id: Date.now(), text: `${attack.name}: no damage lands on ${name}.${helped}${back}`, canUndo: false });
        }
        const clean2 = parts2;
        // Something they can use on taking it (Stone's Endurance, Hellish Rebuke): they get their moment first.
        if (m && damageOptions(m.sheet, { parts: clean2, ranged, melee }).length) {
          void asksLive.current
            .create(ch.id, id, { kind: "damage", what: attack.name, ...(flair ? { flair } : {}), parts: clean2, ...(magical ? { magical: true } : {}), ...(isSpell ? { fromSpell: true } : {}), ...(ranged ? { ranged: true } : {}), ...(melee ? { melee: true } : {}), ...(crit ? { crit: true } : {}), ...(spell ? { spell: { id: spell.id, name: spell.name, level: spell.level } } : {}) })
            .then((r) => live.current.setToast({ id: Date.now(), text: typeof r === "string" ? `Not sent: ${r}` : `${attack.name}: ${clean2.reduce((n, p) => n + p.amount, 0)} damage to ${name}; they may react before it lands.${helped}${back}`, canUndo: false }));
          return;
        }
        toParty(
          `party:${id}`,
          clean2.map((p) => ({ type: "damage" as const, payload: { amount: p.amount, ...(p.type ? { damageType: p.type } : {}), ...(magical ? { magical: true } : {}), ...(isSpell ? { fromSpell: true } : {}), source: ch.id } })),
          `${attack.name}${crit ? " (critical)" : ""}: ${clean2.map((p) => `${p.amount} ${p.type ?? ""}`.trim()).join(" + ")} damage to ${name}.${helped}${back}`,
        );
        })();
      },
      lock: async (id: string) => {
        // A monster's reactions come later (C5): nothing before the roll.
        if (id.startsWith("m:")) return undefined;
        const m = mates.find((x) => x.id === id);
        if (!m) return undefined;
        const body = attackBody(m.sheet.ac.total);
        // Someone nearby with Protection: disadvantage on the attack, if they use it.
        const h = await runHelpers("before", m, { what: attack.name });
        const first = beforeMoves(h);
        // Nothing they could use before the roll: no window, the roll goes ahead (with the helper's disadvantage, if any).
        if (!exchangeOptions(m.sheet, probeAsk(body, first.map((x) => ({ ...x, side: "from" as const }))), "target").length) {
          if (!first.length) return undefined;
          const own = await asksLive.current.create(ch.id, id, body, first, "from");
          return typeof own === "string" ? undefined : own.id;
        }
        const r = await asksLive.current.create(ch.id, id, body, first.length ? first : undefined);
        if (typeof r === "string") {
          live.current.setToast({ id: Date.now(), text: `${m.character.name} wasn't told (${r}).`, canUndo: false });
          return undefined;
        }
        return r.id;
      },
      rolled: async (id: string, askId: string | undefined, roll: NonNullable<Move["roll"]>, cover?: number) => {
        if (id.startsWith("m:")) {
          // C4: the roll goes to the DM, who says hit or miss (its AC stays theirs).
          const r = await asksLive.current.create(ch.id, id, attackBody(0), [{ kind: "roll", roll, ...(cover ? { cover } : {}) }]);
          if (typeof r === "string") {
            live.current.setToast({ id: Date.now(), text: `Not sent to your DM (${r}): tell them your ${roll.total}.`, canUndo: false });
            return undefined;
          }
          return r.id;
        }
        const m = mates.find((x) => x.id === id);
        if (!m) return undefined;
        // It would hit: someone nearby can step in first (Glorious Defense, Cutting Words, Sentinel at Death's Door).
        const acNow = m.sheet.ac.total + (cover ?? 0);
        const h = attackHits(roll, acNow) ? await runHelpers("after", m, { what: attack.name, total: roll.total, ac: acNow, crit: roll.crit }) : undefined;
        const extra: Partial<Move> = h
          ? {
              ...(h.use.acBonus ? { acBonus: [{ name: `${h.helperName}'s ${h.use.name}`, value: h.use.acBonus }] } : {}),
              ...(h.use.minus ? { minus: [{ name: `${h.helperName}'s ${h.use.name}`, value: h.use.minus }] } : {}),
              ...(h.use.noCrit ? { noCrit: true } : {}),
              used: [{ id: h.use.id, name: `${h.helperName}'s ${h.use.name}`, said: h.use.said }],
            }
          : {};
        const rollMove: Omit<Move, "side" | "at"> = { kind: "roll", roll, ...(cover ? { cover } : {}), ...extra };
        if (askId) {
          const a = findAsk(askId);
          if (a && (a.turn ?? "target") === "from" && !attackState(a).rolled) await makeMove(a, "from", rollMove);
          return askId;
        }
        const body = attackBody(m.sheet.ac.total);
        // Nothing they could use after it (or it misses anyway): no window, it's read against their AC (with a helper's change, if any).
        if (!exchangeOptions(m.sheet, probeAsk(body, [{ side: "from", ...rollMove }]), "target").length) {
          if (!h) return undefined;
          const own = await asksLive.current.create(ch.id, id, body, [rollMove], "from");
          if (typeof own === "string") return undefined;
          await makeMove(own, "from", { kind: "pass" });
          return own.id;
        }
        const r = await asksLive.current.create(ch.id, id, body, [rollMove]);
        if (typeof r === "string") {
          live.current.setToast({ id: Date.now(), text: `${m.character.name} wasn't asked (${r}): read it against AC ${m.sheet.ac.total}.`, canUndo: false });
          return undefined;
        }
        return r.id;
      },
      view: (askId: string, record?: RollRecord) => {
        const a = findAsk(askId);
        if (!a || a.body.kind !== "attack") return undefined;
        const st = attackState(a);
        const turn = a.answer ? "done" : (a.turn ?? "target");
        const skew = asksLive.current.skew;
        const imposed = { ...(st.disadvantage ? { disadvantage: st.disadvantage } : {}), ...(st.portent !== undefined ? { portent: st.portent } : {}) };
        const history = (a.moves ?? []).flatMap((mv) => (mv.used ?? []).map((u) => `${mv.side === "target" ? a.targetName : a.fromName}: ${u.name}${u.said ? ` (${u.said})` : ""}${mv.auto ? ", by the app" : ""}`));
        const hist = history.length ? <p className="note">So far: {history.join("; ")}.</p> : null;
        if (turn === "done") {
          const ans = a.answer ?? attackAnswer(a);
          const note = describeAnswer({ ...a, answer: ans }, (ab) => ABILITY_NAMES[ab]);
          const stop = ans.skipped ? `${a.targetName}: your DM allows them to skip it. Nothing happens.` : ans.countered ? `${a.body.what} was countered: nothing happens.` : undefined;
          return { node: <>{hist}<p className={ans.hit ? "pass" : "warn"}>{stop ?? note}</p></>, canRoll: !st.rolled && !stop, imposed, ...(stop ? { stop } : {}), ...(st.rolled ? { final: { hit: !!ans.hit, halve: !!ans.halve, note } } : {}) };
        }
        if (turn === "target" && a.targetId.startsWith("m:"))
          return { node: <p className="note">{a.fromName}: {st.total}{st.crit ? " (a natural 20)" : ""}. Waiting for your DM: does it hit {a.targetName}?</p>, canRoll: false, imposed };
        if (turn === "target")
          return {
            node: (
              <>
                {hist}
                <p className="note">{st.rolled ? `Waiting for ${a.targetName} to react (Shield, Lucky, Uncanny Dodge…).` : `Locked on ${a.targetName}: they have a moment before your roll (Warding Flare, Portent…).`}</p>
                <Countdown deadline={a.deadline} skew={skew} />
              </>
            ),
            canRoll: false,
            imposed,
          };
        // My turn: roll (after their moment before it), or answer what they did after it.
        if (!st.rolled && !st.countered)
          return { node: <>{hist}{st.disadvantage && <p className="warn">Disadvantage on this attack: {st.disadvantage}.</p>}</>, canRoll: true, imposed };
        const changed = record && st.rolled && (record.total !== ([...(a.moves ?? [])].reverse().find((mv) => mv.roll)?.roll?.total ?? record.total));
        const summary = st.countered ? `${a.targetName} counters your ${a.body.what}.` : st.hit ? `It still hits (${st.total} against AC ${st.ac}).` : `It misses now: ${st.total} against AC ${st.ac}. You can change your roll above (Homing Strikes, Precision Attack, Lucky…) before you accept.`;
        return {
          node: (
            <AskPrompt
              key={`${a.id}:${a.seq ?? 0}`}
              ask={a}
              side="from"
              embedded
              skew={skew}
              sheet={live.current.sheet!}
              act={(type, payload, said) => live.current.act(type, payload, said ?? "Done.")}
              renderRoll={(p) => <AskRoll key={p.title} p={p} check afterRoll={afterRollFor()} physical={live.current.character?.settings.physicalDice ?? true} onPhysicalChange={setPhysicalDice} addRoll={live.current.addRoll} />}
              extraNote={<p className={st.hit ? "pass" : "warn"}>{summary}{changed ? ` Your changed roll (${record!.total}) goes with your answer.` : ""}</p>}
              onMove={(move) => {
                if (move.kind === "pass" && changed && record) void makeMove(a, "from", { kind: "answer", roll: { total: record.total, natural: record.natural ?? 0, d20s: record.d20s ?? [], crit: record.crit, critAt: record.critAt ?? 20 } });
                else void makeMove(a, "from", move);
              }}
            />
          ),
          canRoll: false,
          imposed,
          ...(st.countered ? {} : {}),
        };
      },
    };
    function attackBody(ac: number): AskBody {
      return { kind: "attack", what: attack.name, ac, ...(spell ? { spell: { id: spell.id, name: spell.name, level: spell.level }, ...(attack.mode === "melee" ? { melee: true } : {}) } : attack.mode === "melee" ? { melee: true } : { ranged: true }) };
    }
  }
  /** An ask as it would stand (for working out whether the other side has anything to use). */
  function probeAsk(body: AskBody, moves: Move[]): Ask {
    return { id: "probe", fromId: "", fromName: "", targetId: "", targetName: "", kind: body.kind, body, at: 0, deadline: 0, targetSeen: false, fromSeen: false, turn: "target", moves, seq: 0 };
  }

  /** Who else is in this character's campaign, and how they are (only to see). */
  const openParty = () => {
    live.current.refreshParty();
    open("Party", () => <PartyInfo party={live.current.party.filter((p) => live.current.character && p.with.includes(live.current.character.id))} reg={effReg()} />);
  };

  const openRoster = () =>
    open(
      isDm ? "Menu" : "Characters",
      () => <>
        {/* O1: the DM's characters are under the bar's ☰; here, the menu alone. */}
        {!isDm && (
          <RosterList
            roster={s.roster}
            selectedId={s.selectedId}
            reg={effReg()}
            onSelect={(id) => {
              s.select(id);
              close();
            }}
          />
        )}
        {s.account.kind === "cloud" && <AccountLine account={s.account} onRetry={s.retrySync} />}
        {isDm && (
          <button className="big" style={{ width: "100%", marginTop: 8 }} onClick={() => sub(openCombat)}>
            ⚔ Combat
          </button>
        )}
        {isDm && (
          <button className="big" style={{ width: "100%", marginTop: 8 }} onClick={() => sub(() => open("Send to players", () => <DmSend send={live.current.dmSend} />))}>
            DM: send spells, effects, damage
          </button>
        )}
        {s.account.kind === "cloud" && (
          <button className="big" style={{ width: "100%", marginTop: 8 }} onClick={() => sub(() => open("Sessions", () => (isDm ? <DmSessions {...(live.current.character ? { characterId: live.current.character.id } : {})} /> : <PlayerSessions {...(live.current.character ? { characterId: live.current.character.id } : {})} />)))}>
            {isDm ? "Sessions: write and send recaps" : "Sessions: notes of the campaign"}
          </button>
        )}
        {s.account.kind === "cloud" && s.account.me.admin && (
          <button className="big" style={{ width: "100%", marginTop: 8 }} onClick={() => sub(() => open("Players and characters", () => <AdminPanel sync={s.syncNow} openCharacter={openPlayers} />))}>
            Admin: players and characters
          </button>
        )}
        {s.account.kind === "cloud" && s.account.me.admin && (
          <button className="big" style={{ width: "100%", marginTop: 8 }} onClick={() => sub(() => open("Monsters", () => <Monsters />))}>
            Monsters: Bestiary and your own
          </button>
        )}
        <div className="big-actions" style={{ marginTop: 12 }}>
          <button className="big primary" onClick={() => sub(() => void openNewCharacter())}>
            New character
          </button>
          <label className="big file-button">
            Import a file
            <input type="file" accept=".json,application/json" onChange={(e) => void importFile(e.target.files?.[0])} />
          </label>
        </div>
        <button className="big" style={{ width: "100%", marginTop: 12 }} onClick={s.exportSelected}>
          Export {c.name} as a file
        </button>
        <button className="big" style={{ width: "100%", marginTop: 12 }} onClick={() => { s.exportAll(); close(); }}>
          Back up every character
        </button>
        <BackupNote />
        <button className="big" style={{ width: "100%", marginTop: 12 }} onClick={() => sub(openBooks)}>
          Book text{bookReport ? " (loaded)" : ""}
        </button>
        <FlashSetting />
        <DiceSettings classes={live.current.character?.classes ?? []} />
        {live.current.deleted.length > 0 && (
          <button className="big" style={{ width: "100%", marginTop: 12 }} onClick={() => sub(openDeleted)}>
            Deleted characters ({live.current.deleted.length})
          </button>
        )}
        {playerOwner ? (
          <button className="link" style={{ marginTop: 16 }} onClick={() => { void s.closePlayers(c.id); close(); }}>
            Close {c.name} ({playerOwner}'s)
          </button>
        ) : (
          <button className="link danger-text" style={{ marginTop: 16 }} onClick={confirmDelete}>
            Delete {c.name}
          </button>
        )}
      </>,
    );

  return (
    <ConditionLinks.Provider value={showCondition}>
    <div className="app">
      <RageVeins show={rageAt} />
      <FxLayer school={spellSchool} spell={spellLook} feature={featureUsed} character={c} effects={sheet.effects} />
      <DiceStrip />
      {(() => {
        // My turn in an exchange. The target (one of this phone's own characters, not one the DM opened): the open
        // one answers here, another gets a banner. The caster of a save spell: answering the target's Counterspell.
        // (An attacker's turn is in the attack roll itself.)
        const now = Date.now() + pa.skew;
        const open = (a: Ask) => !a.answer && a.turn !== "done" && !askAnswered.includes(`${a.id}:${a.seq ?? 0}`) && now < a.deadline + 10 * 60_000;
        const incoming = pa.asks.filter((a) => open(a) && (a.turn ?? "target") === "target" && s.has(a.targetId) && !s.playerOf(a.targetId));
        const mineTurn = pa.asks.find((a) => open(a) && a.turn === "from" && (a.body.kind === "save" || (a.body.kind === "attack" && !!a.body.missile)) && a.fromId === s.selectedId);
        const dmgHere = incoming.find((a) => a.targetId === s.selectedId && a.body.kind === "damage");
        // A helper's prompt comes up whichever of this device's characters it's for (its seconds are short):
        // the one open first.
        const helpHere = incoming.find((a) => a.targetId === s.selectedId && a.body.kind === "help") ?? incoming.find((a) => a.body.kind === "help");
        const helper = helpHere ? (helpHere.targetId === s.selectedId ? { character: c, sheet } : s.sheetOf(helpHere.targetId)) : undefined;
        const here = incoming.find((a) => a.targetId === s.selectedId && a.body.kind !== "damage" && a.body.kind !== "help" && a.body.kind !== "boon") ?? mineTurn;
        const boonHere = incoming.find((a) => a.targetId === s.selectedId && a.body.kind === "boon") ?? incoming.find((a) => a.body.kind === "boon");
        const elsewhere = incoming.filter((a) => a.targetId !== s.selectedId && a.body.kind !== "help" && a.body.kind !== "boon");
        const side = here && here === mineTurn ? "from" : "target";
        return (
          <>
            {elsewhere.map((a) => (
              <button key={a.id} className="message-banner ask-banner" onClick={() => s.select(a.targetId)}>
                ⚔ {a.fromName} → {a.targetName}: {a.body.kind === "save" ? `${ABILITY_NAMES[a.body.ability]} save against ${a.body.what}` : `${a.body.what} attack`}. Open {a.targetName}
              </button>
            ))}
            {localDamage && localDamage.targetId === s.selectedId && (
              <DamagePrompt
                title={`${localDamage.fromName}'s ${localDamage.what}: you ${localDamage.saved ? "made the save, half damage" : "failed the save"}.`}
                forName={c.name}
                hp={`HP ${hpNow}/${sheet.hpMax.total}`}
                parts={localDamage.parts}
                fromName={localDamage.fromName}
                deadline={localDamage.deadline}
                skew={pa.skew}
                sheet={sheet}
                act={(type, payload, said) => s.act(type, payload, said ?? "Done.")}
                onHitBack={(id, choice) => void hitBack(localDamage.fromId, id, choice)}
                onDone={(taken, used) => {
                  const ld = localDamage;
                  setLocalDamage(null);
                  for (const d of taken) s.actOn(ld.targetId, "damage", { amount: d.amount, ...(d.type ? { damageType: d.type } : {}), ...(ld.magical ? { magical: true } : {}), ...(ld.fromSpell ? { fromSpell: true } : {}), ...(ld.rules ?? {}) });
                  if (used.length) s.setToast({ id: Date.now(), text: `${ld.what}: you take ${taken.reduce((n, d) => n + d.amount, 0)} (${used.map((u) => (u.said ? `${u.name}: ${u.said}` : u.name)).join(", ")}).`, canUndo: false });
                }}
              />
            )}
            {!localDamage && dmgHere && dmgHere.body.kind === "damage" && (
              <DamagePrompt
                key={dmgHere.id}
                title={`${dmgHere.fromName}'s ${dmgHere.body.what} hits you${dmgHere.body.crit ? " (a critical hit)" : ""}.`}
                forName={c.name}
                hp={`HP ${hpNow}/${sheet.hpMax.total}`}
                parts={dmgHere.body.parts}
                {...(dmgHere.body.ranged ? { ranged: true } : {})}
                {...(dmgHere.body.melee ? { melee: true } : {})}
                fromName={dmgHere.fromName}
                deadline={dmgHere.deadline}
                skew={pa.skew}
                sheet={sheet}
                act={(type, payload, said) => s.act(type, payload, said ?? "Done.")}
                onHitBack={(id, choice) => void hitBack(dmgHere.fromId, id, choice)}
                onDone={(taken, used) => {
                  const key = `${dmgHere.id}:${dmgHere.seq ?? 0}`;
                  setAskAnswered((x) => [...x, key]);
                  void makeMove(dmgHere, "target", { kind: "after", used }, { taken });
                }}
              />
            )}
            {helpHere && helper && !localDamage && !dmgHere && (
              <HelpPrompt
                key={helpHere.id}
                ask={helpHere}
                skew={pa.skew}
                sheet={helper.sheet}
                hp={`HP ${helper.character.hp.current}/${helper.sheet.hpMax.total}`}
                physical={helper.character.settings.physicalDice ?? true}
                {...(dice3dOn() ? { toss: (sides: number[]) => throwDice(sides) } : {})}
                onStart={() => pa.start(helpHere.id)}
                onPass={() => {
                  setAskAnswered((x) => [...x, `${helpHere.id}:${helpHere.seq ?? 0}`]);
                  void pa.answer(helpHere.id, "target", { used: [] });
                }}
                onUse={(use, ops) => {
                  setAskAnswered((x) => [...x, `${helpHere.id}:${helpHere.seq ?? 0}`]);
                  void pa.answer(helpHere.id, "target", { use, used: [{ id: use.id, name: use.name, said: use.said }] }).then((r) => {
                    if (typeof r === "string") return s.setToast({ id: Date.now(), text: `Not sent: ${r}`, canUndo: false });
                    // Too late (the time ran out on the way, or someone else stepped in first): nothing is spent.
                    if (!r.accepted) return s.setToast({ id: Date.now(), text: r.ask.answer?.late && r.ask.answeredBy !== "target" ? `${use.name}: too late, the time ran out. Nothing spent.` : r.ask.answer?.late ? `${use.name}: too late. Nothing spent.` : `${use.name}: someone else stepped in first. Nothing spent.`, canUndo: false });
                    if (helpHere.targetId === s.selectedId) for (const o of ops) s.act(o.type, o.payload, o.said);
                    else {
                      for (const o of ops) s.actOn(helpHere.targetId, o.type, o.payload);
                      s.setToast({ id: Date.now(), text: `${helpHere.targetName}: ${ops.map((o) => o.said).join(" ")}`, canUndo: false });
                    }
                  });
                }}
              />
            )}
            {boonHere && !here && !localDamage && !dmgHere && !helpHere && (
              <BoonPrompt
                key={boonHere.id}
                ask={boonHere}
                physical={s.sheetOf(boonHere.targetId)?.character.settings.physicalDice ?? c.settings.physicalDice ?? true}
                onPick={(boon) => {
                  setAskAnswered((x) => [...x, `${boonHere.id}:${boonHere.seq ?? 0}`]);
                  void pa.answer(boonHere.id, "target", { used: [], boon }).then((r) => {
                    if (typeof r === "string") s.setToast({ id: Date.now(), text: `Not sent: ${r}`, canUndo: false });
                    else if (!r.accepted) s.setToast({ id: Date.now(), text: "Your DM has settled it already.", canUndo: false });
                  });
                }}
              />
            )}
            {here && !localDamage && !helpHere && (
              <AskPrompt
                key={`${here.id}:${here.seq ?? 0}`}
                ask={here}
                side={side}
                {...(side === "target" && here.body.kind === "save" ? { auras: aurasFor(here) } : {})}
                skew={pa.skew}
                sheet={sheet}
                hp={`HP ${hpNow}/${sheet.hpMax.total}`}
                act={(type, payload, said) => s.act(type, payload, said ?? "Done.")}
                renderRoll={(p) => (
                  <AskRoll
                    key={p.title}
                    p={p}
                    check={p.title.startsWith("Counterspell")}
                    afterRoll={afterRollFor()}
                    physical={c.settings.physicalDice ?? true}
                    onPhysicalChange={setPhysicalDice}
                    addRoll={s.addRoll}
                  />
                )}
                onMove={(move, extra) => {
                  const key = `${here.id}:${here.seq ?? 0}`;
                  setAskAnswered((x) => [...x, key]);
                  void makeMove(here, side, move, extra).then((r) => {
                    if (!r) setAskAnswered((x) => x.filter((k) => k !== key));
                  });
                }}
              />
            )}
          </>
        );
      })()}
      {helpWait && <div className="message-banner ask-banner">⚔ {helpWait}</div>}
      {playerOwner && !FRAME && (
        <div className="dm-banner">
          <span className="dm-banner-who">
            DM · <b>{playerOwner}</b>
          </span>
          <button className="chip" onClick={() => void s.closePlayers(c.id)}>
            Close
          </button>
        </div>
      )}
      {s.account.kind === "cloud" && s.account.signedOut && (
        <button className="signin-banner" onClick={signInAgain}>
          Your sign-in has run out: changes stay on this phone. Tap to sign in again.
        </button>
      )}
      {grey > 0 && <div className="grey-veil" aria-hidden="true" style={{ backdropFilter: `grayscale(${grey})`, WebkitBackdropFilter: `grayscale(${grey})` }} />}
      {/* A glimpse doesn't make room above the name: the page doesn't jump for a moment's crest. */}
      <header className={`strip${crest && !glimpse ? " has-crest" : ""}${crest && glimpse ? " crest-glimpse" : ""}`}>
        {isDm && !FRAME && <DmBar list={dmPcs()} currentId={s.selectedId} fights={dmFights()} onPick={(id) => void pickDm(id)} onAll={openDmCharacters} />}
        <button className={`who${crest ? " has-crest" : ""}`} onClick={openRoster} aria-label={isDm ? `${c.name}. Menu` : `${c.name}. Switch character`}>
          <NameFx name={c.name} sheet={sheet} />
          {crest && !glimpse && <CrestSigil key={crestKey} spec={crest} />}
          <span className="who-class">{s.roster.find((r) => r.id === s.selectedId)?.summary}</span>
        </button>

        <div className="vitals">
          <div className={`hp-wrap${crest ? " has-crest" : ""}`}>
          {crest && <Crest key={`${crestKey}-b`} spec={crest} layer="back" />}
          <button
            className={`hp tier-${hpTier(sheet.shape ? sheet.shape.hp.current : hpNow, sheet.shape ? sheet.shape.hp.max : sheet.hpMax.total)}${hpBlinks(hpNow, sheet.hpMax.total, !!sheet.shape) ? " critical" : ""}`}
            onClick={openHp}
            aria-label={`Hit points ${hpNow} of ${sheet.hpMax.total}${c.hp.temp ? `, ${c.hp.temp} temporary` : ""}, ${HP_TIER_WORDS[hpTier(hpNow, sheet.hpMax.total)]}. Change`}
          >
            <div style={{ width: "100%" }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                <span className="hp-now">{sheet.shape ? sheet.shape.hp.current : hpNow}</span>
                <span className="hp-max">/ {sheet.shape ? sheet.shape.hp.max : sheet.hpMax.total}</span>
                {sheet.shape ? <span className="hp-temp">{sheet.shape.name}{c.hp.temp > 0 ? ` · +${c.hp.temp} temp` : ""}</span> : c.hp.temp > 0 && <span className="hp-temp">+{c.hp.temp} temp</span>}
              </div>
              <div className="hp-bar" aria-hidden="true">
                <span style={{ width: `${sheet.shape ? Math.round((sheet.shape.hp.current / sheet.shape.hp.max) * 100) : hpPct}%` }} />
              </div>
            </div>
          </button>
          {crest && <Crest key={`${crestKey}-f`} spec={crest} layer="front" />}
          </div>
          <button className="stat" onClick={() => (sheet.shape ? openShape() : open("Armor Class", <BreakdownLines b={sheet.ac} totalLabel="AC" />))}>
            <b>{sheet.shape ? sheet.shape.ac : sheet.ac.total}</b>
            <small>AC</small>
          </button>
          <button className="stat" onClick={rollInitiative}>
            <b>{formatBonus(sheet.initiative)}</b>
            <small>{sheet.initiative.advantage.length ? "Init, adv" : "Init"}</small>
          </button>
          <button
            className="stat"
            onClick={() =>
              open("Speed", () => {
                const sh = live.current.sheet!;
                return (
                  <>
                    <h2 className="sub-head">Walking</h2>
                    <BreakdownLines b={sh.speed} totalLabel="Feet" />
                    {sh.speeds.map((x) => (
                      <div key={x.mode}>
                        <h2 className="sub-head">
                          {x.mode === "fly" ? "Flying" : x.mode === "swim" ? "Swimming" : "Climbing"}
                          {x.hover ? " (hover)" : ""}
                        </h2>
                        <BreakdownLines b={x.total} totalLabel="Feet" />
                      </div>
                    ))}
                    {sh.speeds.some((x) => x.mode === "fly" && !x.hover) && <p className="note">Flying without hover: knocked prone, speed 0 or unable to move, you fall.</p>}
                  </>
                );
              })
            }
          >
            <b>{sheet.shape ? Number(/^(\d+)/.exec(sheet.shape.speed)?.[1] ?? 0) : sheet.speed.total}</b>
            <small>{sheet.speeds.length ? sheet.speeds.map((x) => `${x.mode} ${x.total.total}`).join(" · ") : "Speed"}</small>
          </button>
        </div>

        <div className="status-strip">
        <EffectChips onCondition={showCondition} effects={sheet.effects.filter((e) => {
          // Rage and Form of Dread show as switches instead; Dodge has no switch, so it shows here.
          const inst = c.effects.find((x) => x.id === e.instanceId);
          return !inst?.toggles?.length || inst.untilTurnStart;
        })} onOpen={openEffect} onAdd={openAddEffect} concentration={sheet.concentration} onConcentration={openConcentration}
          {...(s.party.some((p) => p.with.includes(c.id)) ? { onParty: openParty } : {})} />


        {sheet.featureTags.length > 0 && (
          <div className="switches" role="group" aria-label="Always-on features">
            {sheet.featureTags.map((t) => (
              <button key={t.id} className={`switch aura${t.active ? "" : " off"}${t.curse ? " curse" : ""}`} aria-pressed={t.active} onClick={() => openFeatureTag(t.id)}>
                {t.name}
                {t.active ? "" : " (off)"}
              </button>
            ))}
          </div>
        )}
        {sheet.toggles.length > 0 && (
          <div className="switches" role="group" aria-label="Active states">
            {sheet.toggles.map((t) => (
              <button
                key={t.name}
                data-feature-name={t.label}
                className="switch"
                aria-pressed={t.on}
                onClick={() => openToggle(t.name)}
              >
                {t.label}
                {(() => {
                  const r = c.effects.find((e) => e.toggles?.includes(t.name))?.rounds;
                  return t.on && r !== undefined ? ` (${r})` : "";
                })()}
              </button>
            ))}
          </div>
        )}
        </div>
      </header>

      {(tab === "sheet" || (tab === "play" && openChoices > 0)) && (
        <div className="build-bar">
          <button className={`big${openChoices ? " todo" : ""}`} onClick={openBuild}>
            {openChoices ? `${openChoices} ${openChoices === 1 ? "choice" : "choices"} to make` : "Choices"}
            <span className="sub">skills, spells, subclass, ASIs…</span>
          </button>
          {tab === "sheet" && (
            <button className="big primary" onClick={openLevelUp}>
              Level up
              <span className="sub">{sheet.level >= 20 ? `to level ${sheet.level + 1}: beyond the rules` : `to level ${sheet.level + 1}`}</span>
            </button>
          )}
        </div>
      )}

      {/* On Play: the table's homebrew items that are yours now, each a small living emblem (not in the strip, which stays small). */}
      {tab === "play" && relicsOf(c).length > 0 && (
        <div className="relic-wrap">
          <RelicStrip relics={relicsOf(c)} onOpen={(r) => (r.instanceId ? openItem(r.instanceId) : r.effectId ? (() => { const e = sheet.effects.find((x) => x.instanceId === r.effectId); if (e) openEffect(e); })() : undefined)} />
        </div>
      )}
      {tab === "play" && (
        <PlayTab
          character={c}
          sheet={sheet}
          act={s.act}
          openHp={openHp}
          openHitDie={openHitDie}
          rolls={shownRolls()}
          openRollHistory={openRollHistory}
          openSave={(ab) => openRoll(`${ABILITY_NAMES[ab]} saving throw`, sheet.saves[ab])}
          openSkill={openSkill}
          onStartCombat={startCombat}
          {...(encs.session.includes(c.id) ? { dmRuns: true } : {})}
          {...(() => {
            const e = encs.encounters.find((x) => x.order.some((o) => o.characterId === c.id));
            return e ? { encounter: e } : {};
          })()}
          prompts={prompts}
          onInitiative={rollInitiative}
          openDeathSave={openDeathSave}
          openStable={openStable}
          onDeathSavesMarked={afterDeathSave}
          openBackground={openBackground}
          openIdentity={() => open("Who you are", () => (live.current.character ? <IdentityPanel c={live.current.character} act={live.current.act} /> : null))}
          openMove={openMove}
          openCompanion={openCompanion}
          openCompanionBuilder={() => openCompanionBuilder()}
          onTimedDone={() => finishTimed()}
          onTimedInterrupt={interruptTimed}
          backup={backupCard}
          openRangersCompanion={() => openCompanionBuilder(undefined, true)}
          openShape={openShape}
          openTransform={openTransform}
          openSummonGroup={openSummonGroup}
          reg={registry}
          onEconomyMenu={openEconomyMenu}
          spendReaction={spendReaction}
          openLimited={(id) => {
            const a = live.current.sheet?.actions.find((x) => x.id === id);
            if (a) openFeature(a);
          }}
        />
      )}
      {tab === "actions" && (
        <ActionsTab
          sheet={sheet}
          open={open}
          openRoll={openRoll}
          openAttack={openAttack}
          openFeature={openFeature}
          custom={c.customActions}
          openCustom={openCustomAction}
          {...(sheet.shape
            ? {
                shapeActions: (
                  <section>
                    <button className="big wide" onClick={openShape}>
                      {sheet.shape.name}: the whole stat block
                    </button>
                    <TextList
                      title={`${sheet.shape.name}'s actions`}
                      items={sheet.shape.actions.filter((a) => !sheet.shape!.attacks.some((x) => x.name === a.name))}
                      onRoll={(t, d, ty) => openTraitRoll(`${sheet.shape!.name}: ${t}`, d, ty)}
                      recharging={c.shape?.recharge ?? []}
                      onRecharge={(name, used) => s.act("recharge", { name, used }, used ? `${name}: used, recharging.` : `${name} is ready again.`)}
                      onUse={(name, economy) =>
                        guard({ name, economy }, () => {
                          if (live.current.character?.combat) live.current.act("useEconomy", { kind: economy, amount: 1 }, `${name}: ${economy === "bonus" ? "bonus action" : economy} used.`);
                        })
                      }
                    />
                  </section>
                ),
              }
            : {})}
        />
      )}
      {tab === "spells" && <SpellsTab sheet={sheet} openSpell={openSpell} classLists={classLists} reg={registry} openSpellInfo={openSpellInfo} customSpells={c.customSpells} openCustomSpell={openCustomSpell} backup={backupNode()} bookLoaded={!!bookReport} />}
      {tab === "sheet" && <SheetTab
          sheet={sheet}
          character={c}
          // Campaign gifts and background extras are the DM's to give: a player sees only the ones they were given
          // (on this device alone, with no account, the player is their own DM).
          gifts={registry
            .list("feature")
            .filter((f) => f.source.book === "Campaign" || f.source.book === "Background extras")
            .filter((f) => canGift || c.extraFeatures.includes(f.id))
            .map((f) => ({ id: f.id, name: f.name, summary: (f as { summary?: string }).summary ?? "", have: c.extraFeatures.includes(f.id), ...(f.source.book === "Background extras" ? { background: true } : {}) }))}
          {...(canGift ? { onGift: (id: string, on: boolean) => s.act("setExtraFeature", { feature: id, on }, `${registry.find(id, "feature")?.name ?? id} ${on ? "given to" : "taken from"} ${c.name}.`) } : {})}
          openAbility={(ab) =>
            open(`${ABILITY_NAMES[ab]} score`, () =>
              live.current.character && live.current.sheet ? <AbilityAdjustPanel ab={ab} character={live.current.character} sheet={live.current.sheet} act={live.current.act} race={raceInfo(live.current.character)} onCheck={() => live.current.sheet && openRoll(`${ABILITY_NAMES[ab]} check`, live.current.sheet.abilityChecks[ab], undefined, { check: true })} /> : null,
            )
          }
          open={open}
          openRoll={openRoll} openTrait={openTrait} openSkill={openSkill} openTool={openTool} openAddExtra={openAddExtra} openExtra={openExtra}
          openDefenses={() => open("Defenses", () => (live.current.character && live.current.sheet ? <DefensesPanel c={live.current.character} sheet={live.current.sheet} reg={registry} act={live.current.act} /> : null))}
          openProficiencies={() => open("Proficiencies", () => (live.current.sheet ? <ProficienciesPanel sheet={live.current.sheet} act={live.current.act} /> : null))}
          onOptional={(id, on) => live.current.act("setOptionalFeature", { feature: id, on }, `${registry.find(id, "feature")?.name ?? id} ${on ? "on" : "off"}.`)}
          onOptionalBoth={(id, both) => live.current.act("setOptionalFeature", { feature: id, on: true, both }, both ? `${registry.find(id, "feature")?.name ?? id}: both kept.` : `${registry.find(id, "feature")?.name ?? id} only.`)}
          onOptionalAll={(ids, on) => live.current.act("setOptionalFeature", { feature: ids[0], on, also: ids.slice(1) }, `Tasha's optional features ${on ? "on" : "off"}.`)}
          openCrit={() => open("Critical hit", () => (live.current.character && live.current.sheet ? <CritPanel character={live.current.character} sheet={live.current.sheet} act={live.current.act} /> : null))}
          openPb={() => open("Proficiency bonus", () => (live.current.character && live.current.sheet ? <PbPanel character={live.current.character} sheet={live.current.sheet} act={live.current.act} /> : null))}
          openAdjust={(k) => open(k === "save" ? "Saving throws: bonus or penalty" : k === "skill" ? "Skills: bonus or penalty" : "Passive senses: bonus or penalty", () => (live.current.character ? <RollAdjustPanel kind={k} c={live.current.character} act={live.current.act} /> : null))} />}
      {tab === "sheet" && isDm && <div className="sheet-looks"><TokenLooks key={c.id} of={c.id} whens={["Bloodied", "Down", ...registry.list("effect").filter((e) => e.id.startsWith("condition:")).map((e) => e.name), ...(sheet.shape ? [sheet.shape.name] : []), ...sheet.actions.filter((a) => a.toggles.length || a.duration || a.untilTurnStart).map((a) => a.name), ...sheet.toggles.map((x) => x.label), ...sheet.effects.map((e) => e.name), ...sheet.spells.map((x) => x.name).sort((a, b) => a.localeCompare(b))]} /></div>}
      {tab === "story" && (
        <BackstoryTab
          key={c.id}
          c={c}
          act={s.act}
          recaps={recapNotes(recaps.campaigns, c.id)}
          unread={recaps.unread}
          dm={isDm}
          {...(isDm && campOf(c.id) ? { camp: campOf(c.id)! } : {})}
          openNote={openNote}
          editRecap={editRecap}
          {...(noteEdit ? { editAsked: noteEdit } : {})}
          onSaid={(text) => s.setToast({ id: Date.now(), text, canUndo: false })}
        />
      )}
      {tab === "inventory" && (
        <InventoryTab character={c} registry={withCustom(registry, c)} openItem={openItem} openAdd={openAdd} openCoin={openCoin} sheet={sheet} act={s.act} />
      )}

      <nav className="tabs" aria-label="Sections">
        <div className="tabs-inner">
          {TABS.map((t) => (
            <button key={t.id} className="tab" aria-current={tab === t.id ? "page" : undefined} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      </nav>

      {parked.length > 0 && (
        <div className="damage-bubbles">
          {parked.map((k) => (
            <div key={k.id} className="damage-bubble">
              <button className="damage-bubble-open" onClick={() => reopenParked(k.id)} aria-label={`${k.title}: roll the damage`}>
                <span className="damage-bubble-icon" aria-hidden="true">
                  🗡
                </span>
                <span className="damage-bubble-text">
                  {k.title}
                  <small>{!k.resume.hit ? `Rolled${k.resume.against ? ` against ${k.resume.against}` : ""}: hit or miss?` : k.resume.crit ? "Critical hit: roll the damage" : "Hit: roll the damage"}</small>
                </span>
              </button>
              <button className="damage-bubble-x" aria-label={`Dismiss ${k.title}'s damage`} onClick={() => setParked((was) => was.filter((x) => x.id !== k.id))}>
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      {!FRAME && s.account.kind === "cloud" && <MessageBubble unread={inbox.unread} {...newestLine(inbox, deviceReaders(), isDm)} onOpen={openMessages} />}
      {!FRAME && isDm && panel?.title !== "Combat" && <CombatBubble encounters={encs.encounters} onOpen={openCombat} />}
      {!FRAME && isDm && panel?.title !== "Combat" && <DmAlerts ma={ma} onCombat={openCombat} onMonster={openMonster} />}

      {panel && (
        <BottomSheet title={panel.title} onClose={back} {...(panels.length > 1 ? { onBack: back } : {})}>
          <AttackResumeContext.Provider value={slotFor(panel)}>{typeof panel.body === "function" ? panel.body() : panel.body}</AttackResumeContext.Provider>
        </BottomSheet>
      )}

      {s.toast && (
        <SwipeAway className="toast" key={s.toast.id} onDismiss={() => s.setToast(null)}>
          <p>{s.toast.text}</p>
          {s.toast.canUndo && s.canUndo && <button onClick={s.undo}>Undo</button>}
        </SwipeAway>
      )}
    </div>
    </ConditionLinks.Provider>
  );
}

/** What to do while concentrating: check after damage, or end it. */
function ConcentrationPanel({
  onCheck,
  onEnd,
  onDamage,
  damageLabel,
  timer,
  adjust,
}: {
  onCheck: (dc: number) => void;
  onEnd: () => void;
  onDamage?: () => void;
  damageLabel?: string;
  timer: string;
  adjust?: (dir: 1 | -1) => void;
}) {
  const [dc, setDc] = useState(10);
  return (
    <>
      {timer && (
        <div className="row timer-row">
          <div className="row-main row-title">{timer}</div>
          {adjust && (
            <div className="stepper">
              <button aria-label="Less time" onClick={() => adjust(-1)}>
                −
              </button>
              <button aria-label="More time" onClick={() => adjust(1)}>
                +
              </button>
            </div>
          )}
        </div>
      )}
      {onDamage && (
        <button className="big primary wide" style={{ marginBottom: 12 }} onClick={onDamage}>
          {damageLabel}
          <span className="sub">its ongoing damage, this turn</span>
        </button>
      )}
      <p className="note">When you take damage, make a Constitution save: DC 10 or half the damage, whichever is higher. The app asks for it on its own when you enter damage.</p>
      <div className="group">
        <div className="row">
          <div className="row-main row-title">DC</div>
          <div className="stepper">
            <button aria-label="Lower DC" onClick={() => setDc(Math.max(10, dc - 1))}>−</button>
            <span>{dc}</span>
            <button aria-label="Raise DC" onClick={() => setDc(dc + 1)}>+</button>
          </div>
        </div>
      </div>
      <button className="big wide" style={{ marginTop: 10 }} onClick={() => onCheck(dc)}>
        Concentration check
      </button>
      <button className="big damage wide" style={{ marginTop: 10 }} onClick={onEnd}>
        End concentration
      </button>
    </>
  );
}

/**
 * The 3D dice's colour on this device: your class's (the one you have the most
 * levels in), or one you pick, which wins until you switch back. Damage dice
 * always take their damage type's colour.
 */
const hoursText = (m: number) => (m >= 60 ? `${+(m / 60).toFixed(1)} hour${m === 60 ? "" : "s"}` : `${m} minute${m === 1 ? "" : "s"}`);

/** A casting that takes time: how long, before anything is spent; cast it now (the time passes) or start it and finish later. */
function TimedPanel({ name, minutes, inCombat, ritual, fast, onNow, onLater, onCancel }: { name: string; minutes: number; inCombat: boolean; ritual: boolean; fast?: boolean; onNow: () => void; onLater: () => void; onCancel: () => void }) {
  return (
    <>
      <p className="question">
        {name} takes {hoursText(minutes)}.
      </p>
      <p className="note">
        {ritual ? "As a ritual: its casting time plus 10 minutes, and no slot. " : fast ? "As a ritual at its normal casting time (Awakened Spellbook): no slot, and that once-per-long-rest use is spent when it's done. " : "The slot is spent when the casting is done, not now. "}
        It takes effect when the casting ends; if it's interrupted, nothing is spent.
      </p>
      {inCombat && <p className="warn">You're in combat: that's {minutes * 10} rounds. Finishing it moves every timer on by that much.</p>}
      <div className="big-actions">
        <button className="big primary" onClick={onNow}>
          Cast it now
          <span className="sub">{hoursText(minutes)} {minutes === 1 || minutes === 60 ? "passes" : "pass"}</span>
        </button>
        <button className="big" onClick={onLater}>
          Start it
          <span className="sub">finish it later on Play</span>
        </button>
      </div>
      <button className="link" onClick={onCancel}>
        Back
      </button>
    </>
  );
}

/** How many minutes passed before it was broken off (0: none). */
function InterruptPanel({ name, max, onDone }: { name: string; max: number; onDone: (minutes: number) => void }) {
  const [m, setM] = useState(0);
  return (
    <>
      <p className="question">{name}: interrupted.</p>
      <p className="note">Nothing is cast and no slot is spent. How many minutes had passed (they count for your other timers)?</p>
      <NumberStep label="Minutes passed" value={m} min={0} max={max} onChange={setM} />
      <button className="big primary wide" onClick={() => onDone(m)}>
        Interrupted
      </button>
    </>
  );
}

/** The phone's flashlight for light spells: per device, off until switched on, tested when switched on. */
function FlashSetting() {
  const [on, setOn] = useState(flashEnabled());
  const [msg, setMsg] = useState("");
  return (
    <>
      <label className="row check" style={{ marginTop: 12 }}>
        <input
          type="checkbox"
          checked={on}
          onChange={async () => {
            if (on) {
              setFlashEnabled(false);
              setOn(false);
              setMsg("");
              return;
            }
            setMsg("Testing the flashlight…");
            const works = await flashTorch(0);
            setFlashEnabled(works);
            setOn(works);
            setMsg(works ? "On: light spells blink the flashlight, once per spell level." : "This phone's browser can't control the flashlight (iPhones don't allow it; Chrome on Android does).");
          }}
        />
        <div className="row-main">
          <div className="row-title">Flash my phone's light for light spells</div>
          <div className="row-sub">Light, Create Bonfire, Daylight, Charm of Sunlight, Sacred Weapon, a Flame Tongue igniting… A cantrip flashes once; other spells blink once per level.</div>
        </div>
      </label>
      {msg && <p className="note">{msg}</p>}
    </>
  );
}

/** No characters yet: make one, or bring one in from a file. */
interface DeletedEntry {
  id: string;
  name: string;
  summary: string;
  deletedAt: number;
}

/** Deleted characters, newest first: restore one as it was, or remove it for good. */
function DeletedPanel({ list, restore, purge }: { list: DeletedEntry[]; restore: (id: string) => void | Promise<void>; purge: (id: string) => void | Promise<void> }) {
  const [sure, setSure] = useState<string | null>(null);
  if (!list.length) return <p className="note">No deleted characters.</p>;
  return (
    <>
      <p className="note">Deleted characters keep everything they had: changes, rolls and history.</p>
      <div className="group">
        {list.map((d) => (
          <div className="row" key={d.id}>
            <div className="row-main">
              <div className="row-title">{d.name}</div>
              <div className="row-sub">
                {d.summary ? `${d.summary} · ` : ""}deleted {new Date(d.deletedAt).toLocaleDateString()}
              </div>
            </div>
            <button className="chip" onClick={() => void restore(d.id)}>
              Restore
            </button>
            {sure === d.id ? (
              <button className="chip danger-text" onClick={() => void purge(d.id)}>
                Sure? Delete for good
              </button>
            ) : (
              <button className="chip" aria-label={`Delete ${d.name} for good`} onClick={() => setSure(d.id)}>
                ✕
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

/** The character's race and its fixed increases, for moving them (Customizing Your Origin). */
function raceInfo(c: Character): { name: string; fixed: Partial<Record<Ability, number>> } | undefined {
  const r = withCustom(registry, c).find(c.race, "race");
  return r ? { name: r.name, fixed: r.grant?.abilityBonuses ?? {} } : undefined;
}

/** O1: the newest unread message in a line, for its bubble (a language nobody here reads stays unread). */
function newestLine(inbox: Inbox, readers: Parameters<typeof reading>[1], isDm: boolean): { newest?: { id: string; text: string } } {
  const m = inbox.newest;
  if (!m) return {};
  const r = reading(m, readers, isDm);
  return { newest: { id: String(m.id), text: `${m.fromDm ? "Your DM" : m.player}: ${(r.read ? m.body : r.text).split("\n")[0]!.slice(0, 90)}` } };
}

function Welcome({
  create,
  readImport,
  deleted,
  restore,
  purge,
  account,
  sync,
  openCharacter,
  inbox,
  dmSend,
  dmTools,
  readers,
  encounters,
  ma,
  dmPcs,
  dmFights,
}: {
  /** N1: the DM's characters, by campaign: opened from here. */
  dmPcs: () => DmPc[];
  dmFights: () => DmFight[];
  /** L1: a legendary creature to ask (the bubble says so). */
  /** P1: the monsters' asks, followed by the app. */
  ma: MonsterAsks;
  /** V1: the combats running (the DM's): a bubble opens the Combat section. */
  encounters: Encounter[];
  dmTools: DmTools;
  /** This device's characters, for reading messages in a language. */
  readers: Reader[];
  inbox: Inbox;
  dmSend: Parameters<typeof DmSend>[0]["send"];
  sync: () => Promise<void>;
  openCharacter: (id: string) => Promise<string | undefined>;
  account: Account;
  create: (c: Character, label?: string) => Promise<boolean>;
  readImport: (text: string) => { character?: Character; error?: string };
  deleted: DeletedEntry[];
  restore: (id: string) => Promise<void>;
  purge: (id: string) => Promise<void>;
}) {
  // The DM's Combat page polls only while it's open.
  const [combatOpen, setCombatOpen] = useState(false);
  const [combatAt, setCombatAt] = useState<{ enc: string; key: string }>();
  const showCombat = (at?: { enc: string; key: string }) => {
    const d = combatBox.current;
    if (!d) return;
    setCombatAt(at);
    d.open = true;
    setCombatOpen(true);
    d.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const combatBox = useRef<HTMLDetailsElement>(null);
  const messageBox = useRef<HTMLDetailsElement>(null);
  const [making, setMaking] = useState(false);
  /** The send panel reads the characters and campaigns afresh each time it's opened. */
  const [sendKey, setSendKey] = useState(0);
  const [msg, setMsg] = useState("");
  const [openErr, setOpenErr] = useState("");
  const theirs = account.kind === "cloud" && account.me.admin ? dmPcs() : [];
  return (
    <main style={{ padding: 16 }}>
      {/* A Sending's words float in here too (the DM with no characters of their own). */}
      <FxLayer school={() => undefined} />
      {theirs.length > 0 && !making && (
        <>
          <h2>Your players' characters</h2>
          {openErr && <p className="note danger-text">{openErr}</p>}
          <DmCharacters list={theirs} currentId={null} fights={dmFights()} onPick={(id) => void openCharacter(id).then((e) => setOpenErr(e ?? ""))} />
        </>
      )}
      <h2>Your characters</h2>
      {making ? (
        <NewCharacterPanel reg={registry} onCreate={(input) => void create(newCharacter({ ...input, id: crypto.randomUUID() }, registry))} />
      ) : (
        <>
          <p className="note">{account.kind === "cloud" ? "No characters on your account yet." : deleted.length ? "No characters here right now." : "No characters on this device yet."}</p>
          {account.kind === "cloud" && <AccountLine account={account} />}
          {account.kind === "cloud" && (
            <details ref={messageBox} style={{ marginTop: 8 }}>
              <summary className="big">Messages{inbox.unread ? ` (${inbox.unread} new)` : ""}</summary>
              {/* Read again when something new arrives. */}
              {account.me.admin ? <DmMessages key={inbox.threads.map((t) => `${t.player}:${t.count}`).join("|")} onChange={() => void inbox.refresh()} /> : <PlayerMessages key={inbox.messages.length} readers={readers} onChange={() => void inbox.refresh()} />}
            </details>
          )}
          {account.kind === "cloud" && account.me.admin && (
            <details ref={combatBox} style={{ marginTop: 8 }} onToggle={(e) => setCombatOpen((e.currentTarget as HTMLDetailsElement).open)}>
              <summary className="big">⚔ Combat</summary>
              {combatOpen && <DmCombat key={combatAt?.key ?? ""} {...(combatAt ? { start: combatAt } : {})} ma={ma} tools={dmTools} openSheet={openCharacter} send={dmSend} pc={(id) => theirs.find((p) => p.id === id)} />}
            </details>
          )}
          {account.kind === "cloud" && account.me.admin && (
            <details style={{ marginTop: 8 }} onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setSendKey((k) => k + 1)}>
              <summary className="big">DM: send spells, effects, damage</summary>
              <DmSend key={sendKey} send={dmSend} />
            </details>
          )}
          {account.kind === "cloud" && account.me.admin && (
            <details style={{ marginTop: 8 }}>
              <summary className="big">Admin: players and characters</summary>
              <AdminPanel sync={sync} openCharacter={openCharacter} />
            </details>
          )}
          {account.kind === "cloud" && account.me.admin && (
            <details style={{ marginTop: 8 }}>
              <summary className="big">Monsters: Bestiary and your own</summary>
              <Monsters />
            </details>
          )}
          <div className="big-actions">
            <button className="big primary" onClick={() => setMaking(true)}>
              New character
            </button>
            <label className="big file-button">
              Import a file
              <input
                type="file"
                accept=".json,application/json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const res = readImport(await f.text());
                  if (res.character) await create(res.character, `${res.character.name} imported.`);
                  else setMsg(res.error ?? "");
                }}
              />
            </label>
          </div>
          {msg && <p className="note danger-text">{msg}</p>}
          {/* Before the first character too: the book's races, backgrounds and spells are needed to make one. */}
          <details style={{ marginTop: 12 }}>
            <summary className="big">Book text{bookReport ? " (loaded)" : ""}</summary>
            <BooksPanel report={bookReport} />
          </details>
          {deleted.length > 0 && (
            <>
              <h3 style={{ marginTop: 24 }}>Deleted characters</h3>
              <DeletedPanel list={deleted} restore={restore} purge={purge} />
            </>
          )}
        </>
      )}
      {account.kind === "cloud" && (
        <MessageBubble
          unread={inbox.unread}
          {...newestLine(inbox, readers, account.me.admin)}
          onOpen={() => {
            setMaking(false);
            // Drawn first, when a new character was being made.
            setTimeout(() => {
              const d = messageBox.current;
              if (!d) return;
              d.open = true;
              d.scrollIntoView({ behavior: "smooth", block: "start" });
            }, 0);
          }}
        />
      )}
      {!combatOpen && <CombatBubble encounters={encounters} onOpen={() => showCombat()} />}
      {!combatOpen && account.kind === "cloud" && account.me.admin && <DmAlerts ma={ma} onCombat={() => showCombat()} onMonster={(enc, key) => showCombat({ enc, key })} />}
    </main>
  );
}

/** A Hit Die: tap the face, or let the app roll. With Song of Rest, a tick-box for the bard's extra die. */
function HitDieEntry({ sides, con, songSides, beacon, times, left = 1, onSpend, onRoll }: { sides: number; con: string; songSides: number; beacon?: string; times?: { value: number; label: string }; left?: number; onSpend: (rolls: number[], withSong: boolean) => void; onRoll: (withSong: boolean, count: number) => void }) {
  const [song, setSong] = useState(false);
  // Several at once (a short rest): how many, then each die's face (or the app rolls them all).
  const [count, setCount] = useState(1);
  const [faces, setFaces] = useState<number[]>([]);
  const tap = (n: number) => {
    const next = [...faces, n];
    if (next.length >= count) {
      setFaces([]);
      onSpend(next, song);
    } else setFaces(next);
  };
  return (
    <>
      {left > 1 && (
        <div className="group">
          <NumberStep
            label="How many Hit Dice"
            sub={`${left} d${sides} left`}
            value={count}
            min={1}
            max={left}
            onChange={(n) => {
              setCount(n);
              setFaces((f) => f.slice(0, Math.max(0, n - 1)));
            }}
          />
        </div>
      )}
      <p className="note">
        {count > 1 ? `Tap each die you rolled (${faces.length} of ${count}${faces.length ? `: ${faces.join(", ")}` : ""}), or let the app roll them.` : "Tap what you rolled, or let the app roll."} Constitution {con} is added to each.
      </p>
      {beacon && <p className="note beacon-text">{beacon}: the die counts as {sides}, whatever it shows.</p>}
      {times && <p className="note">{times.label}: the hit points it gives are ×{times.value}.</p>}
      {songSides > 0 && (
        <label className="row check" style={{ padding: "8px 0" }}>
          <input type="checkbox" checked={song} onChange={() => setSong(!song)} />
          <div className="row-main">
            <div className="row-title">Song of Rest: 1d{songSides} more</div>
            <div className="row-sub">At the end of a short rest in which you spent Hit Dice, once.</div>
          </div>
        </label>
      )}
      <div className="keys" style={{ gridTemplateColumns: "repeat(4, 1fr)", marginTop: 10 }}>
        {Array.from({ length: sides }, (_, i) => (
          <button key={i} className="key" onClick={() => tap(i + 1)}>
            {i + 1}
          </button>
        ))}
      </div>
      {faces.length > 0 && (
        <button className="link" onClick={() => setFaces(faces.slice(0, -1))}>
          Undo the last die
        </button>
      )}
      <button className="big" style={{ width: "100%", marginTop: 10 }} onClick={() => onRoll(song, count)}>
        {count > 1 ? `Roll ${count}d${sides} for me` : "Roll for me"}
      </button>
    </>
  );
}

/** Pick the creature trapped in the Iron Flask: search the app's creatures, or type one that isn't there. */
function FlaskTrap({ reg, holding, onPick }: { reg: typeof registry; holding?: string | undefined; onPick: (holds: { creature?: string; name: string }) => void }) {
  const [q, setQ] = useState("");
  const [own, setOwn] = useState("");
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const all = reg.list("creature");
  const shown = words.length ? all.filter((d) => words.every((w) => `${d.name} ${d.type}`.toLowerCase().includes(w))).slice(0, 40) : [];
  return (
    <>
      <p className="note">Aim it at a creature within 60 ft that isn't from this plane: it makes a DC 17 Wisdom save. On a failure, it's trapped. Pick which.</p>
      {holding && <p className="note warn">It already holds {holding}: it holds one creature at a time, so trapping another replaces it.</p>}
      <input className="search" type="search" placeholder="Search creatures (name or type)" value={q} onChange={(e) => setQ(e.target.value)} />
      {shown.length > 0 && (
        <div className="group">
          {shown.map((d) => (
            <button key={d.id} className="row" onClick={() => onPick({ creature: d.id, name: d.name })}>
              <div className="row-main">
                <div className="row-title">{d.name}</div>
                <div className="row-sub">
                  {d.size} {d.type} · CR {d.cr < 1 && d.cr > 0 ? `1/${Math.round(1 / d.cr)}` : d.cr}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
      {words.length > 0 && !shown.length && <p className="note">No creature in the app matches “{q.trim()}”.</p>}
      <p className="sub-head">Not on the list (a homebrew creature)</p>
      <div className="entry">
        <input className="search" placeholder="Its name" value={own} maxLength={80} onChange={(e) => setOwn(e.target.value)} />
        <button className="big" disabled={!own.trim()} onClick={() => onPick({ name: own.trim() })}>
          Trap it
        </button>
      </div>
    </>
  );
}

/**
 * A long rest: how long it took (4 hours for a trance or a Reborn's rest, 8 otherwise, or what you type), and whether the
 * calendar also moves on a day. A second long rest within 24 hours is warned, never refused.
 */
function LongRestPanel({ hours, why, tooSoon, campaignClock, onCancel, onRest }: { hours: number; why?: string; tooSoon: boolean; campaignClock?: boolean; onCancel: () => void; onRest: (minutes: number, addDay: boolean) => void }) {
  const [h, setH] = useState<number | "other">(hours);
  const [other, setOther] = useState("");
  const [addDay, setAddDay] = useState(!campaignClock);
  const chosen = h === "other" ? Number(other) : h;
  return (
    <>
      <p className="note">Full HP, spell slots, features and half your Hit Dice come back. Are you still alive after the rest?</p>
      {tooSoon && <p className="over-banner" role="alert">Your last long rest ended less than 24 hours ago: a character benefits from only one long rest in 24 hours. Fine if your DM agrees.</p>}
      <p className="sub-head">How long did it take?</p>
      <div className="types wrap" role="radiogroup" aria-label="Hours">
        {[4, 8].map((n) => (
          <button key={n} className="switch" role="radio" aria-checked={h === n} aria-pressed={h === n} onClick={() => setH(n)}>
            {n} hours{n === hours && why ? ` (${why})` : ""}
          </button>
        ))}
        <button className="switch" role="radio" aria-checked={h === "other"} aria-pressed={h === "other"} onClick={() => setH("other")}>
          Other
        </button>
      </div>
      {h === "other" && <input className="search" inputMode="numeric" placeholder="Hours" value={other} onChange={(e) => setOther(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))} aria-label="Hours the rest took" />}
      {campaignClock ? (
        <p className="note">Your DM keeps this campaign's date: the rest doesn't move it.</p>
      ) : (
        <label className="row check" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={addDay} onChange={() => setAddDay(!addDay)} />
          <div className="row-main">
            <div className="row-title">A new day: add a day to the calendar</div>
            <div className="row-sub">On top of the hours of the rest (the date moves on by one)</div>
          </div>
        </label>
      )}
      <div className="confirm">
        <button className="big" onClick={onCancel}>
          Not yet, cancel
        </button>
        <button className="big primary" disabled={!chosen} onClick={() => onRest(chosen * 60, addDay)}>
          Finish the long rest
        </button>
      </div>
    </>
  );
}

/** How many uses or points are left, typed or stepped, then saved (Lay on Hands' pool, Ki, Sorcery Points). */
function LeftEntry({ name, left, max, onSave }: { name: string; left: number; max: number; onSave: (n: number) => void }) {
  const [n, setN] = useState(left);
  return (
    <>
      <div className="group">
        <NumberStep label={`${name} left`} sub={`of ${max}`} value={n} min={0} max={max} onChange={setN} />
      </div>
      {/* Bigger pools (Lay on Hands, Sorcery Points, Ki): five at a time too. */}
      {max >= 10 && (
        <div className="big-actions step5" style={{ marginTop: 8 }}>
          <button className="big" disabled={n <= 0} onClick={() => setN(Math.max(0, n - 5))}>
            −5
          </button>
          <button className="big" disabled={n >= max} onClick={() => setN(Math.min(max, n + 5))}>
            +5
          </button>
        </div>
      )}
      <button className="big primary wide" style={{ marginTop: 10 }} disabled={n === left} onClick={() => onSave(n)}>
        {n === left ? `${left} of ${max} left` : `Set to ${n} of ${max}`}
      </button>
    </>
  );
}

/** A typed total (your own dice): digits and OK. */
function TotalPad({ onDone }: { onDone: (n: number) => void }) {
  const [v, setV] = useState("");
  return (
    <label className="entry">
      <span>Total of your dice</span>
      <input inputMode="numeric" pattern="[0-9]*" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, "").slice(0, 3))} />
      <button className="big" disabled={!v} onClick={() => onDone(Number(v))}>
        OK
      </button>
    </label>
  );
}

/**
 * After an attack with a weapon that shoots ammunition (when it's tracked): count one shot? Always asked, never assumed.
 * With several kinds, the one ticked on the roll; with none, a warning.
 */
/** Whistle of the Ashen Gale: after a save, did it succeed against a spell or magical effect? Yes: the whispering wind. */
function WhistleAsk({ act, action }: { act: (type: OperationType, payload: unknown, label: string) => unknown; action: ActionResult }) {
  const [answer, setAnswer] = useState<"yes" | "no" | null>(null);
  if (answer === "yes") return <p className="note">The whispering wind: every speed +{"10 × proficiency bonus"} until the end of your next turn.</p>;
  if (answer === "no") return null;
  return (
    <div className="ammo-ask">
      <p className="sub-head small">Whistle of the Ashen Gale: did you succeed on this save, and was it against a spell or a magical effect?</p>
      <div className="big-actions">
        <button
          className="big primary"
          onClick={() => {
            act("useAction", { action: action.id }, "Whistle of the Ashen Gale: the whispering wind rises. Every speed +10 × your proficiency bonus until the end of your next turn.");
            setAnswer("yes");
          }}
        >
          Yes: the whispering wind
        </button>
        <button className="big" onClick={() => setAnswer("no")}>
          No
        </button>
      </div>
    </div>
  );
}

/** A die used on a roll that still failed comes back (Unfailing Inspiration): asked after the d20. */
function KeepAsk({ e, act }: { e: EffectResult; act: (type: OperationType, payload: unknown, label: string) => unknown }) {
  const [kept, setKept] = useState(false);
  if (kept) return <p className="note">{e.keepIfFails}: the die is back.</p>;
  return (
    <div className="ammo-ask">
      <p className="sub-head small">{e.keepIfFails}: did the roll still fail?</p>
      <button
        className="big wide"
        onClick={() => {
          act(
            "addEffect",
            { instanceId: crypto.randomUUID(), effect: e.id, ...(e.choice?.value ? { choice: e.choice.value } : {}), ...(e.minutes ? { minutes: e.minutes } : {}) },
            `${e.keepIfFails}: the roll still failed, the ${e.choice?.value ?? ""} die is kept.`.replace("  ", " "),
          );
          setKept(true);
        }}
      >
        It still failed: keep the die
      </button>
    </div>
  );
}

function AmmoAsk({ attack, enabled, act }: { attack: WeaponAttack; enabled: string[]; act: (type: OperationType, payload: unknown, label: string) => unknown }) {
  const [answered, setAnswered] = useState<"yes" | "no" | null>(null);
  const kinds = attack.ammo ?? [];
  const picked = attack.attack.suggestions.find((s) => s.ammo && enabled.includes(s.label));
  const inst = picked ? kinds.find((k) => k.instanceId === picked.ammo) : kinds.length === 1 ? kinds[0] : undefined;
  if (!kinds.length) return <p className="warn">No ammunition for the {attack.name} in your inventory.</p>;
  if (!inst) return <p className="warn">Which ammunition? Tick it on the roll to count it.</p>;
  if (answered) return <p className="note">{answered === "yes" ? `One ${inst.name.replace(/s$/, "")} counted.` : "Not counted."}</p>;
  return (
    <div className="ammo-ask">
      <p className="sub-head small">Count one {inst.name.replace(/s$/, "").toLowerCase()} shot? ({inst.quantity} left)</p>
      <div className="big-actions">
        <button
          className="big primary"
          onClick={() => {
            act("useAmmo", { instanceId: inst.instanceId }, `${inst.name}: one shot.`);
            setAnswered("yes");
          }}
        >
          Yes, count it
        </button>
        <button className="big" onClick={() => setAnswered("no")}>
          No
        </button>
      </div>
    </div>
  );
}

/** Features for several creatures at once, and how many: a number, or "con" (your Constitution modifier, at least 1). */
/**
 * What a save spell's damage does besides the hit points (Harm: it can't take them below 1, and on a failed save
 * their hit point maximum drops by the necrotic damage taken for an hour, a disease).
 */
const SAVE_DAMAGE_RULES: Record<string, Pick<AskSave, "floor" | "maxHpCut">> = {
  "spell:harm": { floor: 1, maxHpCut: { name: "Harm", minutes: 60, disease: true } },
};
/** The rules with who cast it (named on the effect that lowers the maximum). */
function withCaster(r: Pick<AskSave, "floor" | "maxHpCut"> | undefined, caster?: string): Pick<AskSave, "floor" | "maxHpCut"> {
  if (!r) return {};
  return { ...r, ...(r.maxHpCut && caster ? { maxHpCut: { ...r.maxHpCut, from: `${caster}'s ${r.maxHpCut.name}` } } : {}) };
}
/**
 * Spells that bring a party member back: from the dead (Revivify: 1 HP; Raise Dead: 1 HP and the −4; Resurrection:
 * all their HP and the −4; True Resurrection, Reincarnate: all of them), or stable at 0 HP (Spare the Dying).
 */
const REVIVE: Record<string, { stabilize?: true; hp?: number; full?: true; penalty?: true; note: string }> = {
  "spell:revivify": { hp: 1, note: "dead for no longer than 1 minute" },
  "spell:raise-dead": { hp: 1, penalty: true, note: "dead for no longer than 10 days" },
  "spell:resurrection": { full: true, penalty: true, note: "dead for no longer than a century" },
  "spell:true-resurrection": { full: true, note: "dead for no longer than 200 years" },
  "spell:reincarnate": { full: true, note: "a new body; your DM rolls what it is" },
  "spell:spare-the-dying": { stabilize: true, note: "at 0 hit points and not yet stable" },
};
const MULTI_TARGET: Record<string, number | "con"> = { "celestial-resilience": 5, "call-the-hunt": "con" };

/** Features whose text has a save that's yours, not someone else's (a shard's burden, the Dodge action). */
const NOT_ON_OTHERS = new Set(["shard-burden", "common-dodge", "patient-defense", "potion-poison-turn"]);

/** Spells whose effect is named apart from them (the spell's own id would put it on the caster). */
const SPELL_EFFECT_ALIAS: Record<string, string> = { "spell:bestow-curse": "effect:bestow-cursed" };

/** The roll on an ask (a save, Counterspell's check): the usual roll, and what finally counts once Bless or Lucky changed it. */
function AskRoll({ p, check, afterRoll, physical, onPhysicalChange, addRoll }: { p: AskRollProps; check?: boolean; afterRoll: AfterRollOption[]; physical: boolean; onPhysicalChange: (v: boolean) => void; addRoll: (r: RollRecord) => void }) {
  const last = useRef<RollRecord | undefined>(undefined);
  useEffect(() => {
    const h = (e: Event) => {
      const r = (e as CustomEvent<RollRecord>).detail;
      if (last.current?.id === r.id) last.current = r;
    };
    window.addEventListener("dnd-roll-update", h);
    return () => window.removeEventListener("dnd-roll-update", h);
  }, []);
  return (
    <Composer
      title={p.title}
      base={p.base as ComposerBase}
      dc={p.dc}
      dcLabel={p.dcLabel}
      {...(check ? { checkRoll: true } : { saveRoll: true })}
      afterRoll={afterRoll}
      physical={physical}
      onPhysicalChange={onPhysicalChange}
      onRolled={(r) => {
        last.current = r;
        addRoll(r);
      }}
      onCheck={(passed) => p.onDone(last.current, passed)}
    />
  );
}

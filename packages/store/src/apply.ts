import { HybridClock } from "./clock.js";
import { Character, CombatState, type ChoiceDef, type Operation, type ValueExpr } from "@dnd/schema";
import { NO_TURN_USED, alreadyOwned, componentCount, withCustom, customCompanionId, customItemId, customSpellId, FLEX_COST, castingEconomy, derive, distantRange, extendedTimer, metamagicCost, metamagicName, metamagicTooMany, METAMAGIC_POOLS, timerText, evalFlat, levelGains, defenseCovers, damageAfterDefenses, materialNeed, multiclassIssues, shapeIssues, summonBlock, summonHpBonus, type ContentRegistry } from "@dnd/engine";

/** Effects a summoned creature holds with its own concentration (Barkskin on itself) end with it. */
function dropSummonConcentration(x: Character["summons"][number], spell: string) {
  const name = spell.toLowerCase();
  x.effects = (x.effects ?? []).filter((e) => !(e.effect.replace(/^[a-z]+:/, "").replace(/-/g, " ") === name.replace(/[^a-z ]/g, "").replace(/\s+/g, " ")));
}

/** A number from an expression, or 0 when it can't be worked out here. */
const evalFlatSafe = (v: ValueExpr, ctx: Parameters<typeof evalFlat>[1]): number => {
  try {
    return evalFlat(v, ctx);
  } catch {
    return 0;
  }
};

/** Short rests allowed between long rests (the table's rule). */
export const SHORT_RESTS = 3;

/** Something the player should do next, e.g. roll a concentration check. */
/** A follow-up the app should open: a concentration save (yours, or a summoned creature's when `summon` is set). */
/** A question for the player: a concentration save, or news of instant death (`reason`). */
/** `grave`: Strength of the Grave could save you from this drop to 0 (DC in `dc`); asked before damage is recorded. */
export type Prompt = { kind: "concentration" | "dead" | "grave" | "rage" | "stable" | "ammo"; dc: number; spell: string; summon?: string; reason?: string };

/** The effect a stable character at 0 HP carries: its minutes count down to 1 HP. */
export const STABLE_EFFECT = "other:stable";
/** Back from the dead (Raise Dead, Resurrection): −1 a level, one level less after each long rest. */
export const RETURNED_EFFECT = "other:returned-from-death";
export const SURPRISED_EFFECT = "effect:surprised";

/** What changed, in words the UI can show as a toast or reminder. */
export interface ApplyResult {
  character: Character;
  notes: string[];
  prompts: Prompt[];
}

/** Ends concentration and every effect that depended on it. */
function endConcentration(c: Character, notes: string[], why: string) {
  if (!c.concentration) return;
  notes.push(`${why} Concentration on ${c.concentration.name} ended.`);
  // An elemental held by it doesn't leave: it's still there, and no longer yours.
  if (/elemental/.test(c.concentration.spell) && c.summons.some((x) => !x.concentration && /elemental/.test(x.spell))) notes.push("The elemental doesn't vanish: it turns hostile. Remove it by hand when it's dealt with (it's gone an hour after it came).");
  delete c.concentration;
  // What it held on you ends, with the states it switched on (Mantle of Majesty).
  const off = new Set(c.effects.filter((e) => e.concentration).flatMap((e) => e.toggles ?? []));
  if (off.size) c.toggles = c.toggles.filter((t) => !off.has(t));
  c.effects = c.effects.filter((e) => !e.concentration);
  // Your spell on a companion (Bless, Haste) ends with it.
  for (const st of Object.values(c.companions)) if (st.effects?.some((e) => e.concentration)) st.effects = st.effects.filter((e) => !e.concentration);
  // And on a summoned creature that stays (Bless on your conjured wolf held by another spell).
  for (const s of c.summons) if (s.effects?.some((e) => e.concentration)) s.effects = s.effects.filter((e) => !e.concentration);
  const conjured = c.summons.filter((s) => s.concentration);
  if (conjured.length) {
    c.summons = c.summons.filter((s) => !s.concentration);
    notes.push(`${conjured.length === 1 ? "The summoned creature disappears" : `${conjured.length} summoned creatures disappear`}.`);
  }
  if (c.shape?.ownSpell) {
    delete c.shape;
    notes.push("Polymorph ends: you're back in your normal form.");
  }
}

const clone = <T>(v: T): T => structuredClone(v);

/**
 * Applies one operation to a character and returns the new character.
 * Pure: the input is never modified. Nothing is ever refused: impossible
 * requests (spending a use you don't have) are clamped and explained in
 * `notes`, because the player and DM always have the final say.
 */
/**
 * Dropping to 0 hit points is falling prone, unconscious (PHB p. 197), kept as an effect so that it shows. From the
 * day it came: a log from before is replayed as it was, so nobody finds themselves prone by an old fall.
 */
export const FALLS_SINCE = Date.UTC(2027, 0, 1, 15);
const FELL = "0 hit points";
const UNTIL_INCAPACITATED: Record<string, string> = { "animated-shield": "Animated Shield", "twilight-sanctuary": "Twilight Sanctuary" };
export function applyOperation(input: Character, op: Operation, baseReg: ContentRegistry): ApplyResult {
  const r = applyOne(input, op, baseReg);
  if (HybridClock.parse(op.at).ms < FALLS_SINCE) return r;
  const c = r.character;
  const down = c.hp.current <= 0 && !c.shape;
  const was = input.hp.current <= 0 && !input.shape;
  if (down && !was) {
    const reg = withCustom(baseReg, c);
    const on = c.effects.some((e) => e.effect !== "custom" && reg.effectId(e.effect) === "condition:unconscious");
    // Rage Beyond Death keeps them on their feet.
    const stands = c.toggles.includes("raging") && derive(c, reg).features.some((f) => f.id === "feature:path-of-the-zealot-rage-beyond-death");
    if (!on && !stands) {
      c.effects.push({ id: `${op.id}-fell`, effect: "condition:unconscious", from: FELL });
      r.notes.push("You drop prone and let go of what you're holding, unless a feature says otherwise.");
    }
  } else if (!down && was) {
    const fell = c.effects.some((e) => e.from === FELL && e.effect === "condition:unconscious");
    c.effects = c.effects.filter((e) => !(e.from === FELL && e.effect === "condition:unconscious"));
    // Awake in the middle of a fight, still on the ground.
    if (fell && c.combat && !c.effects.some((e) => e.effect === "condition:prone")) {
      c.effects.push({ id: `${op.id}-prone`, effect: "condition:prone", from: FELL });
      r.notes.push("You wake up prone: half your speed to stand.");
    }
  }
  // By their own words these last no longer than one can act. (Switched on all the same: the player's say.)
  const over = op.type === "toggle" || op.type === "useAction" ? [] : c.toggles.filter((t) => t in UNTIL_INCAPACITATED);
  if (!over.length) return r;
  const states = derive(c, withCustom(baseReg, c)).effects.flatMap((e) => [e.id, ...e.includes.map((x) => x.id)]);
  if (!states.some((id) => /(incapacitated|paralyzed|petrified|stunned|unconscious)$/.test(id))) return r;
  return over.reduce((was, name) => {
    const next = applyOne(was.character, { ...op, id: `${op.id}-${name}`, type: "toggle", payload: { name, on: false } } as Operation, baseReg);
    return { ...was, character: next.character, notes: [...was.notes, `${UNTIL_INCAPACITATED[name]} ends: you're incapacitated.`] };
  }, r);
}
function applyOne(input: Character, op: Operation, baseReg: ContentRegistry): ApplyResult {
  // The character's own actions and spells are content too.
  const reg = withCustom(baseReg, input);
  const c = clone(input);
  const notes: string[] = [];
  const prompts: Prompt[] = [];
  const sheet = derive(c, reg);
  const maxHp = sheet.hpMax.total;
  // One shared pool (Channel Divinity from two classes): uses recorded under the other class's name join it.
  const aliasOf = (id: string) => sheet.resourceAliases?.[id] ?? id;
  for (const [from, to] of Object.entries(sheet.resourceAliases ?? {})) {
    if (!c.resourcesUsed[from]) continue;
    const r = sheet.resources.find((x) => x.id === to);
    if (r) c.resourcesUsed[to] = r.used;
    delete c.resourcesUsed[from];
  }

  /** The companion an HP operation targets, with its current HP filled in. */
  const companionTarget = (id: string | undefined) => {
    if (!id) return undefined;
    const comp = sheet.companions.find((x) => x.id === id);
    if (!comp?.form) {
      notes.push(comp ? `${comp.name} has no form yet: choose one first.` : `No companion "${id}".`);
      return null;
    }
    const state = (c.companions[id] ??= { states: [] });
    state.hp ??= { current: comp.form.hpMax.total, temp: 0 };
    return { comp, state: state as typeof state & { hp: { current: number; temp: number } }, max: comp.form.hpMax.total };
  };

  /** Marks part of the turn as used when in combat; the Play screen already warned if it was spent. */
  const spendTurn = (economy: string, extra?: (cb: NonNullable<Character["combat"]>) => void) => {
    const cb = c.combat;
    if (!cb) return;
    if (economy === "action") cb.action += 1;
    else if (economy === "bonus") cb.bonus += 1;
    else if (economy === "reaction") cb.reaction += 1;
    extra?.(cb);
  };

  const effectName = (e: Character["effects"][number]) => e.custom?.name ?? reg.find(reg.effectId(e.effect), "effect")?.name ?? e.effect;

  /** Removes effects, switching off the states they kept on (Rage's "raging"). */
  const removeEffects = (gone: Character["effects"]) => {
    if (!gone.length) return;
    // Temporary HP that came with the effect (Armor of Agathys) go when it ends.
    for (const e of gone) {
      const def = e.effect === "custom" ? undefined : reg.find(reg.effectId(e.effect), "effect");
      if (def?.tempHpGain === undefined || c.hp.temp === 0) continue;
      const amount = atLevel(def.tempHpGain, e.castLevel ?? def.upcast?.baseLevel ?? 1);
      if (c.hp.temp <= amount) {
        notes.push(`${def.name} ends: its ${c.hp.temp} temporary HP go with it.`);
        c.hp.temp = 0;
      }
    }
    const ids = new Set(gone.map((e) => e.id));
    c.effects = c.effects.filter((e) => !ids.has(e.id));
    // The companion it brought out goes with it.
    for (const e of gone) if (e.companion && c.companions[e.companion]) c.companions[e.companion]!.states = [];
    const off = new Set(gone.flatMap((e) => e.toggles ?? []));
    if (off.size) c.toggles = c.toggles.filter((t) => !off.has(t));
  };

  /** A companion's timed effects count down at the start of its turn (yours, for one that acts with you). */
  const countDownCompanion = (id: string) => {
    const st = c.companions[id];
    if (!st?.effects?.length) return;
    const left = st.effects.map((e) => (e.rounds !== undefined ? { ...e, rounds: e.rounds - 1 } : e));
    const gone = left.filter((e) => e.rounds !== undefined && e.rounds <= 0);
    st.effects = left.filter((e) => !(e.rounds !== undefined && e.rounds <= 0));
    if (gone.length) notes.push(`Ended on ${sheet.companions.find((x) => x.id === id)?.name ?? "it"}: ${gone.map((e) => reg.find(e.effect, "effect")?.name ?? e.effect).join(", ")}.`);
  };

  /** Companions' Dodge and Ready end at the start of their next turn (yours, for one that acts with you). */
  /** You're incapacitated (or at 0 HP): a commanded beast acts as it likes. */
  const youIncapacitated = () => {
    const states = sheet.effects.flatMap((e) => [e.id, ...e.includes.map((x) => x.id)]);
    return states.some((id) => /(incapacitated|paralyzed|petrified|stunned|unconscious)$/.test(id)) || c.hp.current === 0;
  };
  /** Takes the Dodge action unless you command it (Primal Companion, the drake: commanded with a bonus action). */
  const dodgesUnlessCommanded = (comp: { command?: { economy: string } }) => comp.command?.economy === "bonus";
  const clearCompanionStates = (which: (x: { outOfCombat?: boolean | undefined }, companion: string) => boolean) => {
    for (const [id, st] of Object.entries(c.companions)) {
      const gone = (st.states ?? []).filter((x) => which(x, id));
      if (!gone.length) continue;
      st.states = st.states.filter((x) => !gone.includes(x));
      const name = sheet.companions.find((x) => x.id === id)?.name ?? "Companion";
      notes.push(`${name}: ${gone.map((x) => x.name).join(", ")} ended.`);
    }
  };

  /** Dodge and Ready end; a readied spell that was never released dissipates with its concentration. */
  const endTurnStartEffects = (ending: Character["effects"], why: string) => {
    if (!ending.length) return;
    notes.push(`${ending.map(effectName).join(", ")} ended: ${why}.`);
    removeEffects(ending);
    if (ending.some((e) => e.readied) && c.concentration?.name.startsWith("Readied ")) {
      notes.push(`${c.concentration.name.replace("Readied ", "")} wasn't released: it dissipates.`);
      delete c.concentration;
    }
  };

  /** Current HP gained when an effect starts (Aid), worked out at its cast level. */
  const atLevel = (expr: string | number, slotLevel: number) =>
    evalFlat(expr, { pb: sheet.proficiencyBonus, mods: Object.fromEntries(Object.entries(sheet.abilities).map(([k, v]) => [k, v.modifier])) as never, level: sheet.level, classLevels: {}, slotLevel });

  /**
   * The same spell's effects don't combine (PHB p. 205): a second casting
   * replaces the first, keeping the more potent level and the newer duration.
   */
  const combineSame = (entry: Character["effects"][number], name: string) => {
    const same = c.effects.filter((e) => e.effect === entry.effect);
    if (!same.length) return;
    const higher = Math.max(entry.castLevel ?? 0, ...same.map((e) => e.castLevel ?? 0));
    if (higher > 0 && (entry.castLevel ?? 0) < higher) entry.castLevel = higher;
    const ids = new Set(same.map((e) => e.id));
    c.effects = c.effects.filter((e) => !ids.has(e.id));
    notes.push(`${name} was already on you: the same spell's effects don't combine, so you keep one${higher > 0 ? `, at level ${higher}` : ""}, with the new duration.`);
  };

  const gainHp = (def: { hpGain?: string | number; tempHpGain?: string | number; upcast?: { baseLevel: number }; name: string }, castLevel?: number, choice?: string) => {
    const slotLevel = castLevel ?? def.upcast?.baseLevel ?? 1;
    if (def.hpGain !== undefined) {
      // "{choice}": the number picked or rolled (Heroes' Feast's 2d10).
      const expr = typeof def.hpGain === "string" && def.hpGain.includes("{choice}") ? (/^\d+$/.test(choice ?? "") ? def.hpGain.replace(/\{choice\}/g, choice!) : "0") : def.hpGain;
      const amount = atLevel(expr, slotLevel);
      if (amount > 0 && c.hp.current > 0) {
        c.hp.current += amount;
        notes.push(`${def.name}: +${amount} current HP.`);
      }
    }
    if (def.tempHpGain !== undefined) {
      const amount = atLevel(def.tempHpGain, slotLevel);
      if (amount > c.hp.temp) {
        c.hp.temp = amount;
        notes.push(`${def.name}: ${amount} temporary HP.`);
      } else notes.push(`${def.name}: temporary HP don't stack, keeping ${c.hp.temp}.`);
    }
  };

  /** Lesser and Greater Restoration on you: the picked condition ends (or one exhaustion level), no tag stays. */
  /** Your exhaustion in all: your own levels and those custom effects give (six at most counts). */
  const totalExhaustion = () => (c.effects.find((e) => e.effect === "condition:exhaustion")?.level ?? 0) + c.effects.reduce((n, e) => n + (e.effect === "custom" ? e.custom?.exhaustion ?? 0 : e.exhaustion ?? 0), 0);
  /**
   * A cure on a disease: it ends, unless ordinary cures only hold it back (Aleriasa): then its suppression goes
   * on instead (with its own timer), and its exhaustion is quiet meanwhile.
   */
  const cureDisease = (e: Character["effects"][number], by: string) => {
    const d = e.effect === "custom" ? undefined : reg.find(reg.effectId(e.effect), "effect");
    if (d?.resistsCures) {
      const sup = reg.find(d.resistsCures.suppression, "effect");
      c.effects = c.effects.filter((x) => x.effect !== d.resistsCures!.suppression);
      c.effects.push({ id: `${op.id}-sup-${e.id}`, effect: d.resistsCures.suppression, ...(sup?.minutes ? { minutes: sup.minutes } : {}), from: by });
      return void notes.push(`${by}: ${d.name} is only suppressed${sup?.minutes ? ` for ${Math.round(sup.minutes / 1440)} days` : ""}; its exhaustion is gone meanwhile. Only a stronger cure ends it (see its card).`);
    }
    removeEffects([e]);
    notes.push(`${by}: ${effectName(e)} cured.`);
  };
  /** A disease on you: a custom effect tagged a disease, or one whose definition is (Contagion). */
  const isDisease = (e: Character["effects"][number]) => !!e.custom?.disease || !!reg.find(reg.effectId(e.effect), "effect")?.disease;
  const restore = (def: { name: string; ends?: Record<string, string> }, choice?: string) => {
    const target = choice ? def.ends?.[choice] : undefined;
    if (!target) return void notes.push(`${def.name}: pick what it ends.`);
    if (target === "disease") {
      const d = c.effects.find(isDisease);
      if (!d) return void notes.push(`${def.name}: you have no disease the app knows of.`);
      return void cureDisease(d, def.name);
    }
    if (target === "exhaustion") {
      const ex = c.effects.find((e) => e.effect === "condition:exhaustion");
      if (!ex) return void notes.push(`${def.name}: you aren't exhausted.`);
      const lvl = (ex.level ?? 1) - 1;
      if (lvl <= 0) {
        removeEffects([ex]);
        notes.push(`${def.name}: exhaustion gone.`);
      } else {
        ex.level = lvl;
        notes.push(`${def.name}: exhaustion down to level ${lvl}.`);
      }
      return;
    }
    const on = c.effects.filter((e) => e.effect === target);
    if (!on.length) return void notes.push(`${def.name}: you aren't ${choice!.toLowerCase()}.`);
    removeEffects(on);
    notes.push(`${def.name}: ${choice!.toLowerCase()} ended.`);
  };

  /** Effects that remind you of something when you take damage (Armor of Agathys). */
  const damageReminders = (tempBefore: number) => {
    for (const e of [...c.effects]) {
      const def = reg.find(reg.effectId(e.effect), "effect");
      const od = def?.onDamage;
      if (!def || !od) continue;
      if (od.whileTempHp && tempBefore <= 0) continue;
      const lvl = e.castLevel ?? def.upcast?.baseLevel ?? 1;
      notes.push(od.text.replace("{amount}", od.amount !== undefined ? String(atLevel(od.amount, lvl)) : ""));
      // Over once that damage is taken (Protective Bond's resistance).
      if (od.endsAfter) {
        c.effects = c.effects.filter((x) => x.id !== e.id);
        continue;
      }
      if (od.whileTempHp && c.hp.temp === 0) {
        c.effects = c.effects.filter((x) => x.id !== e.id);
        notes.push(`${def.name}'s temporary HP are gone: it ends.`);
      }
    }
  };

  /** Time passes: long effects and concentration count down; anything reaching 0 ends. */
  /**
   * Stable at 0 HP (PHB p. 197): no more death saves, and they're cleared. With `hours` (the 1d4 rolled),
   * the effect counts down; when it runs out the character regains 1 HP.
   */
  const stabilize = (how: string, hours?: number) => {
    c.deathSaves = { successes: 0, failures: 0 };
    const was = c.effects.find((e) => e.effect === STABLE_EFFECT);
    c.effects = c.effects.filter((e) => e.effect !== STABLE_EFFECT);
    const entry: Character["effects"][number] = { id: was?.id ?? "stable", effect: STABLE_EFFECT, from: how };
    if (hours !== undefined) entry.minutes = hours * 60;
    c.effects.push(entry);
    notes.push(hours !== undefined ? `Stable (${how}): unconscious, 1 HP in ${hours} hour${hours === 1 ? "" : "s"} unless healed sooner.` : `Stable (${how}): no more death saves. Roll 1d4 for the hours until you regain 1 HP.`);
  };
  const endStable = (why: string) => {
    if (!c.effects.some((e) => e.effect === STABLE_EFFECT)) return;
    c.effects = c.effects.filter((e) => e.effect !== STABLE_EFFECT);
    notes.push(why);
  };

  /** Rounds an effect lasts by the character (holding your breath, suffocating); undefined: no timer (Unending Breath). */
  const roundsFromSheet = (def: { roundsFrom?: "breath" | "suffocation" } | undefined): number | undefined | null =>
    def?.roundsFrom === "breath" ? (sheet.breath.rounds ?? null) : def?.roundsFrom === "suffocation" ? sheet.suffocationRounds : undefined;
  /** Effects whose time ran out (not ended by hand): what follows (suffocating), or 0 hit points. */
  const timeRanOut = (ended: Character["effects"]) => {
    for (const e of ended) {
      const def = e.effect === "custom" ? undefined : reg.find(reg.effectId(e.effect), "effect");
      if (!def) continue;
      if (def.dropsToZero && c.hp.current > 0) {
        c.hp.current = 0;
        c.hp.temp = 0;
        notes.push(`${def.name}: you drop to 0 hit points and are dying.`);
      }
      const next = def.whenTimeRunsOut ? reg.find(def.whenTimeRunsOut, "effect") : undefined;
      if (next && !c.effects.some((x) => x.effect === next.id)) {
        const r = roundsFromSheet(next);
        c.effects.push({ id: `${e.id}-then`, effect: next.id, ...(typeof r === "number" ? { rounds: r } : next.rounds ? { rounds: next.rounds } : {}) });
        notes.push(`${next.name}${typeof r === "number" ? `: ${r} round${r === 1 ? "" : "s"}` : ""}.`);
      }
    }
  };

  /** Uses held for days (Divine Intervention: 7) come back once the in-world clock reaches the day. */
  const releaseHolds = () => {
    for (const [id, h] of Object.entries(c.resourceHolds ?? {})) {
      if (h.until === undefined || c.story.calendar.minutes < h.until) continue;
      delete c.resourceHolds![id];
      delete c.resourcesUsed[id];
      notes.push(`${h.from}: the days have passed, it can be used again.`);
    }
    if (c.resourceHolds && !Object.keys(c.resourceHolds).length) delete c.resourceHolds;
  };

  const passMinutes = (minutes: number) => {
    // The in-world clock moves too, unless the player keeps it by hand.
    if (c.story.calendar.followRests && !c.story.calendar.campaign) c.story.calendar.minutes += minutes;
    releaseHolds();
    const ended: Character["effects"] = [];
    for (const e of c.effects) {
      // Kept by the caster's concentration (a party member's Bless): their app moves it.
      if (e.timedBy) continue;
      if (e.minutes !== undefined) {
        e.minutes = Math.max(0, e.minutes - minutes);
        if (e.minutes === 0) ended.push(e);
      } else if (e.rounds !== undefined) {
        e.rounds = Math.max(0, e.rounds - minutes * 10);
        if (e.rounds === 0) ended.push(e);
      }
    }
    // Stable long enough: 1 HP, awake.
    if (ended.some((e) => e.effect === STABLE_EFFECT) && c.hp.current === 0) {
      c.hp.current = 1;
      c.deathSaves = { successes: 0, failures: 0 };
      notes.push("Stable long enough: you regain 1 HP and wake up.");
    }
    const shown = ended.filter((e) => e.effect !== STABLE_EFFECT);
    if (shown.length) notes.push(`Ended: ${shown.map(effectName).join(", ")}.`);
    removeEffects(ended);
    timeRanOut(ended);
    const conc = c.concentration;
    if (conc && (conc.minutes !== undefined || conc.rounds !== undefined)) {
      if (conc.minutes !== undefined) conc.minutes = Math.max(0, conc.minutes - minutes);
      if (conc.rounds !== undefined) conc.rounds = Math.max(0, conc.rounds - minutes * 10);
      if ((conc.minutes ?? conc.rounds) === 0) endConcentration(c, notes, `${conc.name} has run its course.`);
    }
  };

  /** Focused Conjuration: damage can't break your concentration on a conjuration spell. */
  const focusedConjuration = () => {
    if (!c.concentration || !sheet.features.some((f) => f.id === "feature:conjuration-focused-conjuration")) return false;
    return reg.find(c.concentration.spell, "spell")?.school.toLowerCase() === "conjuration";
  };
  const hasFeature = (id: string) => sheet.features.some((f) => f.id === id);

  /** Damage to a companion: its defenses (when typed), its temporary HP, then its hit points. */
  /** A companion's or summoned creature's temporary hit points are gone: effects that lasted only while they did end (Tale of the Traveler). */
  const tempGoneOn = (list: { effect: string }[] | undefined, who: string): { effect: string }[] | undefined => {
    if (!list?.length) return list;
    const gone = list.filter((e) => reg.find(e.effect, "effect")?.whileTempHp);
    if (!gone.length) return list;
    notes.push(`${who}: the temporary hit points are gone, so ${gone.map((e) => reg.find(e.effect, "effect")?.name ?? e.effect).join(", ")} ends.`);
    return list.filter((e) => !gone.includes(e));
  };

  const hurtCompanion = (id: string, dealt: number, damageType: string | undefined, magical: boolean) => {
    const t = companionTarget(id);
    if (!t) return;
    let amount = dealt;
    // What it resists or is immune to: its own (a drake's essence, an Imp's poison) and from effects on it (Protection from Energy).
    const dfs = t.comp.form?.defenses;
    if (damageType && dfs) {
      const after = damageAfterDefenses(amount, damageType, dfs, { ...(magical ? { magical: true } : {}) });
      for (const n of after.notes) notes.push(`${t.comp.name}: ${n}`);
      amount = after.amount;
    }
    const absorbed = Math.min(t.state.hp.temp, amount);
    t.state.hp.temp -= absorbed;
    if (absorbed && t.state.hp.temp === 0) t.state.effects = tempGoneOn(t.state.effects, t.comp.name) as typeof t.state.effects;
    t.state.hp.current = Math.max(0, t.state.hp.current - (amount - absorbed));
    notes.push(`${t.comp.name}: ${t.state.hp.current} of ${t.max} HP.`);
    if (t.state.hp.current === 0) {
      notes.push(`${t.comp.name} drops to 0 HP and dies.${t.comp.reviveNote ? ` ${t.comp.reviveNote}` : ""}`);
      t.state.states = [];
      // One a timed action brought out (Hound of Ill Omen) is gone, and its timer with it.
      removeEffects(c.effects.filter((e) => e.companion === id));
    }
  };

  /** Your temporary HP ran out: what lasted only while you had them switches off (Blackrazor's devoured soul). */
  const tempHpGone = () => {
    if (c.hp.temp > 0) return;
    // Effects that last only while temporary hit points do (Tale of the Traveler).
    const lasting = c.effects.filter((e) => e.effect !== "custom" && reg.find(reg.effectId(e.effect), "effect")?.whileTempHp);
    if (lasting.length) {
      removeEffects(lasting);
      notes.push(`${lasting.map(effectName).join(", ")}: the temporary hit points are gone, so it ends.`);
    }
    for (const a of sheet.actions.filter((x) => x.whileTempHp && x.toggles.some((t) => c.toggles.includes(t)))) {
      c.toggles = c.toggles.filter((t) => !a.toggles.includes(t));
      notes.push(`${a.name}: its temporary hit points are gone, and what they gave with them.`);
    }
  };

  /** The Master's Amulet, worn: a shield guardian made from it is bound to you. */
  const wearsMastersAmulet = () => c.inventory.some((i) => i.item === "item:masters-amulet" && i.equipped);
  /** Your companion made from the Shield Guardian (Companion Builder), if any. */
  const shieldGuardian = () => sheet.companions.find((x) => x.custom?.from === "creature:shield-guardian");

  switch (op.type) {
    case "damage": {
      let { amount, damageType } = op.payload;
      let concAsked = false;
      // Your hit point maximum drops by the damage taken (Harm), for its time: an effect that carries it.
      const cutMax = (n: number) => {
        const cut = op.payload.maxHpCut;
        if (!cut || n <= 0) return;
        c.effects.push({
          id: `${op.id}-maxhp`,
          effect: "custom",
          custom: {
            name: cut.name,
            modifiers: [{ selector: "stat.hp.max", op: "add", value: -n, mode: "auto", label: cut.name }],
            text: `Your hit point maximum is ${n} lower${cut.from ? ` (${cut.from})` : ""}.${cut.disease ? " A disease: anything that removes a disease ends it." : ""}`,
            ...(cut.disease ? { disease: true } : {}),
          },
          minutes: cut.minutes,
        });
        const newMax = derive(c, reg).hpMax.total;
        if (c.hp.current > newMax) c.hp.current = Math.max(0, newMax);
        notes.push(`${cut.name}: your hit point maximum drops by ${n} to ${newMax} for ${cut.minutes >= 60 && cut.minutes % 60 === 0 ? `${cut.minutes / 60} hour${cut.minutes === 60 ? "" : "s"}` : `${cut.minutes} minutes`}.`);
      };
      // The damage went to someone else (Aura of the Guardian), the spell's effect stays: only the drop, by what they took.
      if (op.payload.maxHpCut?.amount !== undefined) {
        cutMax(op.payload.maxHpCut.amount);
        break;
      }
      if (op.payload.companion) {
        hurtCompanion(op.payload.companion, amount, damageType, !!op.payload.magical);
        break;
      }
      // Until 2026-12-27 a form ignored your temporary hit points, spells on you, and what its stat block resists from
      // nonmagical attacks. A log from before stays as it was played.
      const formsWhole = Number(op.at.slice(0, 13)) >= FORMS_WHOLE;
      /** Already reduced by a form's defenses: what carries over isn't reduced again. */
      let settled = false;
      if (c.shape && sheet.shape && formsWhole) {
        const form = sheet.shape;
        let sd = op.payload.unreduced ? amount : throughForm(amount, damageType, form.defenses, op.payload, (n) => notes.push(`${form.name}: ${n}`));
        if (sd === 0) {
          notes.push(`${form.name}: ${c.shape.hp} of ${form.hp.max} HP.`);
          break;
        }
        if (c.concentration) {
          if (focusedConjuration()) notes.push(`Focused Conjuration: the damage can't break your concentration on ${c.concentration.name}.`);
          else prompts.push({ kind: "concentration", dc: Math.max(10, Math.floor(sd / 2)), spell: c.concentration.name });
          concAsked = true;
        }
        // Temporary hit points first, in a form too (PHB p. 198).
        const had = c.hp.temp;
        const absorbed = Math.min(had, sd);
        if (absorbed) {
          c.hp.temp -= absorbed;
          sd -= absorbed;
          notes.push(`Temporary HP absorbed ${absorbed}.`);
          tempHpGone();
          damageReminders(had);
        }
        // An effect that ended with them may have been the form's own.
        if (!c.shape) break;
        c.shape.hp -= sd;
        if (c.shape.hp > 0) {
          notes.push(`${form.name}: ${c.shape.hp} of ${form.hp.max} HP.`);
          break;
        }
        const overflow = -c.shape.hp;
        const own = c.shape.ownSpell;
        delete c.shape;
        // Polymorph and True Polymorph end when the form drops to 0; Shapechange goes on (another form is an action away).
        if (own && (c.concentration?.spell === "spell:polymorph" || c.concentration?.spell === "spell:true-polymorph")) {
          delete c.concentration;
          c.effects = c.effects.filter((e) => !e.concentration);
        }
        notes.push(`${form.name} drops to 0 HP: you're back in your normal form${overflow > 0 ? `, and ${overflow} damage carries over` : ""}.`);
        if (overflow === 0) break;
        amount = overflow;
        damageType = undefined;
        settled = true;
      }
      // Wild Shape or Polymorph: the creature's hit points go first; at 0 you change back and the rest carries over.
      if (c.shape) {
        const d = reg.find(c.shape.creature, "creature");
        let sd = amount;
        if (damageType && d) {
          if (d.immune?.includes(damageType)) sd = 0;
          else {
            if (d.resist?.includes(damageType)) sd = Math.floor(sd / 2);
            if (d.vulnerable?.includes(damageType)) sd *= 2;
          }
          if (sd !== amount) notes.push(`${d.name} ${sd === 0 ? "is immune" : sd < amount ? "resists" : "is vulnerable"}: ${sd} damage.`);
        }
        if (c.concentration && sd > 0) {
          if (focusedConjuration()) notes.push(`Focused Conjuration: the damage can't break your concentration on ${c.concentration.name}.`);
          else prompts.push({ kind: "concentration", dc: Math.max(10, Math.floor(sd / 2)), spell: c.concentration.name });
          concAsked = true;
        }
        c.shape.hp -= sd;
        const name = d?.name ?? "Your form";
        if (c.shape.hp > 0) {
          notes.push(`${name}: ${c.shape.hp} of ${d?.hp ?? "?"} HP.`);
          break;
        }
        const overflow = -c.shape.hp;
        const own = c.shape.ownSpell;
        delete c.shape;
        // Polymorph and True Polymorph end when the form drops to 0; Shapechange goes on (another form is an action away).
        if (own && (c.concentration?.spell === "spell:polymorph" || c.concentration?.spell === "spell:true-polymorph")) {
          delete c.concentration;
          c.effects = c.effects.filter((e) => !e.concentration);
        }
        notes.push(`${name} drops to 0 HP: you're back in your normal form${overflow > 0 ? `, and ${overflow} damage carries over` : ""}.`);
        if (overflow === 0) break;
        amount = overflow;
        damageType = undefined;
      }
      let dmg = amount;
      const dfs = settled ? { resist: [], immune: [], vulnerable: [] } : sheet.defenses;
      // Heavy Armor Master: nonmagical bludgeoning, piercing and slashing reduced by 3 in heavy armor.
      if (sheet.rules.heavyArmorMaster && damageType && ["bludgeoning", "piercing", "slashing"].includes(damageType) && !op.payload.magical) {
        const cut = Math.min(3, dmg);
        dmg -= cut;
        amount = dmg;
        notes.push(`Heavy Armor Master: ${cut} less (nonmagical ${damageType}).`);
      }
      if (damageType) {
        if (dfs.immune.includes(damageType)) {
          dmg = 0;
          notes.push(`Immune to ${damageType}: no damage.`);
        } else {
          if (dfs.resist.includes(damageType)) {
            dmg = Math.floor(dmg / 2);
            notes.push(`Resistant to ${damageType}: ${amount} halved to ${dmg}.`);
          }
          // From a kind of source only (Stoneskin: bludgeoning, piercing and slashing from nonmagical attacks).
          const some = !dfs.resist.includes(damageType) && formsWhole && dfs.resist.find((x) => / from /.test(x) && defenseCovers(x, damageType!, { ...(op.payload.magical || op.payload.fromSpell ? { magical: true } : {}) }));
          if (some) {
            dmg = Math.floor(dmg / 2);
            notes.push(`Resistant to ${some}: ${amount} halved to ${dmg}.`);
          }
          if (dfs.vulnerable.includes(damageType)) {
            dmg *= 2;
            notes.push(`Vulnerable to ${damageType}: doubled to ${dmg}.`);
          }
        }
      }
      // Vulnerable to all damage (Contagion's Flesh Rot): doubled, unless already doubled for its type.
      if (dfs.vulnerable.includes("all") && dmg > 0 && !(damageType && dfs.vulnerable.includes(damageType))) {
        const was = dmg;
        dmg *= 2;
        notes.push(`Vulnerable to all damage: ${was} doubled to ${dmg}.`);
      }
      // Resistance to all damage, of any type or none entered (Protective Bond's, from Expansive Bond).
      if (dfs.resist.includes("all") && dmg > 0 && !(damageType && dfs.resist.includes(damageType))) {
        const was = dmg;
        dmg = Math.floor(dmg / 2);
        notes.push(`Resistant to all damage: ${was} halved to ${dmg}.`);
      }
      // Nonmagical damage (Armor of Invulnerability): immune while its action lasts, otherwise resistant. Not from a spell, not marked magical.
      if (!op.payload.magical && !op.payload.fromSpell && dmg > 0) {
        if (dfs.immune.includes("nonmagical")) {
          notes.push(`Immune to nonmagical damage: ${dmg} prevented.`);
          dmg = 0;
        } else if (dfs.resist.includes("nonmagical") && !dfs.resist.includes("all") && !(damageType && dfs.resist.includes(damageType))) {
          const was = dmg;
          dmg = Math.floor(dmg / 2);
          notes.push(`Resistant to nonmagical damage: ${was} halved to ${dmg} (mark it magical if it was).`);
        }
      }
      // Resistance to the damage of ranged weapon attacks (Tattoo of Guardian Winds): not on top of another resistance.
      if (op.payload.ranged && dfs.resist.includes("ranged") && !dfs.resist.includes("all") && dmg > 0 && !(damageType && dfs.resist.includes(damageType))) {
        const was = dmg;
        dmg = Math.floor(dmg / 2);
        notes.push(`Resistant to ranged weapon attacks: ${was} halved to ${dmg}.`);
      }
      // Resistance to damage from spells (Aura of Warding): resistances don't stack, so not on top of a typed one.
      if (op.payload.fromSpell && dfs.resist.includes("spells") && !dfs.resist.includes("all") && dmg > 0 && !(damageType && dfs.resist.includes(damageType))) {
        const was = dmg;
        dmg = Math.floor(dmg / 2);
        notes.push(`Resistant to damage from spells: ${was} halved to ${dmg}.`);
      }
      // Damage that can't be reduced in any way (taken for someone with Aura of the Guardian): none of the above.
      if (op.payload.unreduced && dmg < amount) {
        notes.push(`This damage can't be reduced: ${amount}, not ${dmg}.`);
        dmg = amount;
      }
      // Bound (a shield guardian): within 60 ft of you, wearing its amulet, half the damage you take (rounded up) goes to it.
      if (op.payload.bound && dmg > 0) {
        const g = shieldGuardian();
        const gs = g ? c.companions[g.id] : undefined;
        const gHp = gs?.hp?.current ?? g?.form?.hpMax.total ?? 0;
        if (!g?.form) notes.push("Bound: you have no shield guardian (a companion made from the Shield Guardian), so you take it all.");
        else if (!wearsMastersAmulet()) notes.push(`Bound: you don't wear ${g.name}'s Master's Amulet, so you take it all.`);
        else if (gs?.away) notes.push(`Bound: ${g.name} is away, so you take it all.`);
        else if (gHp <= 0) notes.push(`Bound: ${g.name} is at 0 HP, so you take it all.`);
        else {
          const moved = Math.ceil(dmg / 2);
          notes.push(`Bound: ${moved} of the ${dmg} goes to ${g.name}; you take ${dmg - moved}.`);
          dmg -= moved;
          // Its own resistances and immunities apply to what it takes (a table ruling).
          hurtCompanion(g.id, moved, damageType, !!op.payload.magical);
        }
      }
      if (dmg === 0) break;

      const wasAtZero = c.hp.current === 0;
      const concentrating = c.concentration;
      const tempBefore = c.hp.temp;
      const absorbed = Math.min(c.hp.temp, dmg);
      c.hp.temp -= absorbed;
      const rest = dmg - absorbed;
      if (absorbed > 0) notes.push(`Temporary HP absorbed ${absorbed}.`);
      if (absorbed > 0) tempHpGone();
      damageReminders(tempBefore);

      if (wasAtZero && rest > 0) {
        endStable("Damage while stable: you're no longer stable, and death saves start again.");
        if (rest >= maxHp) {
          notes.push(`${rest} damage at 0 HP is at least your HP maximum (${maxHp}): instant death.`);
          c.deathSaves.failures = 3;
          prompts.push({ kind: "dead", dc: 0, spell: "", reason: `${rest} damage while at 0 HP is at least your hit point maximum (${maxHp}).` });
        } else {
          c.deathSaves.failures = Math.min(3, c.deathSaves.failures + 1);
          notes.push("Damage at 0 HP: one death save failure (two if it was a critical hit).");
        }
        break;
      }

      const before = c.hp.current;
      c.hp.current = Math.max(0, before - rest);
      // Damage that can't take you below a number of hit points (Harm: 1).
      const floor = op.payload.floor;
      if (floor && before >= floor && c.hp.current < floor) {
        c.hp.current = floor;
        notes.push(`${op.payload.maxHpCut?.name ?? "This damage"} can't reduce you below ${floor} hit point${floor === 1 ? "" : "s"}: you're at ${floor}.`);
      }
      cutMax(dmg);
      if (c.hp.current === 0 && before > 0) {
        // Death Ward: automatic, the first time you'd drop to 0; you drop to 1 instead and the spell ends.
        const ward = c.effects.find((e) => e.effect !== "custom" && reg.effectId(e.effect) === "effect:death-ward");
        if (ward) {
          c.hp.current = 1;
          removeEffects([ward]);
          notes.push("Death Ward: you drop to 1 hit point instead, and the spell ends.");
        }
        // Once (its resource), you drop to a number of hit points instead (Tattoo of Last Hope), and your allies gain temporary HP.
        const zi = sheet.zeroInstead;
        const ziLeft = zi?.resource ? sheet.resources.find((r) => r.id === zi.resource)?.remaining ?? 0 : 1;
        if (c.hp.current === 0 && zi && ziLeft > 0) {
          c.hp.current = Math.max(1, zi.hp);
          if (zi.resource) c.resourcesUsed[zi.resource] = (c.resourcesUsed[zi.resource] ?? 0) + 1;
          notes.push(`${zi.label}: you drop to ${c.hp.current} hit point${c.hp.current === 1 ? "" : "s"} instead.${zi.allies ? ` Friendly creatures within 60 ft of you gain ${zi.allies} temporary hit points.` : ""}`);
        }
        // Strength of the Grave (Shadow Magic): a Charisma save, DC 5 + the damage taken; not against radiant
        // damage or a critical hit, not if killed outright; spent only on a success (once per long rest).
        const grave = sheet.resources.find((x) => x.id === "strength-of-the-grave");
        const killedOutright = rest - before >= maxHp;
        if (c.hp.current === 0 && grave && grave.remaining > 0 && damageType !== "radiant" && !killedOutright) {
          const dc = 5 + dmg;
          const g = op.payload.grave;
          if (!g) prompts.push({ kind: "grave", dc, spell: "" });
          else if (g.crit) notes.push("Strength of the Grave can't help against a critical hit: you drop to 0.");
          else if (g.saved) {
            c.hp.current = 1;
            c.resourcesUsed[grave.id] = (c.resourcesUsed[grave.id] ?? 0) + 1;
            notes.push(`Strength of the Grave: Charisma save${g.total !== undefined ? ` ${g.total}` : ""} against DC ${dc} succeeds; you drop to 1 hit point instead (once per long rest).`);
          } else notes.push(`Strength of the Grave: Charisma save${g.total !== undefined ? ` ${g.total}` : ""} against DC ${dc} fails; you drop to 0 (it can be tried again).`);
        } else if (op.payload.grave && c.hp.current === 0) {
          notes.push(
            damageType === "radiant" ? "Strength of the Grave doesn't work against radiant damage."
            : killedOutright ? "Strength of the Grave can't help: that damage kills you outright."
            : !grave ? "Strength of the Grave isn't one of your features."
            : "Strength of the Grave is already used until your next long rest.",
          );
        }
        // Relentless Rage: while raging, a Constitution save (DC 10, +5 for each use since your last rest) to drop to 1 instead.
        const rage = sheet.resources.find((x) => x.id === "relentless-rage");
        if (c.hp.current === 0 && rage && c.toggles.includes("raging") && !killedOutright) {
          const dc = 10 + 5 * rage.used;
          const r = op.payload.rage;
          if (!r) prompts.push({ kind: "rage", dc, spell: "" });
          else {
            c.resourcesUsed[rage.id] = rage.used + 1;
            if (r.saved) {
              c.hp.current = 1;
              notes.push(`Relentless Rage: Constitution save${r.total !== undefined ? ` ${r.total}` : ""} against DC ${dc} succeeds; you drop to 1 hit point instead. Next time it's DC ${dc + 5}.`);
            } else notes.push(`Relentless Rage: Constitution save${r.total !== undefined ? ` ${r.total}` : ""} against DC ${dc} fails; you drop to 0. Next time it's DC ${dc + 5}.`);
          }
        } else if (op.payload.rage && c.hp.current === 0) notes.push(!rage ? "Relentless Rage isn't one of your features." : killedOutright ? "Relentless Rage can't help: that damage kills you outright." : "Relentless Rage works only while you're raging.");
        if (c.hp.current === 0 && op.payload.relentless) {
          // Relentless Endurance (asked before the damage was recorded): not if killed outright, once per long rest.
          // Undying Sentinel (Oath of the Ancients, 15th) does the same: the first with a use left.
          const all = ["relentless-endurance", "undying-sentinel"].map((id) => sheet.resources.find((x) => x.id === id)).filter((x): x is NonNullable<typeof x> => !!x);
          const r = all.find((x) => x.remaining > 0) ?? all[0];
          if (rest - before >= maxHp) notes.push(`${r?.name ?? "Relentless Endurance"} can't help: that damage kills you outright.`);
          else if (!r) notes.push("Relentless Endurance isn't one of your features.");
          else if (r.remaining <= 0) notes.push(`${r.name} is already used until your next long rest: you drop to 0.`);
          else {
            c.hp.current = 1;
            c.resourcesUsed[r.id] = (c.resourcesUsed[r.id] ?? 0) + 1;
            notes.push(`${r.name}: you drop to 1 hit point instead (once per long rest).`);
          }
        }
      }
      if (concentrating) {
        if (c.hp.current === 0) endConcentration(c, notes, "Dropped to 0 HP.");
        // 2014: DC 10 or half the damage taken, whichever is higher. Temp HP still count as damage taken.
        else if (!concAsked) {
          if (focusedConjuration()) notes.push(`Focused Conjuration: the damage can't break your concentration on ${concentrating.name}.`);
          else prompts.push({ kind: "concentration", dc: Math.max(10, Math.floor(dmg / 2)), spell: concentrating.name });
        }
      }
      if (c.hp.current === 0 && before > 0) {
        const overflow = rest - before;
        if (overflow >= maxHp) {
          notes.push(`Massive damage: ${overflow} left over is at least your HP maximum (${maxHp}): instant death.`);
          c.deathSaves.failures = 3;
          prompts.push({ kind: "dead", dc: 0, spell: "", reason: `Massive damage: ${rest} damage took you to 0 with ${overflow} left over, at least your hit point maximum (${maxHp}).` });
        } else {
          if (c.toggles.includes("raging") && sheet.features.some((f) => f.id === "feature:path-of-the-zealot-rage-beyond-death"))
            notes.push("Rage Beyond Death: at 0 HP you keep fighting while you rage (not unconscious). Death saves still happen; if your rage ends at 0 HP, you die.");
          else notes.push("Dropped to 0 HP: unconscious. Death saves start on your turn.");
        }
      }
      break;
    }

    case "heal": {
      if (op.payload.companion) {
        const t = companionTarget(op.payload.companion);
        if (!t) break;
        if (t.state.hp.current === 0) notes.push(`${t.comp.name} is dead: healing doesn't bring it back. Revive it instead.`);
        else t.state.hp.current = Math.min(t.max, t.state.hp.current + op.payload.amount);
        break;
      }
      if (c.shape) {
        const d = reg.find(c.shape.creature, "creature");
        const max = d?.hp ?? c.shape.hp;
        c.shape.hp = Math.min(max, c.shape.hp + op.payload.amount);
        notes.push(`${d?.name ?? "Your form"}: ${c.shape.hp} of ${max} HP.`);
        break;
      }
      const before = c.hp.current;
      // Healing doesn't return the dead to life: said, and done anyway (the DM's call).
      if (before === 0 && c.deathSaves.failures >= 3) notes.push("You were dead: healing alone doesn't bring someone back (that takes a spell like Revivify). Undo it if your DM says so.");
      c.hp.current = Math.min(maxHp, before + op.payload.amount);
      if (before === 0 && c.hp.current > 0) {
        c.deathSaves = { successes: 0, failures: 0 };
        notes.push("Back on your feet: death saves cleared.");
      }
      if (before + op.payload.amount > maxHp) notes.push(`Healing capped at your maximum of ${maxHp}.`);
      break;
    }

    case "setTempHp": {
      if (op.payload.companion) {
        const t = companionTarget(op.payload.companion);
        if (!t) break;
        if (op.payload.amount === 0 || op.payload.amount > t.state.hp.temp) t.state.hp.temp = op.payload.amount;
        else notes.push(`Temporary HP don't stack: keeping ${t.state.hp.temp}.`);
        break;
      }
      const { amount } = op.payload;
      if (amount === 0) {
        c.hp.temp = 0;
        tempHpGone();
      }
      else if (amount > c.hp.temp) c.hp.temp = amount;
      else notes.push(`Temporary HP don't stack: keeping ${c.hp.temp}, the higher value.`);
      break;
    }

    case "setHp":
      c.hp.current = Math.max(0, Math.min(maxHp, op.payload.current));
      break;

    case "spendResource": {
      const r = sheet.resources.find((x) => x.id === aliasOf(op.payload.resource));
      if (!r) {
        notes.push(`Unknown resource "${op.payload.resource}".`);
        break;
      }
      const used = c.resourcesUsed[r.id] ?? 0;
      const next = Math.min(r.max, used + op.payload.amount);
      if (used + op.payload.amount > r.max) notes.push(`${r.name}: no uses left (${r.max} maximum). Recorded as fully used.`);
      c.resourcesUsed[r.id] = next;
      // Overchannel after its free use: the backlash (entered as damage with no type, so nothing reduces it).
      if (r.id === "overchannel" && used > 0) notes.push(`Overchannel: you take ${used + 1}d12 necrotic per spell level. It ignores resistance and immunity: enter it as damage without a type.`);
      break;
    }

    case "restoreResource": {
      const id = aliasOf(op.payload.resource);
      // Restored by hand: whatever wait it had is over.
      if (c.resourceHolds?.[id]) {
        delete c.resourceHolds[id];
        if (!Object.keys(c.resourceHolds).length) delete c.resourceHolds;
      }
      c.resourcesUsed[id] = Math.max(0, (c.resourcesUsed[id] ?? 0) - op.payload.amount);
      break;
    }

    case "spendSlot": {
      const { level, pact } = op.payload;
      if (pact) {
        const total = sheet.pactSlots?.level === level ? sheet.pactSlots.count : 0;
        if (c.pactSlotsUsed >= total) notes.push(`No Pact Magic slots of level ${level} left.`);
        else c.pactSlotsUsed += 1;
      } else {
        const total = sheet.spellSlots.find((s) => s.level === level)?.total ?? 0;
        const used = c.slotsUsed[String(level)] ?? 0;
        if (used >= total) notes.push(`No level ${level} slots left.`);
        else c.slotsUsed[String(level)] = used + 1;
      }
      break;
    }

    case "restoreSlot": {
      const { level, pact } = op.payload;
      if (pact) c.pactSlotsUsed = Math.max(0, c.pactSlotsUsed - 1);
      else c.slotsUsed[String(level)] = Math.max(0, (c.slotsUsed[String(level)] ?? 0) - 1);
      break;
    }

    case "addExtra": {
      const x = op.payload;
      if (c.extras.some((e) => e.id === x.id)) notes.push("Already added.");
      else c.extras.push(x);
      break;
    }

    case "updateExtra": {
      const x = c.extras.find((e) => e.id === op.payload.id);
      if (!x) {
        notes.push("Nothing to update.");
        break;
      }
      if (op.payload.tag) x.tag = op.payload.tag;
      if (op.payload.reason !== undefined) x.reason = op.payload.reason;
      break;
    }

    case "removeExtra": {
      c.extras = c.extras.filter((e) => e.id !== op.payload.id);
      break;
    }

    case "setExtraNote": {
      const { key, tag, reason } = op.payload;
      if (tag) c.extraNotes[key] = { tag, reason };
      else delete c.extraNotes[key];
      break;
    }

    case "setComponent": {
      const n = op.payload.count ?? (op.payload.have ? Math.max(1, componentCount(c.components[op.payload.spell])) : 0);
      if (n > 0) c.components[op.payload.spell] = n;
      else delete c.components[op.payload.spell];
      break;
    }

    case "setSpellbookFunds": {
      c.spellbookFunds = Math.round(op.payload.gp * 100) / 100;
      break;
    }

    case "transform": {
      const { kind, creature, uses } = op.payload;
      const d = reg.find(creature, "creature");
      if (!d) {
        notes.push("That creature isn't in the content on this device.");
        break;
      }
      let ownSpell = false;
      if (kind === "wildshape") {
        const res = sheet.resources.find((r) => r.id === "wild-shape");
        if (!res) notes.push("No Wild Shape uses on this character. Done anyway.");
        else if (uses > 0) {
          if (res.remaining < uses) notes.push(`Wild Shape: ${res.remaining} use${res.remaining === 1 ? "" : "s"} left. Done anyway.`);
          c.resourcesUsed[res.id] = Math.min(res.max, (c.resourcesUsed[res.id] ?? 0) + uses);
        }
        for (const issue of shapeIssues(d, kind, sheet.wildShape, 0)) notes.push(`Beyond the rules: ${issue}`);
        spendTurn(sheet.wildShape?.bonusAction ? "bonus" : "action");
        notes.push(`${d.name}: ${d.hp} HP, AC ${d.ac}.${sheet.wildShape ? ` Up to ${sheet.wildShape.hours} hour${sheet.wildShape.hours === 1 ? "" : "s"}.` : ""}`);
      } else {
        ownSpell = c.concentration?.spell === (kind === "truepolymorph" ? "spell:true-polymorph" : kind === "shapechange" ? "spell:shapechange" : kind === "animalshapes" ? "spell:animal-shapes" : "spell:polymorph");
        notes.push(`${kind === "truepolymorph" ? "True Polymorph" : kind === "shapechange" ? "Shapechange" : kind === "animalshapes" ? "Animal Shapes" : "Polymorphed"}: ${d.name}, ${d.hp} HP, AC ${d.ac}.`);
        // Animal Shapes: a beast of CR 4 or lower, Large or smaller; another form later takes an action.
        if (kind === "animalshapes") {
          for (const issue of shapeIssues(d, kind, undefined, 4)) notes.push(`Beyond the rules: ${issue}`);
          if (c.shape?.kind === "animalshapes") spendTurn("action");
        }
        if (kind === "shapechange") {
          for (const issue of shapeIssues(d, kind, undefined, sheet.level)) notes.push(`Beyond the rules: ${issue}`);
          // The first form comes with the casting; another one while it lasts takes an action.
          if (c.shape?.kind === "shapechange") spendTurn("action");
        }
      }
      c.shape = { kind, creature, hp: d.hp, ...(ownSpell ? { ownSpell } : {}), ...(op.payload.effect ? { effect: op.payload.effect } : {}) };
      break;
    }

    case "summon": {
      const { spell, group, creatures, concentration } = op.payload;
      let n = c.summons.length;
      for (const x of creatures) {
        const d = reg.find(x.creature, "creature");
        if (!d) {
          notes.push(`${x.creature} isn't in the content on this device.`);
          continue;
        }
        // Mighty Summoner: beasts and fey from a spell get 2 more hit points per Hit Die. Durable Summons: 30 temporary HP from a conjuration spell.
        const mighty = hasFeature("feature:circle-of-the-shepherd-mighty-summoner") && /^(beast|fey)/i.test(d.type ?? "") ? 2 * Number(/^(\d+)d/.exec(d.hitDice ?? "")?.[1] ?? 0) : 0;
        const durable = hasFeature("feature:conjuration-durable-summons") && reg.find(spell, "spell")?.school.toLowerCase() === "conjuration";
        // Simulacrum: half the creature's hit point maximum.
        const half = reg.list("summon").some((s) => (s.spell ?? s.id) === spell && s.halfHp) ? Math.ceil(d.hp / 2) : 0;
        if (half) notes.push(`${d.name}'s simulacrum: half its hit points (${d.hp - half}).`);
        for (let i = 0; i < x.count; i++)
          c.summons.push({
            id: `${group}-${++n}`,
            creature: d.id,
            hp: d.hp + mighty - half,
            spell,
            group,
            ...(concentration ? { concentration } : {}),
            ...(mighty || half ? { maxHpAdjust: { reduce: half, increase: mighty } } : {}),
            ...(durable ? { temp: 30 } : {}),
          });
        if (mighty) notes.push(`Mighty Summoner: ${d.name} has ${mighty} more hit points, and its natural weapons count as magical.`);
        if (durable) notes.push(`Durable Summons: ${x.count > 1 ? "each has" : `${d.name} has`} 30 temporary hit points.`);
      }
      notes.push(`${creatures.map((x) => `${x.count > 1 ? `${x.count} × ` : ""}${reg.find(x.creature, "creature")?.name ?? x.creature}`).join(", ")} ${creatures.reduce((t, x) => t + x.count, 0) > 1 ? "appear" : "appears"}.`);
      break;
    }

    case "summonHp": {
      const x = c.summons.find((s) => s.id === op.payload.id);
      if (!x) break;
      const def = reg.find(x.creature, "creature");
      const who = x.name ?? def?.name ?? "It";
      if (op.payload.temp !== undefined) {
        if (op.payload.temp > (x.temp ?? 0)) {
          x.temp = op.payload.temp;
          notes.push(`${who}: ${op.payload.temp} temporary HP.`);
        } else notes.push(`${who}: temporary HP don't stack, keeping ${x.temp}.`);
        if (op.payload.hp === undefined && op.payload.damage === undefined) break;
      }
      let target = op.payload.hp ?? x.hp;
      if (op.payload.damage !== undefined) {
        // Its stat block's defenses, plus any from effects on it (Protection from Energy, Stoneskin);
        // "from nonmagical weapons" ones don't count against a magical (silvered, adamantine) attack.
        const block = summonBlock(reg, x);
        const r = damageAfterDefenses(op.payload.damage, op.payload.type, block?.defenses ?? { resist: [], immune: [], vulnerable: [] }, {
          ...(op.payload.magical ? { magical: true } : {}),
          ...(op.payload.silvered ? { silvered: true } : {}),
          ...(op.payload.adamantine ? { adamantine: true } : {}),
        });
        for (const n of r.notes) notes.push(`${who}: ${n}`);
        let amount = r.amount;
        // Temporary hit points go first (Durable Summons).
        if (x.temp) {
          const absorbed = Math.min(x.temp, amount);
          x.temp -= absorbed;
          amount -= absorbed;
          if (!x.temp) {
            delete x.temp;
            x.effects = tempGoneOn(x.effects, who) as typeof x.effects;
          }
          if (absorbed) notes.push(`${who}: temporary HP absorbed ${absorbed}.`);
        }
        target = Math.max(0, x.hp - amount);
      }
      const max = (def?.hp ?? target) + summonHpBonus(x, reg);
      const lost = x.hp - Math.min(max, target);
      x.hp = Math.min(max, target);
      // Its own concentration: damage asks for a Constitution save (DC 10 or half the damage); at 0 HP it ends.
      if (x.concentrating && lost > 0) {
        if (x.hp === 0) {
          dropSummonConcentration(x, x.concentrating);
          delete x.concentrating;
        }
        else {
          const dc = Math.max(10, Math.floor(lost / 2));
          notes.push(`It's concentrating on ${x.concentrating}: Constitution save, DC ${dc}.`);
          prompts.push({ kind: "concentration", dc, spell: x.concentrating, summon: x.id });
        }
      }
      if (x.hp === 0 && lost > 0) notes.push(`${who} drops to 0 HP.`);
      break;
    }

    case "companionInitiative": {
      const st = (c.companions[op.payload.companion] ??= { states: [] });
      st.initiative = op.payload.value;
      break;
    }

    case "guardianShield": {
      const comp = sheet.companions.find((x) => x.id === op.payload.companion);
      if (!comp) {
        notes.push(`No companion "${op.payload.companion}".`);
        break;
      }
      const name = comp.name;
      const st = (c.companions[comp.id] ??= { states: [] });
      if (comp.custom?.from !== "creature:shield-guardian") notes.push(`${name} isn't made from the Shield Guardian. Used anyway.`);
      if (!wearsMastersAmulet()) notes.push(`You don't wear ${name}'s Master's Amulet: its Shield protects the amulet's wearer. Used anyway.`);
      if (st.away) notes.push(`${name} is away. Used anyway.`);
      if (st.hp?.current === 0) notes.push(`${name} is at 0 HP. Used anyway.`);
      const u = (st.used ??= { ...NO_TURN_USED });
      if (u.reaction) notes.push(`${name}'s reaction is already used this round. Used anyway.`);
      u.reaction = true;
      if (c.effects.some((e) => e.effect === "effect:guardian-shield")) notes.push(`${name}'s Shield is already on you.`);
      else c.effects.push({ id: `guardian-shield-${op.id}`, effect: "effect:guardian-shield", untilTurnStart: true, from: `${name}'s Shield` });
      notes.push(`${name}'s Shield: +2 AC against this attack (it has to be within 5 ft of you). Remove it once the attack is resolved.`);
      break;
    }

    case "companionEconomy": {
      const comp = sheet.companions.find((x) => x.id === op.payload.companion);
      const st = (c.companions[op.payload.companion] ??= { states: [] });
      const name = comp?.name ?? "It";
      if (op.payload.newTurn) {
        st.used = { ...NO_TURN_USED };
        // Its Dodge or Ready lasted until the start of its next turn: this one.
        if (st.states?.length) {
          notes.push(`${name}: ${st.states.map((x) => x.name).join(", ")} ended.`);
          st.states = [];
        }
        if (comp?.turn === "own") countDownCompanion(op.payload.companion);
        break;
      }
      if (op.payload.commanded) {
        if (op.payload.commanded === "none") delete st.commanded;
        // Commanded to take any action wins over commanded to attack.
        else if (!(st.commanded === "any" && op.payload.commanded === "attack")) st.commanded = op.payload.commanded;
      }
      const u = (st.used ??= { ...NO_TURN_USED });
      if (op.payload.move !== undefined) {
        u.moved = Math.max(0, u.moved + op.payload.move);
        // Switching speeds: what it has moved comes off the new speed (PHB p. 190).
        const mode = op.payload.mode ?? "walk";
        const speed = (comp?.form?.speeds[mode] ?? 0) * (1 + u.dashes);
        if (op.payload.move > 0 && u.moved > speed) notes.push(`${u.moved} ft is beyond ${name}'s ${mode} speed (${speed} ft) this turn.`);
      }
      if (op.payload.dash !== undefined) u.dashes = Math.max(0, u.dashes + (op.payload.dash ? 1 : -1));
      const k = op.payload.kind;
      if (k === "attack") {
        if (op.payload.used) {
          if (u.attacks === 0) u.action = true;
          u.attacks += 1;
          const per = comp?.form?.attacksPerAction ?? 1;
          if (u.attacks > per) notes.push(`That's attack ${u.attacks} of ${per} for ${name}'s Attack action.`);
        } else {
          u.attacks = Math.max(0, u.attacks - 1);
          if (u.attacks === 0) u.action = false;
        }
      } else if (k) {
        if (op.payload.used && u[k]) notes.push(`${name}'s ${k === "bonus" ? "bonus action" : k} is already used this turn. Used anyway.`);
        u[k] = op.payload.used;
      }
      break;
    }

    case "summonInitiative": {
      for (const x of c.summons) if (x.group === op.payload.group && (!op.payload.id || x.id === op.payload.id)) x.initiative = op.payload.value;
      break;
    }

    case "summonEconomy": {
      const x = c.summons.find((s) => s.id === op.payload.id);
      if (!x) break;
      const u = (x.used ??= { action: false, bonus: false, reaction: false, attacks: 0, moved: 0, dashes: 0 });
      if (op.payload.newTurn) {
        x.used = { action: false, bonus: false, reaction: false, attacks: 0, moved: 0, dashes: 0 };
        // Its timed effects count down at the start of its turn.
        const left = (x.effects ?? []).map((e) => (e.rounds !== undefined ? { ...e, rounds: e.rounds - 1 } : e));
        const gone = left.filter((e) => e.rounds === 0);
        x.effects = left.filter((e) => e.rounds !== 0);
        if (gone.length) notes.push(`Ended on it: ${gone.map((e) => reg.find(reg.effectId(e.effect), "effect")?.name ?? e.effect).join(", ")}.`);
        break;
      }
      if (op.payload.move !== undefined) {
        u.moved = Math.max(0, (u.moved ?? 0) + op.payload.move);
        // Switching speeds: what it has moved comes off the new speed (PHB p. 190).
        const speeds = summonBlock(reg, x)?.speeds ?? {};
        const mode = op.payload.mode ?? "walk";
        const speed = (speeds[mode] ?? 0) * (1 + (u.dashes ?? 0));
        if (op.payload.move > 0 && u.moved > speed) notes.push(`${u.moved} ft is beyond its ${mode} speed (${speed} ft) this turn.`);
      }
      if (op.payload.dash !== undefined) u.dashes = Math.max(0, (u.dashes ?? 0) + (op.payload.dash ? 1 : -1));
      const k = op.payload.kind;
      if (k === "attack") {
        if (op.payload.used) {
          if (u.attacks === 0) u.action = true;
          u.attacks += 1;
          const per = (() => {
            const d = reg.find(x.creature, "creature");
            const m = d?.actions.find((a) => /^multiattack/i.test(a.name));
            const n = m ? /makes (two|three|four|five) /i.exec(m.text)?.[1] : undefined;
            return n ? ({ two: 2, three: 3, four: 4, five: 5 } as Record<string, number>)[n.toLowerCase()]! : m ? 2 : 1;
          })();
          if (u.attacks > per) notes.push(`That's attack ${u.attacks} of ${per} for its Attack action.`);
        } else {
          u.attacks = Math.max(0, u.attacks - 1);
          if (u.attacks === 0) u.action = false;
        }
      } else if (k) {
        if (op.payload.used && u[k]) notes.push(`Its ${k === "bonus" ? "bonus action" : k} is already used this turn. Used anyway.`);
        u[k] = op.payload.used;
      }
      break;
    }

    case "summonEffect": {
      const x = c.summons.find((s) => s.id === op.payload.id);
      if (!x) break;
      const effect = reg.effectId(op.payload.effect);
      if (op.payload.add) {
        const ed = reg.find(effect, "effect");
        const cd = reg.find(x.creature, "creature");
        if (ed && ed.category === "condition" && (cd?.conditionImmune ?? []).some((k) => k.toLowerCase() === ed.name.toLowerCase()))
          notes.push(`${x.name ?? cd?.name ?? "It"} is immune to being ${ed.name.toLowerCase()}. Added anyway.`);
        // Flying creatures fall when knocked prone or unable to move, unless they hover (PHB p. 191).
        if (ed && cd?.speed.fly && !cd.speed.hover && /^(prone|grappled|restrained|paralyzed|petrified|stunned|unconscious)$/i.test(ed.name))
          notes.push(`If ${x.name ?? cd.name} is flying, it falls (it can't hover).`);
      }
      const def = reg.find(effect, "effect");
      const ctxFor = (slotLevel?: number) => ({ pb: 2, mods: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }, level: 1, classLevels: {}, slotLevel: slotLevel ?? def?.upcast?.baseLevel ?? 1 });
      // Aid: the maximum and the current hit points both go up, and come back down when it ends.
      const hpGain = (slotLevel?: number) => {
        let n = 0;
        for (const m of def?.modifiers ?? []) if (m.selector === "stat.hp.max" && m.op === "add" && m.value !== undefined) n += evalFlatSafe(m.value, ctxFor(slotLevel));
        return n;
      };
      if (op.payload.add) {
        const inst = {
          // The operation's own id: the same every time the log is replayed.
          id: op.id,
          effect,
          ...(op.payload.rounds ? { rounds: op.payload.rounds } : {}),
          ...(op.payload.choice ? { choice: op.payload.choice } : {}),
          ...(op.payload.slotLevel ? { slotLevel: op.payload.slotLevel } : {}),
          ...(op.payload.concentration ? { concentration: true } : {}),
        };
        x.effects = [...(x.effects ?? []), inst];
        const gain = hpGain(op.payload.slotLevel);
        if (gain > 0 && x.hp > 0) {
          x.hp += gain;
          notes.push(`+${gain} hit points (maximum and current).`);
        }
      } else {
        const gone = (x.effects ?? []).filter((e) => (op.payload.instance ? e.id === op.payload.instance : e.effect === effect || e.id === op.payload.effect));
        x.effects = (x.effects ?? []).filter((e) => !gone.includes(e));
        for (const g of gone) {
          const loss = hpGain(g.slotLevel);
          if (loss > 0) {
            const max = (reg.find(x.creature, "creature")?.hp ?? x.hp) + summonHpBonus(x, reg);
            x.hp = Math.min(x.hp, max);
          }
        }
        if (!gone.length) notes.push("That effect isn't on it.");
      }
      break;
    }

    case "summonEffectEdit": {
      const x = c.summons.find((s) => s.id === op.payload.id);
      const e = x?.effects?.find((y) => y.id === op.payload.instance);
      if (!x || !e) {
        notes.push("That effect isn't on it.");
        break;
      }
      if (op.payload.rounds === null) delete e.rounds;
      else if (op.payload.rounds !== undefined) e.rounds = op.payload.rounds;
      if (op.payload.choice !== undefined) e.choice = op.payload.choice;
      if (op.payload.slotLevel !== undefined && op.payload.slotLevel !== e.slotLevel) {
        // Aid cast higher: hit points follow the new level.
        const before = summonHpBonus(x, reg);
        e.slotLevel = op.payload.slotLevel;
        const after = summonHpBonus(x, reg);
        if (after !== before) {
          x.hp = Math.max(0, x.hp + (after - before));
          notes.push(`${after > before ? "+" : ""}${after - before} hit points (maximum and current).`);
        }
      }
      if (e.rounds === 0) {
        x.effects = x.effects!.filter((y) => y !== e);
        notes.push("Its time is up: removed.");
      }
      break;
    }

    case "giveLife": {
      const { summon, action, amount, target, targetName } = op.payload;
      const x = c.summons.find((s) => s.id === summon);
      if (!x) break;
      const who = x.name ?? reg.find(x.creature, "creature")?.name ?? "It";
      if (target === "me") {
        const before = c.hp.current;
        if (before > 0) notes.push(`You're at ${before} HP, not 0: Give Life is for a creature at 0 hit points.`);
        c.hp.current = Math.min(maxHp, before + amount);
        if (before === 0 && c.hp.current > 0) {
          c.deathSaves = { successes: 0, failures: 0 };
          notes.push("Back on your feet: death saves cleared.");
        }
        notes.push(`You regain ${amount} HP (${c.hp.current} of ${maxHp}).`);
      } else notes.push(`${targetName ?? "The creature"} regains ${amount} HP.`);
      // Its current and maximum hit points drop by as much.
      const adj = (x.maxHpAdjust ??= { reduce: 0, increase: 0 });
      adj.reduce += amount;
      const max = (reg.find(x.creature, "creature")?.hp ?? x.hp) + summonHpBonus(x, reg);
      x.hp = Math.max(0, Math.min(max, x.hp - amount));
      notes.push(`${who}: ${x.hp} of ${max} HP${x.hp === 0 ? ", it drops to 0" : ""}.`);
      // Using it ends its Invisibility.
      if (x.concentrating && /invisib/i.test(x.concentrating)) {
        delete x.concentrating;
        notes.push(`${who} is visible again.`);
      }
      const u = (x.used ??= { action: false, bonus: false, reaction: false, attacks: 0, moved: 0, dashes: 0 });
      u.bonus = true;
      x.recharge = [...new Set([...(x.recharge ?? []), action])];
      break;
    }

    case "summonMaxHpAdjust": {
      const x = c.summons.find((s) => s.id === op.payload.id);
      if (!x) break;
      const adj = (x.maxHpAdjust ??= { reduce: 0, increase: 0 });
      if (op.payload.reduce !== undefined) adj.reduce = op.payload.reduce;
      if (op.payload.increase !== undefined) adj.increase = op.payload.increase;
      if (!adj.reduce && !adj.increase) delete x.maxHpAdjust;
      const max = (reg.find(x.creature, "creature")?.hp ?? x.hp) + summonHpBonus(x, reg);
      // Like yours: the maximum moves; current hit points can't stay above it.
      x.hp = Math.max(0, Math.min(max, x.hp));
      notes.push(`Its maximum hit points: ${max}.`);
      break;
    }

    case "setInspiration": {
      const before = c.inspirations ?? 0;
      c.inspirations = op.payload.count;
      c.inspiration = op.payload.count > 0;
      if (op.payload.count < before) notes.push("Inspiration: advantage on one attack roll, saving throw or ability check.");
      break;
    }

    case "setMaxHpAdjust": {
      const adj = (c.maxHpAdjust ??= { reduce: 0, increase: 0 });
      if (op.payload.reduce !== undefined) adj.reduce = op.payload.reduce;
      if (op.payload.increase !== undefined) adj.increase = op.payload.increase;
      const max = derive(c, reg).hpMax.total;
      if (c.hp.current > max) c.hp.current = max;
      if (!adj.reduce && !adj.increase) notes.push("Back to your normal maximum hit points.");
      else notes.push(`Maximum hit points now ${max}.`);
      break;
    }

    case "setAbilityAdjust": {
      const { ability, ...rest } = op.payload;
      const cur = (c.abilityAdjust[ability] ??= { bonus: 0, penalty: 0, penaltyEndsOnRest: false });
      if (rest.bonus !== undefined) cur.bonus = rest.bonus;
      if (rest.penalty !== undefined) cur.penalty = rest.penalty;
      if (rest.penaltyEndsOnRest !== undefined) cur.penaltyEndsOnRest = rest.penaltyEndsOnRest;
      if (rest.setTo === null) delete cur.setTo;
      else if (rest.setTo !== undefined) cur.setTo = rest.setTo;
      if (rest.setNote !== undefined) {
        if (rest.setNote) cur.setNote = rest.setNote;
        else delete cur.setNote;
      }
      if (rest.addPermanent && rest.addPermanent.amount) (cur.permanent ??= []).push(rest.addPermanent);
      if (rest.removePermanent !== undefined) cur.permanent?.splice(rest.removePermanent, 1);
      if (cur.permanent && !cur.permanent.length) delete cur.permanent;
      if (!cur.bonus && !cur.penalty && cur.setTo === undefined && !cur.permanent) delete c.abilityAdjust[ability];
      const score = derive(c, reg).abilities[ability].score.total;
      if (score <= 0) notes.push(`${ability.toUpperCase()} is ${score}. A shadow's Strength drain kills at 0.`);
      break;
    }

    case "setHpRoll": {
      const cl = c.classes.find((x) => x.class === op.payload.class);
      if (!cl) {
        notes.push("No such class on this character.");
        break;
      }
      const def = reg.find(op.payload.class, "class");
      const avg = def ? def.hitDie / 2 + 1 : 1;
      const rolls = [...(cl.hpRolls ?? [])];
      while (rolls.length < op.payload.index) rolls.push(avg);
      rolls[op.payload.index] = op.payload.value;
      cl.hpRolls = rolls;
      if (def && op.payload.value > def.hitDie) notes.push(`${op.payload.value} is more than a d${def.hitDie} can roll.`);
      break;
    }

    case "summonCast": {
      const x = c.summons.find((s) => s.id === op.payload.id);
      if (!x) break;
      const who = x.name ?? reg.find(x.creature, "creature")?.name ?? "It";
      const { key, max, economy, spell } = op.payload;
      if (op.payload.restore) {
        if (key && x.spellUses?.[key]) x.spellUses[key] -= 1;
        break;
      }
      if (key) {
        const uses = (x.spellUses ??= {});
        uses[key] = (uses[key] ?? 0) + 1;
        if (max !== undefined && uses[key]! > max) notes.push(`Beyond its stat block: ${uses[key]} of ${max}${key.startsWith("slot:") ? ` level ${key.slice(5)} slots` : " a day"}.`);
      }
      if (economy !== "none") {
        const u = (x.used ??= { action: false, bonus: false, reaction: false, attacks: 0, moved: 0, dashes: 0 });
        if (u[economy]) notes.push(`Its ${economy === "bonus" ? "bonus action" : economy} was already used this turn.`);
        u[economy] = true;
      }
      if (op.payload.concentration) {
        if (x.concentrating && x.concentrating !== spell) {
          notes.push(`${x.concentrating} ends: ${who} now concentrates on ${spell}.`);
          dropSummonConcentration(x, x.concentrating);
        }
        x.concentrating = spell;
      }
      break;
    }

    case "summonConcentration": {
      const x = c.summons.find((s) => s.id === op.payload.id);
      if (!x) break;
      if (x.concentrating && x.concentrating !== op.payload.spell) dropSummonConcentration(x, x.concentrating);
      if (op.payload.spell) x.concentrating = op.payload.spell;
      else delete x.concentrating;
      break;
    }

    case "dismiss": {
      const before = c.summons.length;
      c.summons = c.summons.filter((s) => !(op.payload.id ? s.id === op.payload.id : s.group === op.payload.group));
      if (c.summons.length === before) notes.push("Nothing to dismiss.");
      break;
    }

    case "revert": {
      if (!c.shape) {
        notes.push("Already in your normal form.");
        break;
      }
      const d = reg.find(c.shape.creature, "creature");
      // Leaving Wild Shape early takes a bonus action; Polymorph ends when the spell does.
      if (c.shape.kind === "wildshape" && !op.payload.why) spendTurn("bonus");
      // Changing back from your own Polymorph, True Polymorph or Shapechange ends the spell.
      if (c.shape.ownSpell && ["spell:polymorph", "spell:true-polymorph", "spell:shapechange"].includes(c.concentration?.spell ?? "")) {
        delete c.concentration;
        c.effects = c.effects.filter((e) => !e.concentration);
      }
      delete c.shape;
      notes.push(`${op.payload.why ?? `No longer ${d?.name ?? "transformed"}`}: back in your normal form with ${c.hp.current} HP.`);
      break;
    }

    case "restoreHitDie": {
      const used = c.hitDiceUsed[op.payload.die] ?? 0;
      if (used === 0) notes.push(`No spent ${op.payload.die} Hit Dice.`);
      else c.hitDiceUsed[op.payload.die] = used - 1;
      break;
    }

    case "spendHitDie": {
      const { die, roll } = op.payload;
      const pool = sheet.hitDice.find((h) => h.die === die);
      const used = c.hitDiceUsed[die] ?? 0;
      if (!pool || used >= pool.total) {
        notes.push(`No ${die} Hit Dice left.`);
        break;
      }
      c.hitDiceUsed[die] = used + 1;
      const con = sheet.abilities.con.modifier;
      if (op.payload.reduce) {
        const raw = roll + con;
        notes.push(`Durable: Hit Die ${die} rolled ${roll}, ${con >= 0 ? "+" : "−"} ${Math.abs(con)} Constitution = ${raw}${raw < 3 ? ", minimum 3" : ""}: damage reduced by ${Math.max(3, raw)}.`);
        break;
      }
      // Durable: a Hit Die heals at least twice your Constitution modifier (minimum 2).
      const floor = sheet.rules.durable ? Math.max(2, 2 * con) : 0;
      // Periapt of Wound Closure: twice the hit points.
      const mult = sheet.hitDieMultiplier;
      // Several at once (a short rest): each die on its own, as long as there are dice left.
      const rolls = [roll, ...(op.payload.more ?? [])];
      let spent = 0;
      for (const [i, r] of rolls.entries()) {
        if (i > 0) {
          if ((c.hitDiceUsed[die] ?? 0) >= pool.total) {
            notes.push(`No ${die} Hit Dice left after ${spent}: the other ${rolls.length - i} weren't spent.`);
            break;
          }
          c.hitDiceUsed[die] = (c.hitDiceUsed[die] ?? 0) + 1;
        }
        spent++;
        const base = Math.max(0, r + con, floor);
        const healed = mult ? base * mult.value : base;
        c.hp.current = Math.min(maxHp, c.hp.current + healed);
        notes.push(`Hit Die ${die}: ${r} + Constitution ${con} = ${r + con}${base > r + con ? `, Durable makes it ${base}` : ""}${mult ? `, ×${mult.value} (${mult.label}) = ${healed}` : ""} HP.`);
      }
      break;
    }

    case "rest": {
      const kind = op.payload.kind;
      // Only one long rest in 24 hours benefits you (PHB p. 186): a second is warned, never refused.
      // (Not on a campaign clock: the DM moves the date, so a rest the same in-world day says nothing.)
      if (kind === "long" && !c.story.calendar.campaign && c.lastLongRestAt !== undefined && c.story.calendar.minutes - c.lastLongRestAt < 1440)
        notes.push("⚠ Another long rest within 24 hours of the last one: a character can benefit from only one long rest in 24 hours. Done anyway.");
      if (op.payload.by) notes.push(`${op.payload.by}: the benefits of a ${kind} rest.`);
      // The table's limit: 3 short rests between long rests. A fourth is warned, never refused.
      if (kind === "short") {
        const n = (c.shortRests ?? 0) + 1;
        if (n > SHORT_RESTS) notes.push(`⚠ Short rest ${n} since your last long rest: the table allows ${SHORT_RESTS}. Done anyway.`);
        c.shortRests = n;
      } else delete c.shortRests;
      passMinutes(op.payload.minutes ?? (kind === "short" ? 60 : 480));
      if (kind === "long") {
        c.lastLongRestAt = c.story.calendar.minutes;
        // A new day too, when the player says so (the calendar only; nothing else counts down). The day that passed counts
        // toward the next long rest's 24 hours.
        if (op.payload.addDay && !c.story.calendar.campaign) c.story.calendar.minutes += 1440;
      }
      // Penalties that last until a rest (a shadow's Strength drain) end.
      for (const [ab, adj] of Object.entries(c.abilityAdjust)) {
        if (!adj?.penalty || !adj.penaltyEndsOnRest) continue;
        adj.penalty = 0;
        notes.push(`${ab.toUpperCase()} penalty ends with the rest.`);
        if (!adj.bonus && adj.setTo === undefined && !adj.permanent) delete c.abilityAdjust[ab as keyof typeof c.abilityAdjust];
      }
      c.healerUsed = [];
      // Effects that last until a rest: "short" ends at any rest, "long" at a long one.
      const ending = c.effects.filter((e) => e.untilRest === "short" || (e.untilRest === "long" && kind === "long"));
      if (ending.length) {
        notes.push(`Ended with the rest: ${ending.map((e) => e.custom?.name ?? reg.find(e.effect, "effect")?.name ?? e.effect).join(", ")}.`);
        removeEffects(ending);
      }
      // Extra spells (beyond the rules): the "since short rest" count restarts on any rest, "since long rest" on a long one.
      for (const [k, n] of Object.entries(c.extraCasts ?? {})) {
        if (kind === "long") delete c.extraCasts[k];
        else c.extraCasts[k] = { ...n, short: 0 };
      }
      // Sorcerous Restoration: some uses back at the end of a short rest (a long rest restores them all anyway).
      if (kind === "short")
        for (const g of sheet.shortRestRegains) {
          const r = sheet.resources.find((x) => x.id === g.resource);
          if (!r || r.used <= 0 || r.reset === "short") continue;
          const back = Math.min(g.amount, r.used);
          c.resourcesUsed[r.id] = r.used - back;
          notes.push(`${g.from}: ${back} ${r.name} back.`);
        }
      const resets = kind === "short" ? ["short"] : ["short", "long", "dawn"];
      // Held for some long rests (Limited Wish: 1d4): this one counts; the last one brings it back.
      if (kind === "long")
        for (const [id, h] of Object.entries(c.resourceHolds ?? {})) {
          if (h.rests === undefined) continue;
          if (h.rests <= 1) {
            delete c.resourceHolds![id];
            notes.push(`${h.from}: back after the long rests it needed.`);
          } else {
            c.resourceHolds![id] = { ...h, rests: h.rests - 1 };
            notes.push(`${h.from}: ${h.rests - 1} more long rest${h.rests - 1 === 1 ? "" : "s"} before it's back.`);
          }
        }
      if (c.resourceHolds && !Object.keys(c.resourceHolds).length) delete c.resourceHolds;
      // Held for days (Divine Intervention after it worked): not back with the rest.
      const held = (id: string) => !!c.resourceHolds?.[id];
      for (const r of sheet.resources) if (held(r.id) && resets.includes(r.reset) && r.used > 0) notes.push(`${r.name}: not back with the rest; it waits for its days to pass (or restore it by hand).`);
      const restored = sheet.resources.filter((r) => resets.includes(r.reset) && r.used > 0 && !held(r.id)).map((r) => r.name);
      for (const r of sheet.resources) if (resets.includes(r.reset) && !held(r.id)) delete c.resourcesUsed[r.id];
      // Rolls kept in advance (Portent) are lost when their resource comes back.
      for (const r of sheet.resources) if (r.pool && resets.includes(r.reset)) delete c.pools[r.id];
      if (c.pactSlotsUsed > 0) restored.push("Pact Magic slots");
      c.pactSlotsUsed = 0;

      if (kind === "short" && sheet.features.some((f) => f.id === "feature:deft-explorer-tireless")) {
        const ex = c.effects.find((e) => e.effect === "condition:exhaustion");
        if (ex) {
          const lvl = (ex.level ?? 1) - 1;
          if (lvl <= 0) removeEffects([ex]);
          else ex.level = lvl;
          notes.push(lvl <= 0 ? "Tireless: exhaustion gone with the short rest." : `Tireless: exhaustion down to level ${lvl} with the short rest.`);
        }
      }
      if (kind === "long") {
        if (Object.values(c.slotsUsed).some((n) => n > 0)) restored.push("Spell slots");
        c.slotsUsed = {};
        c.extraSlots = {};
        c.hp.current = maxHp;
        c.hp.temp = 0;
        if (c.shape) {
          delete c.shape;
          notes.push("A long rest is longer than a transformation lasts: back in your normal form.");
        }
        c.deathSaves = { successes: 0, failures: 0 };
        // Regain spent Hit Dice up to half the character's total (minimum 1), largest dice first; Durable regains them all.
        let regain = sheet.rules.durable ? sheet.level : Math.max(1, Math.floor(sheet.level / 2));
        const pools = [...sheet.hitDice].sort((a, b) => Number(b.die.slice(1)) - Number(a.die.slice(1)));
        for (const p of pools) {
          const spent = c.hitDiceUsed[p.die] ?? 0;
          const back = Math.min(spent, regain);
          if (back > 0) c.hitDiceUsed[p.die] = spent - back;
          regain -= back;
        }
        for (const comp of sheet.companions) if (c.companions[comp.id]) delete c.companions[comp.id]!.hp;
        notes.push(`Long rest: HP full, spell slots and long-rest features restored, ${sheet.rules.durable ? "all your Hit Dice regained (Durable)" : "half your Hit Dice regained"}.`);
        // Back from the dead: the −4 eases by 1 with each long rest.
        const back = c.effects.find((e) => e.effect === RETURNED_EFFECT);
        if (back) {
          const lvl = (back.level ?? 1) - 1;
          if (lvl <= 0) {
            removeEffects([back]);
            notes.push("Back from the dead: the penalty is gone.");
          } else {
            back.level = lvl;
            notes.push(`Back from the dead: the penalty is now −${lvl}.`);
          }
        }
        // Exhaustion drops one level after a long rest (with food and drink).
        const ex = c.effects.find((e) => e.effect === "condition:exhaustion");
        if (ex) {
          const lvl = (ex.level ?? 1) - 1;
          if (lvl <= 0) {
            removeEffects([ex]);
            notes.push("Exhaustion gone.");
          } else {
            ex.level = lvl;
            notes.push(`Exhaustion down to level ${lvl}.`);
          }
        }
      }
      if (restored.length) notes.push(`Restored: ${restored.join(", ")}.`);
      // Items that get charges back at dawn: rolled on the item.
      if (kind === "long") {
        const dawn = c.inventory.filter((i) => (i.chargesUsed ?? 0) > 0 && reg.find(i.item, "item")?.charges?.regain);
        if (dawn.length) notes.push(`At dawn, charges come back: ${dawn.map((i) => `${i.name ?? reg.find(i.item, "item")!.name} (${reg.find(i.item, "item")!.charges!.regain})`).join(", ")}; roll it on the item.`);
        // An eladrin can change season after a long rest.
        if (c.race === "race:eladrin") {
          const season = c.choices["race:eladrin"]?.season?.[0];
          notes.push(season ? `Eladrin: your season is ${season}; you can change it now (Choices).` : "Eladrin: choose your season (Choices).");
        }
        // Things that last until your next long rest (Master Scrivener's scroll).
        const fading = c.inventory.filter((i) => i.untilLongRest);
        if (fading.length) {
          c.inventory = c.inventory.filter((i) => !i.untilLongRest);
          notes.push(`Gone with the long rest: ${fading.map((i) => i.name ?? reg.find(i.item, "item")?.name ?? i.item).join(", ")}.`);
        }
        // Effects a long rest puts on you (Tranquility: Sanctuary for 8 hours): a fresh one replaces the last.
        for (const g of sheet.afterLongRest) {
          const def = reg.find(reg.effectId(g.effect), "effect");
          removeEffects(c.effects.filter((e) => e.effect === g.effect && e.from === g.from));
          const entry: Character["effects"][number] = { id: `${op.id}-${g.effect}`, effect: g.effect, from: g.from };
          if (g.minutes) entry.minutes = g.minutes;
          else entry.untilRest = "long";
          if (!c.combat) entry.outOfCombat = true;
          c.effects.push(entry);
          notes.push(`${g.from}: ${def?.name ?? g.effect} on you${g.minutes ? ` for ${g.minutes >= 60 && g.minutes % 60 === 0 ? `${g.minutes / 60} hours` : `${g.minutes} minutes`}` : " until your next long rest"}${g.dc !== undefined ? ` (save DC ${g.dc})` : ""}.`);
        }
      }
      // Celestial Resilience (Celestial warlock, 10th): temporary hit points at the end of every short or long rest.
      {
        const cr = sheet.actions.find((x) => x.id === "celestial-resilience");
        const n = cr?.tempHp && !cr.tempHp.dice.length ? cr.tempHp.flat : 0;
        if (n > 0 && n > c.hp.temp) {
          c.hp.temp = n;
          notes.push(`Celestial Resilience: ${n} temporary hit points (up to five allies get ${Math.max(0, Math.floor((c.classes.find((x) => x.class === "class:warlock")?.level ?? 0) / 2) + Math.floor(((sheet.abilities.cha.score.total ?? 10) - 10) / 2))} each).`);
        }
      }
      break;
    }

    case "useAction": {
      const a = sheet.actions.find((x) => x.id === op.payload.action);
      // A log from when the Raven Queen's resistance was an action of its own: what it did then.
      if (!a && op.payload.action === "raven-queen-ghostly") {
        c.effects.push({ id: `${op.id}-turn`, effect: "custom", custom: { name: "Blessing of the Raven Queen: ghostly", modifiers: [] }, untilTurnStart: true, rounds: 1, toggles: [op.payload.action], ...(c.combat ? {} : { outOfCombat: true }) });
        c.toggles = [...new Set([...c.toggles, op.payload.action])];
        break;
      }
      if (!a) {
        notes.push(`Unknown feature "${op.payload.action}".`);
        break;
      }
      // A use that ends its own effect (Booming Blade's thunder when the target moves): the tag goes, and
      // concentration on that spell with it.
      if (a.endsSource && a.effectInstanceId) {
        const inst = c.effects.find((e) => e.id === a.effectInstanceId);
        if (inst) {
          const spell = inst.effect.replace(/^effect:/, "spell:");
          if (inst.concentration && c.concentration?.spell === spell) endConcentration(c, notes, `${effectName(inst)} ends.`);
          else {
            removeEffects([inst]);
            notes.push(`${effectName(inst)} ends.`);
          }
        }
      }
      // A pick past what it allows (the Moonblade's bonus): not done.
      if (a.choose && a.choiceToggles && op.payload.choice && !(op.payload.choice in a.choiceToggles) && Object.keys(a.choiceToggles).length) {
        notes.push(`${a.name}: ${op.payload.choice} is more than it allows (${a.choose.options.join(", ")}). Nothing changed.`);
        break;
      }
      // Flexible Casting: sorcery points into a spell slot, or a slot into points.
      if (a.flexibleCasting) {
        const lvl = Number(/Level (\d)/.exec(op.payload.choice ?? "")?.[1] ?? 0);
        const pts = sheet.resources.find((r) => r.id === "sorcery-points");
        if (!lvl || !pts) {
          notes.push(lvl ? "No sorcery points." : "Choose a slot level.");
          break;
        }
        if (a.flexibleCasting === "toSlot") {
          const cost = FLEX_COST[lvl] ?? 0;
          if (pts.remaining < cost) notes.push(`That costs ${cost} sorcery points and you have ${pts.remaining}. Done anyway.`);
          c.resourcesUsed[pts.id] = Math.min(pts.max, pts.used + cost);
          c.extraSlots[String(lvl)] = (c.extraSlots[String(lvl)] ?? 0) + 1;
          notes.push(`A level ${lvl} spell slot created (it vanishes on a long rest). ${Math.max(0, pts.remaining - cost)} sorcery points left.`);
        } else if (/^Pact/.test(op.payload.choice ?? "")) {
          // A Pact Magic slot into points (it comes back on a short rest; the points don't).
          if (!sheet.pactSlots || c.pactSlotsUsed >= sheet.pactSlots.count) notes.push("No Pact Magic slot left. Done anyway.");
          else c.pactSlotsUsed += 1;
          const gained = Math.min(lvl, pts.used);
          c.resourcesUsed[pts.id] = pts.used - gained;
          notes.push(`+${gained} sorcery points${gained < lvl ? " (you can't go above your maximum)" : ""}: ${pts.remaining + gained} now.`);
        } else {
          const slot = sheet.spellSlots.find((s) => s.level === lvl);
          if (!slot || slot.total - slot.used <= 0) notes.push(`No level ${lvl} slot left. Done anyway.`);
          c.slotsUsed[String(lvl)] = (c.slotsUsed[String(lvl)] ?? 0) + 1;
          const gained = Math.min(lvl, pts.used);
          c.resourcesUsed[pts.id] = pts.used - gained;
          notes.push(`+${gained} sorcery points${gained < lvl ? " (you can't go above your maximum)" : ""}: ${pts.remaining + gained} now.`);
        }
        spendTurn(a.economy, (cb) => {
          cb.usedThisTurn = [...cb.usedThisTurn, a.id];
        });
        break;
      }
      // Haste: its own extra action, once per turn: one weapon attack, Dash, Disengage, Hide or Use an Object.
      if (a.limited) {
        const cb = c.combat;
        const pick = op.payload.choice ?? "";
        if (cb?.usedThisTurn.includes(a.id)) notes.push(`You've already used ${a.name} this turn. Done anyway.`);
        if (/^Attack/.test(pick)) {
          if (cb) cb.hasteAttack = true;
          notes.push("Make one weapon attack: it doesn't use your Attack action.");
        } else if (pick === "Dash") {
          if (cb) cb.dashes += 1;
          notes.push(`Dash: ${sheet.speed.total * (1 + (cb?.dashes ?? 1))} ft of movement this turn.`);
        } else if (pick === "Disengage") notes.push("Disengage: your movement doesn't provoke opportunity attacks for the rest of this turn.");
        else if (pick === "Hide") notes.push("Hide: make a Dexterity (Stealth) check.");
        else if (pick) notes.push(`${pick}.`);
        if (cb) cb.usedThisTurn = [...cb.usedThisTurn, a.id];
        else notes.push("Not in combat: nothing to track.");
        break;
      }
      const free = op.payload.free === true;
      // Lay on Hands: as many points as the player chose.
      const amount = a.spendAmount && op.payload.amount ? op.payload.amount : a.cost?.amount ?? 1;
      if (a.cost && !free) {
        const used = c.resourcesUsed[a.cost.resource] ?? 0;
        const max = sheet.resources.find((r) => r.id === a.cost!.resource)?.max ?? 0;
        if (a.cost.remaining < amount) notes.push(`${a.cost.name}: ${a.cost.remaining > 0 ? `only ${a.cost.remaining} left` : "none left"}. Used anyway.`);
        c.resourcesUsed[a.cost.resource] = Math.min(max, used + amount);
        if (a.spendAmount) notes.push(`${a.cost.name}: ${Math.max(0, max - used - amount)} left.`);
        // Once every N days (Divine Intervention when the deity answers: 7): a rest doesn't bring it back before then.
        const rolledN = op.payload.rolled;
        if (a.restsAway && rolledN !== undefined && rolledN > 0) {
          c.resourceHolds = { ...(c.resourceHolds ?? {}), [a.cost.resource]: { rests: rolledN, from: a.name } };
          notes.push(`${a.name}: back after ${rolledN} long rest${rolledN === 1 ? "" : "s"}.`);
        }
        if (a.everyDays && (a.everyDaysIfRollAtMost === undefined || (rolledN !== undefined && rolledN <= a.everyDaysIfRollAtMost))) {
          c.resourceHolds = { ...(c.resourceHolds ?? {}), [a.cost.resource]: { until: c.story.calendar.minutes + a.everyDays * 1440, from: a.name } };
          notes.push(`${a.name}: not again for ${a.everyDays} days.`);
        }
      }
      // Its item's charges (Ring of the Great Pine Cone): spent from the item, warned when there aren't enough.
      if (a.charges && a.itemInstanceId && !free) {
        const inst = c.inventory.find((i) => i.id === a.itemInstanceId);
        const idef = inst ? reg.find(inst.item, "item") : undefined;
        if (inst && idef?.charges) {
          const used = inst.chargesUsed ?? 0;
          const left = idef.charges.max - used;
          if (left < a.charges.amount) notes.push(`${a.charges.item}: ${left > 0 ? `only ${left} charge${left === 1 ? "" : "s"} left` : "no charges left"}. Used anyway.`);
          inst.chargesUsed = Math.min(idef.charges.max, used + a.charges.amount);
          notes.push(`${a.charges.item}: ${a.charges.amount} charge${a.charges.amount === 1 ? "" : "s"} spent, ${idef.charges.max - inst.chargesUsed} left.`);
        }
      }
      if (a.spendAmount?.heals && op.payload.healSelf && op.payload.amount) {
        const before = c.hp.current;
        // More healing from something else (Tome of Wound Forbidding: your proficiency bonus).
        if (a.healBonus) notes.push(`${a.healBonus.label}: +${a.healBonus.value}.`);
        c.hp.current = Math.min(maxHp, before + op.payload.amount + (a.healBonus?.value ?? 0));
        if (before === 0 && c.hp.current > 0) c.deathSaves = { successes: 0, failures: 0 };
        notes.push(`Healed ${c.hp.current - before}.`);
      }
      // A number of temporary hit points you say (Blackrazor: the devoured creature's hit point maximum).
      if (a.spendAmount?.tempHp && op.payload.amount) {
        if (op.payload.amount > c.hp.temp) {
          c.hp.temp = op.payload.amount;
          notes.push(`${op.payload.amount} temporary HP.`);
        } else notes.push(`Temporary HP don't stack: keeping ${c.hp.temp}, the higher value.`);
      }
      // On someone else (Vigilant Blessing on an ally): its state isn't yours, and using it again ends yours.
      if (a.toggles.length && a.others && op.payload.onMe === false) {
        if (a.toggles.some((t) => c.toggles.includes(t))) notes.push(`${a.name}: yours ends, it's on the creature you touched now.`);
        c.toggles = c.toggles.filter((t) => !a.toggles.includes(t));
      } else if (a.toggles.length) c.toggles = [...new Set([...c.toggles, ...a.toggles])];
      // Starry Form's constellation: the pick's switch on, the others off.
      if (a.choiceToggles && op.payload.choice) {
        const all = new Set(Object.values(a.choiceToggles).flat());
        c.toggles = [...c.toggles.filter((t) => !all.has(t)), ...(a.choiceToggles[op.payload.choice] ?? [])];
      }
      // Rapid Strike: one more attack this Attack action, once per turn.
      if (a.id === "rapid-strike") {
        const cb = c.combat;
        if (cb?.usedThisTurn.includes(a.id)) notes.push("Rapid Strike was already used this turn. Done anyway.");
        if (cb && cb.attacks > 0) cb.attacks -= 1;
        notes.push("Give up advantage on one attack: one more attack with this Attack action.");
      }
      // Eldritch Master: every Pact Magic slot back.
      if (a.restoresPactSlots) {
        // All of them (Eldritch Master), or this many (Rod of the Pact Keeper: 1).
        const back = a.restoresPactSlots === true ? c.pactSlotsUsed : Math.min(c.pactSlotsUsed, a.restoresPactSlots);
        notes.push(back > 0 ? `${a.name}: ${back} Pact Magic slot${back === 1 ? "" : "s"} back.` : `${a.name}: no Pact Magic slot was spent.`);
        c.pactSlotsUsed -= back;
      }
      // Master Scrivener: the picked spellbook spell on a scroll, written higher; gone at your next long rest.
      if (a.scribesScroll && op.payload.choice) {
        const sp = sheet.spells.find((x) => x.name === op.payload.choice && x.list.id === a.scribesScroll!.list);
        const def = sp ? reg.find(sp.id, "spell") : undefined;
        if (!sp || !def) notes.push(`${a.name}: ${op.payload.choice} isn't in your spellbook.`);
        else {
          const level = Math.min(9, def.level + a.scribesScroll.higher);
          const ord = ["cantrip", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th"][level]!;
          const item = level === 0 ? "item:spell-scroll-cantrip" : `item:spell-scroll-${ord}-level`;
          const id = `${op.id}-scroll`;
          if (reg.has(item) && !c.inventory.some((i) => i.id === id)) {
            c.inventory.push({ id, item, quantity: 1, equipped: false, attuned: false, name: `${def.name} scroll (${a.name})`, scroll: { spell: def.id, level, caster: a.scribesScroll.list }, untilLongRest: true });
            notes.push(`${a.name}: a scroll of ${def.name} at level ${level}, in your items, with your spell save DC and attack bonus. It's gone at the end of your next long rest.`);
          }
        }
      }
      // Stillness of Mind: ends one effect that charms or frightens you (the one picked, or the first there is).
      // Physician's Touch: "A disease" ends the first disease on you.
      if (a.endsConditions?.includes("disease") && op.payload.choice === "A disease") {
        const d = c.effects.find(isDisease);
        if (d) cureDisease(d, a.name);
        else notes.push(`${a.name}: you have no disease the app knows of.`);
      } else if (a.endsConditions?.length) {
        const picked = op.payload.choice ? `condition:${op.payload.choice.toLowerCase()}` : undefined;
        const ends = picked && a.endsConditions.includes(picked) ? [picked] : a.endsConditions;
        const all = a.endsAllConditions ? c.effects.filter((e) => ends.includes(e.effect)) : [];
        const one = c.effects.find((e) => ends.includes(e.effect));
        if (all.length > 1) {
          removeEffects(all);
          notes.push(`${a.name}: ${all.map(effectName).join(" and ")} ended.`);
        } else if (one) {
          removeEffects([one]);
          notes.push(`${a.name}: ${effectName(one)} ended.`);
        } else notes.push(`${a.name}: you aren't ${ends.map((x) => x.replace(/^condition:/, "")).join(" or ")}; nothing ended.`);
      }
      if (a.restores) {
        // The first of its pools the character has (Amulet of the Devout: a cleric's Channel Divinity, or a paladin's).
        const ids = [a.restores.resource, ...(a.restores.or ?? [])].map((id) => sheet.resourceAliases?.[id] ?? id);
        const id = ids.find((x) => sheet.resources.some((r) => r.id === x)) ?? ids[0]!;
        const target = sheet.resources.find((r) => r.id === id);
        const used = c.resourcesUsed[id] ?? 0;
        if (!target || used === 0) notes.push(`${target?.name ?? id}: none spent, nothing to regain.`);
        else {
          c.resourcesUsed[id] = Math.max(0, used - a.restores.amount);
          notes.push(`${target.name}: ${Math.min(used, a.restores.amount)} regained.`);
        }
      }
      // Arcane Recovery, Natural Recovery: the spent slots picked come back (more than allowed: noted, still done).
      if (a.recoversSlots && op.payload.slots?.length) {
        const back: number[] = [];
        for (const lvl of op.payload.slots) {
          const used = c.slotsUsed[String(lvl)] ?? 0;
          if (used <= 0) continue;
          c.slotsUsed[String(lvl)] = used - 1;
          back.push(lvl);
        }
        const sum = back.reduce((s, l) => s + l, 0);
        notes.push(back.length ? `Slots back: ${back.map((l) => `level ${l}`).join(", ")}.` : "No spent slots to recover.");
        if (a.recoversSlots.count && back.length > a.recoversSlots.count) notes.push(`${a.name} brings back ${a.recoversSlots.count === 1 ? "one slot" : `${a.recoversSlots.count} slots`}. Kept, beyond the rules.`);
        if (sum > a.recoversSlots.budget) notes.push(`That's ${sum} levels of slots; ${a.name} allows ${a.recoversSlots.budget}. Kept, beyond the rules.`);
        if (back.some((l) => l > a.recoversSlots!.maxLevel)) notes.push(`${a.name} can't recover slots above level ${a.recoversSlots.maxLevel}. Kept, beyond the rules.`);
      }
      // Using it destroys its item (an elemental gem, a bead of force): one fewer.
      if (a.consumesItem && a.itemInstanceId && !free) {
        const inst = c.inventory.find((i) => i.id === a.itemInstanceId);
        if (inst) {
          const left = (inst.quantity ?? 1) - 1;
          if (left > 0) inst.quantity = left;
          else c.inventory = c.inventory.filter((i) => i !== inst);
          notes.push(`${inst.name ?? reg.find(inst.item, "item")?.name ?? "The item"} is used up${left > 0 ? `: ${left} left` : ""}.`);
        }
      }
      // Your pact item (the talisman, the Book of Shadows, the pact weapon): the one it gave you before goes, if you
      // still carry it; the new one is worn or in hand. A magic weapon bound by the ritual appears instead of a new one.
      if (a.pactItem) {
        const k = a.pactItem.kind;
        const mine = (i: Character["inventory"][number]) => i.pact?.kind === k && i.pact.owner === c.id;
        const bound = k === "blade" ? c.inventory.find((i) => mine(i) && !!reg.find(i.item, "item")?.magic) : undefined;
        const pickedWeapon = k === "blade" ? reg.list("item").find((d) => d.weapon?.kind === "melee" && !d.magic && d.name === op.payload.choice)?.id : undefined;
        if (bound) {
          bound.equipped = true;
          notes.push(`${bound.name ?? reg.find(bound.item, "item")?.name}, your bound pact weapon, appears in your hand.`);
        } else {
          const itemId = k === "blade" ? pickedWeapon : a.pactItem.item;
          if (!itemId) notes.push(k === "blade" ? "No melee weapon picked: add it in Items." : `${a.name}: no item to give.`);
          else {
            const old = c.inventory.filter(mine);
            if (old.length) {
              c.inventory = c.inventory.filter((i) => !mine(i));
              notes.push(k === "talisman" ? "Your old talisman turns to ash." : k === "tome" ? "Your old Book of Shadows is destroyed." : "Your last pact weapon vanishes.");
            }
            c.inventory.push({ id: `${op.id}-pact`, item: itemId, quantity: 1, equipped: k !== "tome", attuned: false, pact: { kind: k, owner: c.id, ownerName: c.name } });
            notes.push(k === "talisman" ? "Your talisman is around your neck: give it to someone in Items." : k === "tome" ? "Your Book of Shadows is in your Items." : `Your pact weapon (${op.payload.choice}) is in your hand.`);
          }
        }
      }
      // The pick names a slot (Song of Defense: "3rd (15)"; Drake's Breath for a slot): that slot is spent.
      if (a.choiceSpendsSlot && !free) {
        const lvl = Number(/^(\d)/.exec(op.payload.choice ?? "")?.[1]);
        if (lvl >= 1 && lvl <= 9) {
          const key = String(lvl);
          const total = sheet.spellSlots.find((x) => x.level === lvl)?.total ?? 0;
          const used = c.slotsUsed[key] ?? 0;
          if (used >= total) notes.push(`No level ${lvl} spell slot left: spent anyway.`);
          c.slotsUsed[key] = used + 1;
          notes.push(`A level ${lvl} spell slot spent.`);
          // Tithanonas' Spell Shard: the slot's level back as charges, never past the maximum.
          if (a.choiceRefillsCharges && a.itemInstanceId) {
            const inst = c.inventory.find((i) => i.id === a.itemInstanceId);
            const idef = inst ? reg.find(inst.item, "item") : undefined;
            if (inst && idef?.charges) {
              const usedCh = inst.chargesUsed ?? 0;
              const back = Math.min(lvl, usedCh);
              if (usedCh - back) inst.chargesUsed = usedCh - back;
              else delete inst.chargesUsed;
              notes.push(back < lvl ? `${inst.name ?? idef.name}: ${back} charge${back === 1 ? "" : "s"} back (it holds at most ${idef.charges.max}); ${idef.charges.max - usedCh + back} now.` : `${inst.name ?? idef.name}: ${back} charge${back === 1 ? "" : "s"} back, ${idef.charges.max - usedCh + back} now.`);
            }
          }
        }
      }
      // Combat Wild Shape: a slot spent for healing (the healing itself comes as its own heal).
      if (a.slotHeal && op.payload.slot) {
        const key = String(op.payload.slot);
        const total = sheet.spellSlots.find((x) => x.level === op.payload.slot)?.total ?? 0;
        const used = c.slotsUsed[key] ?? 0;
        if (used >= total) notes.push(`No level ${op.payload.slot} slot left: used anyway.`);
        c.slotsUsed[key] = used + 1;
        if (!c.shape) notes.push(`${a.name} heals you while you're in a Wild Shape form.`);
      }
      // Defender: the first time you attack with it on your turn. After that, or a second time in a turn: warned, still done.
      if (a.belowHalfHp && c.hp.current >= Math.ceil(sheet.hpMax.total / 2)) notes.push(`⚠ ${a.name}: only when you have fewer than half your hit points (${c.hp.current} of ${sheet.hpMax.total}). Done anyway.`);
      if (a.beforeFirstAttack && c.combat?.myTurn) {
        if (c.combat.usedThisTurn.includes(a.id)) notes.push(`⚠ ${a.name}: already done this turn. It's for the first time you attack with it on each of your turns. Done anyway.`);
        else if (c.combat.attackedWith.some((x) => x.itemInstanceId === a.itemInstanceId)) notes.push(`⚠ ${a.name}: you've already attacked with it this turn; it's for the first attack. Done anyway.`);
        if (free && !c.combat.usedThisTurn.includes(a.id)) c.combat.usedThisTurn = [...c.combat.usedThisTurn, a.id];
      }
      if (!free) spendTurn(a.asAttack ? "attack" : a.economy, (cb) => {
        // Grapple and Shove take the place of one attack of the Attack action.
        if (a.asAttack) {
          if (cb.attacks === 0) cb.action += 1;
          cb.attacks += 1;
          if (cb.attacks > sheet.attacksPerAction) notes.push(`That's attack ${cb.attacks} of ${sheet.attacksPerAction} for your Attack action.`);
        }
        if (a.extraAction) {
          // Action Surge: one more action, with its own Attack action.
          cb.extraActions += 1;
          cb.attacks = 0;
          // The extra attack of the first turn is part of the Attack action: this one has its own.
          if (sheet.firstTurnAttacks) cb.onceUsed = cb.onceUsed.filter((l) => l !== sheet.firstTurnAttacks!.label);
          notes.push("One more action this turn.");
        }
        // Step of the Wind: Dash only when that's the pick; Disengage otherwise.
        if (a.dash && (!a.choose || /^dash/i.test(op.payload.choice ?? ""))) {
          cb.dashes += 1;
          notes.push(`Dash: ${sheet.speed.total * (1 + cb.dashes)} ft of movement this turn.`);
        } else if (/^disengage/i.test(op.payload.choice ?? "")) notes.push("Disengage: your movement doesn't provoke opportunity attacks for the rest of this turn.");
        if (a.notAfterMoving && cb.moved > 0) notes.push(`You had moved ${cb.moved} ft this turn: ${a.name} needs you not to have moved.`);
        if (a.stopsMovement) cb.speedZero = a.name;
        cb.usedThisTurn = [...cb.usedThisTurn, a.id];
      });
      // Its hold on you is concentration, as on a spell (Favored Foe): what you were concentrating on ends.
      if (a.concentration) {
        const spell = `feature:${a.id}`;
        if (c.concentration) endConcentration(c, notes, c.concentration.spell === spell ? "A new target." : `${a.name} takes your concentration.`);
        const { rounds, minutes } = a.concentration;
        const time = { ...(rounds !== undefined ? { rounds } : {}), ...(minutes !== undefined ? { minutes } : {}) };
        c.concentration = { spell, name: a.name, ...time };
        // The states it switched on last as long as it does.
        if (a.toggles.length) {
          c.effects.push({ id: `${op.id}-timer`, effect: "custom", custom: { name: a.name, modifiers: [] }, from: a.source, ...time, concentration: true, toggles: [...a.toggles] });
          c.toggles = [...new Set([...c.toggles, ...a.toggles])];
        }
      }
      if (a.endsConcentration) {
        if (c.concentration) endConcentration(c, notes, "");
        else notes.push("You weren't concentrating on anything.");
      }
      if (a.untilTurnStart) {
        // One round: it ends when your next turn starts (Dodge, Ready: Attack).
        const name = op.payload.choice ? `${a.name}: ${op.payload.choice}` : a.name;
        const entry: Character["effects"][number] = { id: `${op.id}-turn`, effect: "custom", custom: { name, modifiers: [] }, from: a.source, untilTurnStart: true, rounds: 1 };
        if (!c.combat) entry.outOfCombat = true;
        // The switches it turned on (Defender: the pick's) go off with it.
        const chosen = a.choiceToggles && op.payload.choice ? a.choiceToggles[op.payload.choice] ?? [] : [];
        if (a.toggles.length || chosen.length) entry.toggles = [...a.toggles, ...chosen];
        // Bait and Switch: the die rolled goes on AC until your next turn starts.
        if (a.id === "maneuver-bait-and-switch" && op.payload.rolled) entry.custom!.modifiers = [{ selector: "stat.ac", op: "add", value: op.payload.rolled, mode: "auto", label: `Bait and Switch (+${op.payload.rolled})` }];
        removeEffects(c.effects.filter((e) => e.effect === "custom" && (e.custom?.name === a.name || e.custom?.name.startsWith(`${a.name}: `))));
        c.effects.push(entry);
        // Replacing the same one again: its switches stay on.
        if (entry.toggles) c.toggles = [...new Set([...c.toggles, ...entry.toggles])];
      }
      // Healer: once per creature until it finishes a short or long rest.
      if (a.id === "healer-kit" && op.payload.choice) {
        const who = op.payload.choice.trim();
        if (c.healerUsed.some((x) => x.toLowerCase() === who.toLowerCase())) notes.push(`${who} was already patched up since their last rest: your DM's call.`);
        else c.healerUsed.push(who);
      }
      if (a.id === "harness-divine-power") {
        const lvl = Number(/Level (\d)/.exec(op.payload.choice ?? "")?.[1] ?? 0);
        const top = Math.ceil(sheet.proficiencyBonus / 2);
        if (lvl && lvl <= top && (c.slotsUsed[String(lvl)] ?? 0) > 0) {
          c.slotsUsed[String(lvl)] = (c.slotsUsed[String(lvl)] ?? 0) - 1;
          notes.push(`Harness Divine Power: a level ${lvl} slot is back.`);
        } else notes.push(`No expended slot of level ${top} or lower to restore.`);
        const h = sheet.resources.find((r) => r.id === "harness-divine-power");
        if (h) {
          if (h.remaining <= 0) notes.push("No Harness Divine Power uses were left: used anyway.");
          c.resourcesUsed["harness-divine-power"] = (c.resourcesUsed["harness-divine-power"] ?? 0) + 1;
        }
      }
      // Its effect on you, with the pick as the effect's choice (Chromatic Infusion: fire); used again, it replaces the last one.
      if (a.selfEffect) {
        const def = reg.find(reg.effectId(a.selfEffect), "effect");
        if (def) {
          removeEffects(c.effects.filter((e) => e.effect === def.id));
          const entry: Character["effects"][number] = { id: `${op.id}-effect`, effect: def.id, from: a.source };
          if (op.payload.choice) entry.choice = op.payload.choice;
          if (def.untilRest) entry.untilRest = def.untilRest;
          // Until a rest, not timed (Spirit Session: the hour is the ritual, the spell lasts until the long rest).
          const d = a.duration;
          const byChar = roundsFromSheet(def);
          const rolledN = op.payload.rolled;
          if (byChar === null) notes.push(`${def.name}: no time limit for you.`);
          else if (byChar !== undefined) entry.rounds = byChar;
          // From the roll (Theros: 1d10 days).
          else if (d?.fromRoll && rolledN !== undefined) {
            if (d.fromRoll === "rounds") entry.rounds = rolledN;
            else entry.minutes = d.fromRoll === "days" ? rolledN * 1440 : d.fromRoll === "hours" ? rolledN * 60 : rolledN;
          } else if (!def.untilRest) {
            if (d?.rounds) entry.rounds = d.rounds;
            else if (d?.minutes) entry.minutes = d.minutes;
            else if (def.rounds) entry.rounds = def.rounds;
            else if (def.minutes) entry.minutes = def.minutes;
          }
          // Its switches go with the tag (Spirit Totem's aura while Guardian Spirit's tag is on).
          if (a.toggles.length || a.choiceToggles) entry.toggles = [...a.toggles, ...Object.values(a.choiceToggles ?? {}).flat()];
          c.effects.push(entry);
          notes.push(`${def.name}${entry.choice ? `: ${entry.choice}` : ""}${entry.choice && byChar === undefined && d?.fromRoll && rolledN !== undefined ? `, ${rolledN} ${d.fromRoll}` : ""}.`);
        }
      }
      // A roll with a table (Nathair's Mischief's surge): what the face means.
      // Bestowing what was kept (Tales from Beyond's tale): its tag goes.
      if (a.releases?.length) {
        const held = c.effects.filter((e) => e.effect === "custom" && a.releases!.some((r) => e.id.endsWith(`-held-${r}`)));
        if (held.length) {
          removeEffects(held);
          notes.push(`${held.map((e) => e.custom?.name ?? "").join(", ")}: bestowed.`);
        } else notes.push("No tale held: roll one first (done anyway).");
      }
      if (a.roll?.table && op.payload.rolled !== undefined) {
        const line = a.roll.table[op.payload.rolled - 1];
        if (line) notes.push(`${a.roll.label} ${op.payload.rolled}: ${line}`);
        // Kept until bestowed or a rest; a new roll replaces it.
        if (line && a.holdsRoll) {
          removeEffects(c.effects.filter((e) => e.effect === "custom" && e.id.endsWith(`-held-${a.id}`)));
          // A new tale ends the last one's effects (on you, a companion or a summoned creature).
          if (a.endsEffects?.length) {
            const hits = (id: string) => a.endsEffects!.some((p) => (p.endsWith("*") ? id.startsWith(p.slice(0, -1)) : id === p));
            const mine = c.effects.filter((e) => hits(e.effect));
            const ended: string[] = mine.map(effectName);
            // The temporary hit points that came with it go too (Tale of the Traveler).
            const lastsOnTemp = (id: string) => !!reg.find(id, "effect")?.whileTempHp;
            if (mine.some((e) => lastsOnTemp(e.effect)) && c.hp.temp > 0) {
              notes.push(`Its ${c.hp.temp} temporary hit points go with it.`);
              c.hp.temp = 0;
            }
            if (mine.length) removeEffects(mine);
            for (const [cid, st] of Object.entries(c.companions)) {
              const gone = (st.effects ?? []).filter((e) => hits(e.effect));
              if (!gone.length) continue;
              st.effects = (st.effects ?? []).filter((e) => !hits(e.effect));
              if (gone.some((e) => lastsOnTemp(e.effect)) && st.hp) st.hp.temp = 0;
              ended.push(...gone.map((e) => `${reg.find(e.effect, "effect")?.name ?? e.effect} (${sheet.companions.find((x) => x.id === cid)?.name ?? "companion"})`));
            }
            for (const m of c.summons) {
              const gone = (m.effects ?? []).filter((e) => hits(e.effect));
              if (!gone.length) continue;
              m.effects = (m.effects ?? []).filter((e) => !hits(e.effect));
              if (gone.some((e) => lastsOnTemp(e.effect))) delete m.temp;
              ended.push(...gone.map((e) => `${reg.find(e.effect, "effect")?.name ?? e.effect} (${m.name ?? "summoned creature"})`));
            }
            if (ended.length) notes.push(`The last tale ends: ${ended.join(", ")}.`);
          }
          const title = line.replace(/^\d+\s*·\s*/, "").split(":")[0]!.trim();
          c.effects.push({ id: `${op.id}-held-${a.id}`, effect: "custom", custom: { name: `Tale held: ${title}`, modifiers: [], text: line }, untilRest: "short", from: a.source });
        }
      }
      // (One held by concentration has its time there: no second tag.)
      if (a.duration && !a.selfEffect && !a.concentration) {
        const rolledN = op.payload.rolled;
        const d = a.duration;
        const entry: Character["effects"][number] = { id: `${op.id}-timer`, effect: "custom", custom: { name: a.name, modifiers: [] }, from: a.source };
        if (d.fromRoll && rolledN !== undefined) {
          if (d.fromRoll === "rounds") entry.rounds = rolledN;
          else entry.minutes = d.fromRoll === "days" ? rolledN * 1440 : d.fromRoll === "hours" ? rolledN * 60 : rolledN;
        } else if (d.rounds) entry.rounds = d.rounds;
        else if (d.minutes) entry.minutes = d.minutes;
        if (a.toggles.length || a.choiceToggles) entry.toggles = [...a.toggles, ...Object.values(a.choiceToggles ?? {}).flat()];
        if (a.summons) entry.companion = a.summons.companion;
        // Hound of Ill Omen: whom it's after.
        if (a.summons && op.payload.choice?.includes("|")) {
          entry.choice = op.payload.choice;
          entry.custom!.text = `It's after ${op.payload.choice.slice(op.payload.choice.indexOf("|") + 1)}.`;
        }
        // Using it again restarts the timer instead of stacking a second one.
        removeEffects(c.effects.filter((e) => e.effect === "custom" && e.custom?.name === a.name));
        c.effects.push(entry);
      }
      // Hound of Ill Omen: the companion arrives, fresh, with its temporary HP; it stays while the timer runs.
      if (a.summons) {
        const comp = sheet.companions.find((x) => x.id === a.summons!.companion);
        const form = comp?.forms[0]?.id;
        if (comp && form) {
          c.companions[comp.id] = { ...(c.companions[comp.id] ?? {}), states: [], form };
          delete c.companions[comp.id]!.hp;
          const max = derive(c, reg).companions.find((x) => x.id === comp.id)?.form?.hpMax.total;
          if (max !== undefined) c.companions[comp.id]!.hp = { current: max, temp: a.summons.tempHp ?? 0 };
          notes.push(`${comp.name} appears${a.summons.tempHp ? ` with ${a.summons.tempHp} temporary HP` : ""}.`);
        }
      }
      // Call the Hunt: temporary HP for each creature picked (they don't stack: the higher stays).
      if (a.choiceTempHp && op.payload.choice) {
        const n = Number(/^(\d+)/.exec(op.payload.choice)?.[1] ?? 0);
        const gain = n * a.choiceTempHp;
        if (gain > c.hp.temp) {
          c.hp.temp = gain;
          notes.push(`${gain} temporary HP (${a.choiceTempHp} for each of ${n}).`);
        } else if (gain) notes.push(`Temporary HP don't stack: keeping ${c.hp.temp}, the higher value.`);
      }
      const rolled = op.payload.rolled;
      if (a.tempHp && rolled !== undefined && op.payload.onMe === false) {
        notes.push(`${a.name}: ${rolled} temporary hit points to the creature you chose (yours stay as they are).`);
      } else if (a.tempHp && rolled !== undefined) {
        if (rolled > c.hp.temp) {
          c.hp.temp = rolled;
          notes.push(`${rolled} temporary HP.`);
        } else notes.push(`Temporary HP don't stack: keeping ${c.hp.temp}, the higher value.`);
      }
      if (a.heal && rolled !== undefined && op.payload.onMe === false) {
        notes.push(`${a.name}: ${rolled} hit points to the creature you touched (yours stay as they are).`);
      } else if (a.heal && rolled !== undefined) {
        const before = c.hp.current;
        c.hp.current = Math.min(maxHp, before + rolled);
        if (before === 0 && c.hp.current > 0) c.deathSaves = { successes: 0, failures: 0 };
        notes.push(`Healed ${c.hp.current - before}.`);
      }
      break;
    }

    case "addItem": {
      const { instanceId, item, quantity, name } = op.payload;
      if (c.inventory.some((i) => i.id === instanceId)) break;
      const entry: Character["inventory"][number] = { id: instanceId, item, quantity, equipped: false, attuned: false };
      if (name) entry.name = name;
      c.inventory.push(entry);
      break;
    }

    case "removeItem": {
      const gone = c.inventory.find((i) => i.id === op.payload.instanceId);
      const gd = gone ? reg.find(gone.item, "item") : undefined;
      if (gone && gd?.curse && !gone.curseLifted && (gd.requiresAttunement ? gone.attuned : gone.equipped))
        notes.push(`${gone.name ?? gd.name} is cursed: you can't part with it until the curse is lifted. Removed anyway, beyond the rules.`);
      c.inventory = c.inventory.filter((i) => i.id !== op.payload.instanceId);
      break;
    }

    case "setItem": {
      const { instanceId, quantity, equipped, attuned, name, scroll, base, picks, storedSpells, amount, holds, pact } = op.payload;
      const inst = c.inventory.find((i) => i.id === instanceId);
      if (!inst) {
        notes.push("That item is no longer in the inventory.");
        break;
      }
      const def = reg.get(inst.item, "item");
      // A cursed item can't be let go of until the curse is lifted: warned, never blocked.
      const cursed = (x: typeof inst) => {
        const d = reg.find(x.item, "item");
        return !!d?.curse && !x.curseLifted && (d.requiresAttunement ? x.attuned : x.equipped);
      };
      if (cursed(inst) && (equipped === false || attuned === false || (quantity !== undefined && quantity < inst.quantity)))
        notes.push(`${inst.name ?? def.name} is cursed: you can't let it go until Remove Curse (or similar magic) ends the curse. Done anyway, beyond the rules.`);
      if (equipped && (def.category === "armor" || def.category === "shield"))
        for (const other of c.inventory)
          if (other !== inst && other.equipped && cursed(other) && reg.get(other.item, "item").category === def.category)
            notes.push(`${other.name ?? reg.get(other.item, "item").name} is cursed: you can't take it off until the curse is lifted. Done anyway, beyond the rules.`);
      if (quantity !== undefined) inst.quantity = quantity;
      // A warlock's pact item and whose it is (given with it; a magic weapon bound as the pact weapon by its ritual).
      if (pact === null) delete inst.pact;
      else if (pact) {
        // Pact of the Blade's ritual: one bound weapon at a time; binding another breaks the old bond.
        if (pact.kind === "blade" && pact.owner === c.id)
          for (const other of c.inventory)
            if (other !== inst && other.pact?.kind === "blade" && other.pact.owner === c.id) {
              delete other.pact;
              notes.push(`${other.name ?? reg.find(other.item, "item")?.name ?? "The old weapon"} is no longer your pact weapon.`);
            }
        inst.pact = { ...pact };
      }
      // One creature at a time (Iron Flask): a second replaces the first, with a warning.
      if (holds === null) delete inst.holds;
      else if (holds) {
        if (inst.holds) notes.push(`⚠ ${def.name} already held ${inst.holds.name}: it holds only one creature at a time. Replaced by ${holds.name}.`);
        inst.holds = { ...(holds.creature ? { creature: holds.creature } : {}), name: holds.name };
      }
      if (amount === null) delete inst.amount;
      else if (amount !== undefined) inst.amount = amount;
      if (name !== undefined) inst.name = name || undefined;
      if (base === null) delete inst.base;
      else if (base) {
        if (def.baseFrom && !def.baseFrom.includes(base)) notes.push(`${def.name} isn't usually a ${reg.find(base, "item")?.name ?? base}. Kept, beyond the rules.`);
        inst.base = base;
      }
      // The parts picked on it (prayer beads): more than it can have is warned, never blocked.
      if (picks === null) delete inst.picks;
      else if (picks) {
        const known = def.picks?.options.map((o) => o.id) ?? [];
        const kept = picks.filter((p) => known.includes(p));
        if (def.picks?.max && kept.length > def.picks.max) notes.push(`${def.name} usually has at most ${def.picks.max} ${def.picks.label.toLowerCase()}: ${kept.length} kept, beyond the rules.`);
        if (kept.length) inst.picks = kept;
        else delete inst.picks;
      }
      // The spells it holds (Ring of Spell Storing): more levels than it holds is warned, never blocked.
      if (storedSpells === null) delete inst.storedSpells;
      else if (storedSpells) {
        const levels = storedSpells.reduce((n, x) => n + x.level, 0);
        const ss = def.storesSpells;
        if (ss && levels > ss.maxLevels) notes.push(`${def.name} holds up to ${ss.maxLevels} levels of spells: ${levels} kept, beyond the rules.`);
        if (ss?.count && storedSpells.length > ss.count) notes.push(`${ss.castBy ?? def.name} holds ${ss.count === 1 ? "one spell" : `${ss.count} spells`} at a time: ${storedSpells.length} kept, beyond the rules.`);
        if (ss?.maxSpellLevel && storedSpells.some((x) => x.level > ss.maxSpellLevel!)) notes.push(`${ss.castBy ?? def.name} stores spells of level ${ss.maxSpellLevel} or lower. Kept, beyond the rules.`);
        if (storedSpells.length) inst.storedSpells = storedSpells.map((x) => ({ ...x }));
        else delete inst.storedSpells;
      }
      if (scroll === null) delete inst.scroll;
      else if (scroll) {
        inst.scroll = { spell: scroll.spell };
        if (scroll.level !== undefined) inst.scroll.level = scroll.level;
        if (scroll.dc !== undefined) inst.scroll.dc = scroll.dc;
        if (scroll.attack !== undefined) inst.scroll.attack = scroll.attack;
        if (scroll.stored) inst.scroll.stored = true;
        if (scroll.by) inst.scroll.by = scroll.by;
      }
      if (equipped !== undefined) {
        inst.equipped = equipped;
        // Only one suit of armor and one shield at a time: wearing a new one takes the old one off.
        if (equipped && (def.category === "armor" || def.category === "shield")) {
          for (const other of c.inventory) {
            if (other === inst || !other.equipped) continue;
            if (reg.get(other.item, "item").category === def.category) {
              other.equipped = false;
              notes.push(`${other.name ?? reg.get(other.item, "item").name} taken off.`);
            }
          }
        }
        if (!equipped && inst.attuned && def.requiresAttunement) notes.push("Still attuned, but its magic works only while equipped.");
      }
      if (attuned !== undefined) {
        inst.attuned = attuned;
        if (attuned && !def.requiresAttunement) notes.push(`${def.name} doesn't need attunement.`);
        const count = c.inventory.filter((i) => i.attuned).length;
        if (attuned && count > 3) notes.push(`${count} items attuned; the limit is 3.`);
      }
      break;
    }

    case "adjustCurrency": {
      const { coin, delta } = op.payload;
      const before = c.currency[coin] ?? 0;
      if (before + delta < 0) notes.push(`Only ${before} ${coin}. Set to 0.`);
      c.currency[coin] = Math.max(0, before + delta);
      break;
    }

    case "castSpell": {
      const { spell, list, level, using, selfEffect } = op.payload;
      const found = sheet.spells.find((x) => x.id === spell && x.list.id === list);
      if (!found) {
        notes.push("That spell isn't on this character's lists.");
        break;
      }
      // Its free cast without concentration (Unbridled Seasons: Beacon of Hope).
      const released = op.payload.released;
      const sp = (released || (using === "free" && found.cast.free?.noConcentration)) && found.concentration ? { ...found, concentration: false } : found;
      if (released) notes.push(`${found.name} goes off from ${released}: no slot spent now${found.concentration ? ", and no concentration: it lasts its full duration" : ""}.`);
      else if (sp !== found) notes.push(`${sp.name}: no concentration this time.`);
      // Metamagic as it's cast: its points (Metamagic Adept's first, then sorcery points), each option said.
      const mm = released ? [] : [...new Set(op.payload.metamagic ?? [])];
      if (mm.length) {
        const too = metamagicTooMany(mm);
        if (too) notes.push(`${too} Used anyway: your DM's call.`);
        const cost = mm.reduce((n, id) => n + metamagicCost(id, level), 0);
        const pools = METAMAGIC_POOLS.flatMap((id) => {
          const r = sheet.resources.find((x) => x.id === id);
          return r ? [r] : [];
        });
        const have = pools.reduce((n, r) => n + Math.max(0, r.max - (c.resourcesUsed[r.id] ?? 0)), 0);
        let owed = cost;
        for (const r of pools) {
          const left = Math.max(0, r.max - (c.resourcesUsed[r.id] ?? 0));
          const take = Math.min(left, owed);
          if (take) c.resourcesUsed[r.id] = (c.resourcesUsed[r.id] ?? 0) + take;
          owed -= take;
        }
        notes.push(`${mm.map(metamagicName).join(" + ")}: ${cost} sorcery point${cost === 1 ? "" : "s"} spent${owed ? ` (only ${have} left: used anyway)` : `, ${have - cost} left`}.`);
      }
      const quickened = mm.includes("quickened") && castingEconomy(op.payload.castingTime ?? sp.castingTime) === "action";
      const castTime = quickened ? "1 bonus action" : (op.payload.castingTime ?? sp.castingTime);
      if (mm.includes("quickened") && !quickened) notes.push(`Quickened Spell: ${sp.name} isn't cast with 1 action.`);
      if (quickened) notes.push(`Quickened Spell: ${sp.name} is cast with your bonus action.`);
      if (mm.includes("subtle")) notes.push(`Subtle Spell: no verbal or somatic components.`);
      if (mm.includes("distant")) notes.push(`Distant Spell: range ${distantRange(sp.range) ?? sp.range}.`);
      const extended = mm.includes("extended") ? extendedTimer(sp.timer) : undefined;
      if (extended) notes.push(`Extended Spell: it lasts ${timerText(extended)}.`);
      if (mm.includes("twinned")) notes.push(`Twinned Spell: a second creature in range is targeted too.`);
      if (mm.includes("careful")) notes.push(`Careful Spell: up to ${Math.max(1, sheet.abilities.cha.modifier)} creature${Math.max(1, sheet.abilities.cha.modifier) === 1 ? "" : "s"} you choose succeed on its save.`);
      if (mm.includes("heightened")) notes.push(`Heightened Spell: one target has disadvantage on its first save against it.`);
      if (using === "slot") {
        const total = sheet.spellSlots.find((x) => x.level === level)?.total ?? 0;
        const used = c.slotsUsed[String(level)] ?? 0;
        if (used >= total) notes.push(`No level ${level} slots left. Cast anyway.`);
        else c.slotsUsed[String(level)] = used + 1;
      } else if (using === "pact") {
        if (!sp.cast.pact || sp.cast.pact.remaining <= 0) notes.push("No Pact Magic slots left. Cast anyway.");
        else c.pactSlotsUsed += 1;
      } else if (using === "free") {
        const f = sp.cast.free;
        if (!f) notes.push(`${sp.name} has no free use here. Cast anyway.`);
        else {
          const max = sheet.resources.find((r) => r.id === f.resource)?.max ?? 0;
          if (f.remaining <= 0) notes.push(`${f.name}: none left. Cast anyway.`);
          c.resourcesUsed[f.resource] = Math.min(max, (c.resourcesUsed[f.resource] ?? 0) + 1);
        }
      } else if (using === "points") {
        const pc = sp.cast.points;
        if (!pc) notes.push(`${sp.name} can't be cast with points here. Cast anyway.`);
        else {
          const max = sheet.resources.find((r) => r.id === pc.resource)?.max ?? 0;
          if (pc.remaining < pc.amount) notes.push(`${pc.name}: ${pc.remaining} left, ${pc.amount} needed. Cast anyway.`);
          c.resourcesUsed[pc.resource] = Math.min(max, (c.resourcesUsed[pc.resource] ?? 0) + pc.amount);
          notes.push(`${pc.amount} ${pc.name.toLowerCase()} spent.`);
        }
      } else if (using === "ritual" && !sp.ritual) {
        notes.push(`${sp.name} isn't a ritual.`);
      } else if (using === "ritual" && op.payload.fastRitual) {
        const fr = sp.cast.fastRitual;
        if (!fr) notes.push(`${sp.name}: no way to cast it as a ritual at its normal time here. Cast anyway.`);
        else {
          const max = sheet.resources.find((r) => r.id === fr.resource)?.max ?? 0;
          notes.push(fr.remaining <= 0 ? `${fr.name}: already used since your long rest. Cast anyway: your DM's call.` : `${fr.name}: ritual at its normal casting time.`);
          c.resourcesUsed[fr.resource] = Math.min(max, (c.resourcesUsed[fr.resource] ?? 0) + 1);
        }
      } else if (using === "extra") {
        const key = `${list}|${spell}`;
        const n = c.extraCasts[key] ?? { short: 0, long: 0 };
        c.extraCasts[key] = { short: n.short + 1, long: n.long + 1 };
        const per = sp.cast.extra?.perLong;
        if (per !== undefined) {
          notes.push(n.long >= per ? `${sp.name}: already cast ${n.long} time${n.long === 1 ? "" : "s"} since your long rest (${per} allowed). Cast anyway: your DM's call.` : `${sp.name} without a slot (${sp.cast.extra?.tag}).`);
        } else notes.push(`${sp.name} without a slot (${sp.cast.extra?.tag ?? "beyond the rules"}): ${n.short + 1} since your short rest, ${n.long + 1} since your long rest.`);
        // Thinking Stone: casting it stores it in a nonmagical object, in your inventory to use or give away.
        if (list === "thinking-stone" || sp.stores) {
          const sc = sheet.spellcasting.find((x) => x.id === "thinking-stone");
          c.inventory.push({
            id: `${op.id}-stone`,
            item: "item:thinking-stone-object",
            quantity: 1,
            equipped: false,
            attuned: false,
            name: `Thinking Stone: ${sp.name}`,
            scroll: { spell: sp.id, level, stored: true, by: c.name, ...(sc ? { dc: sc.saveDc.total, attack: sc.attack.total } : {}) },
          } as Character["inventory"][number]);
          notes.push(`${sp.name} is stored in an object: it's in your inventory, to use or give away. Its effect comes when the object is used.`);
        }
      } else if (using === "charges") {
        // A wand or staff: its charges at this level (Wand of Fireballs at 4th: 4).
        const ch = sp.cast.charges;
        const inst = ch && c.inventory.find((i) => i.id === ch.instanceId);
        const picked = op.payload.chargeOption !== undefined ? ch?.options[op.payload.chargeOption] : undefined;
        const cost = picked?.cost ?? ch?.options.find((o) => o.level === level && !o.label)?.cost ?? ch?.options[0]?.cost ?? 1;
        if (picked?.label) notes.push(`${sp.name}: ${picked.label}.`);
        if (!ch || !inst) notes.push(`${sp.name}: no item to cast it with. Cast anyway.`);
        else {
          const max = reg.find(inst.item, "item")?.charges?.max ?? ch.remaining;
          if (ch.remaining < cost) notes.push(`${ch.item}: ${ch.remaining} charge${ch.remaining === 1 ? "" : "s"} left, ${cost} needed. Cast anyway.`);
          inst.chargesUsed = Math.min(max, (inst.chargesUsed ?? 0) + cost);
          notes.push(`${ch.item}: ${cost} charge${cost === 1 ? "" : "s"} spent, ${Math.max(0, max - inst.chargesUsed)} left.`);
        }
      } else if (using === "scroll") {
        const sc = sp.cast.scroll;
        const inst = sc && c.inventory.find((i) => i.id === sc.instanceId);
        if (!inst) notes.push("That scroll is no longer in the inventory.");
        else if (sc.entry) {
          // Cast from an item that holds several (Ring of Spell Storing): that space is free again, the item stays.
          const before = inst.storedSpells?.length ?? 0;
          inst.storedSpells = (inst.storedSpells ?? []).filter((x) => x.id !== sc.entry);
          if (!inst.storedSpells.length) delete inst.storedSpells;
          notes.push(before ? `${sp.name} is cast from ${sc.from ?? "the item"}: its space is free again.` : `${sp.name} is no longer stored in ${sc.from ?? "the item"}.`);
        } else {
          // Read: the words fade and the scroll crumbles to dust, cast or not.
          inst.quantity -= 1;
          if (inst.quantity <= 0) c.inventory = c.inventory.filter((i) => i !== inst);
          notes.push(sc.stored ? `${sp.name} is released from the object: its magic is spent.` : inst.quantity > 0 ? `The scroll crumbles to dust: ${inst.quantity} left.` : "The scroll crumbles to dust.");
        }
        if (sc && !sc.onList) notes.push(`${sp.name} isn't on your class's spell list: the scroll is unintelligible unless your DM says otherwise.`);
        if (op.payload.failed) {
          notes.push(`The check failed: ${sp.name} fades from the scroll with no effect. (Optional rule, DMG p. 140: a DC 10 Intelligence save, or a roll on the Scroll Mishap table.)`);
          spendTurn(castingEconomy(castTime), () => {});
          break;
        }
      }
      if (sp.ready === "not prepared" && !released) notes.push(`${sp.name} isn't prepared today.`);
      // A costly or consumed material component (PHB p. 203): the focus or pouch can't stand in for it.
      // A scroll needs no material components; nor does a spell going off from a glyph (they were spent when it was stored).
      const need = using === "scroll" || released ? undefined : materialNeed(sp.material);
      if (need) {
        const have = componentCount(c.components[sp.id]);
        if (!have) notes.push(`You don't have the material component (${sp.material}). Cast anyway: your DM decides.`);
        else if (op.payload.consumeComponent) {
          if (have - 1 > 0) c.components[sp.id] = have - 1;
          else delete c.components[sp.id];
          notes.push(`The material component is used up: ${have - 1} left.`);
        }
      }
      // Reminders on casting (Voice of Authority: an ally you target can attack with its reaction).
      // Heart of the Storm: only spells that can deal lightning or thunder (their own type, a type they let you pick, or Transmuted Spell's).
      const castTypes = new Set([sp.damage?.type, ...(sp.damage?.also ?? []).map((x) => x.type), ...(sp.typeChoices ?? []).flatMap((t) => [...t.options, ...Object.values(t.byLevel ?? {}).flat()])].filter((t): t is string => !!t));
      for (const r of sheet.castReminders) {
        if (level < r.minLevel) continue;
        if (r.damageTypes && !r.damageTypes.some((t) => castTypes.has(t))) continue;
        // Theros: only Plant Growth cast over its 8 hours.
        if (r.spells && !r.spells.includes(sp.id)) continue;
        if (r.time && !(op.payload.castingTime ?? sp.castingTime).toLowerCase().includes(r.time.toLowerCase())) continue;
        const ifRetyped = r.damageTypes && !(sp.damage?.type && r.damageTypes.includes(sp.damage.type)) ? ` (if you make its damage ${r.damageTypes.join(" or ")})` : "";
        notes.push(`${r.from}${ifRetyped}: ${r.text}`);
      }
      if (op.payload.readied) {
        // Cast now, held with concentration until released with your reaction (PHB p. 193).
        if (castingEconomy(sp.castingTime) !== "action") notes.push(`${sp.name} isn't cast with 1 action: only those can be readied.`);
        if (c.concentration) endConcentration(c, notes, `Holding ${sp.name} takes your concentration.`);
        c.concentration = { spell: sp.id, name: `Readied ${sp.name}`, level };
        removeEffects(c.effects.filter((e) => e.effect === "custom" && e.custom?.name.startsWith("Ready")));
        const entry: Character["effects"][number] = {
          id: `${op.id}-ready`,
          effect: "custom",
          custom: { name: `Ready: ${sp.name}`, modifiers: [] },
          from: "Ready",
          untilTurnStart: true,
          rounds: 1,
          concentration: true,
          readied: { spell: sp.id, list, level },
        };
        if (!c.combat) entry.outOfCombat = true;
        c.effects.push(entry);
        spendTurn("action", (cb) => {
          if (sp.level > 0) cb.leveledActionSpell = true;
        });
        notes.push(`${sp.name} is readied: release it with your reaction when the trigger happens, before your next turn starts.`);
        break;
      }
      // Cast to store it in an object (Thinking Stone): it takes its casting time, but nothing takes effect until the object is used.
      if (sp.stores && using === "extra") {
        spendTurn(castingEconomy(castTime), (cb) => {
          if (castingEconomy(castTime) === "bonus") cb.bonusSpell = true;
          if (castingEconomy(castTime) === "action" && sp.level > 0) cb.leveledActionSpell = true;
        });
        break;
      }
      if (sp.concentration) {
        if (c.concentration && c.concentration.spell !== sp.id) endConcentration(c, notes, `Casting ${sp.name}.`);
        // The same spell again is a new casting: the first one ends, with what it summoned (a second Animate Objects).
        else if (c.concentration) endConcentration(c, notes, `Casting ${sp.name} again.`);
        c.concentration = { spell: sp.id, name: sp.name, level };
        const t = extended ?? sp.timer;
        if (t?.rounds) c.concentration.rounds = t.rounds;
        if (t?.minutes) c.concentration.minutes = t.minutes;
      }
      // A ritual's 10 minutes are done before it's cast; one at its normal time (Awakened Spellbook) takes that time's action.
      // Set off by a trigger (Glyph of Warding): no part of your turn.
      const economy = released || (using === "ritual" && !op.payload.fastRitual) ? "free" : castingEconomy(castTime);
      spendTurn(economy, (cb) => {
        if (economy === "bonus") cb.bonusSpell = true;
        if (economy === "action" && sp.level > 0) cb.leveledActionSpell = true;
      });
      // An item's option with its own effect (the Shard's Longstrider for +20 ft).
      const chargePick = using === "charges" && op.payload.chargeOption !== undefined ? sp.cast.charges?.options[op.payload.chargeOption] : undefined;
      const effectId = chargePick?.effect ?? sp.id.replace(/^spell:/, "effect:");
      const selfDef = reg.find(effectId, "effect");
      // Heroes' Feast on you: every disease ends.
      if (selfEffect && selfDef?.endsDiseases) for (const d of c.effects.filter(isDisease)) cureDisease(d, selfDef.name);
      if (selfEffect && selfDef?.ends) restore(selfDef, op.payload.choice);
      else if (selfEffect && selfDef) {
        const def = selfDef;
        const entry: Character["effects"][number] = { id: `${op.id}-effect`, effect: effectId, from: "Your own spell" };
        const own = def.rounds ? { rounds: def.rounds } : def.minutes ? { minutes: def.minutes } : sp.timer;
        // Extended Spell: its time doubled, up to a day.
        const timer = extended ? (extendedTimer(own) ?? own) : own;
        if (timer?.rounds) entry.rounds = timer.rounds;
        else if (timer?.minutes) entry.minutes = timer.minutes;
        if (def.upcast && level > 0) entry.castLevel = level;
        if (def.untilRest) entry.untilRest = def.untilRest;
        combineSame(entry, def.name);
        gainHp(def, entry.castLevel, op.payload.choice);
        if (sp.concentration) entry.concentration = true;
        if (op.payload.choice) entry.choice = op.payload.choice;
        c.effects.push(entry);
      } else if (!sp.concentration && !op.payload.readied && ((sp.timer && !(sp.timer.rounds !== undefined && sp.timer.rounds <= 1)) || /until dispelled/i.test(sp.duration))) {
        // (Not for a spell of a single round, Sending's or Command's: it's over before a tag would help.)
        // A spell that lasts (Alarm, 8 hours; Sanctuary on a friend; Arcane Lock until dispelled) with nothing else to show it:
        // a timer tag, one per casting (concentration spells show in the concentration tag).
        const name = selfDef ? `${sp.name} (on another creature)` : sp.name;
        const entry: Character["effects"][number] = { id: `${op.id}-timer`, effect: "custom", custom: { name, modifiers: [] }, from: sp.timer ? "Your spell (timer)" : "Your spell (until dispelled)" };
        const t = extended ?? sp.timer;
        if (t?.rounds) entry.rounds = t.rounds;
        else if (t?.minutes) entry.minutes = t.minutes;
        c.effects.push(entry);
      }
      break;
    }

    case "endConcentration": {
      endConcentration(c, notes, "");
      if (notes.length) notes[notes.length - 1] = notes[notes.length - 1]!.trim();
      break;
    }

    case "setPrepared": {
      const { spell, list, prepared } = op.payload;
      let inst = c.spells.find((x) => x.spell === spell && x.list === list);
      if (!inst) {
        // Clerics, druids and paladins prepare from their whole class list: the spell is added as it's prepared.
        if (!sheet.spells.some((x) => x.id === spell && x.list.id === list)) {
          notes.push("That spell isn't on this character's lists.");
          break;
        }
        inst = { spell, list, prepared: false };
        c.spells.push(inst);
      }
      // Unprepared, a spell that was never in the spellbook leaves the sheet.
      if (!prepared && inst.notInBook) {
        c.spells = c.spells.filter((x) => x !== inst);
        break;
      }
      inst.prepared = prepared;
      const sc = sheet.spellcasting.find((x) => x.id === list);
      if (prepared && sc?.prepared && sc.prepared.count + 1 > sc.prepared.max) {
        notes.push(`${sc.prepared.count + 1} spells prepared; ${sc.label} can prepare ${sc.prepared.max}.`);
      }
      break;
    }

    case "addEffect": {
      const { instanceId, custom, rounds, level, from } = op.payload;
      const effect = op.payload.effect === "custom" ? "custom" : reg.effectId(op.payload.effect);
      if (c.effects.some((e) => e.id === instanceId)) break;
      const def = effect !== "custom" ? reg.find(effect, "effect") : undefined;
      if (def?.ends) {
        restore(def, op.payload.choice);
        break;
      }
      // Heroes' Feast: every disease ends (or is suppressed, for one that resists cures).
      if (def?.endsDiseases) for (const d of c.effects.filter(isDisease)) cureDisease(d, def.name);
      if (custom?.exhaustion) {
        const t = totalExhaustion() + custom.exhaustion;
        notes.push(`${custom.name}: ${custom.exhaustion} exhaustion level${custom.exhaustion === 1 ? "" : "s"} (exhaustion ${Math.min(6, t)} in all).`);
        if (t >= 6) notes.push("Exhaustion 6: the character dies.");
      }
      // A disease while you're immune to disease (Divine Health, Purity of Body, Periapt of Health): said, kept.
      if ((def?.disease || custom?.disease) && sheet.defenses.immune.includes("disease")) notes.push(`You're immune to disease: added anyway, remove it if it doesn't apply.`);
      // Immune to a condition (given by a feature or by hand): say so; the player decides.
      if (def?.category === "condition" && sheet.defenses.immune.some((x) => x.toLowerCase() === def.name.toLowerCase() || x === def.id)) notes.push(`You're immune to being ${def.name.toLowerCase()}: added anyway, remove it if it doesn't apply.`);
      const existing = def ? c.effects.find((e) => e.effect === effect) : undefined;
      if (def && existing && def.levels) {
        // Exhaustion stacks as levels rather than copies.
        existing.level = Math.min(def.levels.length, (existing.level ?? 1) + (level ?? 1));
        notes.push(`${def.name} is now level ${existing.level}.`);
        if (existing.level >= def.levels.length && def.id === "condition:exhaustion") notes.push("Exhaustion 6: the character dies.");
        break;
      }
      if (def?.category === "condition" && existing) {
        notes.push(`Already ${def.name.toLowerCase()}.`);
        break;
      }
      const entry: Character["effects"][number] = { id: instanceId, effect };
      if (custom) entry.custom = custom;
      if (op.payload.timedBy) entry.timedBy = op.payload.timedBy;
      if (op.payload.inscribed) entry.inscribed = op.payload.inscribed;
      const minutes = op.payload.minutes ?? (rounds === undefined ? def?.minutes : undefined);
      const r = rounds ?? (minutes === undefined ? def?.rounds : undefined);
      if (r !== undefined) entry.rounds = r;
      if (minutes !== undefined) entry.minutes = minutes;
      // Holding your breath, suffocating: their rounds from your Constitution (none for Unending Breath).
      const byChar = roundsFromSheet(def);
      if (byChar === null) {
        delete entry.rounds;
        delete entry.minutes;
        notes.push(`${def!.name}: no time limit for you.`);
      } else if (byChar !== undefined && r === undefined && minutes === undefined) entry.rounds = byChar;
      if (def?.levels) entry.level = Math.min(def.levels.length, level ?? 1);
      if (def?.counter) entry.count = def.counter.start;
      if (from) entry.from = from;
      if (op.payload.choice) entry.choice = op.payload.choice;
      if (op.payload.castLevel) entry.castLevel = op.payload.castLevel;
      const untilRest = op.payload.untilRest ?? def?.untilRest;
      if (untilRest) entry.untilRest = untilRest;
      if (op.payload.untilTurnStart) {
        entry.untilTurnStart = true;
        if (!c.combat) entry.outOfCombat = true;
      }
      if (def && def.category !== "condition") combineSame(entry, def.name);
      c.effects.push(entry);
      if (def?.choice && !entry.choice) notes.push(`${def.name}: choose the ${def.choice.label.toLowerCase()} on its card.`);
      if (def?.upcast && !entry.castLevel) notes.push(`Cast at a higher level? Set it on ${def.name}'s card.`);
      if (def) gainHp(def, entry.castLevel, entry.choice);
      // Incapacitating conditions break concentration.
      const brings = (id: string, seen = new Set<string>()): boolean => {
        if (id === "condition:incapacitated") return true;
        if (seen.has(id)) return false;
        seen.add(id);
        return (reg.find(id, "effect")?.includes ?? []).some((x) => brings(x, seen));
      };
      const incapacitates = def && brings(def.id);
      if (incapacitates) endConcentration(c, notes, `${def!.name}.`);
      break;
    }

    case "removeEffect": {
      removeEffects(c.effects.filter((e) => e.id === op.payload.instanceId));
      break;
    }

    case "updateEffect": {
      const e = c.effects.find((x) => x.id === op.payload.instanceId);
      if (!e) break;
      const { rounds, minutes, level, choice, castLevel, count } = op.payload;
      if (count !== undefined) {
        const def = reg.find(reg.effectId(e.effect), "effect");
        const k = def?.counter;
        if (k) {
          const n = Math.min(k.start, count);
          const before = e.count ?? k.start;
          e.count = n;
          const word = k.label.toLowerCase();
          if (n === 0 && k.endsAtZero) {
            c.effects = c.effects.filter((x) => x.id !== e.id);
            notes.push(k.endText ?? `The last of the ${word} is gone: ${def.name} ends.`);
            break;
          }
          notes.push(n < before ? `${def.name}: ${n} ${word} left.` : `${def.name}: back to ${n} ${word}.`);
        }
      }
      if (rounds === null) delete e.rounds;
      else if (rounds !== undefined) e.rounds = rounds;
      if (minutes === null) delete e.minutes;
      else if (minutes !== undefined) e.minutes = minutes;
      // An effect from your own concentration spell (Invisibility on yourself) shares the spell's clock.
      if (e.concentration && c.concentration && (rounds !== undefined || minutes !== undefined)) {
        if (rounds === null) delete c.concentration.rounds;
        else if (rounds !== undefined) c.concentration.rounds = rounds;
        if (minutes === null) delete c.concentration.minutes;
        else if (minutes !== undefined) c.concentration.minutes = minutes;
      }
      if (level !== undefined) e.level = level;
      if (choice !== undefined) e.choice = choice;
      if (op.payload.saves !== undefined) {
        if (op.payload.saves && (op.payload.saves.ok > 0 || op.payload.saves.fail > 0)) e.saves = { ok: op.payload.saves.ok, fail: op.payload.saves.fail };
        else delete e.saves;
      }
      if (op.payload.dc !== undefined) {
        if (op.payload.dc > 0) e.dc = op.payload.dc;
        else delete e.dc;
      }
      if (op.payload.exhaustion !== undefined && e.custom) {
        if (op.payload.exhaustion > 0) e.custom.exhaustion = op.payload.exhaustion;
        else delete e.custom.exhaustion;
        if (totalExhaustion() >= 6) notes.push("Exhaustion 6: the character dies.");
      } else if (op.payload.exhaustion !== undefined && reg.find(reg.effectId(e.effect), "effect")?.givesExhaustion) {
        if (op.payload.exhaustion > 0) e.exhaustion = op.payload.exhaustion;
        else delete e.exhaustion;
        if (totalExhaustion() >= 6) notes.push("Exhaustion 6: the character dies.");
      }
      if (castLevel !== undefined) {
        const def = reg.find(reg.effectId(e.effect), "effect");
        const before = e.castLevel ?? def?.upcast?.baseLevel ?? castLevel;
        e.castLevel = castLevel;
        // Changing Aid's level after the fact moves current HP by the difference.
        if (def?.hpGain !== undefined && def.upcast) {
          const ctxBase = { pb: sheet.proficiencyBonus, mods: Object.fromEntries(Object.entries(sheet.abilities).map(([k, v]) => [k, v.modifier])) as never, level: sheet.level, classLevels: {} };
          const diff = evalFlat(def.hpGain, { ...ctxBase, slotLevel: castLevel }) - evalFlat(def.hpGain, { ...ctxBase, slotLevel: before });
          if (diff && c.hp.current > 0) c.hp.current = Math.max(1, c.hp.current + diff);
        }
        // Armor of Agathys: its temporary HP follow the level too.
        if (def?.tempHpGain !== undefined) {
          const diff = atLevel(def.tempHpGain, castLevel) - atLevel(def.tempHpGain, before);
          if (diff) {
            c.hp.temp = Math.max(0, c.hp.temp + diff);
            notes.push(`${def.name} at level ${castLevel}: ${c.hp.temp} temporary HP.`);
          }
        }
      }
      break;
    }

    case "releaseReadied": {
      const e = c.effects.find((x) => x.id === op.payload.instanceId);
      if (!e) break;
      c.effects = c.effects.filter((x) => x.id !== e.id);
      spendTurn("reaction");
      if (e.readied) {
        const sp = sheet.spells.find((x) => x.id === e.readied!.spell && x.list.id === e.readied!.list);
        if (c.concentration?.name.startsWith("Readied ")) delete c.concentration;
        // A concentration spell goes on as normal once it's released.
        if (sp?.concentration) {
          c.concentration = { spell: sp.id, name: sp.name, level: e.readied.level };
          if (sp.timer?.rounds) c.concentration.rounds = sp.timer.rounds;
          if (sp.timer?.minutes) c.concentration.minutes = sp.timer.minutes;
        }
        notes.push(`${sp?.name ?? "The spell"} released with your reaction.`);
      } else notes.push(`${effectName(e)}: done with your reaction.`);
      if (c.combat && c.combat.reaction > 1) notes.push("You had already used your reaction this round.");
      break;
    }

    case "markOnce": {
      if (c.combat) c.combat.onceUsed = [...new Set([...c.combat.onceUsed, ...op.payload.labels])];
      break;
    }

    case "setConcentration": {
      const conc = c.concentration;
      if (!conc) {
        notes.push("Not concentrating on anything.");
        break;
      }
      const { rounds, minutes } = op.payload;
      if (rounds === null) delete conc.rounds;
      else if (rounds !== undefined) conc.rounds = rounds;
      if (minutes === null) delete conc.minutes;
      else if (minutes !== undefined) conc.minutes = minutes;
      for (const e of c.effects.filter((x) => x.concentration)) {
        if (conc.rounds !== undefined) e.rounds = conc.rounds;
        if (conc.minutes !== undefined) e.minutes = conc.minutes;
      }
      if (conc.rounds === 0 || conc.minutes === 0) endConcentration(c, notes, `${conc.name} has run its course.`);
      break;
    }

    case "passTime": {
      passMinutes(op.payload.minutes);
      break;
    }

    case "startTimed": {
      if (c.timed) notes.push(`${c.timed.name} was still under way: it's replaced (nothing of it was spent).`);
      c.timed = { name: op.payload.name, minutes: op.payload.minutes, ...(op.payload.cast ? { cast: op.payload.cast } : {}) };
      const h = op.payload.minutes >= 60 ? `${+(op.payload.minutes / 60).toFixed(1)} hours` : `${op.payload.minutes} minutes`;
      notes.push(`${op.payload.name}: under way, ${h}. Mark it done when it's finished, or interrupted if it's broken off.`);
      if (c.combat) notes.push(`You're in combat: that's ${op.payload.minutes * 10} rounds. Finishing it moves every timer on by that much.`);
      break;
    }

    case "finishTimed": {
      const t = c.timed;
      if (!t) {
        notes.push("Nothing is under way.");
        break;
      }
      delete c.timed;
      // The time passes first (timers count down); then the spell takes effect and its slot is spent.
      passMinutes(t.minutes);
      notes.push(`${t.name}: done after ${t.minutes} minutes.`);
      if (t.cast) {
        const r = applyOperation(c, { ...op, type: "castSpell", payload: t.cast } as Operation, baseReg);
        for (const k of Object.keys(c) as (keyof Character)[]) if (!(k in r.character)) delete (c as Partial<Character>)[k];
        Object.assign(c, r.character);
        notes.push(...r.notes);
        prompts.push(...r.prompts);
      }
      break;
    }

    case "cancelTimed": {
      const t = c.timed;
      if (!t) {
        notes.push("Nothing is under way.");
        break;
      }
      delete c.timed;
      if (op.payload.minutes) passMinutes(Math.min(op.payload.minutes, t.minutes));
      notes.push(`${t.name}: interrupted. Nothing is cast and no slot is spent${op.payload.minutes ? `; ${Math.min(op.payload.minutes, t.minutes)} minutes passed` : ""}.`);
      break;
    }

    case "setInitiative": {
      if (!c.combat) c.combat = CombatState.parse({});
      // Relentless, Perfect Self, Superior Inspiration: rolling initiative with none left brings some back (the first roll of a combat only).
      if (c.combat.initiative === undefined) {
        for (const g of sheet.initiativeRegains) {
          const r = sheet.resources.find((x) => x.id === g.resource);
          if (!r || r.remaining > 0) continue;
          c.resourcesUsed[r.id] = Math.max(0, r.used - g.amount);
          notes.push(`${g.from}: ${Math.min(g.amount, r.used)} ${r.name} back.`);
        }
      }
      // Thief's Reflexes: a second turn in the first round, 10 lower (not when surprised).
      if (c.combat.round <= 1 && sheet.features.some((f) => f.id === "feature:thiefs-reflexes"))
        notes.push(`Thief's Reflexes: you also take a turn at initiative ${op.payload.value - 10} in the first round, unless you're surprised.`);
      c.combat.initiative = op.payload.value;
      break;
    }

    case "setPool": {
      c.pools[op.payload.resource] = op.payload.values;
      break;
    }

    case "usePool": {
      const { resource, index } = op.payload;
      const pool = c.pools[resource] ?? [];
      const value = pool[index];
      if (value === undefined) {
        notes.push("That roll isn't there any more.");
        break;
      }
      c.pools[resource] = pool.filter((_, i) => i !== index);
      const r = sheet.resources.find((x) => x.id === resource);
      if (r) c.resourcesUsed[resource] = Math.min(r.max, (c.resourcesUsed[resource] ?? 0) + 1);
      notes.push(`${r?.name ?? resource}: ${value} used.`);
      break;
    }

    case "endTurn": {
      const ended = c.effects.filter((e) => {
        // Dodge and Ready last until your next turn starts, not to the end of this one. A party member's
        // concentration spell (Bless) keeps its own time: the caster's app sets it.
        if (e.rounds === undefined || e.untilTurnStart || e.timedBy) return false;
        e.rounds -= 1;
        return e.rounds <= 0;
      });
      if (ended.length) notes.push(`Ended: ${ended.map(effectName).join(", ")}.`);
      removeEffects(ended);
      timeRanOut(ended);
      // Dodge or Ready taken outside combat: no next turn to wait for, so they end now.
      endTurnStartEffects(c.effects.filter((e) => e.untilTurnStart && (e.outOfCombat || !c.combat)), "your turn is over");
      clearCompanionStates((x) => !!x.outOfCombat || !c.combat);
      // Not commanded this turn (and you're not incapacitated): the beast took the Dodge action (Primal Companion, the drake).
      if (c.combat && !youIncapacitated())
        for (const comp of sheet.companions) {
          const st = c.companions[comp.id];
          if (!dodgesUnlessCommanded(comp) || !comp.form || comp.away || comp.form.hp.current <= 0 || st?.commanded) continue;
          const u = st?.used;
          if (u?.action || (u?.attacks ?? 0) > 0) continue;
          const state = (c.companions[comp.id] ??= { states: [] });
          state.used = { ...NO_TURN_USED, ...state.used, action: true };
          state.states = [...(state.states ?? []).filter((x) => x.name !== "Dodge"), { id: `${op.id}-${comp.id}-dodge`, name: "Dodge" }];
          notes.push(`${comp.name} wasn't commanded: it takes the Dodge action until your next turn.`);
        }
      const conc = c.concentration;
      if (conc?.rounds !== undefined) {
        conc.rounds -= 1;
        if (conc.rounds <= 0) endConcentration(c, notes, `${conc.name} has run its course.`);
      }
      if (c.combat) c.combat.myTurn = false;
      if (c.toggles.includes("raging"))
        notes.push(
          sheet.features.some((f) => f.id === "feature:persistent-rage")
            ? "Persistent Rage: your rage ends early only if you fall unconscious or choose to end it."
            : "Still raging? It ends if you didn't attack a hostile creature or take damage since your last turn.",
        );
      break;
    }

    case "startCombat": {
      if (c.combat) notes.push("Already in combat.");
      else {
        c.combat = CombatState.parse({});
        // Surprised: no move or action on your first turn, no reaction until it ends (Alert: never).
        if (op.payload.surprised) {
          if (sheet.notSurprised) notes.push(`${sheet.notSurprised}: you aren't surprised.`);
          else {
            c.effects.push({ id: `${op.id}-surprised`, effect: SURPRISED_EFFECT, rounds: 1 });
            notes.push("Surprised: you can't move or take an action on your first turn, and no reaction until that turn ends.");
            if (sheet.features.some((f) => f.id === "feature:feral-instinct")) notes.push("Feral Instinct: rage first on that turn and you act normally.");
          }
        }
        if (sheet.features.some((f) => f.id === "feature:thiefs-reflexes"))
          notes.push("Thief's Reflexes: in this first round you take two turns, at your initiative and at your initiative minus 10 (not if you're surprised).");
        // Companions and summoned creatures start the fight fresh: no initiative yet, nothing used.
        for (const st of Object.values(c.companions)) {
          delete st.initiative;
          delete st.used;
        }
        for (const m of c.summons) {
          delete m.initiative;
          delete m.used;
        }
      }
      notes.push("Roll initiative.");
      break;
    }

    case "startTurn": {
      const prev = c.combat;
      endTurnStartEffects(c.effects.filter((e) => e.untilTurnStart), "your turn has started");
      // A companion with a turn of its own (it rolled initiative) keeps its Dodge until its own turn starts.
      clearCompanionStates((_, id) => !c.combat || sheet.companions.find((x) => x.id === id)?.turn !== "own");
      // Companions that act on your turn or right after it get their turn back with yours, and their effects count down.
      for (const comp of sheet.companions) {
        if (comp.turn === "own" && c.combat) continue;
        if (c.companions[comp.id]?.used) delete c.companions[comp.id]!.used;
        // A command lasts for the turn it's given.
        if (c.companions[comp.id]?.commanded) delete c.companions[comp.id]!.commanded;
        if (c.combat) countDownCompanion(comp.id);
      }
      const round = !prev ? 1 : prev.hadTurn && !prev.myTurn ? prev.round + 1 : prev.round;
      if (prev?.myTurn) notes.push("Your turn had already started: everything is back for a fresh turn.");
      c.combat = CombatState.parse({ round, myTurn: true, hadTurn: true, ...(prev?.initiative !== undefined ? { initiative: prev.initiative } : {}) });
      notes.push(`Round ${round}: action, bonus action, reaction and movement are back.`);
      // Survivor: at the start of your turn, at no more than half your hit points (but above 0), regain 5 + Constitution modifier.
      if (hasFeature("feature:survivor") && c.hp.current > 0 && c.hp.current <= Math.floor(maxHp / 2)) {
        const amount = Math.max(0, 5 + sheet.abilities.con.modifier);
        const before = c.hp.current;
        c.hp.current = Math.min(maxHp, before + amount);
        notes.push(`Survivor: ${c.hp.current - before} hit points back (5 + Constitution).`);
      }
      break;
    }

    case "useCharge": {
      const inst = c.inventory.find((i) => i.id === op.payload.instanceId);
      const def = inst ? reg.find(inst.item, "item") : undefined;
      if (!inst || !def?.charges) {
        notes.push("That item has no charges.");
        break;
      }
      const max = def.charges.max;
      const used = inst.chargesUsed ?? 0;
      const name = inst.name ?? def.name;
      if (op.payload.amount > 0 && used + op.payload.amount > max) notes.push(`${name}: no charges left. Used anyway.`);
      const next = Math.max(0, Math.min(max, used + op.payload.amount));
      if (next) inst.chargesUsed = next;
      else delete inst.chargesUsed;
      notes.push(`${name}: ${max - next} of ${max} charges left.`);
      if (next >= max && op.payload.amount > 0 && def.charges.onEmpty) notes.push(def.charges.onEmpty);
      break;
    }

    case "liftCurse": {
      const inst = c.inventory.find((i) => i.id === op.payload.instanceId);
      const def = inst ? reg.find(inst.item, "item") : undefined;
      if (!inst || !def?.curse) {
        notes.push("That item has no curse.");
        break;
      }
      inst.curseLifted = true;
      if (inst.attuned) inst.attuned = false;
      notes.push(`${inst.name ?? def.name}: the curse is lifted and your attunement ends; you can take it off.`);
      break;
    }

    case "useAmmo": {
      const inst = c.inventory.find((i) => i.id === op.payload.instanceId);
      if (!inst) {
        notes.push("That ammunition isn't in the inventory.");
        break;
      }
      const name = inst.name ?? reg.find(inst.item, "item")?.name ?? "Ammunition";
      const n = Math.min(inst.quantity, op.payload.amount);
      if (n < op.payload.amount) notes.push(`${name}: none left to shoot. Counted anyway.`);
      inst.quantity -= n;
      c.ammoSpent = { ...(c.ammoSpent ?? {}), [inst.id]: (c.ammoSpent?.[inst.id] ?? 0) + op.payload.amount };
      notes.push(`${name}: ${inst.quantity} left.`);
      break;
    }

    case "recoverAmmo": {
      for (const { instanceId, amount } of op.payload.items) {
        const inst = c.inventory.find((i) => i.id === instanceId);
        if (!inst || amount <= 0) continue;
        const spent = c.ammoSpent?.[instanceId] ?? 0;
        inst.quantity += amount;
        const name = inst.name ?? reg.find(inst.item, "item")?.name ?? "Ammunition";
        notes.push(`${name}: ${amount} picked up, ${inst.quantity} now.`);
        if (spent && amount > Math.floor(spent / 2)) notes.push(`That's more than half of the ${spent} shot. Kept, beyond the rules.`);
      }
      delete c.ammoSpent;
      break;
    }

    case "endCombat": {
      if (!c.combat) notes.push("Not in combat.");
      // Ammunition shot in the fight: half can be found again.
      const spent = Object.entries(c.ammoSpent ?? {}).filter(([id, n]) => n > 0 && c.inventory.some((i) => i.id === id));
      if (spent.length) {
        notes.push(`Ammunition shot: ${spent.map(([id, n]) => `${n} ${c.inventory.find((i) => i.id === id)?.name ?? reg.find(c.inventory.find((i) => i.id === id)!.item, "item")?.name}`).join(", ")}. Half of it can be recovered.`);
        prompts.push({ kind: "ammo", dc: 0, spell: "" });
      }
      delete c.combat;
      for (const st of Object.values(c.companions)) {
        delete st.initiative;
        delete st.used;
      }
      const timed = c.effects.filter((e) => e.rounds !== undefined);
      if (timed.length) notes.push(`Still running: ${timed.map((e) => e.custom?.name ?? reg.find(reg.effectId(e.effect), "effect")?.name ?? e.effect).join(", ")}.`);
      break;
    }

    case "useEconomy": {
      const { kind, amount, dash } = op.payload;
      const cb = c.combat;
      if (!cb) {
        notes.push("Not in combat: nothing to track.");
        break;
      }
      const add = (n: number) => Math.max(0, n + amount);
      if (kind === "attack" && amount > 0 && cb.hasteAttack && op.payload.attackWith) {
        // Haste's one weapon attack: not part of the Attack action.
        cb.hasteAttack = false;
        notes.push("That was Haste's extra action.");
      } else if (kind === "attack") {
        // The first attack of the turn uses the action; taking the last one back returns it.
        const before = cb.attacks;
        cb.attacks = add(cb.attacks);
        if (before === 0 && cb.attacks > 0) cb.action += 1;
        if (before > 0 && cb.attacks === 0) cb.action = Math.max(0, cb.action - 1);
      } else if (kind === "move") {
        cb.moved = add(cb.moved);
        if (amount > 0 && cb.speedZero) notes.push(`Your speed is 0 for the rest of this turn (${cb.speedZero}).`);
      }
      else cb[kind] = add(cb[kind]);
      if (dash) cb.dashes = Math.max(0, cb.dashes + Math.sign(amount));
      if (op.payload.attackWith && amount > 0) cb.attackedWith = [...cb.attackedWith, op.payload.attackWith];
      break;
    }

    case "setCompanion": {
      const { companion, form, name } = op.payload;
      const comp = sheet.companions.find((x) => x.id === companion);
      if (!comp) {
        notes.push(`No companion "${companion}".`);
        break;
      }
      const state = (c.companions[companion] ??= { states: [] });
      if (form !== undefined && form !== state.form) {
        state.form = form;
        delete state.hp;
        notes.push(`${comp.forms.find((f) => f.id === form)?.name ?? form} arrives with full hit points.`);
      }
      if (name !== undefined) state.name = name;
      break;
    }

    case "companionAction": {
      const { companion, action, choice } = op.payload;
      const comp = sheet.companions.find((x) => x.id === companion);
      const a = sheet.actions.find((x) => x.id === action);
      if (!comp || !a) {
        notes.push(comp ? `Unknown action "${action}".` : `No companion "${companion}".`);
        break;
      }
      const name = choice ? `${a.name}: ${choice}` : a.name;
      // It takes the action on its turn: its action, bonus action, reaction, or one of its attacks (Grapple, Shove).
      const kind = a.asAttack ? "attack" : a.economy === "free" ? undefined : a.economy;
      // A beast that Dodges unless commanded (Primal Companion, the drake): warned, never blocked.
      const cs = c.companions[companion];
      if (c.combat && dodgesUnlessCommanded(comp) && !youIncapacitated() && (kind === "action" || kind === "attack") && a.id !== "common-dodge") {
        if (!cs?.commanded) notes.push(`${comp.name} wasn't commanded: it takes the Dodge action unless you spend a bonus action to command it${comp.command?.attackInstead ? " (or give up one of your attacks for it to attack)" : ""}. Used anyway.`);
        else if (cs.commanded === "attack" && kind !== "attack" && a.id !== "common-attack") notes.push(`${comp.name} was commanded to attack (in place of one of your attacks), not to take another action. Used anyway.`);
      }
      if (kind) {
        const st = (c.companions[companion] ??= { states: [] });
        const u = (st.used ??= { ...NO_TURN_USED });
        if (kind === "attack") {
          if (u.attacks === 0) u.action = true;
          u.attacks += 1;
        } else {
          if (u[kind]) notes.push(`${comp.name}'s ${kind === "bonus" ? "bonus action" : kind} is already used this turn. Used anyway.`);
          u[kind] = true;
        }
        // Dash: its speeds double this turn.
        if (a.id === "common-dash") u.dashes += 1;
      }
      if (a.untilTurnStart) {
        const state = (c.companions[companion] ??= { states: [] });
        // A new Dodge or Ready replaces the old one.
        state.states = [...(state.states ?? []).filter((x) => !x.name.startsWith(a.name)), { id: op.id, name, ...(c.combat ? {} : { outOfCombat: true }) }];
      }
      break;
    }

    case "dismissCompanion": {
      const { companion, how } = op.payload;
      const comp = sheet.companions.find((x) => x.id === companion);
      if (!comp) {
        notes.push(`No companion "${companion}".`);
        break;
      }
      if (how === "total") {
        if (comp.custom) {
          c.customCompanions = c.customCompanions.filter((x) => x.id !== comp.custom!.id);
          delete c.companions[companion];
          notes.push(`${comp.name} is gone for good (deleted).`);
        } else {
          c.companions[companion] = { states: [] };
          // One a timed action brought out (Hound of Ill Omen): its timer goes too.
          removeEffects(c.effects.filter((e) => e.companion === companion));
          notes.push(`${comp.name} is gone: summon or choose it again to have it back.`);
        }
        break;
      }
      const st = (c.companions[companion] ??= { states: [] });
      if (how === "away") {
        st.away = true;
        st.states = [];
        delete st.used;
        delete st.initiative;
        notes.push(`${comp.name} is away until you summon it again (it keeps its hit points).`);
      } else {
        if (!st.away) notes.push(`${comp.name} wasn't away.`);
        delete st.away;
        if (c.combat && comp.turn === "own") notes.push(`Roll ${comp.name}'s initiative.`);
      }
      break;
    }

    case "companionEffect": {
      const { companion, add } = op.payload;
      const comp = sheet.companions.find((x) => x.id === companion);
      if (!comp) {
        notes.push(`No companion "${companion}".`);
        break;
      }
      const st = (c.companions[companion] ??= { states: [] });
      const effect = reg.effectId(op.payload.effect);
      const def = reg.find(effect, "effect");
      if (add) {
        st.effects = [
          ...(st.effects ?? []),
          {
            id: op.id,
            effect,
            ...(op.payload.rounds ? { rounds: op.payload.rounds } : {}),
            ...(op.payload.choice ? { choice: op.payload.choice } : {}),
            ...(op.payload.slotLevel ? { slotLevel: op.payload.slotLevel } : {}),
            ...(op.payload.concentration ? { concentration: true } : {}),
          },
        ];
        if (def?.category === "condition" && comp.form && /^(prone|grappled|restrained|paralyzed|petrified|stunned|unconscious)$/i.test(def.name) && comp.form.speeds.fly && !/hover/i.test(comp.form.speed))
          notes.push(`If ${comp.name} is flying, it falls (it can't hover).`);
        break;
      }
      const target = (st.effects ?? []).find((e) => (op.payload.instance ? e.id === op.payload.instance : e.effect === effect));
      if (!target) {
        notes.push("That effect isn't on it.");
        break;
      }
      // Its spell level changed (Aid cast at 3rd, not 2nd): the hit points it gives follow, current ones too.
      if (op.payload.slotLevel !== undefined) {
        const base = def?.upcast?.baseLevel ?? 1;
        const gain = (lv: number) => (def?.modifiers ?? []).reduce((n, m) => n + (m.selector === "stat.hp.max" && m.op === "add" && m.value !== undefined ? evalFlatSafe(m.value, { pb: 2, mods: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }, level: 1, classLevels: {}, slotLevel: lv }) : 0), 0);
        const diff = gain(op.payload.slotLevel) - gain(target.slotLevel ?? base);
        target.slotLevel = op.payload.slotLevel;
        if (st.hp && diff) st.hp.current = Math.max(0, st.hp.current + diff);
        notes.push(`${def?.name ?? "It"} on ${comp.name}: cast at level ${op.payload.slotLevel}.`);
        break;
      }
      if (op.payload.rounds !== undefined) {
        // Its rounds changed (null: no timer); 0 ends it.
        if (op.payload.rounds === null) delete target.rounds;
        else target.rounds = op.payload.rounds;
        if (target.rounds !== 0) break;
      }
      st.effects = (st.effects ?? []).filter((e) => e !== target);
      notes.push(`${def?.name ?? "It"} ends on ${comp.name}.`);
      break;
    }

    case "endCompanionState": {
      const state = c.companions[op.payload.companion];
      const x = state?.states?.find((s) => s.id === op.payload.id);
      if (state && x) {
        state.states = state.states.filter((s) => s.id !== x.id);
        notes.push(`${x.name} ended.`);
      }
      break;
    }

    case "reviveCompanion": {
      const { companion, level, pact } = op.payload;
      const t = companionTarget(companion);
      if (!t) break;
      if (pact) {
        if (!sheet.pactSlots || c.pactSlotsUsed >= sheet.pactSlots.count) notes.push("No Pact Magic slots left. Revived anyway.");
        else c.pactSlotsUsed += 1;
      } else {
        const total = sheet.spellSlots.find((x) => x.level === level)?.total ?? 0;
        const used = c.slotsUsed[String(level)] ?? 0;
        if (used >= total) notes.push(`No level ${level} slots left. Revived anyway.`);
        else c.slotsUsed[String(level)] = used + 1;
      }
      spendTurn("action");
      t.state.hp = { current: t.max, temp: 0 };
      notes.push(`${t.comp.name} returns after 1 minute with all ${t.max} hit points.`);
      break;
    }

    case "summonCompanion": {
      const { companion, form, level, pact } = op.payload;
      const comp = sheet.companions.find((x) => x.id === companion);
      if (!comp?.summon) {
        notes.push(comp ? `${comp.name} isn't summoned that way.` : `No companion "${companion}".`);
        break;
      }
      const formName = comp.forms.find((f) => f.id === form)?.name;
      if (!formName) {
        notes.push(`${comp.name} has no form "${form}".`);
        break;
      }
      if (level === undefined && !pact) {
        // The free summoning: its resource.
        const r = sheet.resources.find((x) => x.id === comp.summon!.resource);
        if (!r || r.remaining <= 0) notes.push(`No free summoning left (it comes back after a long rest). Summoned anyway; spend a spell slot of level ${comp.summon.slotMin} or higher if you're keeping count.`);
        else c.resourcesUsed[r.id] = (c.resourcesUsed[r.id] ?? 0) + 1;
      } else if (pact) {
        if (!sheet.pactSlots || c.pactSlotsUsed >= sheet.pactSlots.count) notes.push("No Pact Magic slots left. Summoned anyway.");
        else c.pactSlotsUsed += 1;
      } else {
        if (level! < comp.summon.slotMin) notes.push(`It takes a slot of level ${comp.summon.slotMin} or higher. Summoned anyway.`);
        const total = sheet.spellSlots.find((x) => x.level === level)?.total ?? 0;
        const used = c.slotsUsed[String(level)] ?? 0;
        if (used >= total) notes.push(`No level ${level} slots left. Summoned anyway.`);
        else c.slotsUsed[String(level)] = used + 1;
      }
      spendTurn("action");
      const state = (c.companions[companion] ??= { states: [] });
      state.form = form;
      delete state.hp;
      state.states = [];
      notes.push(`${comp.name} arrives with all its hit points.`);
      break;
    }

    case "setDeathSaves": {
      c.deathSaves = { successes: op.payload.successes, failures: op.payload.failures };
      if (op.payload.failures === 3) notes.push("Three failures: the character dies.");
      else if (op.payload.successes === 3) {
        notes.push("Three successes: stable at 0 HP.");
        stabilize("three successful death saves");
        prompts.push({ kind: "stable", dc: 0, spell: "" });
      }
      break;
    }

    case "stabilize": {
      if (c.hp.current > 0) {
        notes.push("Not at 0 HP: nothing to stabilize.");
        break;
      }
      if (c.deathSaves.failures >= 3) {
        notes.push("Dead: stabilizing can't help; only a spell that returns the dead to life.");
        break;
      }
      const { how, hours } = op.payload;
      // Rolling the hours for a stable that's already there keeps how it came about.
      const was = c.effects.find((e) => e.effect === STABLE_EFFECT);
      stabilize(was && !how ? (was.from ?? "stable") : (how ?? "stable"), hours);
      break;
    }

    case "revive": {
      const { how, hp, full, penalty } = op.payload;
      if (c.hp.current > 0 && c.deathSaves.failures < 3) {
        notes.push(`${how}: you're not dead, nothing to bring back.`);
        break;
      }
      c.hp.current = full ? maxHp : Math.min(maxHp, hp ?? 1);
      c.deathSaves = { successes: 0, failures: 0 };
      c.effects = c.effects.filter((e) => e.effect !== STABLE_EFFECT && e.effect !== "condition:unconscious");
      notes.push(`${how}: you return to life with ${c.hp.current} hit point${c.hp.current === 1 ? "" : "s"}.`);
      // Raise Dead, Resurrection: −4 to attack rolls, saves and ability checks, one less after each long rest.
      if (penalty) {
        c.effects = c.effects.filter((e) => e.effect !== RETURNED_EFFECT);
        c.effects.push({ id: `${op.id}-returned`, effect: RETURNED_EFFECT, level: 4, from: how });
        notes.push("−4 to your attack rolls, saving throws and ability checks; one less after each long rest.");
      }
      break;
    }

    case "deathSave": {
      const ds = c.deathSaves;
      switch (op.payload.result) {
        case "success":
          ds.successes = Math.min(3, ds.successes + 1);
          break;
        case "failure":
          ds.failures = Math.min(3, ds.failures + 1);
          break;
        case "critFailure":
          ds.failures = Math.min(3, ds.failures + 2);
          break;
        case "critSuccess":
          c.hp.current = 1;
          c.deathSaves = { successes: 0, failures: 0 };
          notes.push("Natural 20: back up with 1 HP.");
          break;
      }
      if (c.deathSaves.failures === 3) notes.push("Three failures: the character dies.");
      else if (c.deathSaves.successes === 3) {
        notes.push("Three successes: stable at 0 HP.");
        stabilize("three successful death saves");
        prompts.push({ kind: "stable", dc: 0, spell: "" });
      }
      break;
    }

    case "toggle": {
      const { name, on } = op.payload;
      if (!on) c.effects = c.effects.filter((e) => !e.toggles?.includes(name));
      const set = new Set(c.toggles);
      if (on) set.add(name);
      else set.delete(name);
      c.toggles = [...set];
      break;
    }

    case "levelUp": {
      const { class: cls, hpRoll } = op.payload;
      const def = reg.find(cls, "class");
      if (!def) {
        notes.push(`Unknown class "${cls}".`);
        break;
      }
      // From now on the app asks for ASIs at new levels; the ones before are taken as settled.
      c.asiBaseline ??= Object.fromEntries(c.classes.map((x) => [x.class, x.level]));
      const gains = levelGains(c, reg, cls)!;
      const avg = def.hitDie / 2 + 1;
      const idx = c.classes.findIndex((x) => x.class === cls);
      if (idx < 0) {
        for (const p of multiclassIssues(c, reg, cls)) notes.push(`Multiclassing: ${p}`);
        c.classes.push({ class: cls, level: 1, ...(hpRoll !== undefined ? { hpRolls: [hpRoll] } : {}) });
      } else {
        const cl = c.classes[idx]!;
        // Beyond the rules: warned on the level-up screen, done when the player goes ahead.
        if (cl.level >= 20) notes.push(`${def.name} ${cl.level + 1}: the class table stops at 20, so it brings no new features.`);
        const counted = idx === 0 ? cl.level - 1 : cl.level;
        if (hpRoll !== undefined || cl.hpRolls?.length) {
          const rolls = [...(cl.hpRolls ?? [])];
          while (rolls.length < counted) rolls.push(avg);
          rolls.push(hpRoll ?? avg);
          cl.hpRolls = rolls;
        }
        cl.level += 1;
      }
      const total = c.classes.reduce((n, x) => n + x.level, 0);
      if (total > 20) notes.push(`Character level ${total}: beyond the rules, which stop at 20.`);
      const gain = derive(c, reg).hpMax.total - maxHp;
      if (c.hp.current > 0) c.hp.current += Math.max(0, gain);
      notes.push(`${def.name} ${gains.newLevel}: ${gain >= 0 ? "+" : ""}${gain} HP maximum.`);
      if (gains.features.length) notes.push(`New: ${gains.features.map((f) => f.name).join(", ")}.`);
      if (gains.subclassDue) notes.push(`Choose your ${def.subclassTitle ?? "subclass"}.`);
      if (gains.asiDue) notes.push("Ability Score Improvement: +2 to one ability, +1 to two, or a feat.");
      break;
    }

    case "levelDown": {
      const idx = c.classes.findIndex((x) => x.class === op.payload.class);
      const cl = c.classes[idx];
      if (!cl) break;
      if (cl.level === 1) {
        if (c.classes.length === 1) {
          notes.push("A character needs at least one level.");
          break;
        }
        c.classes.splice(idx, 1);
      } else {
        cl.level -= 1;
        // Below the level that gives the subclass, it goes too.
        const sl = reg.find(cl.class, "class")?.subclassLevel ?? 99;
        if (cl.subclass && cl.level < sl) {
          notes.push(`${reg.find(cl.subclass, "subclass")?.name ?? "Subclass"} removed: it comes at level ${sl}.`);
          delete cl.subclass;
        }
        const counted = idx === 0 ? cl.level - 1 : cl.level;
        if (cl.hpRolls && cl.hpRolls.length > counted) cl.hpRolls = cl.hpRolls.slice(0, counted);
      }
      // ASIs above the level that's left go too, with a feat taken instead of one.
      const remaining = c.classes.find((x) => x.class === op.payload.class)?.level ?? 0;
      const gone = c.asi.filter((a) => a.class === op.payload.class && a.level > remaining);
      for (const g of gone) if (g.feat) c.feats = c.feats.filter((f) => !(f.feat === g.feat && f.from.endsWith(`${g.level} (Ability Score Improvement)`)));
      c.asi = c.asi.filter((a) => !gone.includes(a));
      const newMax = derive(c, reg).hpMax.total;
      if (c.hp.current > newMax) c.hp.current = newMax;
      notes.push(`${reg.find(op.payload.class, "class")?.name ?? op.payload.class} level taken back.`);
      break;
    }

    case "setSubclass": {
      const cl = c.classes.find((x) => x.class === op.payload.class);
      if (!cl) break;
      if (op.payload.subclass) cl.subclass = op.payload.subclass;
      else delete cl.subclass;
      break;
    }

    case "setChoice": {
      const { source, choice, values } = op.payload;
      const forSource = (c.choices[source] ??= {});
      if (values.length) forSource[choice] = values;
      else delete forSource[choice];
      if (!Object.keys(forSource).length) delete c.choices[source];
      // Warn, never block: a pick you already have from elsewhere counts once.
      {
        const kind = /^(class|race|background|feat|feature):/.exec(source)?.[1] as "class" | "race" | "background" | "feat" | "feature" | undefined;
        const d = kind ? (reg.find(source, kind) as { choices?: ChoiceDef[]; multiclassChoices?: ChoiceDef[] } | undefined) : undefined;
        const ch = [...(d?.choices ?? []), ...(d?.multiclassChoices ?? [])].find((x) => x.id === choice);
        if (ch && values.length) {
          const owned = alreadyOwned(c, reg, source, ch);
          for (const v of values) if (owned.has(v)) notes.push(`${owned.get(v)} It counts once: pick something else here if you can.`);
        }
      }
      break;
    }

    case "setAbilities": {
      c.abilities = { ...c.abilities, ...op.payload.abilities };
      break;
    }

    case "setRaceMoves": {
      // Only real moves are kept (an ability sent to itself is no move).
      const moves = Object.fromEntries(Object.entries(op.payload.moves).filter(([from, to]) => from !== to));
      // Never two of the race's increases on one ability (the table's ruling): refused, nothing changes.
      const fixed = reg.find(c.race, "race")?.grant?.abilityBonuses ?? {};
      const landed = Object.keys(fixed).filter((a) => fixed[a as keyof typeof fixed]).map((a) => (moves as Record<string, string>)[a] ?? a);
      if (new Set(landed).size < landed.length) {
        notes.push("Two of your race's increases can't go on the same ability: nothing changed.");
        break;
      }
      if (Object.keys(moves).length) c.raceMoves = moves;
      else delete c.raceMoves;
      break;
    }

    case "chooseAsi": {
      const { class: cls, level, abilities, feat, clear } = op.payload;
      const tag = `${reg.find(cls, "class")?.name ?? cls} ${level} (Ability Score Improvement)`;
      const old = c.asi.find((a) => a.class === cls && a.level === level);
      if (old?.feat) {
        const i = c.feats.findIndex((f) => f.feat === old.feat && f.from === tag);
        if (i >= 0) c.feats.splice(i, 1);
      }
      c.asi = c.asi.filter((a) => a !== old);
      if (clear) break;
      if (feat) {
        // Warn, never block: a feat you already have (and can't repeat) counts once.
        if (feat !== "feat:elemental-adept" && c.feats.some((f) => f.feat === feat)) notes.push(`You already have ${reg.find(feat, "feat")?.name ?? feat}: it counts once. Saved anyway; pick another feat if your table doesn't allow it.`);
        c.asi.push({ class: cls, level, feat });
        c.feats.push({ feat, from: tag });
      } else if (abilities) {
        const sum = Object.values(abilities).reduce((n, v) => n + v, 0);
        if (sum !== 2) notes.push(`That's +${sum}: an Ability Score Improvement is +2 to one ability or +1 to two.`);
        c.asi.push({ class: cls, level, abilities });
      }
      break;
    }

    case "setDetails": {
      const { name, player, alignment, race, background, size, creatureType } = op.payload;
      if (size === null) delete c.size;
      else if (size !== undefined) c.size = size;
      if (creatureType === null) delete c.creatureType;
      else if (creatureType !== undefined) c.creatureType = creatureType;
      if (name !== undefined) c.name = name;
      if (player !== undefined) c.player = player;
      if (alignment !== undefined) c.alignment = alignment;
      if (race !== undefined && race !== c.race) {
        c.race = race;
        // Another race has other increases: where the old one's went no longer applies.
        delete c.raceMoves;
      }
      if (background !== undefined && background !== (c.background ?? null)) {
        // A new background: the old one's picks (skills, languages, tools) go with it; its gear stays in the inventory.
        if (c.background) delete c.choices[c.background];
        if (background === null) delete c.background;
        else {
          c.background = background;
          const def = reg.find(background, "background");
          if (def && (def as { choices?: unknown[] }).choices?.length) notes.push("Make the new background's choices in Build.");
        }
      }
      break;
    }

    case "useItem": {
      const inst = c.inventory.find((i) => i.id === op.payload.instanceId);
      if (!inst) {
        notes.push("That item is no longer in the inventory.");
        break;
      }
      const def = reg.find(inst.item, "item");
      const use = def?.use;
      const name = inst.name ?? def?.name ?? "The item";
      if (!use) {
        notes.push(`${name} has nothing to use.`);
        break;
      }
      if (use.consumed) {
        inst.quantity -= 1;
        if (inst.quantity <= 0) c.inventory = c.inventory.filter((i) => i !== inst);
        notes.push(`${name} ${op.payload.given ? "given" : "used"}: ${Math.max(0, inst.quantity)} left.`);
      }
      spendTurn(use.economy);
      break;
    }

    case "learnSpell": {
      const { spell, list } = op.payload;
      const there = c.spells.find((x) => x.spell === spell && x.list === list);
      const name = reg.find(spell, "spell")?.name ?? "The spell";
      if (op.payload.notInBook) {
        // Prepared today without being in the spellbook: beyond the rules, so say so and do it.
        if (there) {
          there.prepared = true;
          break;
        }
        c.spells.push({ spell, list, prepared: true, notInBook: true });
        notes.push(`${name} prepared without being in your spellbook: normally a wizard prepares only from the spellbook.`);
        const sc = sheet.spellcasting.find((x) => x.id === list);
        if (sc?.prepared && sc.prepared.count + 1 > sc.prepared.max) notes.push(`${sc.prepared.count + 1} spells prepared; ${sc.label} can prepare ${sc.prepared.max}.`);
        break;
      }
      if (there && !there.notInBook) {
        notes.push("Already on that list.");
        break;
      }
      if (there) delete there.notInBook;
      else c.spells.push({ spell, list, prepared: !!op.payload.prepared });
      const cost = op.payload.cost;
      if (cost) {
        if (cost > c.spellbookFunds) notes.push(`Copying costs ${cost} gp and the spellbook fund has ${c.spellbookFunds} gp. Added anyway.`);
        c.spellbookFunds = Math.max(0, c.spellbookFunds - cost);
        notes.push(`${cost} gp from the spellbook fund: ${c.spellbookFunds} gp left.`);
      }
      break;
    }

    case "copyScroll": {
      const inst = c.inventory.find((i) => i.id === op.payload.instanceId);
      const spellId = inst?.scroll?.spell;
      if (!inst || !spellId) {
        notes.push("That scroll is no longer in the inventory, or has no spell on it.");
        break;
      }
      const def = reg.find(spellId, "spell");
      // Copied or not, the scroll is destroyed.
      inst.quantity -= 1;
      if (inst.quantity <= 0) c.inventory = c.inventory.filter((i) => i !== inst);
      if (!op.payload.success) {
        notes.push(`The Arcana check failed: ${def?.name ?? "the spell"} isn't copied, and the scroll is destroyed.`);
        break;
      }
      if (c.spells.some((x) => x.spell === spellId && x.list === "wizard")) {
        notes.push(`${def?.name ?? "That spell"} is already in your spellbook; the scroll is destroyed anyway.`);
        break;
      }
      c.spells.push({ spell: spellId, list: "wizard", prepared: false });
      const lvl = def?.level ?? 1;
      const cost = 50 * lvl;
      if (cost > c.spellbookFunds) notes.push(`Copying costs ${cost} gp and the spellbook fund has ${c.spellbookFunds} gp. Copied anyway.`);
      c.spellbookFunds = Math.max(0, c.spellbookFunds - cost);
      notes.push(`${def?.name ?? "The spell"} copied into your spellbook (${2 * lvl} hours, ${cost} gp): the scroll is destroyed.`);
      break;
    }

    case "forgetSpell": {
      const inst = c.spells.find((x) => x.spell === op.payload.spell && x.list === op.payload.list);
      if (inst && op.payload.keepPrepared && inst.prepared) {
        inst.notInBook = true;
        notes.push(`${reg.find(inst.spell, "spell")?.name ?? "The spell"} is out of your spellbook but stays prepared today: normally a wizard prepares only from the spellbook.`);
        break;
      }
      c.spells = c.spells.filter((x) => x !== inst);
      break;
    }

    case "setRollAdjust": {
      const { key, bonus, penalty, note } = op.payload;
      const cur = (c.rollAdjust[key] ??= { bonus: 0, penalty: 0 });
      if (bonus !== undefined) cur.bonus = bonus;
      if (penalty !== undefined) cur.penalty = penalty;
      if (note !== undefined) {
        if (note) cur.note = note;
        else delete cur.note;
      }
      if (!cur.bonus && !cur.penalty) delete c.rollAdjust[key];
      break;
    }

    case "setCustomAction": {
      const a = op.payload.action;
      const i = c.customActions.findIndex((x) => x.id === a.id);
      if (i >= 0) c.customActions[i] = a;
      else c.customActions.push(a);
      notes.push(i >= 0 ? `${a.name} changed.` : `${a.name} added to your actions.`);
      break;
    }

    case "removeCustomAction": {
      c.customActions = c.customActions.filter((x) => x.id !== op.payload.id);
      delete c.resourcesUsed[`custom-${op.payload.id}`];
      break;
    }

    case "setCustomSpell": {
      const { spell, list } = op.payload;
      const i = c.customSpells.findIndex((x) => x.id === spell.id);
      if (i >= 0) c.customSpells[i] = spell;
      else c.customSpells.push(spell);
      const sid = customSpellId(spell.id);
      c.spells = c.spells.filter((x) => x.spell !== sid);
      c.spells.push({ spell: sid, list, prepared: true });
      notes.push(i >= 0 ? `${spell.name} changed.` : `${spell.name} added to your spells.`);
      break;
    }

    case "removeCustomSpell": {
      const sid = customSpellId(op.payload.id);
      c.customSpells = c.customSpells.filter((x) => x.id !== op.payload.id);
      c.spells = c.spells.filter((x) => x.spell !== sid);
      break;
    }

    case "setCustomItem": {
      const { item, instanceId, quantity } = op.payload;
      const i = c.customItems.findIndex((x) => x.id === item.id);
      if (i >= 0) c.customItems[i] = item;
      else c.customItems.push(item);
      if (i < 0 && instanceId) c.inventory.push({ id: instanceId, item: customItemId(item.id), quantity: quantity ?? 1, equipped: false, attuned: false });
      if (!item.requiresAttunement) for (const inst of c.inventory) if (inst.item === customItemId(item.id)) inst.attuned = false;
      break;
    }

    case "removeCustomItem": {
      const iid = customItemId(op.payload.id);
      c.customItems = c.customItems.filter((x) => x.id !== op.payload.id);
      c.inventory = c.inventory.filter((x) => x.item !== iid);
      break;
    }

    case "setCustomCompanion": {
      const cc = op.payload.companion;
      const i = c.customCompanions.findIndex((x) => x.id === cc.id);
      if (i >= 0) c.customCompanions[i] = cc;
      else c.customCompanions.push(cc);
      // Its HP can't be above a lower new maximum.
      const st = c.companions[customCompanionId(cc.id)];
      if (st?.hp && st.hp.current > cc.hpMax) st.hp.current = cc.hpMax;
      break;
    }

    case "removeCustomCompanion": {
      c.customCompanions = c.customCompanions.filter((x) => x.id !== op.payload.id);
      delete c.companions[customCompanionId(op.payload.id)];
      break;
    }

    case "setProfRemoved": {
      const { kind, target, removed, reason } = op.payload;
      c.profRemoved = (c.profRemoved ?? []).filter((x) => !(x.kind === kind && x.target === target));
      if (removed) c.profRemoved.push(reason ? { kind, target, reason } : { kind, target });
      break;
    }

    case "setExtraFeature": {
      const { feature, on } = op.payload;
      const name = reg.find(feature, "feature")?.name ?? feature;
      if (on) {
        if (c.extraFeatures.includes(feature)) notes.push(`${name} is already yours.`);
        else c.extraFeatures = [...c.extraFeatures, feature];
      } else c.extraFeatures = c.extraFeatures.filter((f) => f !== feature);
      break;
    }

    case "setOptionalFeature": {
      const { feature, on, also, both } = op.payload;
      if (both !== undefined) {
        const keep = new Set(c.optionalBoth ?? []);
        if (both) keep.add(feature);
        else keep.delete(feature);
        c.optionalBoth = [...keep];
        if (both) notes.push(`${reg.find(feature, "feature")?.name ?? "It"} and the feature it replaces, both: beyond the rules.`);
      }
      const off = new Set(c.optionalOff ?? []);
      for (const f of [feature, ...(also ?? [])]) {
        if (on) off.delete(f);
        else off.add(f);
      }
      c.optionalOff = [...off];
      if (!on) notes.push("Its picks are kept in case you turn it back on.");
      break;
    }

    case "setCritAdjust": {
      const { at, note } = op.payload;
      const cur = c.critAdjust ?? { at: 20 };
      const next = { at: at ?? cur.at, ...((note ?? cur.note) ? { note: note ?? cur.note } : {}) };
      if (note === "") delete next.note;
      if (next.at >= 20 && !next.note) delete c.critAdjust;
      else c.critAdjust = next;
      break;
    }

    case "setPbAdjust": {
      const { bonus, penalty, note } = op.payload;
      if (bonus !== undefined) c.pbAdjust.bonus = bonus;
      if (penalty !== undefined) c.pbAdjust.penalty = penalty;
      if (note !== undefined) {
        if (note) c.pbAdjust.note = note;
        else delete c.pbAdjust.note;
      }
      break;
    }

    case "recharge": {
      const { summon, name, used } = op.payload;
      const holder = summon ? c.summons.find((m) => m.id === summon) : c.shape;
      if (!holder) break;
      const list = new Set(holder.recharge ?? []);
      if (used) list.add(name);
      else list.delete(name);
      if (list.size) holder.recharge = [...list];
      else delete holder.recharge;
      notes.push(used ? `${name}: used, recharging.` : `${name} is ready again.`);
      break;
    }

    case "setDefense": {
      const { kind, value, on, note } = op.payload;
      const list = c.defenseAdjust[kind];
      if (on && !list.includes(value)) list.push(value);
      if (!on) c.defenseAdjust[kind] = list.filter((x) => x !== value);
      if (note !== undefined) {
        if (note) c.defenseAdjust.note = note;
        else delete c.defenseAdjust.note;
      }
      break;
    }

    case "setStory": {
      Object.assign(c.story, op.payload);
      break;
    }

    case "setCalendar": {
      const cal = c.story.calendar;
      const { kind, custom, minutes, add, followRests, campaign } = op.payload;
      // The DM's campaign clock: taken as it is, and the calendar stays locked until it's gone.
      if (campaign) {
        cal.kind = campaign.kind;
        if (campaign.custom) cal.custom = campaign.custom;
        cal.minutes = campaign.minutes;
        cal.campaign = true;
        break;
      }
      if (campaign === null) delete cal.campaign;
      if (cal.campaign) {
        if (kind || custom || minutes !== undefined || add || followRests !== undefined) notes.push("The DM sets the date and calendar for this campaign: not changed.");
        break;
      }
      if (kind) cal.kind = kind;
      if (custom) cal.custom = custom;
      if (minutes !== undefined) cal.minutes = minutes;
      if (add) cal.minutes = Math.max(0, cal.minutes + add);
      if (followRests !== undefined) cal.followRests = followRests;
      break;
    }

    case "partyLink": {
      const { add, clear } = op.payload;
      let links = c.partyLinks ?? [];
      if (clear) links = links.filter((l) => !clear.includes(l.spell));
      if (add) links = [...links, add];
      if (links.length) c.partyLinks = links;
      else delete c.partyLinks;
      break;
    }

    case "addNote": {
      const at = new Date(Number(op.at.slice(0, 13)) || Date.now()).toISOString();
      const { title, body, category, pinned, session, gameDate, gameMinutes, fromDm } = op.payload;
      c.notes.unshift({ id: op.id, title, body, category, pinned: !!pinned, createdAt: at, updatedAt: at, ...(session !== undefined ? { session } : {}), ...(gameDate ? { gameDate } : {}), ...(gameMinutes !== undefined ? { gameMinutes } : {}), ...(fromDm ? { fromDm: true } : {}), ...(op.author === "dm" ? { byDm: true } : {}) });
      break;
    }

    case "updateNote": {
      const n = c.notes.find((x) => x.id === op.payload.id);
      if (!n) break;
      const { title, body, category, pinned, session, gameDate, gameMinutes } = op.payload;
      if (gameDate === null) delete n.gameDate;
      else if (gameDate !== undefined) n.gameDate = gameDate;
      if (gameMinutes === null) delete n.gameMinutes;
      else if (gameMinutes !== undefined) n.gameMinutes = gameMinutes;
      // The DM's Sending: who it's from and its words stay as they came.
      if (title !== undefined && !n.fromDm) n.title = title;
      if (body !== undefined && !n.fromDm) n.body = body;
      if (category !== undefined) n.category = category;
      if (pinned !== undefined) n.pinned = pinned;
      if (session === null) delete n.session;
      else if (session !== undefined) n.session = session;
      n.updatedAt = new Date(Number(op.at.slice(0, 13)) || Date.now()).toISOString();
      break;
    }

    case "removeNote": {
      c.notes = c.notes.filter((x) => x.id !== op.payload.id);
      break;
    }

    case "setCustomBackground": {
      const cur = (c.customBackground ??= { name: "", languages: 1 });
      const { name, languages, featureName, featureText } = op.payload;
      if (name !== undefined) cur.name = name;
      if (languages !== undefined) cur.languages = languages;
      if (featureName !== undefined) {
        if (featureName) cur.featureName = featureName;
        else delete cur.featureName;
      }
      if (featureText !== undefined) {
        if (featureText) cur.featureText = featureText;
        else delete cur.featureText;
      }
      break;
    }

    case "setField": {
      const { path, value } = op.payload;
      let target: Record<string | number, unknown> = c as unknown as Record<string, unknown>;
      for (const key of path.slice(0, -1)) {
        const next = target[key];
        if (next === null || typeof next !== "object") throw new Error(`Path ${path.join(".")} does not exist`);
        target = next as Record<string | number, unknown>;
      }
      target[path.at(-1)!] = value;
      // Edits must still produce a valid character.
      return { character: Character.parse(c), notes, prompts };
    }
  }

  // Dodge is lost if you're incapacitated or your speed drops to 0.
  const dodge = c.effects.find((e) => e.untilTurnStart && e.toggles?.includes("dodging"));
  if (dodge && !(op.type === "useAction" && op.payload.action === "common-dodge")) {
    const after = derive(c, reg);
    const states = after.effects.flatMap((e) => [e.id, ...e.includes.map((x) => x.id)]);
    const incapacitated = states.some((id) => /(incapacitated|paralyzed|petrified|stunned|unconscious)$/.test(id)) || c.hp.current === 0;
    const still = after.speed.total === 0 || !!c.combat?.speedZero;
    if (incapacitated || still) {
      removeEffects([dodge]);
      notes.push(`Dodge ends: ${incapacitated ? "you're incapacitated" : "your speed is 0"}.`);
    }
  }

  // Building at full HP (a Constitution bonus, a race's extra hit points): stay at full.
  if (["setChoice", "setAbilities", "setRaceMoves", "chooseAsi", "setDetails", "setSubclass"].includes(op.type) && input.hp.current >= maxHp) {
    c.hp.current = derive(c, reg).hpMax.total;
  }

  // Back above 0 HP (healed, or 1 HP from a natural 20): no longer just stable.
  if (c.hp.current > 0 && c.effects.some((e) => e.effect === STABLE_EFFECT)) {
    c.effects = c.effects.filter((e) => e.effect !== STABLE_EFFECT);
    if (op.type !== "passTime" && op.type !== "rest") notes.push("Conscious again: no longer just stable.");
  }

  // A lower HP maximum (Exhaustion 4, Aid ending) pulls current HP down with it.
  if (["addEffect", "removeEffect", "updateEffect", "endTurn", "setItem", "removeItem", "setChoice", "setAbilities", "setRaceMoves", "chooseAsi", "setDetails", "setSubclass", "levelDown"].includes(op.type)) {
    const newMax = derive(c, reg).hpMax.total;
    if (c.hp.current > newMax) {
      c.hp.current = newMax;
      notes.push(`HP lowered to the new maximum of ${newMax}.`);
    }
  }

  // A form held by an effect (Polymorph): the effect gone ends the form, and the form ending ends the effect
  // (not Shapechange's: it lasts, and you can take another form while it does).
  if (c.shape?.effect && !c.effects.some((e) => e.id === c.shape!.effect)) {
    notes.push(`${reg.find(c.shape.creature, "creature")?.name ?? "The form"} ends with the spell: back in your normal form.`);
    delete c.shape;
  }
  if (input.shape?.effect && input.shape.kind !== "shapechange" && c.shape?.effect !== input.shape.effect && c.effects.some((e) => e.id === input.shape!.effect)) {
    c.effects = c.effects.filter((e) => e.id !== input.shape!.effect);
  }

  // Effects that say something when they end (Haste's lethargy), however they ended.
  const still = new Set(c.effects.map((e) => e.id));
  for (const e of input.effects) {
    if (still.has(e.id) || e.effect === "custom") continue;
    const def = reg.find(reg.effectId(e.effect), "effect");
    if (def?.endNote) notes.push(`${def.name} ends: ${def.endNote}`);
    // What follows it (Haste's lethargy), until after your next turn: ending on your turn, this turn's end doesn't count.
    if (def?.afterEffect && reg.find(def.afterEffect, "effect") && !c.effects.some((x) => x.effect === def.afterEffect)) {
      c.effects.push({ id: `${e.id}-after`, effect: def.afterEffect, rounds: c.combat?.myTurn ? 2 : 1 });
    }
  }
  // Rage ending: Frenzy's exhaustion; Rage Beyond Death at 0 hit points.
  if (input.toggles.includes("raging") && !c.toggles.includes("raging")) {
    // Form of the Beast lasts as long as the rage.
    c.toggles = c.toggles.filter((t) => !["beast-bite", "beast-claws", "beast-tail"].includes(t));
    if (c.toggles.includes("frenzied") || input.toggles.includes("frenzied")) {
      c.toggles = c.toggles.filter((t) => t !== "frenzied");
      const ex = c.effects.find((e) => e.effect === "condition:exhaustion");
      if (ex) ex.level = Math.min(6, (ex.level ?? 1) + 1);
      else c.effects.push({ id: `${op.id}-frenzy`, effect: "condition:exhaustion", level: 1 });
      notes.push(`Frenzy: the rage is over, one level of exhaustion (now ${ex?.level ?? 1}).`);
    }
    if (c.hp.current === 0 && sheet.features.some((f) => f.id === "feature:path-of-the-zealot-rage-beyond-death") && c.deathSaves.failures < 3) {
      c.deathSaves.failures = 3;
      notes.push("Rage Beyond Death: your rage ends while you're at 0 hit points, and you die.");
      prompts.push({ kind: "dead", dc: 0, spell: "", reason: "Rage Beyond Death: your rage ended while you were at 0 hit points." });
    }
  }
  if (c.combat?.hasteAttack && !c.effects.some((e) => reg.find(reg.effectId(e.effect), "effect")?.actions?.some((a) => a.limited))) c.combat.hasteAttack = false;

  return { character: c, notes, prompts };
}

/** When forms began to count temporary hit points, spells on you, and "from nonmagical attacks" (2026-12-27). */
const FORMS_WHOLE = 1_798_325_000_000;

/** Damage to a form, after everything it resists: its own and what's on it. Resistances don't add up. */
function throughForm(amount: number, type: string | undefined, d: { resist: string[]; immune: string[]; vulnerable: string[] }, from: { magical?: boolean | undefined; fromSpell?: boolean | undefined; ranged?: boolean | undefined }, say: (note: string) => void): number {
  const magical = !!(from.magical || from.fromSpell);
  if (!magical && d.immune.includes("nonmagical")) {
    say("immune to nonmagical damage.");
    return 0;
  }
  const typed = damageAfterDefenses(amount, type, { ...d, vulnerable: [] }, magical ? { magical } : {});
  typed.notes.forEach(say);
  let n = typed.amount;
  if (n === amount && n > 0) {
    const why = d.resist.includes("all") ? "all damage" : !magical && d.resist.includes("nonmagical") ? "nonmagical damage" : from.ranged && d.resist.includes("ranged") ? "ranged weapon attacks" : from.fromSpell && d.resist.includes("spells") ? "damage from spells" : undefined;
    if (why) {
      n = Math.floor(n / 2);
      say(`resistant to ${why}: ${n} damage.`);
    }
  }
  if (n > 0 && (d.vulnerable.includes("all") || (type && d.vulnerable.some((v) => defenseCovers(v, type, magical ? { magical } : {}))))) {
    n *= 2;
    say(`vulnerable: ${n} damage.`);
  }
  return n;
}

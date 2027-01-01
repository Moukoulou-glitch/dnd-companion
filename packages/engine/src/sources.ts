import { commandWord } from "./hovering.js";
import type { Character, ChoiceDef, ChoiceValues, EffectDef, Grant, Scaling } from "@dnd/schema";
import { backgroundForBuild, backgroundPicks } from "./backgroundChoices.js";
import { customFeatureId, withCustom } from "./custom.js";
import type { ContentRegistry } from "./registry.js";

/** Something active on the character that grants things: a race, a class feature, an item, a manual entry. */
export interface Source {
  /** Definition id, or "manual:<n>" for hand-entered grants. */
  id: string;
  label: string;
  grant: Grant;
  /** The player's choices for this definition. */
  choices: ChoiceValues;
  /** Level tables for "scale.<name>" values in this source's grant. */
  scaling?: Record<string, Scaling>;
  /** Set when the source is an item, so item-scoped modifiers stay on that item. */
  itemInstanceId?: string;
  /** Every character has it (the actions anyone can take). */
  common?: boolean;
  /** Set when the source is an active effect or condition. */
  effectInstanceId?: string;
  /** Slot level an effect was cast at ("slotLevel" in its expressions). */
  slotLevel?: number;
  /** Where it comes from: "race", "background", a class id ("class:cleric"), "feat", "extra", "item". */
  origin?: string;
}

/** The modifiers an effect applies at a given level (levels are cumulative, like Exhaustion). */
export function effectModifiers(def: EffectDef, level = 1) {
  return [...def.modifiers, ...(def.levels ?? []).slice(0, level).flat()];
}

/** Walks the character and returns every active source, in sheet order. */
export function collectSources(c: Character, baseReg: ContentRegistry, duplicates?: { feature: string; pickedIn: string }[]): Source[] {
  const reg = withCustom(baseReg, c);
  const out: Source[] = [];
  const choicesFor = (id: string): ChoiceValues => c.choices[id] ?? {};

  /** Activates the features the player picked for any "feature" choice on a definition. */
  const pushChosenFeatures = (defId: string, choiceDefs: ChoiceDef[] | undefined) => {
    for (const ch of choiceDefs ?? []) {
      // A feat picked through a feature (Human Above All): applied like any feat.
      if (ch.kind === "feat") {
        for (const value of choicesFor(defId)[ch.id] ?? []) {
          const def = reg.find(value, "feat");
          if (!def || out.some((s) => s.id === def.id)) continue;
          out.push({ id: def.id, label: def.name, grant: def.grant ?? {}, choices: choicesFor(def.id) });
          def.features.forEach(pushFeature);
          pushChosenFeatures(def.id, def.choices);
        }
        continue;
      }
      if (ch.kind !== "feature" && !(ch.kind === "option" && ch.grants)) continue;
      for (const value of choicesFor(defId)[ch.id] ?? []) {
        // An option that brings a feature (Rune Carver's "Fire Rune"); a plain option brings nothing.
        const picked = ch.kind === "option" ? ch.grants?.[value] : value;
        if (!picked) continue;
        // Already there (Archery from Ranger, picked again for Fighter): it counts once, and the sheet says so.
        if (out.some((s) => s.id === picked)) {
          duplicates?.push({ feature: picked, pickedIn: defId });
          continue;
        }
        pushFeature(picked);
      }
    }
  };

  const pushFeature = (featureId: string): void => {
    const f = reg.get(featureId, "feature");
    const source: Source = { id: f.id, label: f.name, grant: f.grant ?? {}, choices: choicesFor(f.id) };
    if (f.scaling) source.scaling = f.scaling;
    out.push(source);
    pushChosenFeatures(f.id, f.choices);
  };

  // Each source's origin, marked as each part of the character is walked.
  let marked = 0;
  const mark = (origin: string) => {
    for (; marked < out.length; marked++) out[marked]!.origin ??= origin;
  };

  const race = reg.get(c.race, "race");
  out.push({ id: race.id, label: race.name, grant: race.grant ?? {}, choices: choicesFor(race.id) });
  race.features.forEach(pushFeature);
  // Picks a race makes among features (Fizban's dragonborn: ancestry, how the ability scores go up).
  pushChosenFeatures(race.id, race.choices);
  // The table's heritage features (homebrew): from a character level, for these races (and a pick on the race).
  const charLevel = c.classes.reduce((t, x) => t + x.level, 0);
  for (const f of reg.list("feature")) {
    const h = (f as { heritage?: { races: string[]; level: number; when?: { choice: string; value: string } } }).heritage;
    if (!h || !h.races.includes(race.id) || charLevel < h.level) continue;
    if (h.when && !(choicesFor(race.id)[h.when.choice] ?? []).includes(h.when.value)) continue;
    if (!out.some((s) => s.id === f.id)) pushFeature(f.id);
  }

  mark("race");
  if (c.background) {
    // Its set skills are a choice (the book's until the player picks others, or none).
    const bg = backgroundForBuild(reg.get(c.background, "background"));
    out.push({ id: bg.id, label: bg.name, grant: bg.grant ?? {}, choices: backgroundPicks(bg, choicesFor(bg.id)) });
    bg.features.forEach(pushFeature);
    pushChosenFeatures(bg.id, bg.choices);
  }
  mark("background");

  c.classes.forEach((cl, index) => {
    const def = reg.get(cl.class, "class");
    const entryGrant = index === 0 ? def.startingGrant : def.multiclassGrant;
    const saves = index === 0 ? def.saves.map((a) => ({ kind: "save" as const, target: a })) : [];
    const grant: Grant = {
      ...entryGrant,
      proficiencies: [...saves, ...(entryGrant?.proficiencies ?? [])],
    };
    out.push({ id: def.id, label: def.name, grant, choices: choicesFor(def.id) });

    // Tasha's optional class features the player turned off stay off; one that's on leaves out what it replaces.
    const subDef = cl.subclass ? reg.get(cl.subclass, "subclass") : undefined;
    const pool = [...def.features, ...(subDef?.features ?? [])];
    activeFeatures(def.features, cl.level, c.optionalOff, pool, c.optionalBoth).forEach((f) => pushFeature(f.feature));

    if (subDef) activeFeatures(subDef.features, cl.level, c.optionalOff, pool, c.optionalBoth).forEach((f) => pushFeature(f.feature));
    mark(cl.class);
  });

  // One the race or a feature already brought (Variant Human's) counts once; the sheet says so.
  const brought = new Set(out.filter((s) => s.id.startsWith("feat:")).map((s) => s.id));
  for (const feat of c.feats) {
    const def = reg.get(feat.feat, "feat");
    if (brought.has(def.id)) continue;
    out.push({ id: def.id, label: def.name, grant: def.grant ?? {}, choices: choicesFor(def.id) });
    def.features.forEach(pushFeature);
    pushChosenFeatures(def.id, def.choices);
  }
  mark("feat");

  // What the table gave beyond the rules, each applied like any other source.
  for (const x of c.extras) {
    const label = `Extra (${x.tag})`;
    if (x.kind === "feat") {
      const def = reg.find(x.value, "feat");
      if (!def || out.some((s) => s.id === def.id)) continue;
      out.push({ id: def.id, label: def.name, grant: def.grant ?? {}, choices: choicesFor(def.id) });
      def.features.forEach(pushFeature);
      pushChosenFeatures(def.id, def.choices);
    } else if (x.kind === "spell") {
      const sp = reg.find(x.value, "spell");
      const list = x.list ?? `extra-${x.id}`;
      const grant: Grant = { spells: [{ spell: x.value, name: sp?.name ?? x.value, casting: `extra (${x.tag})`, list, extra: x.tag }] };
      if (!x.list) grant.spellcasting = { id: list, label: `${sp?.name ?? "Spell"} (${x.tag})`, ability: x.ability ?? "cha", progression: "none" };
      out.push({ id: `extra:${x.id}`, label, grant, choices: {} });
    } else {
      out.push({ id: `extra:${x.id}`, label, grant: { proficiencies: [{ kind: x.kind, target: x.value }] }, choices: {} });
    }
  }

  mark("extra");
  // Spell scrolls with their spell written in: read one to cast it (DMG p. 200).
  for (const inst of c.inventory) {
    if (!inst.scroll || inst.quantity < 1) continue;
    const sp = reg.find(inst.scroll.spell, "spell");
    const named = /(\d)(?:st|nd|rd|th)[- ]level/i.exec(reg.find(inst.item, "item")?.name ?? "");
    const level = inst.scroll.level ?? (named ? Number(named[1]) : /cantrip/i.test(reg.find(inst.item, "item")?.name ?? "") ? 0 : sp?.level ?? 1);
    out.push({
      id: `scroll:${inst.id}`,
      label: inst.scroll.stored ? "Stored spell" : "Spell scroll",
      grant: {
        spells: [
          {
            spell: inst.scroll.spell,
            name: sp?.name ?? inst.scroll.spell,
            casting: inst.scroll.stored ? "stored object" : "scroll",
            list: `scroll-${inst.id}`,
            scroll: {
              instanceId: inst.id,
              level,
              ...(inst.scroll.caster ? { caster: inst.scroll.caster } : {}),
              ...(inst.scroll.dc !== undefined ? { dc: inst.scroll.dc } : {}),
              ...(inst.scroll.attack !== undefined ? { attack: inst.scroll.attack } : {}),
              ...(inst.scroll.stored ? { stored: true } : {}),
              ...(inst.scroll.by ? { by: inst.scroll.by } : {}),
            },
          },
        ],
      },
      choices: {},
    });
  }

  for (const inst of c.inventory) {
    const def = reg.get(inst.item, "item");
    // Most items work while equipped (worn, held); some from your pack (a figurine, a horn): `carried`.
    if (!(inst.equipped || (def.carried && inst.quantity > 0)) || def.category === "ammunition" || (def.requiresAttunement && !inst.attuned)) continue;
    const word = commandWord([inst.name, def.name], def.grant);
    // The parts picked on it (prayer beads): each kind once, its resources counted once per copy picked.
    if (def.picks && inst.picks?.length) {
      const counts = new Map<string, number>();
      for (const p of inst.picks) counts.set(p, (counts.get(p) ?? 0) + 1);
      for (const [pid, n] of counts) {
        const opt = def.picks.options.find((o) => o.id === pid);
        if (!opt) continue;
        const grant: Grant = { ...opt.grant };
        if (grant.resources) grant.resources = grant.resources.map((r) => (typeof r.max === "number" ? { ...r, max: r.max * n, name: n > 1 ? `${r.name} (${n})` : r.name } : r));
        // A flat bonus picked more than once adds up (a moonblade's runes: +1 more each).
        if (grant.modifiers && n > 1) grant.modifiers = grant.modifiers.map((m) => (m.op === "add" && typeof m.value === "number" ? { ...m, value: m.value * n } : m));
        out.push({ id: `${def.id}#${pid}`, label: `${inst.name ?? def.name}: ${opt.name}${n > 1 ? ` ×${n}` : ""}`, grant, choices: {}, itemInstanceId: inst.id });
      }
    }
    // Spells cast into it (Ring of Spell Storing): each cast once from it, with its caster's numbers.
    // Held by a companion (Master's Amulet: your shield guardian casts it): only while you have that companion.
    const holder = def.storesSpells?.companion;
    const hasHolder = !holder || c.customCompanions.some((x) => x.from === holder);
    for (const st of def.storesSpells && hasHolder ? inst.storedSpells ?? [] : []) {
      const sp = reg.find(st.spell, "spell");
      const from = def.storesSpells!.castBy ?? inst.name ?? def.name;
      out.push({
        id: `stored:${inst.id}:${st.id}`,
        label: inst.name ?? def.name,
        grant: {
          spells: [
            {
              spell: st.spell,
              name: sp?.name ?? st.spell,
              casting: "stored",
              list: `stored-${inst.id}-${st.id}`,
              scroll: { instanceId: inst.id, level: st.level, stored: true, entry: st.id, from, ...(st.dc !== undefined ? { dc: st.dc } : {}), ...(st.attack !== undefined ? { attack: st.attack } : {}), ...(st.by ? { by: st.by } : {}) },
            },
          ],
        },
        choices: {},
      });
    }
    if (!word) continue;
    out.push({
      id: def.id,
      label: inst.name ?? def.name,
      grant: word,
      choices: choicesFor(def.id),
      itemInstanceId: inst.id,
    });
  }

  c.rules.forEach(pushFeature);
  for (const f of reg.list("feature")) if ((f as { common?: boolean }).common) out.push({ id: f.id, label: f.name, grant: (f as { grant?: Grant }).grant ?? {}, choices: {}, common: true });
  c.extraFeatures.forEach(pushFeature);
  // Actions the player wrote.
  for (const a of c.customActions ?? []) pushFeature(customFeatureId(a.id));

  // Active effects and conditions; a condition can include others (Paralyzed includes Incapacitated).
  const seenConditions = new Set<string>();
  const pushEffect = (def: EffectDef, instanceId: string, level: number | undefined, viaName?: string, inst?: Character["effects"][number]) => {
    if (seenConditions.has(def.id) && def.category === "condition") return;
    seenConditions.add(def.id);
    const label = def.levels ? `${def.name} ${level ?? 1}` : viaName ? `${def.name} (${viaName})` : def.name;
    // "{choice}" in selectors becomes what was picked (Hex: roll.check.{choice}); without a choice those modifiers wait.
    // "{choice}" in a value too: Bardic Inspiration adds "1{choice}" with the die picked.
    const modifiers = effectModifiers(def, level).flatMap((m) => {
      // Only for one of the effect's picks (Enlarge/Reduce).
      if (m.when?.choice !== undefined) {
        if (m.when.choice !== inst?.choice) return [];
        const { choice: _picked, ...rest } = m.when;
        m = { ...m, when: Object.keys(rest).length ? rest : undefined } as typeof m;
        if (!m.when) delete (m as { when?: unknown }).when;
      }
      const v = (m as { value?: unknown }).value;
      const inValue = typeof v === "string" && v.includes("{choice}");
      // Chromatic Infusion: the chosen type is the damage's type.
      if (m.damageTypeFromChoice) return inst?.choice ? [{ ...m, damageType: inst.choice.toLowerCase() } as typeof m] : [];
      if (!m.selector.includes("{choice}") && !inValue) return [m];
      if (!inst?.choice) return [];
      return [{ ...m, selector: m.selector.replace("{choice}", inst.choice), ...(inValue ? { value: (v as string).replace("{choice}", inst.choice) } : {}) } as typeof m];
    });
    const src: Source = { id: def.id, label, grant: {
        modifiers,
        // "{choice}" in an action's dice too: the Avenger's force damage is the die on the tag.
        ...(def.actions ? { actions: def.actions.flatMap((a) => (!String(a.roll?.dice ?? "").includes("{choice}") ? [a] : inst?.choice ? [{ ...a, roll: { ...a.roll!, dice: String(a.roll!.dice).replace("{choice}", inst.choice) } }] : [])) } : {}),
        ...(def.attacks ? { attacks: def.attacks } : {}),
        // Wish duplicating a spell: the spell picked, castable at will while the tag is on.
        ...(def.grantsChosenSpell && inst?.choice?.startsWith("spell:") ? { spells: [{ spell: inst.choice, name: reg.find(inst.choice, "spell")?.name ?? inst.choice, casting: `through ${def.name}: no components needed`, atWill: true }] } : {}),
      }, choices: {}, effectInstanceId: instanceId, ...(def.scaling ? { scaling: def.scaling } : {}) };
    if (def.upcast) src.slotLevel = inst?.castLevel ?? def.upcast.baseLevel;
    out.push(src);
    for (const inc of [...def.includes, ...((inst?.choice && def.includesByChoice?.[inst.choice]) || [])]) pushEffect(reg.get(inc, "effect"), instanceId, undefined, def.name);
  };
  // Exhaustion: your own levels and the levels custom effects give add up, applied once (six at most).
  const exInst = c.effects.find((e) => e.effect === "condition:exhaustion");
  // A disease that only ordinary cures hold back (Aleriasa): quiet while suppressed or while you're immune to disease.
  const immuneDisease = out.some((s) => (s.grant.modifiers ?? []).some((m) => m.selector === "defense.immune.disease"));
  const dormant = (e: Character["effects"][number]) => {
    const d = e.effect === "custom" ? undefined : reg.find(reg.effectId(e.effect), "effect");
    return !!d?.resistsCures && (immuneDisease || c.effects.some((x) => x.effect === d.resistsCures!.suppression));
  };
  const ownExhaustion = (e: Character["effects"][number]) => {
    if (e.effect === "custom") return e.custom?.exhaustion ?? 0;
    const d = reg.find(reg.effectId(e.effect), "effect");
    return d?.givesExhaustion && !dormant(e) ? e.exhaustion ?? 0 : 0;
  };
  const exExtra = c.effects.reduce((n, e) => n + ownExhaustion(e), 0);
  for (const e of c.effects) {
    if (e === exInst && exExtra) continue;
    if (e.effect === "custom" && e.custom) {
      out.push({ id: `custom:${e.id}`, label: e.custom.name, grant: { modifiers: e.custom.modifiers }, choices: {}, effectInstanceId: e.id });
      // The conditions it includes, with their rules.
      for (const inc of e.custom.includes ?? []) {
        const d = reg.find(inc, "effect");
        if (d) pushEffect(d, e.id, undefined, e.custom.name);
      }
    } else {
      const def = reg.find(reg.effectId(e.effect), "effect");
      // Suppressed (Aleriasa): there, but doing nothing.
      if (def && dormant(e)) continue;
      if (def) pushEffect(def, e.id, e.level, undefined, e);
      // Conditions it brings at enough of its own exhaustion (Aleriasa at 5: blinded).
      if (def?.includesAtExhaustion && (e.exhaustion ?? 0) >= def.includesAtExhaustion.at)
        for (const inc of def.includesAtExhaustion.includes) {
          const d = reg.find(inc, "effect");
          if (d) pushEffect(d, e.id, undefined, def.name);
        }
    }
  }

  if (exExtra) {
    const exDef = reg.find("condition:exhaustion", "effect");
    const holder = exInst ?? c.effects.find((e) => ownExhaustion(e) > 0);
    if (exDef && holder) pushEffect(exDef, holder.id, Math.min(exDef.levels?.length ?? 6, (exInst?.level ?? 0) + exExtra), undefined, exInst);
  }

  c.manualGrants.forEach((m, i) => {
    out.push({ id: `manual:${i}`, label: m.label, grant: m.grant, choices: {} });
  });

  // Parts that start at a level (Drow Magic's Darkness at 5th): left out below it.
  const total = c.classes.reduce((t, k) => t + k.level, 0);
  const ok = (x: { minLevel?: number; maxLevel?: number; levelOf?: string }) => {
    const lv = x.levelOf ? (c.classes.find((k) => k.class === x.levelOf)?.level ?? 0) : total;
    return (!x.minLevel || lv >= x.minLevel) && (!x.maxLevel || lv <= x.maxLevel);
  };
  for (const s of out) {
    const g = s.grant;
    if (!g.spells?.some((x) => !ok(x)) && !g.actions?.some((x) => !ok(x)) && !g.resources?.some((x) => !ok(x))) continue;
    s.grant = { ...g, ...(g.spells ? { spells: g.spells.filter(ok) } : {}), ...(g.actions ? { actions: g.actions.filter(ok) } : {}), ...(g.resources ? { resources: g.resources.filter(ok) } : {}) };
  }
  return out;
}

/**
 * A class's (or subclass's) features at this level: optional ones the player
 * turned off are left out, and so is every feature an optional one that's on
 * replaces (Favored Foe: Favored Enemy and its improvements). Turning the
 * optional one off brings the replaced ones back.
 */
export function activeFeatures<F extends { level: number; feature: string; optional?: boolean | undefined; replaces?: string[] | undefined }>(
  features: F[],
  level: number,
  off: string[] | undefined,
  /** The class's and subclass's features together: a class option can replace a subclass feature (Blessed Strikes: Divine Strike). */
  pool: F[] = features,
  /** Optional features whose replaced features are kept too (beyond the rules: the player chose both). */
  both: string[] = [],
): F[] {
  const isOff = (f: F) => !!f.optional && !!off?.includes(f.feature);
  const replaced = new Set(pool.filter((f) => f.optional && f.level <= level && !isOff(f) && !both.includes(f.feature)).flatMap((f) => f.replaces ?? []));
  return features.filter((f) => f.level <= level && !isOff(f) && !replaced.has(f.feature));
}

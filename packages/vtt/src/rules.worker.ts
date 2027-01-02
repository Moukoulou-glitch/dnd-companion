/**
 * The companion's own rules, run in the DM's browser beside the page: from a character as saved to the numbers on
 * its token. Nothing here decides a rule; it only asks the companion's engine.
 */
import { orbitsOf } from "./shared/circling";
import { statesOf } from "./shared/signs";
import { clingSigns } from "./shared/clings";
import packs from "virtual:content-packs";
import { ContentRegistry, type Beside, besideOf, besideSaves, combatLines, bookPack, derive, glance, missingRefs, referencesOf, standInPack } from "@dnd/engine";
import { Opened } from "./shared/change";
import { spellArea } from "./shared/areas";
import { besideId } from "@dnd/vtt-contract";
import { driftOf, thingRef } from "./shared/casts";
import { aurasOf, aurasOfSpells } from "./shared/auras";
import { ABILITIES, spellRule, stronger } from "./shared/hazards";
import { VEIL } from "./shared/look";
import { heldBy, sharingBy } from "./shared/movement";
import { shoveIn } from "./shared/pushes";
import { turnOf } from "./shared/turns";
import { across, type FromRules, hurt, type Numbers, type SavedCharacter, type ToRules, unseen } from "./shared/numbers";

const say = (m: FromRules) => self.postMessage(m);
let registry = ContentRegistry.fromValidated(packs);
/** What stands in for something missing here: a character that uses one may be shown wrong. */
const standIns = new Map<string, string>();
let packsMade = 0;

/** Stands in for what a character uses and isn't here. */
function lend(refs: ReturnType<typeof referencesOf>) {
  const missing = missingRefs(registry, refs);
  if (missing.length) {
    const pack = standInPack(missing, ++packsMade);
    registry.add(pack);
    for (const d of pack.definitions) standIns.set(d.id, d.name);
  }
}

/** Those read before, open: what's new in them is all that's worked out. */
let opened = new Opened(registry, lend);

function numbers(c: SavedCharacter): { numbers: Numbers; beside: Record<string, Numbers> } {
  const { ops, character: ch } = opened.open(c);
  const sheet = derive(ch, registry);
  // What it uses now (not what it once did, or a form that isn't in the content here).
  const lacks = referencesOf(ch, []).flatMap((r) => standIns.get(r.id) ?? []);
  if (ch.shape && !sheet.shape) lacks.push("its form");
  if (ops.length !== c.data.ops.length) lacks.push("some of its latest changes: reload this page");
  const speeds = sheet.shape ? { ...sheet.shape.speeds } : { walk: sheet.speed.total, ...Object.fromEntries(sheet.speeds.map((s) => [s.mode, s.total.total])) };
  const g = glance(ch, sheet, registry);
  const blasts = sheet.features.flatMap((f) => (/repelling blast$/i.test(f.name) ? [{ what: "Repelling Blast", shove: { feet: 10, toward: false } }] : /grasp of hadar$/i.test(f.name) ? [{ what: "Grasp of Hadar", shove: { feet: 10, toward: true } }] : []));
  const beside = besideOf(ch, sheet, registry);
  // E7: what the spells it keeps up do to those round it, with its own save DC and the slot it used.
  const kept = ch.concentration && spellRuleOf(ch.concentration.spell);
  const dc = Math.max(0, ...sheet.spellcasting.map((s) => s.saveDc.total)) || undefined;
  // E8: what floats where its caster sends it: a Spiritual Weapon, or a spell kept up (Moonbeam). One held ready isn't there yet.
  const holding = ch.concentration && ch.effects.some((e) => e.readied?.spell === ch.concentration!.spell);
  const sent = [...(sheet.effects.some((e) => e.id === "effect:spiritual-weapon") ? ["Spiritual Weapon"] : []), ...(ch.concentration && !holding && driftOf(ch.concentration.name) ? [ch.concentration.name] : [])];
  const things = sent.map((name): Beside => ({ ref: thingRef(name), name, group: thingRef(name), turn: "with", hp: 1, max: 1, temp: 0, ac: 0, size: "Medium", speeds: { fly: driftOf(name)!.feet }, senses: {}, effects: [] }));
  const all = [...beside, ...things];
  // Rage Beyond Death: at 0 hit points and on its feet.
  const zealous = ch.toggles.includes("raging") && sheet.features.some((f) => f.id === "feature:path-of-the-zealot-rage-beyond-death");
  // Twilight Sanctuary: what it gives one who ends its turn there.
  const dusk = ch.toggles.includes("twilight-sanctuary") ? sheet.actions.find((a) => a.id === "twilight-sanctuary-turn")?.tempHp : undefined;
  /** Stances, and magic items at work: what somebody switched on. */
  const lit = [...new Set([...sheet.toggles.filter((t) => t.on && !t.inverted).map((t) => t.label), ...ch.effects.flatMap((e) => (e.toggles?.length ? [sheet.effects.find((x) => x.instanceId === e.id)?.name ?? []].flat() : []))])];
  return { beside: Object.fromEntries(all.map((b) => [besideId(c.id, b.ref), besideNumbers(b, c, ch.name, besideSaves(ch, sheet, registry, b.ref))])), numbers: {
    ...g,
    ...(all.length ? { beside: { all: all.map((b) => ({ ref: b.ref, name: b.name, group: b.group, turn: b.turn, hp: b.hp, size: (b.ref.startsWith("f.") && driftOf(b.name)?.size) || across(b.size) })), lines: combatLines(beside) } } : {}),
    active: [...sheet.effects.map((e) => e.name), ...sheet.toggles.filter((t) => t.on).map((t) => t.label), ...hurt(g.hp, g.max), ...(sheet.shape ? [sheet.shape.name] : [])],
    ...(ch.shape && sheet.shape ? { form: ch.shape.creature } : {}),
    // One that brings others with it (Unconscious: prone too) is said once.
    signs: [...new Set([...sheet.effects.flatMap((e) => (e.id.startsWith("condition:") ? [e.exhaustion ? `${e.name} ${e.exhaustion}` : e.name] : e.includes.filter((i) => i.id.startsWith("condition:")).map((i) => i.name))).map((n) => n.toLowerCase().slice(0, 60)), ...clingSigns(sheet.effects.map((e) => e.name), true), ...statesOf({ hp: g.hp, max: g.max, concentration: g.concentration, on: lit, ...(zealous ? { fallen: false as const } : {}), ...(sheet.shape ? {} : { saves: { failures: ch.deathSaves.failures, stable: ch.effects.some((e) => e.effect === "other:stable") } }) })])].slice(0, 40),
    ...((o) => (o.length ? { orbits: o } : {}))(orbitsOf(ch.inventory.map((i) => ({ names: [i.name ?? "", registry.find(i.item, "item")?.name ?? i.item], equipped: i.equipped, attuned: i.attuned })), ch.toggles)),
    ...((o) => (o.length ? { given: o } : {}))(ch.effects.flatMap((e) => (e.effect.startsWith("condition:") && e.from ? [{ name: e.effect.slice(10), from: e.from }] : []))),
    ...(dusk?.dice.length ? { dusk: [dusk.dice.join(" + "), ...(dusk.flat ? [String(dusk.flat)] : [])].join(" + ") } : {}),
    ...((o) => (o.length ? { netted: o } : {}))(sheet.effects.flatMap((e) => (!e.id.startsWith("condition:") && e.includes.some((i) => i.id === "condition:restrained") ? [{ id: e.instanceId, name: e.name.slice(0, 60) }] : []))),
    ...((o) => (o.length ? { spooked: o } : {}))(sheet.effects.flatMap((e) => ([e.id, ...e.includes.map((i) => i.id)].some((i) => i === "condition:charmed" || i === "condition:frightened") ? [{ id: e.instanceId, name: e.name.slice(0, 60) }] : []))),
    auras: aurasOf({ concentration: ch.concentration?.spell, effects: sheet.effects, toggles: ch.toggles, features: sheet.featureTags, paladin: ch.classes.find((x) => x.class === "class:paladin")?.level ?? 0 }),
    ...(blasts.length ? { blasts } : {}),
    size: across(sheet.shape?.size ?? sheet.size.now),
    sizeWhy: sheet.shape ? [sheet.shape.name, ...(sheet.shape.sizeWhy ?? []).map((w) => w.split(":")[0]!)] : sheet.size.why.map((w) => w.split(":")[0]!),
    // In another form, that form's own.
    senses: { ...(sheet.shape ? sheet.shape.senseRanges : sheet.senses), ...(sheet.effects.some((e) => e.id === "effect:see-invisibility") ? { [VEIL]: 100_000 } : {}) },
    // Steady Aim and the like: nowhere to go for the rest of the turn.
    speeds: ch.combat?.myTurn && ch.combat.speedZero ? Object.fromEntries(Object.keys(speeds).map((k) => [k, 0])) : speeds,
    ...(sharingBy(sheet.shape ? sheet.shape.traits : [...sheet.features, ...sheet.effects].map((f) => ({ name: f.name, text: "" }))) ? { shares: true } : {}),
    ...(ch.combat ? { turn: turnOf(ch.combat, sheet.attacksPerAction) } : {}),
    invisible: sheet.effects.some((e) => e.id === "condition:invisible" || e.includes.some((i) => i.id === "condition:invisible")),
    saves: Object.fromEntries(ABILITIES.map((a) => [a, sheet.saves[a].total])),
    ...(sheet.featureTags.some((f) => f.id === "feature:aura-of-protection" && f.active) ? { guard: Math.max(1, sheet.abilities.cha.modifier) } : {}),
    perception: sheet.passives.perception.total,
    ...(dc ? { dc } : {}),
    ...(kept && ch.concentration ? { keeps: { name: ch.concentration.name, ...(holding ? { held: true as const } : {}), rule: { ...stronger(kept.rule, kept.more, ch.concentration.level), ...(dc ? { dc } : {}) } } } : ch.concentration ? { keeps: { name: ch.concentration.name, ...(holding ? { held: true as const } : {}) } } : {}),
    version: c.version,
    classes: ch.classes.map((x) => `${registry.find(x.class, "class")?.name ?? x.class} ${x.level}`).join(" / "),
    missing: [...new Set(lacks)],
  } };
}

const spellRules = new Map<string, ReturnType<typeof spellRule>>();
function spellRuleOf(id: string) {
  const s = registry.find(id, "spell");
  if (!s) return undefined;
  if (!spellRules.has(id)) spellRules.set(id, spellRule({ save: s.save, text: s.text, higher: s.higherLevels }));
  return spellRules.get(id);
}
/** A stat block's saves: the bonus it gives, or the ability's own. */
function savesOf(c: { abilities: Record<string, number>; saves?: Record<string, number> | undefined; traits?: { name: string }[] | undefined }): { saves: Record<string, number>; resistsMagic?: true } {
  return { saves: Object.fromEntries(ABILITIES.map((a) => [a, c.saves?.[a] ?? Math.floor(((c.abilities[a] ?? 10) - 10) / 2)])), ...(c.traits?.some((t) => /^magic resistance/i.test(t.name)) ? { resistsMagic: true as const } : {}) };
}
/** S1: of one beside a character: its hit points are on that character's sheet. */
function besideNumbers(b: Beside, c: SavedCharacter, owner: string, saves: ReturnType<typeof besideSaves>): Numbers {
  const block = b.creature ? registry.find(b.creature, "creature") : undefined;
  const conditions = b.effects.filter((e) => e.id.startsWith("condition:")).map((e) => e.name.toLowerCase());
  const names = b.effects.map((e) => e.name);
  return {
    hp: b.hp,
    max: b.max,
    temp: b.temp,
    ac: b.ac,
    conditions,
    ...(b.concentration ? { concentration: b.concentration } : {}),
    of: { owner: c.id, name: b.name, ...(b.creature ? { creature: b.creature } : {}) },
    active: [...names, ...hurt(b.hp, b.max)],
    signs: [...new Set([...conditions, ...statesOf({ hp: b.hp, max: b.max, concentration: b.concentration })])],
    ...((o) => (o.length ? { spooked: o } : {}))(conditions.filter((c) => c === "charmed" || c === "frightened").map((c) => ({ name: c[0]!.toUpperCase() + c.slice(1) }))),
    auras: aurasOfSpells([...names, b.concentration]),
    size: across(b.size),
    sizeWhy: [],
    senses: b.senses,
    speeds: heldBy(conditions).length ? Object.fromEntries(Object.keys(b.speeds).map((k) => [k, 0])) : b.speeds,
    ...(block && sharingBy(block.traits) ? { shares: true } : {}),
    invisible: unseen({ conditions, effects: names }),
    ...(saves.str ? { saves: Object.fromEntries(ABILITIES.map((a) => [a, saves[a]!.bonus])), saveMore: Object.fromEntries(ABILITIES.map((a) => [a, { dice: saves[a]!.dice, up: saves[a]!.up, down: saves[a]!.down, fails: saves[a]!.fails }])) } : {}),
    ...(saves.resistsMagic ? { resistsMagic: true as const } : {}),
    version: c.version,
    classes: `Beside ${owner}`,
    missing: [],
  };
}

self.onmessage = (e: MessageEvent<ToRules>) => {
  const m = e.data;
  if (m.do === "books") {
    // Read anew on the content without them: a file taken off leaves nothing behind.
    registry = ContentRegistry.fromValidated(packs);
    spellRules.clear();
    standIns.clear();
    opened = new Opened(registry, lend);
    try {
      const { pack, report } = bookPack(m.files, registry);
      if (m.files.length) registry.add(pack);
      say({ is: "books", files: m.files.length, entries: m.files.length ? Object.values(report.added).reduce((a, b) => a + b, 0) + report.textAdded : 0 });
    } catch (err) {
      say({ is: "books", files: m.files.length, entries: 0, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  if (m.do === "change") {
    try {
      return say({ is: "change", worked: opened.work(m.character, m.change, m.beside) });
    } catch (err) {
      console.error(err);
      return say({ is: "change" });
    }
  }
  if (m.do === "shove") {
    const { landed: l, creature } = m;
    const plain = (s: string) => s.replace(/\s*\(.*$/, "").replace(/^.*: /, "").trim().toLowerCase();
    const name = plain(l.what);
    const words = (d: { text?: string[] | undefined; summary?: string | undefined } | undefined) => (d?.text?.length ? d.text.join(" ") : (d?.summary ?? ""));
    const block = creature ? registry.find(creature, "creature") : undefined;
    const acts = block ? [...(block.actions ?? []), ...(block.traits ?? []), ...(block.reactions ?? []), ...(block.legendary?.actions ?? [])] : [];
    const texts = l.spell ? [words(registry.find(l.spell, "spell"))] : creature ? acts.filter((a) => plain(a.name) === name).map((a) => a.text).concat(acts.flatMap((a) => ((i) => (i < 0 ? [] : [a.text.slice(i)]))(a.text.toLowerCase().indexOf(`${name}. `)))) : [...registry.list("feature"), ...registry.list("feat"), ...registry.list("spell")].filter((d) => plain(d.name) === name).map(words);
    const shove = texts.map((t) => shoveIn(t, l.kind === "save" ? (l.ability ?? "none") : undefined)).find(Boolean);
    return say({ is: "shove", ...(shove ? { shove } : {}) });
  }
  if (m.do === "areas") {
    const spells = registry.list("spell").flatMap((s) => {
      const a = spellArea(s);
      const does = a && spellRuleOf(s.id);
      return a ? [{ ...a, ...does, id: s.id, ...(s.concentration ? { conc: true } : {}), ...(s.save || s.damage || /^spell:(sleep|color-spray)$/.test(s.id) ? { strikes: true as const } : {}), ...((ft) => (ft ? { reach: Number(ft) } : {}))(/^(\d+) feet/i.exec(s.range ?? "")?.[1]) }] : [];
    });
    return say({ is: "areas", spells: [...new Map(spells.map((s) => [s.name, s])).values()].sort((a, b) => a.name.localeCompare(b.name)) });
  }
  if (m.do === "creatures") return say({ is: "creatures", of: Object.fromEntries(m.creatures.flatMap((id) => { const c = registry.find(id, "creature"); return c ? [[id, { ...savesOf(c), size: across(c.size), resist: c.resist ?? [], immune: c.immune ?? [], vulnerable: c.vulnerable ?? [], ...(sharingBy(c.traits) ? { shares: sharingBy(c.traits)! } : {}), speeds: Object.fromEntries(Object.entries(c.speed).filter((s): s is [string, number] => typeof s[1] === "number")), senses: { ...c.senses, ...(c.traits?.some((t) => /^devil's sight/i.test(t.name)) ? { "devil's sight": c.senses?.darkvision ?? 120 } : {}) } }]] : []; })) });
  for (const c of m.characters) {
    try {
      say({ is: "numbers", id: c.id, ...numbers(c) });
    } catch {
      say({ is: "numbers", id: c.id, failed: true });
    }
  }
};

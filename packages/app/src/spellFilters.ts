/**
 * The Spells tab's filters: what each spell is (damage type, save, casting time, buff, summoning…),
 * read from its definition and its text, and the filter groups built from those facts.
 * Buff, debuff, control, summoning and utility are best guesses from the spell's words.
 */
import type { SpellDef } from "@dnd/schema";

export const DAMAGE_TYPES = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];
export const CONDITIONS = ["blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious"];
const ABIL: Record<string, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

export type SpellLike = Pick<SpellDef, "id" | "name" | "level" | "school" | "castingTime" | "range" | "duration" | "concentration" | "ritual"> &
  Partial<Pick<SpellDef, "components" | "material" | "text" | "attack" | "save" | "damage" | "heal" | "area" | "source">>;

/** Packs whose spells carry their damage, healing, save and attack as data: those, not the words, decide. */
const STRUCTURED = new Set(["srd-5.1", "table-2014"]);

/** Keys of what the spell is: "dmg:fire", "save:dex", "attack", "time:bonus", "role:buff", "cond:paralyzed"… */
export function spellFacts(sp: SpellLike, summons: Set<string> = new Set()): Set<string> {
  const f = new Set<string>();
  const text = (sp.text ?? []).join(" ").toLowerCase();
  // Damage and its types: from the definition, or the words ("8d6 fire damage").
  const data = !!sp.source && STRUCTURED.has(sp.source.pack);
  const types = new Set<string>([sp.damage?.type, ...(sp.damage?.also ?? []).map((x) => x.type), ...(sp.damage?.typeOptions ?? [])].filter((x): x is string => !!x).map((x) => x.toLowerCase()));
  // A book's spell (no damage as data): its words, "takes 8d6 fire damage".
  if (!data) for (const t of DAMAGE_TYPES) if (new RegExp(`\\d+d\\d+ ${t} damage`).test(text)) types.add(t);
  for (const t of types) f.add(`dmg:${t}`);
  const deals = !!sp.damage || types.size > 0;
  if (deals) f.add("role:damage");
  // Rolls: a spell attack, a saving throw (and which).
  if (sp.attack || /\b(make|making) a (melee|ranged) spell attack/.test(text)) f.add("attack");
  const saveAb = sp.save?.ability ?? Object.keys(ABIL).find((a) => new RegExp(`${ABIL[a]!.toLowerCase()} saving throw`).test(text));
  if (saveAb) {
    f.add("save");
    f.add(`save:${saveAb}`);
  }
  if (!f.has("attack") && !saveAb) f.add("noroll");
  // Healing.
  const heals = !!sp.heal || (!data && /regains? (a number of )?hit points equal to|regains? \d+d\d+|regains? hit points/.test(text));
  if (heals) f.add("role:healing");
  // Summoning: a creature appears or is called to you.
  if (summons.has(sp.id) || /^(summon|conjure|find (familiar|steed|greater steed)|animate (dead|objects)|create undead|planar ally|gate\b|unseen servant|phantom steed|giant insect)/i.test(sp.name) || /\byou (summon|conjure)\b/.test(text)) f.add("role:summon");
  // Conditions it puts on a creature.
  // Not where it protects from one ("can't be charmed", "immune to", "ends… frightened").
  const harmful = text.replace(/(can't be|cannot be|immune to|immunity to|advantage on saving throws against being|ends? (the |one )?(effect|condition)s?[^.]*|end (the |one )?[^.]*condition|being|isn't|aren't|no longer)[^.]*/g, " ");
  for (const c of CONDITIONS) if (new RegExp(`\\b(be|is|are|becomes?|falls?|knocked|is left|knocks? .{0,20})\\s*(\\w+ )?${c}\\b`).test(harmful) || new RegExp(`${c} (condition|for the duration|until)`).test(harmful)) f.add(`cond:${c}`);
  // Debuff and control: aimed at a creature that resists (a save or an attack), or a wall or rough ground.
  const aimed = !!saveAb || f.has("attack");
  const hinders = aimed && ([...f].some((x) => x.startsWith("cond:") && x !== "cond:invisible") || /disadvantage on (attack rolls|saving throws|ability checks|\w+ checks)|speed (is )?(halved|reduced|drops to 0|becomes 0)|can't take reactions|subtract \w+ .{0,30}(from|on)|\bvulnerab|attack rolls? against (an? |any |the |that )?(affected )?(it|target|creature|them)[^.]{0,30}advantage/.test(harmful));
  const control = !/\bwilling creature/.test(text) && (/^wall of /i.test(sp.name) || (/(is|becomes|into|creates?|making it|turns? (it|the \w+) into) difficult terrain|area is difficult terrain/.test(text) && !/ignore difficult terrain|isn't hindered by difficult/.test(text)) || (aimed && /\bpushe?s?\b .{0,30}feet|\bpulls?\b .{0,30}feet|can't move|speed (drops to|becomes) 0|banish|restrained|paralyzed|stunned|incapacitated/.test(harmful)));
  if (hinders) f.add("role:debuff");
  if (control) f.add("role:control");
  // Buff: it helps you or creatures you choose (a bonus, advantage, resistance, temporary hit points, more speed…).
  const helps = /\b(willing creature|creatures? of your choice|you and (up to|each)|each friendly|allies|a creature you touch|the target gains|you gain|gains? (a )?\+\d|\+\d bonus|bonus to (ac|its ac|attack|saving|ability)|advantage on|resistance to|immun(e|ity) to|temporary hit points|speed (increases|is doubled)|add (a|the) d\d|roll a d\d and add)/.test(text);
  // Not when it's aimed at a foe (a save or an attack against it), nor damage at range, nor healing alone.
  if (helps && !aimed && !(deals && !/^self/i.test(sp.range)) && !(heals && !/temporary hit points|hit point maximum/.test(text))) f.add("role:buff");
  if (![...f].some((x) => x.startsWith("role:"))) f.add("role:utility");
  // Casting time.
  const t = sp.castingTime.toLowerCase();
  f.add(/^1 bonus action/.test(t) ? "time:bonus" : /^1 reaction/.test(t) ? "time:reaction" : /^1 action/.test(t) ? "time:action" : "time:long");
  // Range.
  const r = sp.range.toLowerCase();
  f.add(/^self/.test(r) ? "range:self" : /^touch/.test(r) ? "range:touch" : "range:ranged");
  if (sp.area || /^self \(/.test(r) || /\b\d+-foot[- ](radius|cube|cone|line|sphere|square|wide)/.test(text)) f.add("area");
  // Duration.
  const d = sp.duration.toLowerCase();
  f.add(/instantaneous/.test(d) ? "dur:instant" : /1 round|up to 1 minute|^1 minute|up to 10 minutes|^10 minutes|rounds?/.test(d) ? "dur:minute" : "dur:long");
  // Concentration, ritual, school.
  f.add(sp.concentration ? "conc" : "noconc");
  if (sp.ritual) f.add("ritual");
  f.add(`school:${sp.school.toLowerCase()}`);
  // Components: none of verbal (in Silence), no material, a costly or used-up material.
  const comps = sp.components ?? [];
  if (comps.length) {
    if (!comps.includes("V")) f.add("comp:no-v");
    if (!comps.includes("S")) f.add("comp:no-s");
    if (!comps.includes("M")) f.add("comp:no-m");
    if (/\d[\d,]* ?gp|worth/.test(sp.material ?? "")) f.add("comp:costly");
    if (/consume/.test(sp.material ?? "")) f.add("comp:consumed");
  }
  return f;
}

export interface FilterGroup {
  id: string;
  label: string;
  options: { key: string; label: string }[];
}

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** Every group and option the filter offers (options no spell in the list has are left out where it's shown). */
export const FILTER_GROUPS: FilterGroup[] = [
  {
    id: "role",
    label: "What it does",
    options: [
      { key: "role:damage", label: "Damage" },
      { key: "role:healing", label: "Healing" },
      { key: "role:buff", label: "Buff" },
      { key: "role:debuff", label: "Debuff" },
      { key: "role:control", label: "Control" },
      { key: "role:summon", label: "Summoning" },
      { key: "role:utility", label: "Utility" },
    ],
  },
  { id: "dmg", label: "Damage type", options: DAMAGE_TYPES.map((t) => ({ key: `dmg:${t}`, label: cap(t) })) },
  {
    id: "roll",
    label: "Roll",
    options: [
      { key: "attack", label: "Spell attack" },
      { key: "save", label: "Saving throw" },
      ...Object.entries(ABIL).map(([a, n]) => ({ key: `save:${a}`, label: `${n.slice(0, 3).toUpperCase()} save` })),
      { key: "noroll", label: "No roll" },
    ],
  },
  { id: "cond", label: "Condition it causes", options: CONDITIONS.map((c) => ({ key: `cond:${c}`, label: cap(c) })) },
  {
    id: "time",
    label: "Casting time",
    options: [
      { key: "time:action", label: "Action" },
      { key: "time:bonus", label: "Bonus action" },
      { key: "time:reaction", label: "Reaction" },
      { key: "time:long", label: "1 minute or more" },
    ],
  },
  {
    id: "range",
    label: "Range",
    options: [
      { key: "range:self", label: "Self" },
      { key: "range:touch", label: "Touch" },
      { key: "range:ranged", label: "At range" },
      { key: "area", label: "Area" },
    ],
  },
  {
    id: "dur",
    label: "Duration",
    options: [
      { key: "dur:instant", label: "Instantaneous" },
      { key: "dur:minute", label: "Up to 10 minutes" },
      { key: "dur:long", label: "Longer" },
    ],
  },
  {
    id: "tags",
    label: "Concentration and ritual",
    options: [
      { key: "conc", label: "Concentration" },
      { key: "noconc", label: "No concentration" },
      { key: "ritual", label: "Ritual" },
    ],
  },
  {
    id: "comp",
    label: "Components",
    options: [
      { key: "comp:no-v", label: "No verbal" },
      { key: "comp:no-s", label: "No somatic" },
      { key: "comp:no-m", label: "No material" },
      { key: "comp:costly", label: "Costly material" },
      { key: "comp:consumed", label: "Material used up" },
    ],
  },
  {
    id: "school",
    label: "School",
    options: ["abjuration", "conjuration", "divination", "enchantment", "evocation", "illusion", "necromancy", "transmutation"].map((s) => ({ key: `school:${s}`, label: cap(s) })),
  },
  {
    id: "mine",
    label: "Yours",
    options: [
      { key: "mine:prepared", label: "Prepared" },
      { key: "mine:castable", label: "Can cast now" },
    ],
  },
];

/** Within a group any picked option will do; every group with a pick must match. */
export function matchesFilters(facts: Set<string>, picked: string[]): boolean {
  if (!picked.length) return true;
  return FILTER_GROUPS.every((g) => {
    const mine = g.options.filter((o) => picked.includes(o.key));
    // "Saving throw" with an ability picked: the ability decides.
    const opts = g.id === "roll" && mine.some((o) => o.key.startsWith("save:")) ? mine.filter((o) => o.key !== "save") : mine;
    return !opts.length || opts.some((o) => facts.has(o.key));
  });
}

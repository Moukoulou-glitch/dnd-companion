import type { Ability, SpellDef } from "@dnd/schema";
import { clean, isThirdParty, OFFICIAL_CLASSES, slug, splitHeadings } from "./text.js";

const ABILITIES: Record<string, Ability> = {
  strength: "str",
  dexterity: "dex",
  constitution: "con",
  intelligence: "int",
  wisdom: "wis",
  charisma: "cha",
};
const DAMAGE_TYPES = "acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder";

/** True when the file looks like a list of spells ("#### Name" then "*Level 1 Evocation*"). */
export function looksLikeSpells(text: string): boolean {
  return /^#### .+\n\*(Level \d \w+|\w+ Cantrip)[^*]*\*/m.test(text.replace(/\r/g, ""));
}

function castingTime(raw: string): { time: string; ritual: boolean } {
  let t = raw.trim();
  const ritual = /\bor Ritual\b/i.test(t);
  t = t.replace(/\s*or Ritual\b/i, "").trim();
  t = t
    .replace(/^Action\b/i, "1 action")
    .replace(/^Bonus action\b/i, "1 bonus action")
    .replace(/^Reaction\b/i, "1 reaction");
  return { time: t, ritual };
}

function addDice(dice: string, extraCount: number): string {
  const m = /^(\d+)d(\d+)(.*)$/.exec(dice);
  if (!m) return dice;
  return `${Number(m[1]) + extraCount}d${m[2]}${m[3]}`;
}

const AREA = /\b\d+-foot[- ](?:radius|cone|cube|line|sphere|square|emanation|cylinder|wide)|\beach (?:creature|target|ally|enemy|object)\b|\bcreatures of your choice\b|\bany number of\b|\bup to (?:two|three|four|five|six|seven|eight|nine|ten|twelve|\d+) (?:creatures|willing|targets|humanoids|beasts|allies)\b|\ball creatures\b|\ba point (?:you choose )?(?:within range|that you can see)|\bother targets\b|\b(?:appears?|summon\w*|create\w*)\b[^.]*\bunoccupied space\b/i;
const ONE_TARGET = /\b(?:spell attack|an? (?:creature|target) of your choice that you can see|a target (?:that )?you can see|a target in range|one (?:creature|humanoid|beast|target|object)|an? (?:creature|humanoid|beast|undead|fiend|celestial|object)(?: or object)? (?:you can see|within range|you touch|that you can see)|the creature you touch|you touch an? (?:creature|willing creature)|choose an? (?:creature|humanoid|beast)|choose one creature)\b/i;

const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const ONE_FRIEND = /\b(?:(?:an?|one) (?:willing )?creature (?:of your choice )?(?:you touch|within range|that you can see|you can see)|you touch (?:an?|one) (?:willing |living )?creature|(?:an?|one|the) (?:willing )?creature you touch|surrounds an? creature)\b/i;

/**
 * How many creatures a spell can be cast on, read from its words: "up to three creatures" is 3; one creature
 * (a target you touch, one you can see, a spell attack) is 1; one more for each slot level above when its
 * higher levels say "one additional creature". Undefined: an area, any number, or words the app can't read.
 */
export function targetCountFromText(range: string, text: string[], higher: string[] = [], singleTarget = false): { max: number; perLevel: boolean } | undefined {
  const all = text.join(" ");
  const perLevel = /\badditional (?:willing )?(?:creature|humanoid|beast|target|corpse|object)s? for each\b/i.test(higher.join(" ") + " " + all);
  const upTo = /\bup to (one|two|three|four|five|six|seven|eight|nine|ten|twelve|\d+) (?:willing )?(?:creatures|targets|humanoids|beasts|allies|willing)\b/i.exec(all);
  if (upTo) return { max: COUNT_WORDS[upTo[1]!.toLowerCase()] ?? Number(upTo[1]), perLevel };
  if (!all.trim()) return singleTarget ? { max: 1, perLevel } : undefined;
  // Marked as aimed at one creature (War Caster's list): one, whatever else its words mention (Disintegrate's cube of force).
  if (singleTarget) return { max: 1, perLevel };
  if (/^self\b/i.test(range.trim()) && !/\(/.test(range)) return undefined;
  if (AREA.test(all) || /\bunoccupied spaces\b/i.test(all)) return undefined;
  if (ONE_TARGET.test(all) || ONE_FRIEND.test(all)) return { max: 1, perLevel };
  return undefined;
}

/**
 * Whether a book spell is aimed at a single creature (War Caster's opportunity spell).
 * Read from its words, conservatively: a spell with an area, or one that names
 * several targets, isn't; one that makes a spell attack or names one creature is.
 */
export function singleTargetFromText(range: string, text: string[]): boolean {
  if (/^self\b/i.test(range.trim()) || /^sight|^unlimited|^special/i.test(range.trim())) return false;
  const all = text.join(" ");
  if (AREA.test(all)) return false;
  // Something you'd aim at an enemy: an attack, a save it must make, or damage it takes.
  if (!/spell attack|must (?:make|succeed on) an? \w+ saving throw|makes? an? \w+ saving throw|\b(?:takes?|deals?) (?:an extra )?\d+d\d+/i.test(all)) return false;
  return ONE_TARGET.test(all);
}

/** Reads damage, saves, attacks and healing out of a spell's text. Anything unclear is left out. */
export function spellMechanics(level: number, text: string[], higher: string[]): Partial<SpellDef> {
  const all = text.join(" ");
  const up = higher.join(" ");
  const out: Partial<SpellDef> = {};

  const atk = /\b(ranged|melee) spell attack/i.exec(all);
  if (atk) out.attack = atk[1]!.toLowerCase() as "ranged" | "melee";

  const save = /(?:make|succeed on|fail) an? (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw/i.exec(all);
  const halfOnSave = /half as much damage on a successful/i.test(all);

  let dmg = new RegExp(`(\\d+d\\d+)(?: \\+ your spellcasting ability modifier)? (${DAMAGE_TYPES}) damage`, "i").exec(all);
  // "3d8 damage of the type you chose" (Chromatic Orb): the first type of the list the caster chooses from.
  if (!dmg) {
    const plain = /(\d+d\d+) damage/i.exec(all);
    const listed = new RegExp(`\\b(${DAMAGE_TYPES}), (?:(?:${DAMAGE_TYPES}), )+(?:or )?(?:${DAMAGE_TYPES})\\b`, "i").exec(all);
    if (plain && listed && /choose|choice/i.test(all)) dmg = Object.assign([`${plain[1]} ${listed[1]} damage`, plain[1]!, listed[1]!], { index: plain.index, input: all }) as unknown as RegExpExecArray;
  }
  if (dmg) {
    const withMod = /\+ your spellcasting ability modifier/.test(dmg[0]) ? " + MOD" : "";
    const base = dmg[1]! + withMod;
    const type = dmg[2]!.toLowerCase();
    if (level === 0) {
      const at = (lvl: number) => new RegExp(`${lvl}th level \\((\\d+d\\d+)`).exec(all)?.[1];
      const table: Record<string, string> = { "1": base };
      for (const lvl of [5, 11, 17]) {
        const d = at(lvl);
        if (d) table[String(lvl)] = d + withMod;
      }
      out.damage = { type, atCharacterLevel: table };
    } else {
      const per = /increases by (\d+)d(\d+) for (?:each|every) slot level above (\d)/i.exec(up);
      // Scales only when the extra dice are the same size as the base dice.
      const sameDie = per && /d(\d+)/.exec(base)?.[1] === per[2];
      const table: Record<string, string> = {};
      for (let s = level; s <= 9; s++) table[String(s)] = sameDie ? addDice(base, (s - level) * Number(per![1])) : base;
      out.damage = { type, atSlot: sameDie ? table : { [String(level)]: base } };
    }
  }

  if (save) {
    out.save = { ability: ABILITIES[save[1]!.toLowerCase()]!, onSuccess: halfOnSave ? "half" : dmg ? "none" : "other" };
  }

  const heal = /regains? (?:a number of )?hit points equal to (\d+d\d+) \+ your spellcasting ability modifier/i.exec(all);
  if (heal && level > 0) {
    const per = /healing increases by (\d+)d(\d+) for each slot level above/i.exec(up);
    const table: Record<string, string> = {};
    for (let s = level; s <= 9; s++) table[String(s)] = `${per ? addDice(heal[1]!, (s - level) * Number(per[1])) : heal[1]} + MOD`;
    out.heal = { atSlot: table };
  }

  const area = /(\d+)-foot(?:-radius)?[- ](cube|cone|sphere|line|cylinder|radius|square|emanation)/i.exec(all);
  if (area) out.area = `${area[1]}-foot ${area[2]!.toLowerCase()}`;
  return out;
}

/**
 * The class a spell-list file is for, from its name: an export of one class's
 * list ("spells_available_to_druids_xge.md") writes no "Classes:" line in its
 * spells, because the file itself says whose list it is.
 */
export function classFromFileName(name: string): string | undefined {
  const m = /available[\s_-]+to[\s_-]+([a-z]+)/i.exec(name);
  if (!m) return undefined;
  const word = m[1]!.toLowerCase();
  const cls = [word, word.replace(/e?s$/, ""), word.replace(/s$/, "")].find((c) => OFFICIAL_CLASSES.includes(c));
  return cls && cls !== "artificer" ? cls : undefined;
}

/** Parses every spell in a markdown export into spell definitions. `forClass`: the class whose list the file is. */
export function parseSpells(text: string, pack: string, excluded: string[] = [], forClass?: string): SpellDef[] {
  const out: SpellDef[] = [];
  for (const e of splitHeadings(text, "####")) {
    if (isThirdParty(e.lines.join("\n"))) {
      excluded.push(e.name);
      continue;
    }
    const head = e.lines.find((l) => l.trim().startsWith("*"));
    if (!head) continue;
    const h = clean(head);
    let level: number;
    let school: string;
    const lv = /^Level (\d) (\w+)/.exec(h);
    const ct = /^(\w+) Cantrip/.exec(h);
    if (lv) {
      level = Number(lv[1]);
      school = lv[2]!;
    } else if (ct) {
      level = 0;
      school = ct[1]!;
    } else continue;

    const field = (label: string) => {
      const l = e.lines.find((x) => x.includes(`**${label}:**`));
      return l ? clean(l.slice(l.indexOf(`**${label}:**`) + label.length + 5)) : "";
    };
    const { time, ritual } = castingTime(field("Casting Time"));
    const compRaw = field("Components");
    const material = /M \((.+)\)\s*$/.exec(compRaw)?.[1];
    const components = (["V", "S", "M"] as const).filter((c) => new RegExp(`(^|, )${c}\\b`).test(compRaw));
    const duration = field("Duration");

    // Body: after the second rule ("---") following the field list.
    const rules = e.lines.map((l, i) => (/^-{3,}\s*$/.test(l.trim()) ? i : -1)).filter((i) => i >= 0);
    const start = rules[0] !== undefined ? rules[0] + 1 : 0;
    const textOut: string[] = [];
    const higher: string[] = [];
    let classes: string[] = [];
    let optionalClasses: string[] = [];
    for (const raw of e.lines.slice(start)) {
      const line = raw.trim();
      if (!line || /^(-{3,}|_{3,})$/.test(line)) continue;
      // "**Optional/Variant Classes:** Druid, Ranger": the class gets it with Tasha's expanded list on.
      const opt = /^\*\*Optional\/Variant Classes:?\*\*:?\s*(.*)$/i.exec(line);
      if (opt) {
        // A class can be listed more than once ("Druid, Druid, Sorcerer, Sorcerer"): once is enough.
        optionalClasses = [...new Set(clean(opt[1]!)
          .split(",")
          .map((c) => c.trim().toLowerCase())
          .filter((c) => OFFICIAL_CLASSES.includes(c) && c !== "artificer"))];
        continue;
      }
      if (line.startsWith("**Classes:**")) {
        classes = [...new Set(clean(line.slice(12))
          .split(",")
          .map((c) => c.trim().toLowerCase())
          .filter((c) => OFFICIAL_CLASSES.includes(c)))];
        continue;
      }
      const c = clean(line.replace(/^[-*] /, "• "));
      if (/^At Higher Levels\.\s*/i.test(c)) higher.push(c.replace(/^At Higher Levels\.\s*/i, ""));
      else if (c) textOut.push(c);
    }

    const def: SpellDef = {
      kind: "spell",
      id: `spell:${slug(e.name)}`,
      name: e.name,
      source: { pack },
      level,
      school,
      castingTime: time,
      range: field("Range"),
      components: [...components],
      duration,
      concentration: /^Concentration/i.test(duration),
      ritual,
      classes,
      text: textOut,
      higherLevels: higher,
      ...spellMechanics(level, textOut, higher),
    };
    if (material) def.material = material;
    if (singleTargetFromText(def.range, textOut)) def.singleTarget = true;
    if (forClass && !def.classes.includes(forClass)) def.classes = [...def.classes, forClass];
    if (optionalClasses.length) def.optionalClasses = optionalClasses;
    out.push(def);
  }
  return out;
}

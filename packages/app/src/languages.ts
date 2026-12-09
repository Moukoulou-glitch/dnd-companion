import type { Character } from "@dnd/schema";
import type { DerivedSheet } from "@dnd/engine";
import type { Message } from "./cloud";

/**
 * Messages in a D&D language (29aj): a character reads one if they know the language, or understand it by magic
 * (Comprehend Languages, Tongues, Eyes of the Rune Keeper, Tongue of the Sun and Moon); otherwise it shows as
 * gibberish. The player's own app decides (the DM's choice): the words do reach the phone.
 */
export interface Reader {
  name: string;
  /** The languages they know, lower case. */
  langs: Set<string>;
  /** What lets them read any language now: a feature, or a spell's tag on them. */
  magic?: string;
}

/** Features that read every language, always on. */
const READ_FEATURES: Record<string, string> = {
  "feature:eldritch-invocation-eyes-of-the-rune-keeper": "Eyes of the Rune Keeper",
  "feature:tongue-of-the-sun-and-moon": "Tongue of the Sun and Moon",
};
/** Spells and effects that do it while they last: by their tag's effect, or its name (a spell's own timer tag). */
const READ_EFFECTS: Record<string, string> = { "effect:tongues": "Tongues", "effect:comprehend-languages": "Comprehend Languages" };
const READ_NAMES = ["Comprehend Languages", "Tongues"];

/** Who of this device's characters could read: their languages and any magic that reads them all. */
export function readerOf(c: Character, sheet: DerivedSheet): Reader {
  const feature = sheet.features.find((f) => READ_FEATURES[f.id]);
  const effect = c.effects.find((e) => READ_EFFECTS[e.effect] || READ_NAMES.some((n) => (e.custom?.name ?? "").startsWith(n)));
  const magic = feature ? READ_FEATURES[feature.id] : effect ? (READ_EFFECTS[effect.effect] ?? READ_NAMES.find((n) => (effect.custom?.name ?? "").startsWith(n))) : undefined;
  return { name: c.name, langs: new Set(sheet.proficiencies.languages.map((l) => l.toLowerCase())), ...(magic ? { magic } : {}) };
}

export type Reading = { read: true; how?: string } | { read: false; text: string };

/**
 * How a message reads on this device. Not in a language, or one you sent: as written. The DM's, in a language:
 * the characters it's for (all of yours when it names none) — one who knows it reads it, else one with the magic.
 */
export function reading(m: Message, readers: Reader[], dm: boolean): Reading {
  if (!m.language || dm || !m.fromDm) return { read: true };
  const named = (m.about ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const mine = named.length ? readers.filter((r) => named.includes(r.name)) : readers;
  const lang = m.language.toLowerCase();
  const knows = mine.find((r) => r.langs.has(lang));
  if (knows) return { read: true, how: `${knows.name} knows ${m.language}` };
  const magic = mine.find((r) => r.magic);
  if (magic) return { read: true, how: `${magic.name} reads it through ${magic.magic}` };
  return { read: false, text: gibberish(m.body, m.language, m.id) };
}

// The scripts (PHB p. 123): Dethek runes for Dwarvish and its kin, Espruar's flowing letters for Elvish and its kin;
// the rest stay in letters, scrambled.
const RUNES = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ";
const FLOWING = "ąęįǫųŋłđþðȝƿɛɔʃʒ";
const LETTERS = "aeiouykrthlmnszgvdxqw";
const SCRIPT: Record<string, string> = {
  dwarvish: RUNES,
  giant: RUNES,
  gnomish: RUNES,
  goblin: RUNES,
  orc: RUNES,
  terran: RUNES,
  primordial: RUNES,
  elvish: FLOWING,
  sylvan: FLOWING,
  undercommon: FLOWING,
};

/** The same message always scrambles the same way (seeded by its id); spaces, lines and punctuation stay. */
export function gibberish(text: string, language: string, seed: string): string {
  const chars = SCRIPT[language.toLowerCase()] ?? LETTERS;
  let h = 2166136261;
  for (const ch of seed + language) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const next = () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return (h >>> 0) % chars.length;
  };
  const list = [...chars];
  return [...text].map((ch) => (/\p{L}|\p{N}/u.test(ch) ? list[next()]! : ch)).join("");
}

/** Searching messages: the words you can read (a scrambled one isn't found by its real words). */
export function matches(m: Message, readers: Reader[], dm: boolean, q: string): boolean {
  const query = q.trim().toLowerCase();
  if (!query) return true;
  const r = reading(m, readers, dm);
  const text = r.read ? m.body : r.text;
  return [text, m.about ?? "", m.language ?? "", m.player].some((x) => x.toLowerCase().includes(query));
}

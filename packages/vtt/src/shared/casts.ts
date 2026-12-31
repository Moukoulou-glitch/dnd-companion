/**
 * Spells that stay on the map: which leave something there, and which of those their caster moves and how far. The
 * companion says who keeps a spell up; its place is asked of the DM once, and it goes when the spell ends.
 */
import { besideRef, FLOATS } from "@dnd/vtt-contract";
import type { Shape } from "./areas";

/** By name, without whose spell it is ("Evard's Black Tentacles" and the SRD's "Black Tentacles" are one). */
export const spellSlug = (s: string) =>
  s
    .replace(/^spell:/, "")
    .toLowerCase()
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .replace(/^(abi-dalzims|agathys|bigbys|drawmijs|evards|leomunds|maximilians|melfs|mordenkainens|nystuls|otilukes|ottos|snillocs|tashas|tensers)-/, "");
const ALIKE: Record<string, string> = { "arcane-hand": "hand", "arcane-sword": "sword" };

/** Those whose area lies where it was cast as long as the spell lasts. (Slow, Hypnotic Pattern and the like strike once: nothing's left on the ground.) */
const STAY = new Set(
  "alarm black-tentacles blade-barrier cloud-of-daggers cloudkill control-water darkness dawn daylight delayed-blast-fireball dust-devil earthquake entangle fog-cloud forcecage globe-of-invulnerability grease guardian-of-faith gust-of-wind healing-spirit hunger-of-hadar incendiary-cloud insect-plague maddening-darkness maelstrom magic-circle moonbeam prismatic-wall private-sanctum reverse-gravity sickening-radiance silence silent-image sleet-storm spike-growth stinking-cloud storm-of-vengeance storm-sphere sunbeam tiny-hut transmute-rock wall-of-fire wall-of-ice wall-of-light wall-of-sand wall-of-thorns wall-of-water watery-sphere web whirlwind wind-wall wrath-of-nature zone-of-truth".split(" "),
);
export const stays = (name: string) => STAY.has(spellSlug(name));

/** What its caster moves about: how far at a time, with what, and how many squares its token is across. `area`: with no area in the content's words. */
export interface Drift {
  feet: number;
  by: string;
  size: number;
  area?: { shape: Shape; size: number; /** From its sides, not its middle. */ around?: true };
}
const DRIFTS: Record<string, Drift> = {
  "spiritual-weapon": { feet: 20, by: "bonus action", size: 1 },
  moonbeam: { feet: 60, by: "action", size: 2 },
  "flaming-sphere": { feet: 30, by: "bonus action", size: 1, area: { shape: "sphere", size: 5, around: true } },
  cloudkill: { feet: 10, by: "at the start of its turn, away from its caster", size: 2 },
  "incendiary-cloud": { feet: 10, by: "at the start of its turn, away from its caster", size: 2 },
  hand: { feet: 60, by: "bonus action", size: 2 },
  sword: { feet: 20, by: "bonus action", size: 1 },
  "dust-devil": { feet: 30, by: "bonus action", size: 1, area: { shape: "cube", size: 5 } },
  "healing-spirit": { feet: 30, by: "bonus action", size: 1, area: { shape: "cube", size: 5 } },
  dawn: { feet: 60, by: "bonus action", size: 2 },
  whirlwind: { feet: 30, by: "action", size: 2 },
  "watery-sphere": { feet: 30, by: "action", size: 2 },
};
/** "Moonbeam - Lyra": a spell on the map with whose it is, and without. */
export const ofWhom = (name: string, whose: string | undefined) => (whose ? `${name} - ${whose}` : name);
export const bare = (label: string) => label.split(" - ")[0]!;
const own = (name: string) => ((s) => ALIKE[s] ?? s)(spellSlug(bare(name)));
export const driftOf = (name: string): Drift | undefined => DRIFTS[own(name)];
/** The ref of its token beside its caster. */
export const thingRef = (name: string) => `${FLOATS}${own(name)}`;
/** What a token moves by when it's such a thing, by whom it stands for (none: it isn't). */
export const driftFor = (character: string | null | undefined): Drift | undefined => {
  const ref = character ? besideRef(character) : undefined;
  return ref?.startsWith(FLOATS) ? (DRIFTS[ref.slice(FLOATS.length)] ?? { feet: 0, by: "", size: 1 }) : undefined;
};
/** Who keeps which spell up, as an area remembers it. */
export const castKey = (who: string, name: string) => `${who} ${own(name)}`;

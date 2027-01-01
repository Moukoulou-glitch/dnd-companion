/**
 * What a spell leaves on somebody that isn't a condition: the light of a Guiding Bolt, the frost of a Ray of Frost. By
 * its name: how it looks as it goes round them, and the sign that says it's there.
 */
import type { Look } from "./fx";
export const WAYS = ["glitter", "frost", "hand", "arcs", "mind", "drip", "flames", "blessed", "shadow", "slow"] as const;
export type Way = (typeof WAYS)[number];
/** `quiet`: nobody would see it on a monster; the DM is told. */
export interface Cling { way: Way; look: Look; quiet?: true }
const ALL: [RegExp, Cling][] = [
  [/^(guiding bolt|faerie fire|branding smite|shining smite)$/, { way: "glitter", look: "radiant" }],
  [/^(ray of frost|frostbite)$/, { way: "frost", look: "cold" }],
  [/^chill touch$/, { way: "hand", look: "necrotic" }],
  [/^(shocking grasp|witch bolt)$/, { way: "arcs", look: "lightning" }],
  [/^(vicious mockery|mind sliver|tasha's mind whip|mind whip|synaptic static|phantasmal (force|killer))$/, { way: "mind", look: "psychic", quiet: true }],
  [/^((melf's )?acid arrow|tasha's caustic brew|caustic brew)$/, { way: "drip", look: "acid" }],
  [/^(searing smite|heat metal|immolation)$/, { way: "flames", look: "fire" }],
  [/^(bless|shield of faith|sanctuary|holy aura|foresight)$/, { way: "blessed", look: "radiant" }],
  [/^(bane|hex|bestow curse|hexblade's curse|hunter's mark|ray of enfeeblement)$/, { way: "shadow", look: "dark", quiet: true }],
  [/^slow$/, { way: "slow", look: "magic" }],
];
export const clingOf = (name: string): Cling | undefined => ALL.find(([r]) => r.test(name.toLowerCase().trim()))?.[1];
/** Said before the name of what's on somebody. */
export const ON_IT = "has: ";
/** The signs of these effects. `all`: those nobody would see as well. */
export const clingSigns = (effects: readonly string[] | undefined, all: boolean): string[] => [...new Set((effects ?? []).filter((e) => ((c) => c && (all || !c.quiet))(clingOf(e))).map((e) => `${ON_IT}${e}`.slice(0, 60)))];
/** Out of its signs: what goes round it. */
export const clingsIn = (signs: readonly string[] | undefined): Cling[] => {
  const ways = new Map<Way, Cling>();
  for (const s of signs ?? []) if (s.startsWith(ON_IT)) for (const c of [clingOf(s.slice(ON_IT.length))]) if (c) ways.set(c.way, c);
  return [...ways.values()].slice(0, 4);
};

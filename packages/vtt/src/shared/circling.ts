/** What circles a character on the map: a dancing sword and an animated shield once their word is spoken, ioun stones it wears. */
import { z } from "zod";

export const Orbit = z.object({ is: z.enum(["sword", "shield", "stone"]), color: z.string().regex(/^#[0-9a-f]{6}$/).optional(), /** At work now: brighter. */ lit: z.boolean().optional() });
export type Orbit = z.infer<typeof Orbit>;
export const ORBITS_MAX = 6;
const STONES: [RegExp, string][] = [
  [/red|pink|scarlet|incandescent|strength|regeneration/, "#ff8f9c"],
  [/blue|insight|protection|lavender/, "#8fb4ff"],
  [/green|mastery/, "#7fe0a0"],
  [/purple|violet|reserve|absorption/, "#c59bff"],
  [/white|clear|sustenance|pearl/, "#f1f5ff"],
];
const stone = (name: string) => STONES.find(([r]) => r.test(name))?.[1] ?? "#ffd98a";
/** `names`: what it's called, its own name and the kind it is. `on`: the names of what's switched on. */
export function orbitsOf(items: readonly { names: readonly string[]; equipped: boolean; attuned: boolean }[], on: readonly string[]): Orbit[] {
  return items
    .flatMap((i): Orbit[] => {
      if (!i.equipped && !i.attuned) return [];
      const name = i.names.join(" ").toLowerCase();
      if (/\bdancing\b.*\b(sword|scimitar|rapier|blade)|\b(sword|scimitar|rapier|blade)\b.*\bdancing\b/.test(name)) return on.includes("dancing-sword") ? [{ is: "sword" }] : [];
      if (/animated shield/.test(name)) return on.includes("animated-shield") ? [{ is: "shield", lit: true }] : [];
      return /ioun stone/.test(name) ? [{ is: "stone", color: stone(name.replace(/ioun stone/g, "")) }] : [];
    })
    .slice(0, ORBITS_MAX);
}

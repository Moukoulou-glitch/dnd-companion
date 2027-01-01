/**
 * What an attack or a save leaves on its target for a moment: the next attack against it has advantage (Guiding Bolt),
 * its speed is less (Ray of Frost), it has disadvantage on its next attack (Vicious Mockery). Read from a spell's own
 * words, so that a book's or a homebrew spell that says the same works too; those of the table's list, by their id.
 */
export interface Rider {
  mods: { attackers?: "advantage" | "disadvantage"; attackMode?: "advantage" | "disadvantage"; save?: string; speed?: number; note: string };
  /** It's spent by the next attack against its target, the next one its target makes, or its target's next save. */
  next?: "against" | "by" | "save";
  /** When it ends at the latest: as one of theirs next starts or ends a turn. */
  until: { who: "caster" | "target"; when: "start" | "end" };
  /** Its target has no reaction till then. */
  reaction?: true;
}
const OWN: Record<string, Rider> = {
  "guiding-bolt": { mods: { attackers: "advantage", note: "Glittering light: the next attack against it has advantage." }, next: "against", until: { who: "caster", when: "end" } },
  "ray-of-frost": { mods: { speed: -10, note: "Frosted: 10 feet less speed." }, until: { who: "caster", when: "start" } },
  "chill-touch": { mods: { note: "It can't regain hit points. Undead: disadvantage on attacks against the caster." }, until: { who: "caster", when: "start" } },
  "shocking-grasp": { mods: { note: "Shocked: no reactions." }, until: { who: "target", when: "start" }, reaction: true },
  "vicious-mockery": { mods: { attackMode: "disadvantage", note: "Disadvantage on its next attack." }, next: "by", until: { who: "target", when: "end" } },
  frostbite: { mods: { attackMode: "disadvantage", note: "Disadvantage on its next weapon attack." }, next: "by", until: { who: "target", when: "end" } },
  "mind-sliver": { mods: { save: "-1d4", note: "1d4 less on its next saving throw." }, next: "save", until: { who: "caster", when: "end" } },
};
const TILL = "(?:before|until) the (start|end) of (your|its|their|the target's) next turn";
const till = (m: RegExpExecArray, at: number): Rider["until"] => ({ when: m[at]!.toLowerCase() as "start" | "end", who: m[at + 1]!.toLowerCase() === "your" ? "caster" : "target" });

export function riderOf(s: { id: string; text?: readonly string[] | undefined }): Rider | undefined {
  const own = OWN[s.id.replace(/^spell:/, "")];
  if (own) return own;
  const t = (s.text ?? []).join(" ").replace(/[’]/g, "'").replace(/\s+/g, " ");
  let m: RegExpExecArray | null;
  if ((m = new RegExp(`next attack roll (?:made )?against (?:this|the|that) (?:target|creature) ${TILL} has (advantage|disadvantage)`, "i").exec(t))) {
    const mode = m[3]!.toLowerCase() as "advantage" | "disadvantage";
    return { mods: { attackers: mode, note: `The next attack against it has ${mode}.` }, next: "against", until: till(m, 1) };
  }
  if ((m = new RegExp(`disadvantage on the next (?:weapon )?attack roll (?:it|the target) makes ${TILL}`, "i").exec(t))) return { mods: { attackMode: "disadvantage", note: "Disadvantage on its next attack." }, next: "by", until: till(m, 1) };
  if ((m = new RegExp(`subtract (?:a |1)?d(\\d+) from the next saving throw (?:it|the target) makes ${TILL}`, "i").exec(t))) return { mods: { save: `-1d${m[1]}`, note: `1d${m[1]} less on its next saving throw.` }, next: "save", until: till(m, 2) };
  if ((m = new RegExp(`speed is reduced by (\\d+) feet ${TILL}`, "i").exec(t))) return { mods: { speed: -Number(m[1]), note: `${m[1]} feet less speed.` }, until: till(m, 2) };
  if ((m = new RegExp(`can't take reactions ${TILL}`, "i").exec(t))) return { mods: { note: "No reactions." }, until: till(m, 1), reaction: true };
  if ((m = new RegExp(`can't regain hit points ${TILL}`, "i").exec(t))) return { mods: { note: "It can't regain hit points." }, until: till(m, 1) };
  return undefined;
}

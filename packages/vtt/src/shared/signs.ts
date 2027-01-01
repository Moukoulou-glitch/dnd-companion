import { ON_IT, clingOf, type Way } from "./clings";

/** The sign of each condition: the same on the map and on the buttons. Lines on a 24 by 24 field, drawn by us. */
export const SIGNS: Record<string, { d: string; color: number }> = {
  blinded: { color: 0x5d6678, d: "M3 12C6 7.500 9 6 12 6S18 7.500 21 12C18 16.500 15 18 12 18S6 16.500 3 12ZM4.500 19.500 19.500 4.500" },
  charmed: { color: 0xc2407e, d: "M12 20C6 15.500 3.500 12.500 3.500 9A4.300 4.300 0 0 1 12 7.500 4.300 4.300 0 0 1 20.500 9C20.500 12.500 18 15.500 12 20Z" },
  deafened: { color: 0x7a6a55, d: "M7.500 10C7.500 6.500 9.500 4.500 12 4.500S16.500 6.500 16.500 9.500C16.500 13 13.500 13.500 13.500 16.500 13.500 18.500 12.500 19.500 11 19.500M4.500 19.500 19.500 4.500" },
  exhaustion: { color: 0x8a5a2b, d: "M5 5.500 12 11.500 19 5.500M5 13 12 19 19 13" },
  frightened: { color: 0x6a43b0, d: "M6 20V11A6 6 0 0 1 18 11V20L15 17.500 12 20 9 17.500ZM10 11V12M14 11V12" },
  grappled: { color: 0xa0642a, d: "M9.500 14.500 14.500 9.500M10.500 7.500 13 5A4 4 0 0 1 19 11L16.500 13.500M13.500 16.500 11 19A4 4 0 0 1 5 13L7.500 10.500" },
  incapacitated: { color: 0x9b3341, d: "M12 4A8 8 0 0 1 12 20 8 8 0 0 1 12 4ZM8 12H16" },
  invisible: { color: 0x3f7f9e, d: "M9.500 4.400A8 8 0 0 1 14.500 4.400M18.500 7.300A8 8 0 0 1 20 12M19 16A8 8 0 0 1 15.500 19.200M11 20A8 8 0 0 1 6.500 17.800M4.100 13.500A8 8 0 0 1 5.300 7.700M12 10V14M10 12H14" },
  paralyzed: { color: 0xb58a12, d: "M13.500 3 6 13.500H11.500L10.500 21 18 10.500H12.500Z" },
  petrified: { color: 0x6d7480, d: "M5 9.500 10 4 17 6 20 13.500 15.500 20 7 19ZM10 4 12 11 20 13.500M12 11 7 19" },
  poisoned: { color: 0x3f8f3f, d: "M12 3.500C16 8.500 18 11.500 18 14.500A6 6 0 0 1 6 14.500C6 11.500 8 8.500 12 3.500ZM9.500 15A2.500 2.500 0 0 0 12 17.500" },
  prone: { color: 0x3d5fa8, d: "M3 19H21M9 14.500H20M4 13.500A2 2 0 0 1 8 13.500 2 2 0 0 1 4 13.500Z" },
  restrained: { color: 0x9a4f1e, d: "M7 4V20M12 4V20M17 4V20M4 8.500H20M4 15.500H20" },
  stunned: { color: 0xa88a00, d: "M12 3.500 14.500 9.300 20.500 9.800 16 13.800 17.300 20 12 16.800 6.700 20 8 13.800 3.500 9.800 9.500 9.300Z" },
  unconscious: { color: 0x2f3d66, d: "M4.500 6H12L4.500 15H12M14.500 13H20L14.500 19.500H20" },
};
/** Something the DM wrote themselves. */
const OTHER = { color: 0x55607a, d: "M12 5.500V13M12 17.500V18.200" };
/** How it stands, besides its conditions: what it keeps up, and how near death it is. */
const STATES: typeof SIGNS = {
  concentrating: { color: 0x7050d8, d: "M12 3.500 14.300 9.700 20.500 12 14.300 14.300 12 20.500 9.700 14.300 3.500 12 9.700 9.700ZM12 11.500V12.500" },
  dying: { color: 0xb0101e, d: "M5.500 11A6.500 6.500 0 0 1 18.500 11V14.500L16 16.500V20H8V16.500L5.500 14.500ZM9.500 11V12.500M14.500 11V12.500M12 20V17.500" },
  stable: { color: 0x2f8a57, d: "M3.500 12.500H8L10.300 6.500 13.500 18 15.500 12.500H20.500" },
  dead: { color: 0x23262f, d: "M12 4V20M7 9H17" },
};
/** What's switched on: by its name, the picture that says it best. */
const ON: [RegExp, { d: string; color: number }][] = [
  [/boots of speed|haste|speed|swift|agility|step of/, { color: 0xc98a12, d: "M9 4V13L18.500 16V19H6V4ZM3 8H5M3 12H5M13 11 18 7M13.500 13 20 10.500" }],
  [/wing|fly|flight|broom/, { color: 0x3f8fb0, d: "M4 18C5 9 11 5 20.500 5C19 8 17.500 9.500 15 10.500 16 11 16.500 11 17 11 15 14 13 14.500 10.500 14.500 9 17 7 18 4 18Z" }],
  [/shield|ward|dodg|armor|invulner|bulwark|parry/, { color: 0x3b6fb5, d: "M12 3.500 19 6V11.500C19 16 16 19 12 20.500 8 19 5 16 5 11.500V6Z" }],
  [/rag(e|ing)|frenz|reckless|dread|might/, { color: 0xb8341c, d: "M12 3.500C13 8 18 10 18 15A6 6 0 0 1 6 15C6 12.500 7.500 11 8.500 9.500 9 11 9.500 12 10.500 12 11.500 9.500 11 6 12 3.500Z" }],
  [/sword|weapon|blade|maul|tongue|smite|oathbow/, { color: 0x8c6a1d, d: "M18.500 4.500 9 14M18.500 4.500V8.500L11 16M18.500 4.500H14.500L8 11.500M6.500 11.500 12.500 17.500M9 14.500 4.500 19" }],
  [/shadow|hidden|hide|cloak|veil|umbral|ghost|night/, { color: 0x43386e, d: "M16.500 4.500A8 8 0 1 0 19.500 15.500 7 7 0 0 1 16.500 4.500Z" }],
];
const ON_OTHER = { color: 0x9a6d12, d: "M12 3.500V8M12 16V20.500M3.500 12H8M16 12H20.500M6 6 9 9M15 15 18 18M18 6 15 9M9 15 6 18" };
/** What a spell left on it, by how that looks. */
const LEFT: Record<Way, { d: string; color: number }> = {
  glitter: { color: 0xc9971a, d: "M12 3.500 13.800 10.200 20.500 12 13.800 13.800 12 20.500 10.200 13.800 3.500 12 10.200 10.200ZM18.500 4V7M17 5.500H20M5.500 17V20M4 18.500H7" },
  frost: { color: 0x3c8fc4, d: "M12 3.500V20.500M4.600 7.700 19.400 16.300M19.400 7.700 4.600 16.300M9.500 5 12 7.500 14.500 5M9.500 19 12 16.500 14.500 19" },
  hand: { color: 0x4f6b57, d: "M7.500 20V14L5 11M7.500 14V6M10.500 12V4M13.500 12V4.500M16.500 13V7M16.500 13V16L14.500 20" },
  arcs: { color: 0x4a6fd6, d: "M13 3.500 7 12.500H12L10 20.500 17.500 10H12.500Z" },
  mind: { color: 0xa03aa8, d: "M12 12A1.500 1.500 0 0 1 13.500 13.500 3.500 3.500 0 0 1 8.500 12 5 5 0 0 1 17 9.500 7 7 0 0 1 16 18" },
  drip: { color: 0x6b9a1e, d: "M9 4C12 8 13 10 13 12.500A4 4 0 0 1 5 12.500C5 10 6.500 8 9 4ZM17 12C18.500 14.500 19.500 15.500 19.500 17A2.500 2.500 0 0 1 14.500 17C14.500 15.500 15.500 14.500 17 12Z" },
  flames: { color: 0xcf4a17, d: "M12 3.500C13 8 18 10 18 15A6 6 0 0 1 6 15C6 12.500 7.500 11 8.500 9.500 9 11 9.500 12 10.500 12 11.500 9.500 11 6 12 3.500Z" },
  blessed: { color: 0xa9841f, d: "M12 4V8M12 12V20M9 15H15M7 7 9 9M17 7 15 9M4.500 11.500H7.500M16.500 11.500H19.500" },
  shadow: { color: 0x54306e, d: "M12 4A8 8 0 0 1 12 20 8 8 0 0 1 12 4ZM12 8V16M8 12H16M12 2.500V4M12 20V21.500M2.500 12H4M20 12H21.500" },
  slow: { color: 0x6a6f8c, d: "M7 4H17M7 20H17M8 4C8 9 11 10 12 12 13 10 16 9 16 4M8 20C8 15 11 14 12 12 13 14 16 15 16 20" },
};
/** Said before the name of what's switched on. */
export const ON_NOW = "on: ";
export const KEEPING = "concentrating: ";
/** What falling to 0 hit points does: one drops prone, unconscious. */
export const FALLEN = ["unconscious", "prone"];
/** What a creature's own numbers say of it, as signs. `saves`: a character's, at 0 hit points. */
export function statesOf(n: { hp: number; max: number; concentration?: string | undefined; on?: readonly string[] | undefined; saves?: { failures: number; stable: boolean } | undefined; /** Its conditions are kept elsewhere (a monster's), or it keeps its feet (a raging zealot). */ fallen?: false }): string[] {
  const down = n.hp > 0 || n.max <= 0 ? [] : [...(n.fallen === false ? [] : FALLEN), ...(!n.saves ? [] : [n.saves.failures >= 3 ? "dead" : n.saves.stable ? "stable" : "dying"])];
  return [...down, ...(n.concentration ? [`${KEEPING}${n.concentration}`] : []), ...(n.on ?? []).map((o) => `${ON_NOW}${o}`)].map((s) => s.slice(0, 60));
}
/** "Exhaustion 3" and "exhaustion" are the same sign. */
export const signOf = (sign: string) => {
  const s = sign.toLowerCase();
  if (s.startsWith(ON_IT)) return ((c) => (c ? LEFT[c.way] : ON_OTHER))(clingOf(s.slice(ON_IT.length)));
  if (s.startsWith(ON_NOW)) return ON.find(([r]) => r.test(s.slice(ON_NOW.length)))?.[1] ?? ON_OTHER;
  const first = s.split(/[\s(:]/)[0]!;
  return SIGNS[first] ?? STATES[first] ?? OTHER;
};
/** Someone stands in an aura: two rings, in its colour. */
export const RINGS = "M12 5A7 7 0 0 1 12 19 7 7 0 0 1 12 5ZM12 9.500A2.500 2.500 0 0 1 12 14.500 2.500 2.500 0 0 1 12 9.500Z";

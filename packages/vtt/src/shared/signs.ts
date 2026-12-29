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
/** "Exhaustion 3" and "exhaustion" are the same sign. */
export const signOf = (condition: string) => SIGNS[condition.toLowerCase().split(/[\s(:]/)[0]!] ?? OTHER;
/** Someone stands in an aura: two rings, in its colour. */
export const RINGS = "M12 5A7 7 0 0 1 12 19 7 7 0 0 1 12 5ZM12 9.500A2.500 2.500 0 0 1 12 14.500 2.500 2.500 0 0 1 12 9.500Z";

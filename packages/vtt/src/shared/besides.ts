import { besideId, type Fight } from "@dnd/vtt-contract";
import type { CombatLine } from "@dnd/engine";

/** Whether the combat has others beside a character than its sheet does. (Initiative is its player's to roll and the DM's to correct.) */
export function behind(fight: Fight, character: string, lines: readonly CombatLine[]): boolean {
  if (!fight.order.some((e) => e.characterId === character)) return false;
  const there = fight.order.filter((e) => e.kind === "summon" && e.summoner === character).map((e) => `${e.key} ${e.name} ${!!e.after} ${[...(e.members ?? [])].sort().join()}`);
  const here = lines.map((l) => `s:${character}:${l.group} ${l.name} ${!!l.after} ${l.members.map((m) => besideId(character, m.ref)).sort().join()}`);
  return there.sort().join("\n") !== here.sort().join("\n");
}

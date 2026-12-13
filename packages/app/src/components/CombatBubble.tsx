import type { Encounter } from "../cloud";

/**
 * V1: while a combat runs, the DM's Combat page is a bubble over the app: tap it to open the combat again from
 * anywhere (a character's sheet, another page). The round and whose turn it is show on it.
 */
export function CombatBubble({ encounters, onOpen }: { encounters: Encounter[]; onOpen: () => void }) {
  if (!encounters.length) return null;
  const e = encounters[0]!;
  const who = e.turn ? e.order.find((x) => x.key === e.turn)?.name : undefined;
  const label = encounters.length > 1 ? `${encounters.length} combats` : e.turn ? `Round ${e.round}${who ? ` · ${who}` : ""}` : "Initiative";
  return (
    <button className="combat-bubble" onClick={onOpen} aria-label={`Open the combat: ${label}`}>
      <span className="combat-bubble-icon" aria-hidden="true">
        ⚔
      </span>
      <span className="combat-bubble-text">{label}</span>
    </button>
  );
}

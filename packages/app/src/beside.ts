import { useEffect, useRef } from "react";
import { besideOf, combatLines, type CombatLine, type ContentRegistry, type DerivedSheet } from "@dnd/engine";
import type { Character } from "@dnd/schema";
import type { Encounter } from "./cloud";
import { encounterApi } from "./encounter";
import { turnsBegun } from "./turnFollow";

export const lineKey = (character: string, group: string) => `s:${character}:${group}`;

/** How many turns of a line have begun since they were last counted. `was`: counted till now (none: it's new here). */
export function newTurns(e: Encounter, key: string, was: number | undefined): { count: number; begun: number } {
  const begun = turnsBegun(e, key);
  return { begun, count: was === undefined ? (e.turn === key ? 1 : 0) : Math.max(0, Math.min(10, begun - was)) };
}

const stored = <T,>(key: string): T | undefined => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T) ?? undefined;
  } catch {
    return undefined;
  }
};
const store = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* fine */
  }
};

/**
 * S1: the open character's summoned creatures and companions in the DM's combat: told when they come, go or drop to
 * 0 hit points; their turns begin here as they do there. `theirs`: a player's character, open on the DM's phone: the
 * player's own keeps its turns, and this one waits for the newest copy before it tells anything.
 */
export function useBesideInCombat({ ch, sheet, reg, encounter, theirs, record, refresh }: { ch: Character | undefined; sheet: DerivedSheet | undefined; reg: ContentRegistry; encounter: Encounter | undefined; theirs: boolean; record: (type: "summonEconomy" | "companionEconomy", payload: object) => void; refresh: () => Promise<void> }) {
  const lines = ch && sheet && encounter ? combatLines(besideOf(ch, sheet, reg)) : [];
  const text = JSON.stringify(lines);
  const sent = useRef<Record<string, string>>({});
  const id = ch?.id;
  const has = !!encounter?.order.some((o) => o.kind === "summon" && o.summoner === id);
  useEffect(() => {
    if (!id || !encounter) return;
    const at = `${encounter.id}:${id}`;
    // Nothing beside it, here or there: nothing to say.
    if (sent.current[at] === text || (sent.current[at] === undefined && text === "[]" && !has)) return;
    const timer = setTimeout(() => {
      void encounterApi.combatSummons(encounter.id, id, JSON.parse(text) as CombatLine[]).then((r) => {
        // Not taken: with the next look at the combat, again.
        if (!("error" in r)) sent.current[at] = text;
        void refresh();
      });
    }, theirs ? 5000 : 700);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, encounter?.id, encounter?.seq, text, has, theirs]);

  const spot = encounter ? `${encounter.id}:${encounter.round}:${encounter.turn}` : "";
  useEffect(() => {
    if (!id || !encounter || theirs) return;
    const kept = `dnd-combat-beside:${id}`;
    const was = stored<{ e: string; begun: Record<string, number> }>(kept);
    const begun: Record<string, number> = was?.e === encounter.id ? { ...was.begun } : {};
    const turns: { ref: string; count: number }[] = [];
    for (const l of lines) {
      const key = lineKey(id, l.group);
      if (!encounter.order.some((o) => o.key === key)) continue;
      const n = newTurns(encounter, key, begun[key]);
      begun[key] = n.begun;
      if (n.count) turns.push(...l.members.map((m) => ({ ref: m.ref, count: n.count })));
    }
    // Kept first: a turn counts once, even if this runs again as it's recorded.
    store(kept, { e: encounter.id, begun });
    for (const t of turns) {
      const [what, its] = [t.ref.slice(0, 1), t.ref.slice(2)];
      // A companion that shares its character's initiative gets its turn back as theirs starts, already.
      if (what === "c" && sheet?.companions.find((c) => c.id === its)?.turn !== "own") continue;
      for (let i = 0; i < t.count; i++) record(what === "c" ? "companionEconomy" : "summonEconomy", { [what === "c" ? "companion" : "id"]: its, newTurn: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, spot, text, has, theirs]);
}

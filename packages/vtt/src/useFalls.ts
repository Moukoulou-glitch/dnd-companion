import { useCallback, useRef, useState } from "react";
import { besideRef, dmName, isThing } from "@dnd/vtt-contract";
import { fallDice } from "./shared/pushes";
import { roll } from "./shared/hazards";
import type { Shown } from "./TokenLayer";
import type { Changes, Target } from "./useChanges";

/** Someone who fell: its damage is thrown, and waits for the DM to say that it lands. */
export interface Fall {
  id: string;
  token: string;
  name: string;
  feet: number;
  dice: string;
  text: string;
  amount: number;
}
export interface Falls {
  falls: Fall[];
  /** Down so many feet: under ten, nothing comes of it. */
  fell(token: string, feet: number): void;
  /** What lands, in the end (less for Slow Fall, none for Feather Fall); prone with it, unless there's none. */
  settle(id: string, amount: number): void;
  drop(id: string): void;
}
export function useFalls(tokens: readonly Shown[], changes: Changes): Falls {
  const [falls, setFalls] = useState<Fall[]>([]);
  const at = useRef({ tokens, changes, falls });
  at.current = { tokens, changes, falls };
  const fell = useCallback((token: string, feet: number) => {
    const t = at.current.tokens.find((x) => x.id === token);
    const n = fallDice(feet);
    if (!t || !n || (!t.fighter && !t.character) || isThing(t.character)) return;
    const r = roll(`${n}d6`);
    setFalls((all) => [...all.filter((f) => f.token !== token), { id: crypto.randomUUID(), token, name: t.fighter ? dmName(t.fighter, t.name) : t.name, feet, dice: `${n}d6`, text: r.text, amount: r.total }].slice(-20));
  }, []);
  const drop = (id: string) => setFalls((all) => all.filter((f) => f.id !== id));
  return {
    falls: falls.filter((f) => tokens.some((t) => t.id === f.token)),
    fell,
    drop,
    settle: (id, amount) => {
      const f = at.current.falls.find((x) => x.id === id);
      const t = f && at.current.tokens.find((x) => x.id === f.token);
      drop(id);
      if (!t || amount <= 0) return;
      const targets: Target[] = [];
      if (t.fighter) {
        const { key } = t.fighter;
        const had = t.fighter.conditions ?? [];
        targets.push({ name: t.name, monster: t.fighter, change: { do: "hurt", key, amount } });
        if (!had.some((c) => c.toLowerCase() === "prone")) targets.push({ name: t.name, monster: t.fighter, change: { do: "conditions", key, conditions: [...had, "prone"] } });
      } else if (t.character) {
        targets.push({ name: t.name, character: t.character, change: { do: "damage", amount, type: "bludgeoning" } });
        if (!(t.numbers?.conditions ?? []).includes("prone")) targets.push({ name: t.name, character: t.character, change: { do: "condition", name: "prone", on: true, ...(besideRef(t.character) ? {} : { from: "A fall" }) } });
      }
      void changes.act("fall", targets);
    },
  };
}

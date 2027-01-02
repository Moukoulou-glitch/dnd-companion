import { ABILITIES, type Ability, type Character } from "@dnd/schema";
import { besideOf, derive, summonBlock, type ContentRegistry } from "@dnd/engine";
import type { AskSave } from "./partyAsks";

/**
 * A summoned creature or a companion in a monster's breath or spell: it has no page of its own to be asked on, so its
 * player is asked to roll for it, and what comes of it goes on its player's sheet, where its hit points are.
 */
export interface BesideFacts {
  name: string;
  hp: number;
  saves: Partial<Record<Ability, number>>;
  conditions: string[];
  resistsMagic?: boolean;
  /** Conditions it can't have. */
  immune: string[];
}
export function besideFacts(ch: Character, reg: ContentRegistry, ref: string): BesideFacts | undefined {
  const sheet = derive(ch, reg);
  const b = besideOf(ch, sheet, reg).find((x) => x.ref === ref);
  if (!b) return undefined;
  const id = ref.slice(2);
  const def = b.creature ? reg.find(b.creature, "creature") : undefined;
  const form = ref.startsWith("c.") ? sheet.companions.find((c) => c.id === id)?.form : undefined;
  const block = ref.startsWith("s.") ? ((m) => m && summonBlock(reg, m))(ch.summons.find((m) => m.id === id)) : undefined;
  const own = (a: Ability): number | undefined => {
    if (form) return form.abilities[a]?.save.total;
    return block ? block.saves[a].total : undefined;
  };
  return {
    name: b.name,
    hp: b.hp,
    saves: Object.fromEntries(ABILITIES.flatMap((a) => ((n) => (n === undefined ? [] : [[a, n]]))(own(a)))),
    conditions: b.effects.filter((e) => e.id.startsWith("condition:")).map((e) => e.id.slice(10)),
    ...(def?.traits.some((t) => /^magic resistance/i.test(t.name)) ? { resistsMagic: true } : {}),
    immune: (def?.conditionImmune ?? []).map((c) => c.toLowerCase()),
  };
}
/** How its save is rolled: fails anyway, or with what. */
export function besideMode(f: BesideFacts, ability: Ability, magical: boolean): { fails?: string; mode?: "advantage" | "disadvantage"; why?: string } {
  const out = (ability === "str" || ability === "dex") && ["paralyzed", "petrified", "stunned", "unconscious"].find((c) => f.conditions.includes(c));
  if (out) return { fails: out };
  const [up, down] = [magical && !!f.resistsMagic, ability === "dex" && f.conditions.includes("restrained")];
  return up === down ? {} : up ? { mode: "advantage", why: "Magic Resistance" } : { mode: "disadvantage", why: "restrained" };
}
export function besideRoll(save: { bonus: number; dc: number; mode?: "advantage" | "disadvantage" }, d: () => number = () => 1 + Math.floor(Math.random() * 20)): { saved: boolean; text: string } {
  const two = Array.from({ length: save.mode ? 2 : 1 }, d);
  const kept = save.mode === "advantage" ? Math.max(...two) : Math.min(...two);
  const total = kept + save.bonus;
  return { saved: total >= save.dc, text: `${two.length > 1 ? `${two.join(" and ")}, ${kept}` : kept} ${save.bonus < 0 ? "−" : "+"} ${Math.abs(save.bonus)} = ${total}` };
}
/** What the save does to it, as changes to its player's sheet. Damage by type, so that its resistances count. */
export function besideOps(ref: string, b: Pick<AskSave, "damage" | "onSuccess" | "magical" | "effect" | "also">, saved: boolean, immune: readonly string[] = []): { type: string; payload: Record<string, unknown> }[] {
  const id = ref.slice(2);
  const summoned = ref.startsWith("s.");
  const hurt = (b.damage ?? []).flatMap((d) => {
    const amount = saved ? (b.onSuccess === "half" ? Math.floor(d.amount / 2) : 0) : d.amount;
    if (!amount) return [];
    return [summoned ? { type: "summonHp", payload: { id, damage: amount, ...(d.type ? { type: d.type } : {}), ...(b.magical ? { magical: true } : {}) } } : { type: "damage", payload: { companion: id, amount, ...(d.type ? { damageType: d.type } : {}), ...(b.magical ? { magical: true } : {}) } }];
  });
  const on = saved ? [] : [...(b.effect ? [b.effect] : []), ...(b.also ?? [])].filter((x) => !(x.effect.startsWith("condition:") && immune.includes(x.effect.slice(10))));
  return [...hurt, ...on.map((x) => ({ type: summoned ? "summonEffect" : "companionEffect", payload: { ...(summoned ? { id } : { companion: id }), effect: x.effect, add: true, ...(x.rounds ? { rounds: x.rounds } : {}) } }))];
}

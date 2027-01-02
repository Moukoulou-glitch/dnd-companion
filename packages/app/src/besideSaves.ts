import { type Ability, type Character } from "@dnd/schema";
import { besideOf, besideSaves, derive, type BesideSave, type ContentRegistry } from "@dnd/engine";
import { saveDice, saveMode, type SaveDie, type SaveMode } from "@dnd/vtt-contract";
import type { AskSave } from "./partyAsks";

/**
 * A summoned creature or a companion in a monster's breath or spell: it has no page of its own to be asked on, so its
 * player is asked to roll for it, and what comes of it goes on its player's sheet, where its hit points are.
 */
export interface BesideFacts {
  name: string;
  hp: number;
  saves: Partial<Record<Ability, BesideSave>>;
  conditions: string[];
  resistsMagic?: boolean;
  /** Conditions it can't have. */
  immune: string[];
}
export function besideFacts(ch: Character, reg: ContentRegistry, ref: string): BesideFacts | undefined {
  const sheet = derive(ch, reg);
  const b = besideOf(ch, sheet, reg).find((x) => x.ref === ref);
  if (!b) return undefined;
  const def = b.creature ? reg.find(b.creature, "creature") : undefined;
  const { resistsMagic, ...saves } = besideSaves(ch, sheet, reg, ref);
  return {
    name: b.name,
    hp: b.hp,
    saves,
    conditions: b.effects.filter((e) => e.id.startsWith("condition:")).map((e) => e.id.slice(10)),
    ...(resistsMagic ? { resistsMagic } : {}),
    immune: (def?.conditionImmune ?? []).map((c) => c.toLowerCase()),
  };
}
/** A paladin's Aura of Protection, while they're up: how far it goes, and what it adds. */
export function guardAura(ch: Character, reg: ContentRegistry): { feet: number; bonus: number } | undefined {
  const level = ch.classes.find((c) => c.class === "class:paladin")?.level ?? 0;
  if (level < 6) return undefined;
  const sheet = derive(ch, reg);
  if (!sheet.featureTags.some((f) => f.id === "feature:aura-of-protection" && f.active)) return undefined;
  return { feet: level >= 18 ? 30 : 10, bonus: Math.max(1, sheet.abilities.cha.modifier) };
}
/** How its save is rolled: fails anyway, or with what. */
export const besideMode = (f: BesideFacts, ability: Ability, magical: boolean): SaveMode => saveMode({ ability, magical }, { conditions: f.conditions, resistsMagic: f.resistsMagic, more: f.saves[ability] });
export function besideRoll(save: { bonus: number; dc: number; mode?: "advantage" | "disadvantage"; dice?: SaveDie[] }, d: (sides: number) => number = (n) => 1 + Math.floor(Math.random() * n)): { saved: boolean; text: string } {
  const two = Array.from({ length: save.mode ? 2 : 1 }, () => d(20));
  const kept = save.mode === "advantage" ? Math.max(...two) : Math.min(...two);
  return besideTotal(save, kept, two.length > 1 ? `${two.join(" and ")}, ${kept}` : String(kept), saveDice(save.dice, d));
}
/** What a d20 comes to, with its bonus and the dice beside it. */
export function besideTotal(save: { bonus: number; dc: number }, kept: number, how: string, more: { total: number; text: string }): { saved: boolean; text: string } {
  const total = kept + save.bonus + more.total;
  return { saved: total >= save.dc, text: `${how} ${save.bonus < 0 ? "−" : "+"} ${Math.abs(save.bonus)}${more.text} = ${total}` };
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

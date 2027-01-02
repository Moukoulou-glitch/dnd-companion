import { z } from "zod";

/** Dice that go with a save: Bless's, Bane's ("-1d4"). */
export const SaveDie = z.object({ name: z.string().trim().min(1).max(60), value: z.string().regex(/^[+−-]?\d{1,2}d\d{1,2}$/) }).strict();
export type SaveDie = z.infer<typeof SaveDie>;
/** What its own numbers say of a save. */
export interface SaveOf {
  dice?: SaveDie[] | undefined;
  up?: string[] | undefined;
  down?: string[] | undefined;
  fails?: string | undefined;
}
export type SaveMode = { fails: string } | { mode?: "advantage" | "disadvantage"; why?: string };
const LIMP = ["paralyzed", "petrified", "stunned", "unconscious"];
/** What gives one another d20 on a save, or fails it outright: its conditions, Magic Resistance, and what's on it. */
export function saveMode(save: { ability?: string | undefined; magical?: boolean | undefined }, who: { conditions?: readonly string[] | undefined; resistsMagic?: boolean | undefined; more?: SaveOf | undefined }): SaveMode {
  const on = new Set((who.conditions ?? []).map((c) => c.toLowerCase()));
  const body = save.ability === "str" || save.ability === "dex";
  const limp = body ? LIMP.find((c) => on.has(c)) : undefined;
  if (limp ?? who.more?.fails) return { fails: limp ?? who.more!.fails! };
  const reasons = (list: string[]) => [...new Map(list.map((x) => [x.toLowerCase(), x])).values()].join(", ").slice(0, 60);
  const up = reasons([...(save.magical && who.resistsMagic ? ["Magic Resistance"] : []), ...(who.more?.up ?? [])]);
  const down = reasons([...(save.ability === "dex" && on.has("restrained") ? ["restrained"] : []), ...(who.more?.down ?? [])]);
  return !!up === !!down ? {} : up ? { mode: "advantage", why: up } : { mode: "disadvantage", why: down };
}
const sides = (n: number) => 1 + Math.floor(Math.random() * n);
/** The dice beside a d20, thrown: what they come to, and in words (" + 3 (Bless)"). */
export function saveDice(dice: readonly SaveDie[] | undefined, r: (sides: number) => number = sides): { total: number; text: string } {
  let total = 0;
  let text = "";
  for (const d of dice ?? []) {
    const m = /^([+−-]?)(\d+)d(\d+)$/.exec(d.value);
    if (!m) continue;
    const n = Array.from({ length: Number(m[2]) }, () => r(Number(m[3]))).reduce((a, b) => a + b, 0);
    const less = m[1] === "-" || m[1] === "−";
    total += less ? -n : n;
    text += ` ${less ? "−" : "+"} ${n} (${d.name})`;
  }
  return { total, text };
}

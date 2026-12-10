/**
 * Metamagic chosen as a spell is cast (PHB p. 102; Metamagic Adept, TCE p. 80):
 * which options fit a spell, what each costs, and what each changes.
 * Empowered, Seeking and Transmuted are used later, on the spell's rolls.
 */

export type MetamagicId = "careful" | "distant" | "empowered" | "extended" | "heightened" | "quickened" | "seeking" | "subtle" | "transmuted" | "twinned";

export const METAMAGIC: { id: MetamagicId; name: string; feature: string; atCast: boolean; alongside?: boolean }[] = [
  { id: "careful", name: "Careful Spell", feature: "feature:metamagic-careful-spell", atCast: true },
  { id: "distant", name: "Distant Spell", feature: "feature:metamagic-distant-spell", atCast: true },
  { id: "empowered", name: "Empowered Spell", feature: "feature:metamagic-empowered-spell", atCast: false, alongside: true },
  { id: "extended", name: "Extended Spell", feature: "feature:metamagic-extended-spell", atCast: true },
  { id: "heightened", name: "Heightened Spell", feature: "feature:metamagic-heightened-spell", atCast: true },
  { id: "quickened", name: "Quickened Spell", feature: "feature:metamagic-quickened-spell", atCast: true },
  { id: "seeking", name: "Seeking Spell", feature: "feature:metamagic-seeking-spell", atCast: false, alongside: true },
  { id: "subtle", name: "Subtle Spell", feature: "feature:metamagic-subtle-spell", atCast: true },
  { id: "transmuted", name: "Transmuted Spell", feature: "feature:metamagic-transmuted-spell", atCast: false },
  { id: "twinned", name: "Twinned Spell", feature: "feature:metamagic-twinned-spell", atCast: true },
];

export const metamagicName = (id: string) => METAMAGIC.find((m) => m.id === id)?.name ?? id;

/** Sorcery points it costs at this casting: Twinned costs the spell's level as cast (1 for a cantrip). */
export function metamagicCost(id: string, level: number): number {
  if (id === "twinned") return Math.max(1, level);
  if (id === "heightened") return 3;
  if (id === "quickened" || id === "seeking") return 2;
  return 1;
}

/** The pools that pay for Metamagic: Metamagic Adept's points first (only good for Metamagic), then Font of Magic's. */
export const METAMAGIC_POOLS = ["metamagic-adept-points", "sorcery-points"];

/** "60 feet" → "120 feet"; "Touch" → "30 feet"; "Self (15-foot cone)" and the like: no change. */
export function distantRange(range: string): string | undefined {
  const r = range.trim();
  if (/^touch\b/i.test(r)) return "30 feet";
  const m = /^(\d[\d,]*)\s*(feet|foot|ft\.?|miles?)\b(.*)$/i.exec(r);
  if (!m) return undefined;
  const n = Number(m[1]!.replace(/,/g, ""));
  if (/^f/i.test(m[2]!) && n < 5) return undefined;
  return `${(n * 2).toLocaleString("en-US")} ${m[2]}${m[3]}`;
}

/** The spell's time doubled, up to 24 hours (1,440 minutes); undefined when it lasts under a minute or a day already. */
export function extendedTimer(timer: { rounds?: number; minutes?: number } | undefined): { rounds?: number; minutes?: number } | undefined {
  if (!timer) return undefined;
  if (timer.rounds !== undefined) return timer.rounds >= 10 ? { rounds: timer.rounds * 2 } : undefined;
  if (timer.minutes !== undefined) return timer.minutes >= 1 && timer.minutes < 1440 ? { minutes: Math.min(1440, timer.minutes * 2) } : undefined;
  return undefined;
}

export function timerText(t: { rounds?: number; minutes?: number }): string {
  if (t.rounds !== undefined) return t.rounds % 10 === 0 ? `${t.rounds / 10} minute${t.rounds === 10 ? "" : "s"}` : `${t.rounds} rounds`;
  const m = t.minutes ?? 0;
  if (m % 60 === 0) return `${m / 60} hour${m === 60 ? "" : "s"}`;
  return `${m} minutes`;
}

export interface MetamagicSpell {
  level: number;
  castingTime: string;
  range: string;
  duration: string;
  components: string[];
  timer?: { rounds?: number; minutes?: number };
  save?: unknown;
}

/**
 * Whether a cast-time option fits this spell, and what it would do: undefined when it doesn't fit.
 * `targets`: how many creatures it takes at this level (undefined: no set number, or an area).
 */
export function metamagicFit(id: string, sp: MetamagicSpell, ctx: { targets?: number; chaMod: number; castingTime?: string }): string | undefined {
  const time = (ctx.castingTime ?? sp.castingTime).toLowerCase();
  switch (id) {
    case "quickened":
      // A casting time of 1 action only (not a bonus action, a reaction, or minutes).
      return /^1 action\b/.test(time) ? "Cast with a bonus action instead of your action." : undefined;
    case "subtle":
      return sp.components.some((x) => /^[VS]$/i.test(x.trim())) ? "No verbal or somatic components: cast unseen and unheard, even when you can't speak." : undefined;
    case "distant": {
      const to = distantRange(sp.range);
      return to ? `Range ${sp.range} → ${to}.` : undefined;
    }
    case "extended": {
      const to = extendedTimer(sp.timer);
      return to && sp.timer ? `Lasts ${timerText(sp.timer)} → ${timerText(to)}.` : undefined;
    }
    case "careful":
      return sp.save ? `Up to ${Math.max(1, ctx.chaMod)} creature${Math.max(1, ctx.chaMod) === 1 ? "" : "s"} you choose succeed on the save automatically.` : undefined;
    case "heightened":
      return sp.save ? "One target has disadvantage on its first save against it." : undefined;
    case "twinned":
      return ctx.targets === 1 && !/^self\b/i.test(sp.range.trim()) ? "A second creature in range is targeted too." : undefined;
    default:
      return undefined;
  }
}

/** Two cast-time options on one casting: the rules allow one (Empowered and Seeking go alongside another). */
export function metamagicTooMany(ids: string[]): string | undefined {
  const counted = ids.filter((id) => !METAMAGIC.find((m) => m.id === id)?.alongside);
  return counted.length > 1 ? `Only one Metamagic option per casting by the rules (Empowered and Seeking aside): ${counted.map(metamagicName).join(" and ")}.` : undefined;
}

import { throwDice } from "./diceBox";
import { dice3dOn } from "./dice3dSetting";

/**
 * L3: the DM's monsters' dice thrown as 3D dice (this phone's setting), as an rng for the rollers that take one
 * (rollAttack, rollDice): the faces are thrown first, all at once, then handed out die by die in the order asked.
 * With 3D dice off, or a throw that failed, the app rolls.
 */
/** The dice a formula rolls ("1d8+2d6", a critical hit's twice), in order, by their sides. */
export function diceOf(dice: string, crit = false): number[] {
  const out: number[] = [];
  for (const part of dice.replace(/\s/g, "").split("+").filter(Boolean)) {
    const m = /^(\d*)d(\d+)$/i.exec(part);
    if (!m) continue;
    const n = Number(m[1] || 1) * (crit ? 2 : 1);
    for (let i = 0; i < n; i++) out.push(Number(m[2]));
  }
  return out;
}

/** Throws these dice (3D dice on) and gives the faces as an rng in the order asked; the app rolls when it can't. */
export async function thrownRng(sides: number[]): Promise<() => number> {
  const thrown = sides.filter((s) => [4, 6, 8, 10, 12, 20].includes(s));
  if (!thrown.length || !dice3dOn()) return Math.random;
  try {
    const faces = await throwDice(thrown);
    const ok = faces.map((f, i) => ({ sides: thrown[i]!, face: f === 0 && thrown[i] === 10 ? 10 : f }));
    if (ok.some((f) => !Number.isInteger(f.face) || f.face < 1 || f.face > f.sides)) return Math.random;
    // In the order the rollers ask (they ask die by die, in the formula's order): the thrown faces in that order.
    const q = [...ok];
    return () => {
      const f = q.shift();
      return f ? (f.face - 0.5) / f.sides : Math.random();
    };
  } catch {
    return Math.random;
  }
}

/** How many attacks its Multiattack makes ("makes three attacks"); 1 without one. */
export function multiattackCount(actions: { name: string; text: string }[] | undefined): number {
  const ma = actions?.find((a) => /^multiattack/i.test(a.name));
  if (!ma) return 1;
  const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
  const m = /makes (\w+) (?:\w+ )?attacks?/i.exec(ma.text);
  if (!m) return 1;
  const w = m[1]!.toLowerCase();
  return words[w] ?? (Number(w) || 1);
}

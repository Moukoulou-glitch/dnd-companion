/** Throws "NdM" (3D when on) and gives the total; the party panel's rolls. */
export type Roll = (formula: string, label: string) => Promise<number>;

/** Rolls "2d8 + 3": each die group thrown (3D when on), flat numbers added. Doubled dice for a critical hit. */
export async function rollFormula(formula: string, roll: Roll, label: string, crit = false): Promise<{ total: number; text: string }> {
  let total = 0;
  const bits: string[] = [];
  for (const m of formula.replace(/\s+/g, "").matchAll(/([+-]?)(\d*)d(\d+)|([+-]?)(\d+)/g)) {
    if (m[3]) {
      const n = (Number(m[2] || 1) || 1) * (crit ? 2 : 1);
      const r = await roll(`${n}d${m[3]}`, label);
      total += m[1] === "-" ? -r : r;
      bits.push(`${m[1] === "-" ? "−" : ""}${n}d${m[3]} (${r})`);
    } else if (m[5]) {
      const v = Number(m[5]) * (m[4] === "-" ? -1 : 1);
      total += v;
      bits.push(String(v));
    }
  }
  return { total: Math.max(0, total), text: bits.join(" + ").replace(/\+ −/g, "− ") };
}


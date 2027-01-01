import { describe, expect, it } from "vitest";
import type { Standing } from "../../vtt/src/shared/auras.js";
import { inSanctuary } from "../../vtt/src/useSanctuary.js";

const grid = { type: "square", size: 50, x: 0, y: 0 } as never;
const aura = { name: "Twilight Sanctuary", feet: 30, for: "allies" as const, color: "#9c8bff" };
const token = (id: string, x: number, more: object = {}) => ({ id, name: id, x, y: 25, size: 1, character: `c-${id}`, numbers: { hp: 9, max: 9 }, ...more });
const stand = (t: { id: string; x: number; character?: string | null }, more: Partial<Standing> = {}): Standing => ({ id: t.id, x: t.x, y: 25, size: 1, side: t.character ? "hero" : "foe", ...more });

describe("who ended its turn in a Twilight Sanctuary", () => {
  const deos = token("deos", 25, { numbers: { hp: 9, max: 9, dusk: "1d6 + 7" } });
  const near = token("near", 225, { numbers: { hp: 9, max: 9, spooked: [{ id: "e1", name: "Fear" }] } });
  const far = token("far", 625);
  const goblin = token("goblin", 125, { character: null, fighter: { key: "m:1" } });
  const all = [deos, near, far, goblin] as never[];
  const carried = [stand(deos, { auras: [aura] }), stand(near), stand(far), stand(goblin)];
  const of = (...ended: object[]) => inSanctuary(ended as never, all, carried, grid, "five" as never);
  it("an ally inside, with what it may be given; not one outside, an enemy, or its bearer, whose own sheet asks", () => {
    expect(of(near)).toEqual([{ by: "c-deos", of: "deos", token: "near", who: "near", dice: "1d6 + 7", ends: [{ id: "e1", name: "Fear" }] }]);
    expect(of(far)).toEqual([]);
    expect(of(goblin)).toEqual([]);
    expect(of(deos)).toEqual([]);
  });
});

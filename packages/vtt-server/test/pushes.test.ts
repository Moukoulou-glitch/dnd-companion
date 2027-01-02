import { describe, expect, it } from "vitest";
import { landOf, type Zone } from "../../vtt/src/shared/ground.js";
import type { Body } from "../../vtt/src/shared/movement.js";
import { fallDice, inWords, plan, pushed, shoveIn, type About, type Offer } from "../../vtt/src/shared/pushes.js";
import type { Grid } from "../../vtt/src/shared/table.js";
import type { Wall } from "../../vtt/src/shared/walls.js";

const GRID: Grid = { type: "square", size: 100, x: 0, y: 0, color: "#ffffff", alpha: 0.3 } as Grid;
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = (c: number, r = 5, more: Partial<Body> = {}): Body => ({ id: `${c} ${r}`, name: `At ${c} ${r}`, x: c * 100 + 50, y: r * 100 + 50, size: 1, ...more });
const about = (more: Partial<About> = {}): About => ({ grid: GRID, how: "five", map: { width: 3000, height: 3000 }, bodies: [], ...more });
const cell = (p: { x: number; y: number } | undefined) => p && [(p.x - 50) / 100, (p.y - 50) / 100];
const AWAY = { feet: 10, toward: false };
const wall = (kind: Wall["kind"], x: number, more: Partial<Wall> = {}): Wall => ({ id: uid(1), kind, points: [[x, 0], [x, 3000]], ...more });

describe("E6b: what a text says of pushing", () => {
  it("how far, which way, how big at most, prone or not", () => {
    expect(shoveIn("Each creature must make a Constitution saving throw. On a failed save, a creature takes 2d8 thunder damage and is pushed 10 feet away from you. On a successful save, it isn't pushed.", "con")).toEqual({ feet: 10, toward: false });
    expect(shoveIn("A melee spell attack, and a Large or smaller target is pulled up to 10 ft toward you")).toEqual({ feet: 10, toward: true, max: 2 });
    expect(shoveIn("DC 20 Strength saving throw or be pushed up to 10 feet away from the dragon turtle and knocked prone.", "str")).toEqual({ feet: 10, toward: false, prone: true });
  });
  it("of two breaths under one name, that whose save was failed", () => {
    const text = "Lightning Breath. Each creature must make a DC 19 Dexterity saving throw, taking 66 lightning damage on a failed save. Repulsion Breath. Each creature must succeed on a DC 19 Strength saving throw. On a failed save, the creature is pushed 60 feet away from the dragon.";
    expect(shoveIn(text, "str")).toEqual({ feet: 60, toward: false });
    expect([shoveIn(text, "dex"), shoveIn(text, "wis"), shoveIn(text)]).toEqual([undefined, undefined, undefined]);
  });
  it("nothing of those who saved, of vortices and vines, or of a contest", () => {
    expect(shoveIn("A Strength saving throw. On a successful save, the creature is pushed 5 ft back.", "str")).toBeUndefined();
    expect(shoveIn("Dexterity save or pulled 20 ft toward the vine", "dex")).toBeUndefined();
    expect(shoveIn("Hit: 5 damage. It must succeed on a Strength contest or be pulled up to 20 feet toward the merrow.")).toBeUndefined();
    expect(shoveIn("It must succeed on a Strength contest or be pulled up to 20 feet.", "str")).toBeUndefined();
  });
});

describe("where it ends", () => {
  it("straight away, whichever way, by the campaign's counting; from the same place, nowhere", () => {
    const go = (from: Body, who: Body, feet = 10, how: About["how"] = "five") => cell(pushed(who, from, { feet, toward: false }, about({ how })));
    expect(go(at(5), at(6))).toEqual([8, 5]);
    expect(go(at(5), at(4))).toEqual([2, 5]);
    expect(go(at(5, 5), at(6, 6))).toEqual([8, 8]);
    // Every second slanting square counts ten.
    expect(go(at(5, 5), at(6, 6), 10, "alternate")).toEqual([7, 7]);
    expect(go(at(5, 5), at(6, 6), 15, "alternate")).toEqual([8, 8]);
    // Half as much to the side, both ways alike.
    expect([go(at(15, 15), at(17, 16), 20), go(at(15, 15), at(13, 14), 20)]).toEqual([[21, 18], [9, 12]]);
    expect(go(at(5), at(5))).toBeUndefined();
  });
  it("a pull stops beside whoever pulls", () => {
    expect(cell(pushed(at(10), at(5), { feet: 10, toward: true }, about()))).toEqual([8, 5]);
    expect(pushed(at(7), at(5), { feet: 60, toward: true }, about())).toMatchObject({ x: 650, feet: 5 });
    expect(cell(pushed(at(9), at(5, 5, { size: 3 }), { feet: 60, toward: true }, about()))).toEqual([7, 5]);
  });
  it("walls, shut doors and windows stop it; open doors don't, nor a low wall one flies over", () => {
    const go = (w: Wall, who = at(6)) => pushed(who, at(5), { feet: 20, toward: false }, about({ walls: [w] }));
    expect(go(wall("wall", 800))).toMatchObject({ x: 750, feet: 5, by: "a wall" });
    expect(go(wall("door", 800))).toMatchObject({ by: "a door" });
    expect(go(wall("window", 700))).toMatchObject({ x: 650, feet: 0, by: "a window" });
    expect(cell(go(wall("door", 800, { open: true })))).toEqual([10, 5]);
    expect(go(wall("wall", 800, { top: 4 }))).toMatchObject({ by: "a wall" });
    expect(cell(go(wall("wall", 800, { top: 4 }), at(6, 5, { height: 10 })))).toEqual([10, 5]);
    // A big one's side comes to it first.
    expect(pushed({ ...at(6), x: 700, y: 600, size: 2 }, { x: 400, y: 600 }, { feet: 20, toward: false }, about({ walls: [wall("wall", 1000)] }))).toMatchObject({ x: 900, by: "a wall" });
  });
  it("others there stop it, the fallen don't, nor one flying over; so does the map's end", () => {
    const go = (b: Body) => pushed(at(6), at(5), { feet: 20, toward: false }, about({ bodies: [at(5), at(6), b] }));
    expect(go(at(8, 5, { name: "Ogre" }))).toMatchObject({ x: 750, by: "Ogre" });
    expect(cell(go(at(8, 5, { down: true })))).toEqual([10, 5]);
    expect(cell(go(at(8, 5, { height: 20 })))).toEqual([10, 5]);
    expect(pushed(at(28), at(27), { feet: 20, toward: false }, about())).toMatchObject({ x: 2950, by: "the map's edge" });
  });
  it("over an edge it falls; up one it doesn't go; a slope is as flat ground", () => {
    const hill = (c: number, d: number, slope?: true): Zone => ({ id: uid(2), feet: 20, points: [[c * 100, 0], [d * 100, 0], [d * 100, 3000], [c * 100, 3000]], ...(slope ? { slope } : {}) });
    const go = (z: Zone, height = 0) => pushed(at(6, 5, height ? { height } : {}), at(5), AWAY, about({ land: landOf([z]) }));
    expect(go(hill(4, 7), 20)).toMatchObject({ x: 850, feet: 10, falls: 20 });
    expect(go(hill(7, 12))).toMatchObject({ x: 650, feet: 0, by: "higher ground" });
    expect(go(hill(7, 12), 20)).toEqual({ x: 850, y: 550, feet: 10 });
    expect(go(hill(7, 12, true))).toEqual({ x: 850, y: 550, feet: 10 });
    expect(go(hill(4, 7, true), 20)).toEqual({ x: 850, y: 550, feet: 10 });
  });
  it("on hexes and with no grid, as far", () => {
    const hex = { ...GRID, type: "hexRows" } as Grid;
    const p = pushed({ ...at(6), x: 700, y: 0 }, { x: 600, y: 0 }, AWAY, about({ grid: hex }));
    expect(p).toMatchObject({ x: 900, feet: 10 });
    expect(pushed(at(6), at(5), AWAY, about({ grid: { ...GRID, type: "none" } as Grid }))).toMatchObject({ x: 850, feet: 10 });
  });
});

describe("several at once", () => {
  const offer = (target: Body, more: Partial<Offer> = {}): Offer => ({ id: target.id, what: "Thunderwave", by: "Lyra", target: target.id, from: at(5), at: { x: target.x, y: target.y }, shove: AWAY, feet: 10, ...more });
  it("one behind the other: the further goes first, so both go all the way; pulled, the nearer", () => {
    const [a, b] = [at(6), at(7)];
    const all = (o: Offer[], bodies: Body[]) => Object.fromEntries(plan(o, about({ bodies: [at(5), ...bodies] })).map((p) => [p.target, cell(p.to)![0]]));
    expect(all([offer(a), offer(b)], [a, b])).toEqual({ [a.id]: 8, [b.id]: 9 });
    expect(all([offer(a)], [a, b])).toEqual({ [a.id]: 6 });
    const [c, d] = [at(8), at(9)];
    const pull = { shove: { feet: 10, toward: true } };
    expect(all([offer(d, pull), offer(c, pull)], [c, d])).toEqual({ [c.id]: 6, [d.id]: 7 });
  });
  it("one that has moved since is settled; so is one that's gone; whoever pushed may walk on", () => {
    const a = at(6);
    expect(plan([offer(a)], about({ bodies: [{ ...a, x: 750 }] }))).toEqual([]);
    expect(plan([offer(a)], about())).toEqual([]);
    expect(plan([offer(a)], about({ bodies: [a, { ...at(5), x: 2050 }] }))[0]!.to).toMatchObject({ x: 850 });
  });
  it("said in words", () => {
    const words = (to: object, shove = {}) => inWords({ ...offer(at(6)), name: "Goblin", size: 1, shove: { ...AWAY, ...shove }, to: { x: 0, y: 0, feet: 10, ...to } });
    expect(words({})).toBe("pushed 10 ft away from Lyra (Thunderwave)");
    expect(words({ feet: 5, by: "a wall" }, { prone: true })).toBe("pushed 5 ft away from Lyra (Thunderwave); stopped by a wall; and prone");
    expect(words({ feet: 0, by: "a wall" })).toBe("can't be pushed away from Lyra (Thunderwave): a wall is in the way");
    expect(words({ falls: 25 })).toBe("pushed 10 ft away from Lyra (Thunderwave); falls 25 ft: 2d6 bludgeoning, and prone");
  });
});

describe("E8k: a fall", () => {
  it("a d6 for every ten feet, twenty at most", () => {
    expect([0, 9, 10, 29, 200, 900].map(fallDice)).toEqual([0, 0, 1, 2, 20, 20]);
  });
});

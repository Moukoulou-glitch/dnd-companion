import { describe, expect, it } from "vitest";
import { areaInText } from "../../vtt/src/shared/areas";
import { statSaves, coversGround, plainName } from "../../app/src/monsterAsks";
import { tableRegistry } from "../../engine/test/helpers.js";

describe("E8h: a monster's area, by its stat block", () => {
  const read = (t: string) => areaInText("x", t);
  it("cones, lines, and those around it", () => {
    expect(read("The dragon exhales fire in a 60-foot cone. Each creature in that area must make a DC 18 save")).toMatchObject({ shape: "cone", size: 60, self: true });
    expect(read("exhales fire in an 60-foot line that is 5 feet wide.")).toMatchObject({ shape: "line", size: 60, width: 5, self: true });
    expect(read("exhales lightning in a line that is 90 feet long and 10 feet wide.")).toMatchObject({ shape: "line", size: 90, width: 10 });
    expect(read("Each creature within 10 ft. of it must succeed")).toMatchObject({ shape: "sphere", size: 10, self: true });
    expect(read("a magical burst in a 20-foot-radius sphere centered on a point within 60 feet of it. Each creature in that area")).toMatchObject({ shape: "sphere", size: 20, reach: 60, self: false });
    expect(read("hurls a magical lightning bolt at a point it can see within 500 feet of it. Each creature within 10 feet of that point must make")).toMatchObject({ shape: "sphere", size: 10, reach: 500, self: false });
    expect(read("exhales a line of lightning that is 20 ft. long and 5 ft. wide.")).toMatchObject({ shape: "line", size: 20, width: 5 });
    expect(read("The target must succeed on a DC 14 Wisdom saving throw")).toBeUndefined();
  });
  it("all that the books' monsters ask of a place are read", () => {
    const reg = tableRegistry();
    const spells = reg.list("spell");
    const lost: string[] = [];
    let n = 0;
    for (const c of reg.list("creature"))
      for (const s of statSaves(c, spells)) if (!s.spell && coversGround(s)) (n++, areaInText(s.name, s.text) ?? lost.push(`${c.name}: ${plainName(s.name)}: ${s.text.slice(0, 160)}`));
    expect(n).toBeGreaterThan(100);
    expect(lost).toEqual([]);
  });
});

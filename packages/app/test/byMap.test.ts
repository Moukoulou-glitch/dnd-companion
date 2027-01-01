import { describe, expect, it } from "vitest";
import { byMap } from "../src/components/Party";

const mates = [{ id: "m:1" }, { id: "m:2" }, { id: "m:3" }, { id: "never" }, { id: "mauros" }];
const ids = (r: { inside: { id: string }[]; rest: { id: string }[] }) => [r.inside.map((x) => x.id), r.rest.map((x) => x.id)];
describe("who must save, by the map", () => {
  it("those in it first; a monster nobody sees there isn't listed; the party always is", () => {
    expect(ids(byMap(mates, { inside: ["m:3", "never"], seen: ["m:1", "m:3", "never"] }))).toEqual([["m:3", "never"], ["m:1", "mauros"]]);
    expect(ids(byMap(mates, { seen: ["m:1"] }))).toEqual([[], ["m:1", "never", "mauros"]]);
  });
  it("with no map, everyone, as before", () => {
    expect(ids(byMap(mates, undefined))).toEqual([[], mates.map((m) => m.id)]);
  });
});

/** What a backup of a scene holds, beside its pictures. */
import { z } from "zod";
import { AREAS_MAX, Area } from "./areas";
import { SHAPES_MAX, Shape } from "./fog";
import { ZONES_MAX, Zone } from "./ground";
import { LIGHTS_MAX, Light } from "./lights";
import { Sight } from "./live";
import { Grid, Name, NewMap, TOKENS_MAX, TokenData, levelsOf, tilesAt, type TileOf } from "./table";
import { WALLS_MAX, Wall } from "./walls";

export const FORMAT = "tabletop-scene";
export const Backup = z.object({
  format: z.literal(FORMAT),
  version: z.literal(1),
  name: Name,
  map: z.object({ width: z.number(), height: z.number() }).refine((m) => NewMap.safeParse({ name: "x", ...m }).success, "The map is too big."),
  grid: Grid,
  sight: Sight,
  /** `who`: the name shown, for when its character isn't there to ask. */
  tokens: z.array(TokenData.extend({ who: z.string().max(200) })).max(TOKENS_MAX),
  walls: z.array(Wall).max(WALLS_MAX),
  lights: z.array(Light).max(LIGHTS_MAX),
  /** Older ones have none. */
  ground: z.array(Zone).max(ZONES_MAX).default([]),
  /** E7: areas that stay where they are (a hazard, a trap: set again, noticed by nobody). Older ones have none. */
  areas: z.array(Area).max(AREAS_MAX).default([]),
  cover: z.object({ on: z.boolean(), shapes: z.array(Shape).max(SHAPES_MAX) }),
});
export type Backup = z.infer<typeof Backup>;

export const tileName = (t: TileOf) => `map/${t.z}/${t.x}_${t.y}.webp`;
export const imageName = (id: string) => `tokens/${id}.webp`;
export function allTiles(map: { width: number; height: number }): TileOf[] {
  const out: TileOf[] = [];
  for (let z = 0; z < levelsOf(map.width, map.height); z++) {
    const at = tilesAt(map.width, map.height, z);
    for (let y = 0; y < at.down; y++) for (let x = 0; x < at.across; x++) out.push({ z, x, y });
  }
  return out;
}
/** A file's or folder's name that any computer keeps. */
export const safeName = (s: string) => s.replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 60) || "Scene";
/** The folders of a backup that hold a scene: "" when there's one alone, at the top. */
export const scenesIn = (names: Iterable<string>) => [...names].flatMap((n) => (/(^|\/)scene\.json$/.test(n) && !n.startsWith("__MACOSX/") ? [n.slice(0, -"scene.json".length)] : [])).sort((a, b) => a.localeCompare(b));

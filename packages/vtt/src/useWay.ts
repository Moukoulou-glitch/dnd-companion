import { useEffect, type RefObject } from "react";
import type { MapView } from "./MapView";
import { colourOf } from "./MoveBar";
import type { SeenArea } from "./shared/areas";
import { halvedBy, type Standing } from "./shared/auras";
import { over, type Land } from "./shared/ground";
import { budget, count, inFeet, roughOf, stopOn, warnings, type Body, type Counted, type Way } from "./shared/movement";
import type { Diagonals } from "./shared/measure";
import type { Grid } from "./shared/table";

interface Mover {
  id: string;
  x: number;
  y: number;
  size: number;
  height?: number | undefined;
  ground?: number | undefined;
}
/** What the one whose turn it is has walked so far, and that on the map while it's moved. None: nothing to count. */
export function useWay(view: RefObject<MapView | undefined>, scene: string | undefined, who: Mover | undefined, way: Way | undefined, grid: Grid | undefined, diagonals: Diagonals, speeds: Record<string, number> | undefined, areas: readonly SeenArea[], bodies: readonly Body[], land: Land, /** Everyone there, with what surrounds them. */ carried: readonly Standing[], /** Its feet said all the time, not only on its way. */ always = false): Counted {
  const stops = way?.stops ?? (who ? [{ x: who.x, y: who.y, ...(who.height ? { height: who.height } : {}), ...(who.ground ? { ground: who.ground } : {}) }] : []);
  const { feet } = land;
  const halved = who && grid ? halvedBy(carried, who.id, grid, diagonals) : undefined;
  const rough = roughOf(areas, grid?.size ?? 100, (id) => bodies.find((t) => t.id === id), feet);
  const others = bodies.filter((b) => b.id !== who?.id);
  const own = bodies.find((b) => b.id === who?.id);
  const of = (all: typeof stops) => (grid && all.length ? count(grid, diagonals, { stops: all }, who?.size ?? 1, speeds, rough, others, own?.side, own?.shares, { land, halved }) : { legs: [], through: [], ends: [], leaves: [], spent: 0, rough: 0, slow: 0, halved: 0 });
  useEffect(() => {
    view.current?.setWay(
      who && {
        token: who.id,
        stops,
        always,
        says: (to) => {
          const next = stopOn({ ...who }, to ?? who, feet, who.size);
          const c = of(to ? [...stops, { ...next, ...(way?.how ? { how: way.how } : {}) }] : stops);
          const b = budget(way, c.spent, speeds, over(next) > 0);
          return { text: inFeet(c.spent, b), color: colourOf(b), warns: warnings(c, way?.calm).map((w) => w.short) };
        },
      },
    );
  }, [scene, JSON.stringify([who?.id, who?.size, who?.height, stops, way, grid, diagonals, speeds, always]), areas, bodies, land, carried]);
  return of(stops);
}

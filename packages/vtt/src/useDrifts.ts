import { useEffect, type RefObject } from "react";
import type { MapView } from "./MapView";
import type { Drifting } from "./DriftBar";
import { OK, OVER } from "./MoveBar";
import { stopOn, drifted, type Way } from "./shared/movement";
import type { Feet } from "./shared/ground";
import type { Diagonals } from "./shared/measure";
import type { Grid } from "./shared/table";

interface Thing {
  id: string;
  name: string;
  x: number;
  y: number;
  size: number;
  height?: number | undefined;
  ground?: number | undefined;
  floats?: number | undefined;
}
/** What the one whose turn it is sends about: how far each has gone, said beside its way on the map. */
export function useDrifts(view: RefObject<MapView | undefined>, scene: string | undefined, things: readonly Thing[], ways: Readonly<Record<string, Way>>, grid: Grid | undefined, diagonals: Diagonals, feet: Feet, by: (t: Thing) => string | undefined = () => undefined): Drifting[] {
  const all = grid ? things.map((t) => ({ t, way: ways[t.id], spent: Math.round(drifted(ways[t.id], t.floats ?? 0, grid, diagonals, t.size)) })) : [];
  useEffect(() => {
    view.current?.setDrifts(
      all.map(({ t, way }) => {
        const stops = way?.stops ?? [{ x: t.x, y: t.y, ...(t.height ? { height: t.height } : {}), ...(t.ground ? { ground: t.ground } : {}) }];
        return {
          token: t.id,
          stops,
          says: (to) => {
            const spent = Math.round(drifted({ stops: to ? [...stops, stopOn({ ...t }, to, feet, t.size)] : stops }, t.floats ?? 0, grid!, diagonals, t.size));
            return { text: `${spent} of ${t.floats ?? 0} ft`, color: spent > (t.floats ?? 0) ? OVER : OK, warns: [] };
          },
        };
      }),
    );
  }, [scene, JSON.stringify([things.map((t) => [t.id, t.x, t.y, t.height, t.size]), things.map((t) => ways[t.id]), grid, diagonals])]);
  return all.map(({ t, way, spent }) => ({ id: t.id, name: t.name, drift: { feet: t.floats ?? 0, ...(by(t) ? { by: by(t)! } : {}) }, spent, moved: (way?.stops.length ?? 0) > 1 }));
}

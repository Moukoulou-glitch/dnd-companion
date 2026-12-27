import { useEffect, useRef, useState, type RefObject } from "react";
import type { MapView } from "./MapView";
import { RulerTool } from "./RulerTool";
import type { FromRoom, ToRoom } from "./shared/live";
import { measure, type Diagonals, type Ruler } from "./shared/measure";
import type { Grid } from "./shared/table";

/** The ruler in someone's hand, and what the others measure. `scene`: another one, and it's all put away. */
export function useRuler(view: RefObject<MapView | undefined>, scene: string | undefined, grid: Grid | undefined, say: (m: ToRoom) => unknown) {
  const [on, setOn] = useState(false);
  const [diagonals, setDiagonals] = useState<Diagonals>("five");
  const [range, setRange] = useState<number>();
  const [shared, setShared] = useState(false);
  const [ruler, setRuler] = useState<Ruler>();
  const [tool] = useState(
    () =>
      new RulerTool({
        token: (x, y) => view.current?.standing(x, y),
        changed: (r) => {
          view.current?.setRuler("", r);
          setRuler(r);
        },
      }),
  );
  useEffect(() => {
    Object.assign(tool, { grid: grid ?? tool.grid, diagonals, range });
    view.current?.setDiagonals(diagonals);
    tool.tell();
  }, [tool, JSON.stringify(grid), diagonals, range, scene]);
  useEffect(() => {
    tool.clear();
    view.current?.setRuler(undefined);
  }, [scene, on]);
  // To the others at most every tenth of a second, and always the last of it.
  const told = useRef({ text: "null", at: 0 });
  const latest = useRef(say);
  latest.current = say;
  useEffect(() => {
    const out = on && shared && ruler ? ruler : null;
    const text = JSON.stringify(out);
    if (text === told.current.text) return;
    const go = () => {
      told.current = { text, at: performance.now() };
      latest.current({ type: "ruler", ruler: out });
    };
    const t = setTimeout(go, Math.max(0, 100 - (performance.now() - told.current.at)));
    return () => clearTimeout(t);
  }, [on, shared, ruler]);
  return {
    on,
    setOn,
    tool,
    diagonals,
    setDiagonals,
    range,
    setRange,
    shared,
    setShared,
    ruler,
    measured: ruler && ruler.spots.length > 1 && grid ? { ...measure(grid, diagonals, ruler.spots), straight: measure(grid, "true", [ruler.spots[0]!, ruler.spots.at(-1)!]).total } : undefined,
    clear: () => tool.clear(),
    /** What the room says of others' rulers, and of how squares are counted. */
    heard: (m: FromRoom) => {
      if (m.type === "ruler") view.current?.setRuler(m.by, m.ruler ?? undefined);
      else if (m.type === "table" || m.type === "dm") setDiagonals(m.diagonals);
    },
  };
}
export type RulerHand = ReturnType<typeof useRuler>;
/** M, in any alphabet: the ruler, in hand or put away. */
export function useRulerKey(host: RefObject<HTMLElement>, toggle: () => void) {
  const go = useRef(toggle);
  go.current = toggle;
  useEffect(() => {
    const el = host.current;
    const key = (e: KeyboardEvent) => {
      if (e.code !== "KeyM" || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      e.preventDefault();
      go.current();
    };
    el?.addEventListener("keydown", key);
    return () => el?.removeEventListener("keydown", key);
  }, []);
}

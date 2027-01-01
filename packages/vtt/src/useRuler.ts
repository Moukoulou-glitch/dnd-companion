import { useEffect, useRef, useState, type RefObject } from "react";
import type { MapView } from "./MapView";
import { RulerTool } from "./RulerTool";
import type { FromRoom, ToRoom } from "./shared/live";
import { beneath, measure, type Diagonals, type Ruler, type Spot } from "./shared/measure";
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
        feet: (x, y) => view.current?.feet(x, y) ?? 0,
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
  /** Where it starts and ends, when several stand there: who they are, and which one it's from or to. */
  const [picked, setPicked] = useState<{ first?: string; last?: string }>({});
  const end = (s: Spot | undefined, which: "first" | "last") => {
    const all = s?.size === undefined ? [] : (view.current?.allAt(s.x, s.y) ?? []);
    return all.length > 1 ? { all, of: [...all].sort((a, b) => Number(b.id === picked[which]) - Number(a.id === picked[which])).find((t) => t.x === s!.x && t.y === s!.y && t.size === s!.size && (t.height ?? 0) === (s!.height ?? 0))?.id } : undefined;
  };
  const still = on && !!ruler && tool.still;
  const ends = still ? { first: end(ruler.spots[0], "first"), last: ruler.spots.length > 1 ? end(ruler.spots.at(-1), "last") : undefined } : {};
  return {
    ends,
    swap: (which: "first" | "last", { id, x, y, size, height, ground }: Spot & { id: string }) => {
      setPicked((was) => ({ ...was, [which]: id }));
      tool.swap(which, { x, y, ...(size === undefined ? {} : { size }), ...(height ? { height } : {}), ...((height ?? 0) === (ground ?? 0) ? {} : { ground: ground ?? 0 }) });
    },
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
    measured: ruler && ruler.spots.length > 1 && grid ? { ...measure(grid, diagonals, ruler.spots), straight: measure(grid, "true", [ruler.spots[0]!, ruler.spots.at(-1)!]).total, beneath: beneath(grid, diagonals, ruler.spots), from: view.current?.nameAt(ruler.spots[0]!), to: view.current?.nameAt(ruler.spots.at(-1)!) } : undefined,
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

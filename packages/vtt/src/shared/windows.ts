/** The companion's windows over the map: which are open, and where. Kept nowhere but in this page. */
import { isThing, ownerOf } from "@dnd/vtt-contract";
export interface Win {
  /** Its own, whatever it's opened on. */
  id: string;
  /** What it's open on, as the companion reads it from its address. */
  of: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Made small: only its name, to bring it back. */
  small?: boolean;
  /** The higher, the more in front. */
  z: number;
}
export interface Room {
  w: number;
  h: number;
}
/** What one's open on that was made ready before it was needed: out of sight, and nobody's yet. */
export const WARM = "warm";
/** Each is the companion running once more: past these, the one longest behind closes. */
export const WINDOWS_MAX = 5;
export const [LEAST_W, LEAST_H] = [300, 240];
/** Of its bar, so much stays on the screen: it can always be taken hold of. */
const EDGE = 80;
export const BAR = 44;
const top = (all: readonly Win[]) => Math.max(0, ...all.map((w) => w.z));

/** Inside what there is of the screen. */
export function fitted(w: Win, room: Room): Win {
  const [wide, high] = [Math.max(LEAST_W, Math.min(w.w, room.w - 16)), Math.max(LEAST_H, Math.min(w.h, room.h - 16))];
  return { ...w, w: wide, h: high, x: Math.max(EDGE - wide, Math.min(room.w - EDGE, w.x)), y: Math.max(0, Math.min(room.h - BAR, w.y)) };
}
/** Those in use. */
export const used = (all: readonly Win[]) => all.filter((w) => w.of !== WARM);
/** With one made ready, if there isn't one and there's room for it. */
export const warmed = (all: readonly Win[], id: string): Win[] => (all.some((w) => w.of === WARM) || used(all).length >= WINDOWS_MAX ? [...all] : [...all, { id, of: WARM, title: "", x: 0, y: 0, w: LEAST_W, h: LEAST_H, z: 0 }]);
/** One more, or the one that's open on it already, in front. */
export function opened(all: readonly Win[], of: string, title: string, size: { w: number; h: number }, room: Room, id: string): Win[] {
  const z = top(all) + 1;
  if (all.some((w) => w.of === of)) return all.map((w) => (w.of === of ? { ...w, title, small: false, z } : w));
  const now = used(all);
  const last = now.length < WINDOWS_MAX ? undefined : now.find((w) => w.z === Math.min(...now.map((x) => x.z)));
  const kept = all.filter((w) => w !== last);
  // Beside the combat's list, each a step on from the one before.
  const step = (used(kept).length % 6) * 36;
  const ready = kept.find((w) => w.of === WARM);
  const made = fitted({ id: ready?.id ?? id, of, title, x: 320 + step, y: 70 + step, ...size, z }, room);
  // The one made ready stays where it is among them: moved in the page, it would load anew.
  return ready ? kept.map((w) => (w === ready ? made : w)) : [...kept, made];
}
export const changed = (all: readonly Win[], of: string, c: Partial<Win>, room: Room): Win[] => all.map((w) => (w.of === of ? fitted({ ...w, ...c }, room) : w));
export const front = (all: readonly Win[], of: string): Win[] => (all.find((w) => w.of === of)?.z === top(all) ? [...all] : all.map((w) => (w.of === of ? { ...w, z: top(all) + 1 } : w)));

/** What the companion opens for a token: its sheet, its place in the combat, or its stat block (none: there's nothing). */
export function sheetOf(t: { character?: string | null | undefined; monster?: string | null | undefined; creature?: string | undefined }, fight: { id: string; order: readonly { key: string; creature?: string | undefined }[] } | null): { of: string; what: "Sheet" | "Stat block" } | undefined {
  if (t.character) return { of: `character:${isThing(t.character) ? ownerOf(t.character) : t.character}`, what: "Sheet" };
  const its = fight?.order.find((f) => f.key === t.monster);
  if (fight && its) return { of: `monster:${fight.id}:${its.key}`, what: "Stat block" };
  return t.creature ? { of: `creature:${t.creature}`, what: "Stat block" } : undefined;
}

/** How high eyes, bodies, lamps and low walls are, in feet; on a map, in its pixels. */
import { FEET_A_SQUARE } from "./lights";

/** What "Low" means, when nobody says otherwise: a fence, a hedge, a parapet. */
export const LOW_FEET = 4;
/** A lamp set down hangs or stands about here. */
export const LAMP_FEET = 6;
/** One that's carried, over the ground its bearer stands on. */
const HELD_FEET = 4;
/** A door's frame: seen over whatever is lower. */
export const DOOR_FEET = 7;
/** Flat on the ground. */
const LYING_FEET = 1.5;
/** By squares across: Tiny, Small or Medium, Large, Huge, Gargantuan. Its eyes are at its top, or near enough. */
export const MAN_FEET = 5.5;
const tall = (size: number) => (size < 1 ? 1.5 : size < 2 ? MAN_FEET : size < 3 ? 9 : size < 4 ? 15 : 25);
export const feetToPx = (feet: number, cell: number) => (feet / FEET_A_SQUARE) * cell;

export interface Standing {
  size: number;
  height?: number | undefined;
  prone?: boolean | undefined;
  /** How high the ground is beneath it. */
  ground?: number | undefined;
}
/** A body on a map: the ground it's on (or the air it's in), and its top, where its eyes are. */
export interface Stature {
  up: number;
  top: number;
  /** Over the ground beneath it: what that takes from how far it sees along it. */
  over: number;
  /** Squares across, when it's a creature: it hides nothing of what it stands on from itself. */
  size?: number | undefined;
}
export function statureOf(t: Standing, cell: number): Stature {
  const up = t.height ?? 0;
  const body = t.prone ? Math.min(LYING_FEET, tall(t.size)) : tall(t.size);
  // However low, its eyes are a little over its own ground.
  return { size: t.size, over: feetToPx(up - (t.ground ?? 0), cell), up: feetToPx(up, cell), top: feetToPx(Math.max((t.ground ?? 0) + 0.5, up + body), cell) };
}
export const lampHeld = (t: Standing, cell: number) => ({ over: feetToPx((t.height ?? 0) - (t.ground ?? 0), cell), up: feetToPx(t.height ?? 0, cell), high: feetToPx(Math.max((t.ground ?? 0) + 0.5, (t.height ?? 0) + Math.min(HELD_FEET, tall(t.size))), cell) });
/** One set down (`ground`: how high it is there): only what's over the usual height takes from how far it reaches along the ground. */
export const lampSet = (height: number | undefined, cell: number, ground = 0) => {
  const high = height ?? ground + LAMP_FEET;
  const over = Math.max(0, high - ground - LAMP_FEET);
  return { over: feetToPx(over, cell), up: feetToPx(ground + over, cell), high: feetToPx(Math.max(ground + 0.5, high), cell) };
};
/** How far along the ground something reaches that's so high over it. */
export const along = (reach: number, up: number) => (!up ? reach : reach > Math.abs(up) ? Math.sqrt(reach * reach - up * up) : 0);
export const isProne = (conditions: readonly string[] | undefined) => !!conditions?.some((c) => /^prone\b/i.test(c));

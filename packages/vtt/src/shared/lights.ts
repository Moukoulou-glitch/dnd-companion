/** Light, by the 2014 rules: bright, then dim, then none. Distances in feet, a square being five. */
import { z } from "zod";

export const FEET_A_SQUARE = 5;
export const LIGHTS_MAX = 200;
const Feet = z.number().int().min(0).max(300);
/** What gives light: how far bright, and how much further dim. */
export const Glow = z.object({ bright: Feet, dim: Feet, color: z.string().regex(/^#[0-9a-f]{6}$/), effect: z.enum(["steady", "flame", "pulse"]), /** How wide it shines, in degrees (none: all round), and which way its middle points: 0 is up the map, then clockwise. */ angle: z.number().int().min(5).max(360).optional(), direction: z.number().min(0).max(360).optional(), /** Its colour whole: a red one turns what it falls on red. */ vivid: z.boolean().optional(), /** Not a light but its opposite, as far as `bright`: magical darkness. */ darkness: z.boolean().optional() }).strict();
export type Glow = z.infer<typeof Glow>;
/** As far as a map reaches (table.ts, MAP_SIDE), and some. */
const At = z.number().min(-16_384).max(32_768);
export const Light = Glow.extend({ id: z.string().uuid(), x: At, y: At, off: z.boolean().optional(), /** Feet over the ground (none: about a man's height). */ height: z.number().int().min(0).max(1000).optional() }).strict();
export type Light = z.infer<typeof Light>;
export const Lights = z.object({ edition: z.number().int(), lights: z.array(Light) });
export type Lights = z.infer<typeof Lights>;
export const LightsChange = z.object({ remove: z.array(z.string().uuid()).max(LIGHTS_MAX), put: z.array(Light).max(LIGHTS_MAX) }).strict();
export type LightsChange = z.infer<typeof LightsChange>;

/** How light it is where nothing else gives any. */
export const Ambient = z.enum(["day", "dusk", "dark"]);
export type Ambient = z.infer<typeof Ambient>;

/** What's usually carried or set down (PHB; the candle, lamp, lanterns, torch, and the Light and Daylight spells). */
export const KINDS: readonly { name: string; glow: Glow }[] = [
  { name: "Torch", glow: { bright: 20, dim: 20, color: "#ffb469", effect: "flame" } },
  { name: "Candle", glow: { bright: 5, dim: 5, color: "#ffc27a", effect: "flame" } },
  { name: "Lamp", glow: { bright: 15, dim: 30, color: "#ffc98a", effect: "flame" } },
  { name: "Hooded lantern", glow: { bright: 30, dim: 30, color: "#ffd097", effect: "flame" } },
  { name: "Bullseye lantern", glow: { bright: 60, dim: 60, color: "#ffd097", effect: "flame", angle: 53, direction: 0 } },
  { name: "Light cantrip", glow: { bright: 20, dim: 20, color: "#f4f1e6", effect: "steady" } },
  { name: "Daylight spell", glow: { bright: 60, dim: 60, color: "#fffdf2", effect: "steady" } },
  { name: "Darkness spell", glow: { bright: 15, dim: 0, color: "#8a63c9", effect: "steady", darkness: true } },
  { name: "Magic glow", glow: { bright: 10, dim: 20, color: "#7fb6ff", effect: "pulse" } },
];
export const kindOf = (g: Glow) => KINDS.find((k) => k.glow.bright === g.bright && k.glow.dim === g.dim && k.glow.color === g.color && k.glow.effect === g.effect && (k.glow.angle ?? 360) === (g.angle ?? 360) && !g.vivid && !k.glow.darkness === !g.darkness)?.name;
/** The part of a light that says how it shines, without where. */
export const glowOf = ({ bright, dim, color, effect, angle, direction, vivid, darkness }: { [K in keyof Glow]: Glow[K] | undefined } & Pick<Glow, "bright" | "dim" | "color" | "effect">): Glow => ({ bright, dim, color, effect, ...(angle !== undefined ? { angle } : {}), ...(direction !== undefined ? { direction } : {}), ...(vivid ? { vivid } : {}), ...(darkness ? { darkness } : {}) });
/** Which way one place lies from another, as a light's direction. */
export const towards = (from: { x: number; y: number }, to: { x: number; y: number }) => (Math.round((Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI) + 450) % 360;

/** A distance on a map, from the middle of what's `size` squares across to the far side of the last square it reaches. */
export const reach = (feet: number, cell: number, size = 1) => (feet > 0 ? (feet / FEET_A_SQUARE + size / 2) * cell : 0);

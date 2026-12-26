/** What travels over a room's socket. Built for each person: what they may not see isn't in it, not marked as hidden. */
import { z } from "zod";
import { Grid, MAP_SIDE, SIZES, SceneMap, Token } from "./table";

/** A page from before a change here is told to reload, instead of guessing. */
export const LIVE_VERSION = 2;
/** Why the room closed the socket (WebSocket codes of our own). */
export const CLOSED = { noAccess: 4003, reload: 4009, tooMany: 4029, checkAgain: 4001 } as const;

const At = z.number().min(-MAP_SIDE).max(2 * MAP_SIDE);
const Id = z.string().max(100);
/** A character's hit points and the like, worked out in the DM's browser. */
export const Vitals = z.object({
  hp: z.number().int().min(-10_000).max(100_000),
  max: z.number().int().min(0).max(100_000),
  temp: z.number().int().min(0).max(100_000),
  ac: z.number().int().min(0).max(1000),
  conditions: z.array(z.string().max(60)).max(40),
  /** How many squares it takes across, as it is now. */
  size: z.number().refine((n) => (SIZES as readonly number[]).includes(n)).optional(),
});
export type Vitals = z.infer<typeof Vitals>;

export const ToRoom = z.discriminatedUnion("type", [
  /** Being dragged: shown to the others, kept nowhere. */
  z.object({ type: z.literal("drag"), token: Id, x: At, y: At }).strict(),
  z.object({ type: z.literal("move"), token: Id, x: At, y: At }).strict(),
  /** The DM's: the scene open on their screen (none: the campaign's page). */
  z.object({ type: z.literal("look"), scene: Id.nullable() }).strict(),
  /** The DM's: the numbers that changed. */
  z.object({ type: z.literal("numbers"), of: z.record(Id, Vitals) }).strict(),
  /** Still here: the room checks again that this person may be. */
  z.object({ type: z.literal("here") }).strict(),
]);
export type ToRoom = z.infer<typeof ToRoom>;

/** A token as a player gets it: no character's id, no word on who else is hidden. */
export const SeenToken = Token.pick({ id: true, x: true, y: true, size: true, rotation: true, image: true, color: true, shape: true }).extend({ name: z.string(), mine: z.boolean(), vitals: Vitals.optional() });
export type SeenToken = z.infer<typeof SeenToken>;
/** Not its name: "Ambush at the mill" tells too much. */
export const SeenScene = z.object({ id: z.string(), map: SceneMap, grid: Grid, /** What of it is open (fog.ts); none: all of it. */ cover: z.string().nullable() });
export type SeenScene = z.infer<typeof SeenScene>;

export const FromRoom = z.discriminatedUnion("type", [
  /** A player's whole view. */
  z.object({ type: z.literal("table"), scene: SeenScene.nullable(), tokens: z.array(SeenToken) }),
  /** The DM's: the open scene's tokens, which scene the players see, who's at the table. */
  z.object({ type: z.literal("dm"), scene: z.string().nullable(), tokens: z.array(Token), shown: z.string().nullable(), here: z.array(z.string()), /** The open scene's cover, by its edition. */ cover: z.number(), /** Its walls, by theirs. */ walls: z.number().default(0) }),
  /** The DM's: a character was saved in the companion just now. */
  z.object({ type: z.literal("saved") }),
  z.object({ type: z.literal("drag"), token: z.string(), x: z.number(), y: z.number() }),
]);
export type FromRoom = z.infer<typeof FromRoom>;

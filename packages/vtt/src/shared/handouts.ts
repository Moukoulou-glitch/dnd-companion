/** What the DM shows the players beside the map: pictures, letters, or both. The same for the DM's page, the players' and the room. */
import { z } from "zod";

export const HANDOUTS_MAX = 200;
export const HANDOUT_NAME = 80;
export const HANDOUT_TEXT = 4000;
/** A picture's longest side, and its size as kept: a row of the room's database holds two million bytes. */
export const PICTURE_SIDE = 2400;
export const PICTURE_BYTES = 1_900_000;

export const Picture = z.object({ id: z.string().max(100), width: z.number().int().min(1).max(20_000), height: z.number().int().min(1).max(20_000) }).strict();
export type Picture = z.infer<typeof Picture>;
/** Who has it to look at: nobody but the DM, everyone (and the screen they share), or these characters' players. */
export const For = z.union([z.literal("all"), z.array(z.string().max(100)).min(1).max(100)]).nullable();
export type For = z.infer<typeof For>;
export const HandoutData = z.object({ name: z.string().trim().min(1).max(HANDOUT_NAME), text: z.string().max(HANDOUT_TEXT), picture: Picture.nullable(), to: For }).strict();
export type HandoutData = z.infer<typeof HandoutData>;
export const HandoutChange = HandoutData.partial().strict();
export type HandoutChange = z.infer<typeof HandoutChange>;
export const Handout = HandoutData.extend({ id: z.string() });
export type Handout = z.infer<typeof Handout>;
/** As a player gets it: not who else has it. */
export const SeenHandout = z.object({ id: z.string(), name: z.string(), text: z.string(), picture: Picture.nullable() });
export type SeenHandout = z.infer<typeof SeenHandout>;
/** The one before everyone's eyes now. `at`: when, so that the same one shown again opens again. */
export const Showing = z.object({ id: z.string(), at: z.number() });
export type Showing = z.infer<typeof Showing>;
export const PictureKept = z.object({ picture: z.string() });
/** Handouts in a backup: their pictures are files beside them, by id. */
export const HANDOUTS_FILE = "handouts/handouts.json";
export const pictureName = (id: string) => `handouts/${id}.webp`;
export const HandoutsBackup = z.object({ format: z.literal("tabletop-handouts"), version: z.literal(1), handouts: z.array(HandoutData.omit({ to: true })).max(HANDOUTS_MAX) });

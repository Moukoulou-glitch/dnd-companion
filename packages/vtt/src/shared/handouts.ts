/** What the DM shows the players beside the map: pictures, letters, or both. The same for the DM's page, the players' and the room. */
import { z } from "zod";
import { DocIn, docOf, type Doc } from "./doc";

export const HANDOUTS_MAX = 1000;
export const FOLDERS_MAX = 200;
export const FOLDER_NAME = 60;
export const TAGS_MAX = 12;
export const TRASH_DAYS = 30;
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
const Id = z.string().max(100);
const Tag = z.string().trim().min(1).max(30);
/** How it's filed: the DM's alone. `template`: it's copied to make others. */
const Filing = z.object({ folder: Id.nullable(), tags: z.array(Tag).max(TAGS_MAX), starred: z.boolean(), template: z.boolean() });
export const NewHandout = HandoutData.omit({ text: true }).merge(Filing.partial()).extend({ doc: DocIn.optional(), secret: DocIn.optional() }).strict();
export type NewHandout = { name: string; picture: Picture | null; to: For; folder?: string | null; tags?: string[]; starred?: boolean; template?: boolean; doc?: Doc; secret?: Doc };
/** `trashed`: into the trash, or out of it. Its words are saved apart. */
export const HandoutChange = HandoutData.omit({ text: true }).merge(Filing).extend({ trashed: z.boolean() }).partial().strict();
export type HandoutChange = z.infer<typeof HandoutChange>;
/** In the DM's lists, without its words. `edition`: goes up each time they're saved. `secret`: it has notes for the DM alone. */
export const Handout = Filing.extend({ id: z.string(), name: z.string(), picture: Picture.nullable(), to: For, edition: z.number(), edited: z.number(), trashed: z.number().nullable(), words: z.boolean(), secret: z.boolean(), /** The pages it links to, from its secret notes too. */ links: z.array(z.string()) });
export type Handout = z.infer<typeof Handout>;
/** As a player gets it: not who else has it, where it's filed, nor that there's more to it. */
export const SeenHandout = z.object({ id: z.string(), name: z.string(), picture: Picture.nullable(), words: z.boolean(), edition: z.number(), /** When it was given out. */ given: z.number(), /** Those of theirs it links to. */ links: z.array(z.string()) }).strict();
export type SeenHandout = z.infer<typeof SeenHandout>;
export const Folder = z.object({ id: z.string(), name: z.string(), parent: z.string().nullable() });
export type Folder = z.infer<typeof Folder>;
export const NewFolder = z.object({ name: z.string().trim().min(1).max(FOLDER_NAME), parent: Id.nullable() }).strict();
export type NewFolder = z.infer<typeof NewFolder>;
export const FolderChange = NewFolder.partial().strict();
export type FolderChange = z.infer<typeof FolderChange>;
/** Where what's in a folder goes as it's deleted. */
export const Contents = z.enum(["up", "trash"]);
export type Contents = z.infer<typeof Contents>;
/** Its words: the DM's with the secret notes, a player's without (and without a word that there are any). */
export const SeenPage = z.object({ edition: z.number(), doc: DocIn }).strict();
export type SeenPage = { edition: number; doc: Doc };
export const Page = SeenPage.extend({ secret: DocIn }).strict();
export type Page = SeenPage & { secret: Doc };
/** `edition`: the one it was written over. */
export const PageSave = z.object({ edition: z.number().int().min(0), doc: DocIn.optional(), secret: DocIn.optional() }).strict();
export type PageSave = { edition: number; doc?: Doc; secret?: Doc };
export const Hits = z.object({ hits: z.array(z.object({ id: z.string(), where: z.enum(["name", "tag", "words", "secret"]), bit: z.string() })) });
export type Hit = z.infer<typeof Hits>["hits"][number];
export const SEARCH_LENGTH = 100;
/** A player's own page: theirs to write, and the DM's to read. */
export const NOTES_MAX = 200;
/** `by` (the DM's lists alone): whose it is, by their characters. */
export const Note = z.object({ id: z.string(), name: z.string(), edition: z.number(), edited: z.number(), words: z.boolean(), links: z.array(z.string()), trashed: z.number().nullable(), by: z.string().optional() });
export type Note = z.infer<typeof Note>;
export const NewNote = z.object({ name: z.string().trim().min(1).max(HANDOUT_NAME) }).strict();
export const NoteChange = z.object({ name: z.string().trim().min(1).max(HANDOUT_NAME), trashed: z.boolean() }).partial().strict();
export type NoteChange = z.infer<typeof NoteChange>;
export const NoteSave = PageSave.omit({ secret: true }).required().strict();
export type NoteSave = { edition: number; doc: Doc };
/** One in a backup. `who`: its player's sign-in. */
export const NoteKept = z.object({ id: z.string().regex(/^[0-9a-f-]{36}$/), who: z.string().min(1).max(320), by: z.string().max(1000), name: z.string().trim().min(1).max(HANDOUT_NAME), doc: DocIn, edited: z.number().int().min(0) }).strict();
export type NoteKept = { id: string; who: string; by: string; name: string; doc: Doc; edited: number };
export const NOTES_FILE = "notes/notes.json";
export const NotesBackup = z.object({ format: z.literal("tabletop-notes"), version: z.literal(1), notes: z.array(NoteKept) });
/** The one before everyone's eyes now. `at`: when, so that the same one shown again opens again. */
export const Showing = z.object({ id: z.string(), at: z.number() });
export type Showing = z.infer<typeof Showing>;
export const PictureKept = z.object({ picture: z.string() });
/** Handouts in a backup: their pictures are files beside them, by id. */
export const HANDOUTS_FILE = "handouts/handouts.json";
export const pictureName = (id: string) => `handouts/${id}.webp`;
const Before = z.object({ format: z.literal("tabletop-handouts"), version: z.literal(1), handouts: z.array(HandoutData.omit({ to: true })).max(HANDOUTS_MAX) });
/** `folder`: the names of those it's in, the outermost first. */
const Filed = NewHandout.omit({ to: true, folder: true }).extend({ /** What it was called by links, when it was kept. */ id: Id.optional(),  folder: z.array(z.string().trim().min(1).max(FOLDER_NAME)).max(20) });
export type Filed = Omit<NewHandout, "to" | "folder"> & { id?: string; folder: string[] };
const Now = z.object({ format: z.literal("tabletop-handouts"), version: z.literal(2), handouts: z.array(Filed).max(HANDOUTS_MAX) });
/** Those of before the journal (plain words) are read too. */
export const HandoutsBackup = z.union([Now, Before.transform((b) => ({ ...b, version: 2 as const, handouts: b.handouts.map(({ text, ...h }): Filed => ({ ...h, folder: [], doc: docOf(text) })) }))]);
export interface HandoutsKept {
  format: "tabletop-handouts";
  version: 2;
  handouts: Filed[];
}

/** The names of the folders it's in, the outermost first. */
export function pathOf(folder: string | null, all: readonly Folder[]): string[] {
  const out: string[] = [];
  for (let f = all.find((x) => x.id === folder); f && out.length < 20; f = all.find((x) => x.id === f!.parent)) out.unshift(f.name);
  return out;
}
/** A folder and every one inside it. */
export function foldersIn(folder: string, all: readonly Folder[]): string[] {
  const out = [folder];
  for (let i = 0; i < out.length; i++) for (const f of all) if (f.parent === out[i] && !out.includes(f.id)) out.push(f.id);
  return out;
}

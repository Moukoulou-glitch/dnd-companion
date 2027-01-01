/** What travels over a room's socket. Built for each person: what they may not see isn't in it, not marked as hidden. */
import { Orbit, ORBITS_MAX } from "./circling";
import { Fx } from "./fx";
import { Fight, Landed } from "@dnd/vtt-contract";
import { z } from "zod";
import { Ambient } from "./lights";
import { Folder, SeenHandout, Handout, Note, Showing } from "./handouts";
import { Looked } from "./look";
import { SeenArea } from "./areas";
import { SeenZone } from "./ground";
import { Aura, Within } from "./auras";
import { Diagonals, Ruler } from "./measure";
import { Way, WayDo } from "./movement";
import { Kind, Turn } from "./turns";
import { Grid, Height, MAP_SIDE, SIZES, SceneMap, Token } from "./table";

/** A page from before a change here is told to reload, instead of guessing. */
export const LIVE_VERSION = 36;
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
  /** Can't be seen: a condition, or a spell that brings it. */
  invisible: z.boolean().optional(),
  /** How far each special sense reaches, in feet. */
  senses: z.record(z.string().max(40), z.number().min(0).max(100_000)).optional(),
  /** Its speeds now, in feet: walk, fly, swim, climb. */
  speeds: z.record(z.string().max(20), z.number().min(0).max(100_000)).optional(),
  /** In a combat: what's left of its turn. */
  turn: Turn.optional(),
  /** It may end its turn where others are. */
  shares: z.boolean().optional(),
  /** The conditions to show on its token: those a spell brings too, exhaustion with its level. */
  signs: z.array(z.string().max(60)).max(40).optional(),
  /** What goes round it: a dancing sword. */
  orbits: z.array(Orbit).max(ORBITS_MAX).optional(),
  /** What surrounds it. */
  auras: z.array(Aura).max(20).optional(),
});
export type Vitals = z.infer<typeof Vitals>;

export const ToRoom = z.discriminatedUnion("type", [
  /** Being dragged: shown to the others, kept nowhere. */
  z.object({ type: z.literal("drag"), token: Id, x: At, y: At }).strict(),
  z.object({ type: z.literal("move"), token: Id, x: At, y: At }).strict(),
  /** How high it is now, in feet. */
  z.object({ type: z.literal("height"), token: Id, height: Height }).strict(),
  /** What the one whose turn it is does about its movement. */
  z.object({ type: z.literal("way"), token: Id, act: WayDo }).strict(),
  /** An action, a bonus action or a reaction of their own character: used, or given back. The DM's browser writes it on the sheet. */
  z.object({ type: z.literal("use"), token: Id, kind: Kind, used: z.boolean() }).strict(),
  /** The DM's: the scene open on their screen (none: the campaign's page). */
  z.object({ type: z.literal("look"), scene: Id.nullable() }).strict(),
  /** The DM's: the numbers that changed. */
  z.object({ type: z.literal("numbers"), of: z.record(Id, Vitals) }).strict(),
  /** A door someone sees, opened or shut. */
  z.object({ type: z.literal("door"), door: Id, open: z.boolean() }).strict(),
  /** The shared screen's: whose eyes to see through now, by token; "all": the whole party's; none: as the DM set it, by turns. */
  z.object({ type: z.literal("eyes"), of: Id.nullable() }).strict(),
  /** What they're measuring, for the others to see (none: no longer): shown, kept nowhere. */
  z.object({ type: z.literal("ruler"), ruler: Ruler.nullable() }).strict(),
  /** "Look here", for a moment. `focus`: everyone's map goes there; the DM's alone. */
  /** E8, the DM's page: a character cast a spell just now, used something (`act`), or (with neither) was healed (`id`: its operation). */
  z.object({ type: z.literal("cast"), id: z.string().max(100), character: z.string().max(210), spell: z.string().max(100).optional(), act: z.string().max(100).optional() }).strict(),
  z.object({ type: z.literal("ping"), x: At, y: At, focus: z.literal(true).optional() }).strict(),
  /** Still here: the room checks again that this person may be. */
  z.object({ type: z.literal("here") }).strict(),
]);
export type ToRoom = z.infer<typeof ToRoom>;

export const Faint = z.enum(["invisible", "ethereal", "illusion", "hidden"]);
export type Faint = z.infer<typeof Faint>;
/**
 * The one screen the players share round a table: whose eyes it sees through. `turn`: in a combat, of whose turn it is.
 * `who`: otherwise; all of the party's, or one character's. `monsters`: on a monster's turn, the last character's
 * still, the monster's own (never one that's hidden), or as when there's no combat.
 */
export const Screen = z.object({ turn: z.boolean(), who: z.string().max(100), monsters: z.enum(["last", "own", "who"]) }).strict();
export type Screen = z.infer<typeof Screen>;
export const SCREEN: Screen = { turn: true, who: "all", monsters: "last" };
/** A token as a player gets it: no character's id, no word on who else is hidden. */
export const SeenToken = Token.pick({ id: true, x: true, y: true, size: true, rotation: true, image: true, color: true, shape: true, height: true }).extend({ name: z.string(), mine: z.boolean(), /** It only floats there (a Spiritual Weapon, a Moonbeam): how many feet its caster moves it at a time. */ floats: z.number().optional(), /** How high the ground is beneath it. */ ground: z.number().optional(), vitals: Vitals.optional(), /** Not quite there to those who see it: why. */ faint: Faint.optional(), /** A character's: it may end its turn where others are. */ shares: z.boolean().optional(), /** Their own, or a companion of theirs: what opens as its sheet. */ sheet: z.string().max(320).optional(), /** What a spell left on a monster, for all to see: Guiding Bolt's light. */ clings: z.array(z.string().max(60)).max(40).optional(), /** What surrounds it, when they may see it. */ auras: z.array(Aura).optional(), /** The auras of those they see that it stands in, when they're for it. */ within: z.array(Within).optional() });
export type SeenToken = z.infer<typeof SeenToken>;
/** Not its name: "Ambush at the mill" tells too much. */
export const SeenScene = z.object({ id: z.string(), map: SceneMap, grid: Grid, /** What of it is open (fog.ts); none: all of it. */ cover: z.string().nullable(), /** What their characters see of it (look.ts); none: no eyes needed, all of it. */ sight: Looked.nullable(), memory: z.boolean() });
/** How a scene is seen. `shared`: what one of the party sees, all of them do. `memory`: where they've been stays, dim; otherwise it's black. `ambient`: how light it is. */
export const Sight = z.object({ on: z.boolean(), shared: z.boolean(), memory: z.boolean(), ambient: Ambient }).strict();
export type Sight = z.infer<typeof Sight>;
/** A door in sight. Whether it's locked is found out by trying. */
export const SeenDoor = z.object({ id: z.string(), ax: z.number(), ay: z.number(), bx: z.number(), by: z.number(), open: z.boolean() });
export type SeenDoor = z.infer<typeof SeenDoor>;
export type SeenScene = z.infer<typeof SeenScene>;

/** The combat as a player gets it, in the order of its turns: what the companion shows them, but for monsters whose token is hidden. */
export const SeenFight = z.object({
  round: z.number(),
  begun: z.boolean(),
  /** Whose turn it is, by place in `order` (none: not begun, or someone they aren't told of). */
  turn: z.number().nullable(),
  order: z.array(z.object({ name: z.string(), monster: z.boolean(), mine: z.boolean(), /** S1: beside a character; acting right after it; the tokens of its pack they see, when there are several. */ beside: z.boolean().optional(), after: z.boolean().optional(), pack: z.array(z.string()).optional(), init: z.number().nullable(), out: z.boolean().optional(), /** How hurt a monster looks. */ health: z.string().optional(), /** Its token, when it's on their screen. */ token: z.string().nullable(), /** The shared screen's alone: the token whose eyes it can see through (none: none on this map). */ eyes: z.string().nullable().optional() })),
});
export type SeenFight = z.infer<typeof SeenFight>;

export const FromRoom = z.discriminatedUnion("type", [
  /** A player's whole view. */
  z.object({ type: z.literal("table"), scene: SeenScene.nullable(), tokens: z.array(SeenToken), doors: z.array(SeenDoor), /** The shared screen's: whose eyes it sees through (none: everyone's). */ through: z.string().nullable().optional(), /** Whether that was picked on it. */ picked: z.boolean().optional(), /** The party's tokens on the map. */ party: z.array(z.object({ token: z.string(), name: z.string() })).optional(), /** How this campaign counts squares. */ diagonals: Diagonals.default("five"), /** Areas of effect the DM lets them see. */ areas: z.array(SeenArea).default([]), /** Whether movement is counted, and the ways of their own this turn, by token. */ counting: z.boolean().default(false), ways: z.record(Way).default({}) }),
  /** What someone else at the table measures, by their name. */
  z.object({ type: z.literal("ruler"), by: z.string(), ruler: Ruler.nullable() }),
  /** Someone points at the map. */
  /** E8: something happened, to be seen on the map. */
  z.object({ type: z.literal("fx"), fx: Fx }),
  z.object({ type: z.literal("ping"), by: z.string(), x: z.number(), y: z.number(), focus: z.boolean().optional() }),
  /** What they have to look at, and what's before them now. The DM's: all there is, and who has it. */
  z.object({ type: z.literal("handouts"), all: z.array(z.union([Handout, SeenHandout])), showing: Showing.nullable(), /** The DM's alone. */ folders: z.array(Folder).optional(), /** A player's own; the DM's: everyone's. */ notes: z.array(Note).optional() }),
  /** A player's: what of a scene they've seen so far (blocks.ts), told when there's more of it. */
  z.object({ type: z.literal("seen"), scene: z.string(), bits: z.string() }),
  /** The DM's: what a player has marked of their turn, to be written on the sheet. Told to one page of the DM's alone. */
  z.object({ type: z.literal("use"), character: z.string(), kind: Kind, used: z.boolean() }),
  /** A player's: how high the ground lies, where they know it; told when that changes. */
  z.object({ type: z.literal("ground"), scene: z.string(), zones: z.array(SeenZone) }),
  /** Nobody's there to write it: the DM has no scene open. */
  z.object({ type: z.literal("alone") }),
  /** The door they tried is locked. */
  z.object({ type: z.literal("locked") }),
  /** The DM's: the open scene's tokens, which scene the players see, who's at the table. */
  z.object({ type: z.literal("dm"), scene: z.string().nullable(), tokens: z.array(Token), shown: z.string().nullable(), here: z.array(z.string()), /** The open scene's cover, by its edition. */ cover: z.number(), /** Its walls, by theirs. */ walls: z.number().default(0), sight: Sight.default({ on: false, shared: false, memory: false, ambient: "day" }), /** Its lights, by their edition. */ lights: z.number().default(0), screen: Screen.default({ turn: true, who: "all", monsters: "last" }), diagonals: Diagonals.default("five"), /** Its areas of effect, by their edition. */ areas: z.number().default(0), /** Its heights of the ground, by theirs. */ ground: z.number().default(0), /** Whether movement is counted, and the ways this turn, by token. */ counting: z.boolean().default(false), ways: z.record(Way).default({}) }),
  /** A player's: the combat (none: no combat), told when it changes. */
  z.object({ type: z.literal("order"), fight: SeenFight.nullable() }),
  /** The DM's: the same, all of it. */
  z.object({ type: z.literal("fight"), fight: Fight.nullable() }),
  /** The DM's: a character was saved in the companion just now. */
  z.object({ type: z.literal("saved") }),
  /** The DM's: something was asked of someone in the companion, or answered. For its windows here. `landed`: it hit, or its save failed. */
  z.object({ type: z.literal("asked"), landed: Landed.optional() }),
  /** Fire touched someone, by a character's id or a monster's key: for the DM's page, which knows what catches. */
  z.object({ type: z.literal("burnt"), to: z.string().max(210), what: z.string().max(200), spell: z.string().max(100).optional() }),
  z.object({ type: z.literal("drag"), token: z.string(), x: z.number(), y: z.number() }),
]);
export type FromRoom = z.infer<typeof FromRoom>;

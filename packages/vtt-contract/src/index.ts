import { z } from "zod";

/**
 * The companion's private entry point for the tabletop (VttBridge). Adding a field keeps the version; taking one
 * away or changing it makes a new one, and the companion answers both until the tabletop has moved.
 */
export const CONTRACT_VERSION = 2;

/** Who someone is: decided by the companion's list of players, as in its own app. */
export const BridgeMe = z.object({ allowed: z.boolean(), admin: z.boolean() });
export type BridgeMe = z.infer<typeof BridgeMe>;

/** A campaign, by an id that stays the same. `characters`: how many are in it (0: its name isn't used any more). */
export const BridgeCampaign = z.object({ id: z.string(), name: z.string(), active: z.boolean(), characters: z.number().int() });
export type BridgeCampaign = z.infer<typeof BridgeCampaign>;

/** A character of a campaign, as every member may see it. */
export const BridgeCharacter = z.object({ id: z.string(), name: z.string(), mine: z.boolean(), version: z.number().int() });
export type BridgeCharacter = z.infer<typeof BridgeCharacter>;

/**
 * 2: the characters of a campaign that changed since a version the asker has, as the companion keeps them (a JSON
 * text: the starting snapshot and every change), for the DM only: their browser works out the numbers with the
 * companion's own rules. `versions`: every character's now. `more`: some didn't fit; ask again.
 */
export interface BridgeSaved {
  active: boolean;
  versions: Record<string, number>;
  changed: { id: string; name: string; version: number; data: string }[];
  more: boolean;
}
/** At most this much in one answer (one character always goes, whatever its size). */
export const SAVED_BYTES = 2_500_000;

export type BridgeError = "denied" | "not-found" | "refused";
export type BridgeResult<T> = { ok: true; value: T } | { ok: false; error: BridgeError };

/** 5a: someone in the DM's combat, as the DM sees them (no player's address, no stat block). A monster's numbers are the combat's. */
/** S1: one beside a character (summoned by them, or their companion), as its token knows it: the character's id and its own on the sheet. */
export const BESIDE_ID = /^[A-Za-z0-9_-]{1,100}(~[A-Za-z0-9_.:/-]{1,100})?$/;
export const besideId = (character: string, ref: string) => `${character}~${ref}`;
/** Whose it is: the character itself, or the one it's beside. */
export const ownerOf = (id: string) => id.split("~", 1)[0]!;
/** Which one of those beside its character (none: the character itself). */
/** E8: a thing of theirs that floats about (a Spiritual Weapon): it has a token, but no hit points, no eyes and no turn. */
export const FLOATS = "f.";
export const isThing = (id: string | null | undefined): boolean => !!id && !!besideRef(id)?.startsWith(FLOATS);
export const WEAPON = `${FLOATS}spiritual-weapon`;
export const besideRef = (id: string): string | undefined => id.split("~")[1];
export const Fighter = z.object({
  key: z.string(),
  /** S1: `summon`: those a character summoned that act together, or a companion. */
  kind: z.enum(["pc", "monster", "summon"]),
  characterId: z.string().optional(),
  /** S1: of a summon: whose, who they are (`besideId`), and whether they act right after them. */
  summoner: z.string().optional(),
  members: z.array(z.string()).optional(),
  after: z.boolean().optional(),
  /** What everyone is told it's called. */
  name: z.string(),
  /** What a monster under another name really is: for the DM's eyes alone, never in what a player gets. */
  trueName: z.string().optional(),
  init: z.number().nullable(),
  /** Sits out for now. */
  out: z.boolean().optional(),
  creature: z.string().optional(),
  /** What it resists and the like, in its stat block's words: of the DM's own creatures, as `size`. */
  defenses: z.object({ resist: z.array(z.string()), immune: z.array(z.string()), vulnerable: z.array(z.string()) }).optional(),
  /** "Large": of the DM's own stat blocks, which only the companion has. */
  size: z.string().optional(),
  ac: z.number().optional(),
  hp: z.number().optional(),
  maxHp: z.number().optional(),
  temp: z.number().optional(),
  conditions: z.array(z.string()).optional(),
  effects: z.array(z.string()).optional(),
  /** What characters' concentration holds on a monster: whose, and the effect's name. */
  held: z.array(z.object({ by: z.string(), name: z.string(), from: z.string().optional() })).optional(),
  concentration: z.string().optional(),
  /** Feet its effects add to its speeds, or take from them (Ray of Frost: -10). */
  speed: z.number().optional(),
  /** E2: what a monster has used since its turn began. */
  used: z.object({ action: z.boolean().optional(), bonus: z.boolean().optional(), reaction: z.boolean().optional() }).optional(),
  /** How hurt it looks: what players are told of a monster, in the companion's words. */
  health: z.string().optional(),
});
export type Fighter = z.infer<typeof Fighter>;
/** Whether a token is of this line of the turn order. */
export const isOf = (e: { key: string; kind: string; characterId?: string | undefined; members?: string[] | undefined }, t: { character?: string | null | undefined; monster?: string | null | undefined }): boolean =>
  e.kind === "monster" ? !t.character && t.monster === e.key : !!t.character && (e.kind === "summon" ? !!e.members?.includes(t.character) : e.characterId === t.character);
/** Its name as the DM reads it: "Doppelganger 🎭 Old Martha" for one under another name. */
export const DM_MASK = " 🎭 ";
export const dmName = (f: { trueName?: string | undefined }, name: string) => (f.trueName ? `${f.trueName}${DM_MASK}${name}` : name);
/** The DM's combat, in the order of its turns. `turn`: whose it is now, by key (none: not begun). */
export const Fight = z.object({ id: z.string(), round: z.number(), turn: z.string().nullable(), seq: z.number(), order: z.array(Fighter) });
export type Fight = z.infer<typeof Fight>;

const Key = z.string().min(1).max(120);
const Amount = z.number().int().min(1).max(5000);
/** 5c: a change to one monster. `set`: back to what it was, if it's still as this change left it (`now`): an undo. */
const Points = z.object({ hp: z.number().int().min(0).max(5000), temp: z.number().int().min(0).max(5000) }).strict();
/** `held`: a character's spell gave the newest of them, and keeps it on as long as it's kept up. */
const Conditions = z.object({ do: z.literal("conditions"), key: Key, conditions: z.array(z.string().max(40)).max(20), held: z.object({ by: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), name: z.string().min(1).max(60), gives: z.string().max(40) }).strict().optional(), /** What held it is gone: that spell's effect goes too. */ freed: z.string().min(1).max(60).optional() }).strict();
export const MonsterChange = z.discriminatedUnion("do", [
  z.object({ do: z.literal("hurt"), key: Key, amount: Amount }).strict(),
  z.object({ do: z.literal("heal"), key: Key, amount: Amount }).strict(),
  z.object({ do: z.literal("temp"), key: Key, amount: Amount }).strict(),
  Conditions,
  z.object({ do: z.literal("set"), key: Key, now: Points, to: Points }).strict(),
  /** E2: its action, bonus action or reaction used, or given back. */
  z.object({ do: z.literal("used"), key: Key, what: z.enum(["action", "bonus", "reaction"]), used: z.boolean() }).strict(),
]);
export type MonsterChange = z.infer<typeof MonsterChange>;
/** What a change leaves a monster with (none: it doesn't apply). The same here and there, so the DM's screen needn't wait. */
export function settled(m: { hp?: number | undefined; maxHp?: number | undefined; temp?: number | undefined; used?: Fighter["used"] }, c: MonsterChange): { hp?: number; temp?: number; conditions?: string[]; used?: NonNullable<Fighter["used"]> } | undefined {
  const [hp, temp, max] = [m.hp ?? 0, m.temp ?? 0, m.maxHp ?? 1];
  switch (c.do) {
    // Damage takes the temporary ones first; those don't add up (as on the phone).
    case "hurt":
      return { hp: Math.max(0, hp - Math.max(0, c.amount - temp)), temp: Math.max(0, temp - c.amount) };
    case "heal":
      return { hp: Math.min(max, hp + c.amount) };
    case "temp":
      return { temp: Math.max(temp, c.amount) };
    case "conditions":
      return { conditions: c.conditions };
    case "used":
      return { used: { ...m.used, [c.what]: c.used } };
    case "set":
      return hp === c.now.hp && temp === c.now.temp ? { hp: c.to.hp, temp: c.to.temp } : undefined;
  }
}

/** E3: a picture on the web that a token may wear: imgur's own files, and nowhere else. */
export const PictureLink = z.string().regex(/^https:\/\/i\.imgur\.com\/[A-Za-z0-9]{4,20}\.(png|jpe?g|webp)$/);
/** A link as it's pasted, made the file's own: the page of one picture (imgur.com/abc) too. An album's isn't one picture's. */
export function pictureLink(text: string): string | undefined {
  const m = /^(?:https?:\/\/)?(?:(?:www|m|i)\.)?imgur\.com\/([A-Za-z0-9]{4,20})(?:\.(png|jpe?g|webp|gif|gifv))?(?:[?#].*)?$/i.exec(text.trim());
  // Only small letters after the dot; a moving one gives its first picture as a .png.
  const ending = m?.[2]?.toLowerCase();
  return m ? `https://i.imgur.com/${m[1]}.${ending && !ending.startsWith("gif") ? ending : "png"}` : undefined;
}
export const LOOKS_MAX = 12;
/** One more picture, by a name: the DM's to pick, or shown by itself while something's on (`when`: its name). */
export const LookSlot = z.object({ id: z.string().regex(/^[a-z0-9-]{1,40}$/), name: z.string().trim().min(1).max(40), url: PictureLink, when: z.string().trim().max(60).nullable() }).strict();
export type LookSlot = z.infer<typeof LookSlot>;
/** The pictures of a character or a stat block: the DM's alone to set and to see as links. */
export const Looks = z.object({ main: PictureLink.nullable(), slots: z.array(LookSlot).max(LOOKS_MAX) }).strict();
export type Looks = z.infer<typeof Looks>;
/** Whose they are: a character's id, or a stat block's. */
export const LooksOf = z.string().regex(/^(creature:[A-Za-z0-9:_-]{1,100}|[A-Za-z0-9_-]{1,100})$/);

/** What the DM does to a combat from the map: done by the companion, as if pressed there. */
export const FightDo = z.discriminatedUnion("do", [
  z.object({ do: z.literal("begin") }).strict(),
  /** `from`, `round`: the turn the DM saw; if it has passed already, nothing happens. */
  z.object({ do: z.literal("next"), from: Key, round: z.number().int() }).strict(),
  z.object({ do: z.literal("prev"), from: Key, round: z.number().int() }).strict(),
  z.object({ do: z.literal("hurt"), key: Key, amount: Amount }).strict(),
  z.object({ do: z.literal("heal"), key: Key, amount: Amount }).strict(),
  z.object({ do: z.literal("temp"), key: Key, amount: Amount }).strict(),
  Conditions,
  /** S1: who fights beside a character now, by its sheet: when its player's app isn't there to tell. */
  z.object({ do: z.literal("beside"), character: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), lines: z.array(z.object({ group: Key, name: z.string().max(200), init: z.number().int().nullable(), after: z.boolean().optional(), members: z.array(z.object({ ref: Key, name: z.string().max(200) }).strict()).max(40) }).strict()).max(20) }).strict(),
  /** A character has stopped keeping a spell up: what it held on monsters ends. `keep`: what they concentrate on now. */
  z.object({ do: z.literal("release"), character: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), keep: z.string().max(120).optional() }).strict(),
  /** 5c: several monsters at once. */
  z.object({ do: z.literal("many"), changes: z.array(MonsterChange).min(1).max(80) }).strict(),
]);
export type FightDo = z.infer<typeof FightDo>;
/** `said`: something for the DM to read (a recharge rolled). */
export const FightDone = z.object({ said: z.string().optional(), /** How many of `many` weren't done: gone from the combat, or changed since. */ missed: z.number().optional() });
export type FightDone = z.infer<typeof FightDone>;

/** 5b: a change the DM sends to a character from the map: the companion's own operations, and only these. Recorded with its engine in the DM's browser, added to the character's log by the companion. */
const Stamp = { id: z.string().uuid(), at: z.string().regex(/^\d{13}-\d{4}-[A-Za-z0-9_-]{1,40}$/) };
export const CharacterOp = z.discriminatedUnion("type", [
  z.object({ ...Stamp, type: z.literal("damage"), payload: z.object({ companion: Key.optional(), amount: Amount, damageType: z.string().regex(/^[a-z]{1,20}$/).optional(), magical: z.literal(true).optional() }).strict() }).strict(),
  z.object({ ...Stamp, type: z.literal("heal"), payload: z.object({ companion: Key.optional(), amount: Amount }).strict() }).strict(),
  z.object({ ...Stamp, type: z.literal("setTempHp"), payload: z.object({ companion: Key.optional(), amount: Amount }).strict() }).strict(),
  z.object({ ...Stamp, type: z.literal("addEffect"), payload: z.object({ instanceId: z.string().uuid(), effect: z.string().regex(/^condition:[a-z]{1,30}$/), from: z.string().max(60) }).strict() }).strict(),
  /** E2: of its turn: an action used or given back (`dash`: to Dash), feet moved. */
  z.object({ ...Stamp, type: z.literal("useEconomy"), payload: z.object({ kind: z.enum(["action", "bonus", "reaction", "attack", "move"]), amount: z.number().int().min(-5000).max(5000), dash: z.boolean().optional() }).strict() }).strict(),
  z.object({ ...Stamp, type: z.literal("removeEffect"), payload: z.object({ instanceId: Key }).strict() }).strict(),
  /** S1: to one beside the character: summoned, or a companion. Its hit points are theirs to keep. */
  z.object({ ...Stamp, type: z.literal("summonHp"), payload: z.object({ id: Key, damage: Amount.optional(), type: z.string().regex(/^[a-z]{1,20}$/).optional(), magical: z.literal(true).optional(), hp: z.number().int().min(0).max(5000).optional(), temp: z.number().int().min(0).max(5000).optional() }).strict() }).strict(),
  z.object({ ...Stamp, type: z.literal("summonEffect"), payload: z.object({ id: Key, effect: z.string().regex(/^condition:[a-z]{1,30}$/), add: z.boolean(), instance: Key.optional() }).strict() }).strict(),
  z.object({ ...Stamp, type: z.literal("companionEffect"), payload: z.object({ companion: Key, effect: z.string().regex(/^condition:[a-z]{1,30}$/), add: z.boolean(), instance: Key.optional() }).strict() }).strict(),
]);
export type CharacterOp = z.infer<typeof CharacterOp>;
export const CharacterOps = z.object({ ops: z.array(CharacterOp).min(1).max(10) }).strict();

/** E7: an area on the map (a poisonous cloud, a trap) asks a character's player for a save; or how those asked stand; or the DM says it instead. */
export const HAZARD_ID = /^m:hz-[0-9a-f-]{36}$/;
export const HazardAsk = z.discriminatedUnion("do", [
  z
    .object({
      do: z.literal("ask"),
      /** The area's id. */
      area: z.string().uuid(),
      name: z.string().trim().min(1).max(60),
      character: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
      ability: z.enum(["str", "dex", "con", "int", "wis", "cha"]),
      dc: z.number().int().min(1).max(40),
      damage: z.object({ amount: Amount, type: z.string().regex(/^[a-z]{1,20}$/).optional() }).strict().optional(),
      half: z.boolean().optional(),
      magical: z.boolean().optional(),
      condition: z.string().regex(/^[a-z]{1,30}$/).optional(),
    })
    .strict(),
  /** A creature ended its turn in a character's Twilight Sanctuary: its player picks what it gets. `ends`: what charms or frightens it. */
  z.object({ do: z.literal("grant"), area: z.string().uuid(), name: z.string().trim().min(1).max(60), character: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), who: z.string().trim().min(1).max(60), dice: z.string().regex(/^\d{1,2}d\d{1,2}( \+ \d{1,2})?$/), ends: z.array(z.string().min(1).max(60)).max(10), /** Asked of the one who stood in it: whose it is. */ by: z.string().trim().min(1).max(60).optional(), /** Its bearer's id: nobody's asked twice for two characters of theirs. */ bearer: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/).optional() }).strict(),
  /** One beside a character (a summoned wolf) has to save: its player rolls for it. `bonus`: to the save; `mode`, `why`: what gives it another d20. */
  z.object({ do: z.literal("roll"), area: z.string().uuid(), name: z.string().trim().min(1).max(60), character: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), who: z.string().trim().min(1).max(60), ability: z.enum(["str", "dex", "con", "int", "wis", "cha"]), dc: z.number().int().min(1).max(40), bonus: z.number().int().min(-20).max(40), mode: z.enum(["advantage", "disadvantage"]).optional(), why: z.string().max(60).optional() }).strict(),
  z.object({ do: z.literal("look"), ids: z.array(Key).min(1).max(40) }).strict(),
  /** Closed without an answer, unless one came first. */
  z.object({ do: z.literal("stop"), id: Key }).strict(),
]);
export type HazardAsk = z.infer<typeof HazardAsk>;
export const Boon = z.object({ temp: z.number().int().min(0).max(200).optional(), end: z.string().max(60).optional(), /** A save rolled for one of theirs, and how, in words. */ saved: z.boolean().optional(), text: z.string().max(120).optional() });
export type Boon = z.infer<typeof Boon>;
/** `left`: the player's time, in ms. `success`: the save made (none with `over`: nobody answered, the DM took it). */
export const HazardAsked = z.object({ id: z.string(), left: z.number(), over: z.boolean(), success: z.boolean().optional(), /** What was granted: temporary hit points, the one of `ends` that ends, or nothing. */ boon: Boon.optional() });
export type HazardAsked = z.infer<typeof HazardAsked>;
export const HazardAnswers = z.object({ asks: z.array(HazardAsked), /** Why it wasn't asked, in the companion's words. */ why: z.string().optional() });
export type HazardAnswers = z.infer<typeof HazardAnswers>;

/** What the tabletop's Worker calls. `email`: the address Cloudflare Access verified, never one a browser sent. */
export interface Bridge {
  contract(): Promise<number>;
  me(email: string): Promise<BridgeMe>;
  campaigns(email: string): Promise<BridgeResult<BridgeCampaign[]>>;
  characters(email: string, campaignId: string): Promise<BridgeResult<{ campaign: BridgeCampaign; characters: BridgeCharacter[] }>>;
  /** 2. */
  saved(email: string, campaignId: string, known: Record<string, number>): Promise<BridgeResult<BridgeSaved>>;
  /** 5a: the campaign's combat, whole (none: null). Asked by the campaign's room, which tells each viewer their part. */
  fight(campaignId: string): Promise<BridgeResult<Fight | null>>;
  /** 5a, the DM's: something done in it. "refused": the companion wouldn't (it's over, or that monster is gone). */
  fightDo(email: string, campaignId: string, fight: string, what: FightDo): Promise<BridgeResult<FightDone>>;
  /** 5b, the DM's: added to the newest copy of a character of this campaign; those already there are passed over. "refused": it kept changing, or they aren't changes the map may make. */
  append(email: string, campaignId: string, character: string, ops: CharacterOp[]): Promise<BridgeResult<{ version: number }>>;
  /** E7, the DM's: a save asked for by an area on the map. What it comes to is put on the sheet by the companion, as with a monster's. */
  hazard?(email: string, campaignId: string, what: HazardAsk): Promise<BridgeResult<HazardAnswers>>;
  /** E3, the DM's: every character's and stat block's pictures, by whose they are. */
  looks(email: string): Promise<BridgeResult<Record<string, Looks>>>;
  /** 5b, the DM's: changes sent with `append` undone, as an undo in the companion. */
  takeBack(email: string, campaignId: string, character: string, ops: string[]): Promise<BridgeResult<{ version: number }>>;
}

/** E6b: an attack that hit, or a save that failed: enough to tell whether its target is pushed. For the DM's page alone. `from`, `to`: a character's id or a monster's key. */
export const Landed = z.object({ id: z.string().max(100), from: z.string().max(100), to: z.string().max(100), kind: z.enum(["save", "attack"]), what: z.string().max(200), spell: z.string().max(100).optional(), ability: z.string().max(20).optional() });
export type Landed = z.infer<typeof Landed>;

/** Whether a spell's effect is still kept up by the one who cast it: by what they concentrate on now ("Lyra's Web", or the effect's own name). */
export const heldBy = (fx: { name: string; from?: string | undefined }, now: string | undefined): boolean => {
  const n = now?.toLowerCase();
  return !!n && (fx.name.toLowerCase().startsWith(n) || !!fx.from?.toLowerCase().endsWith(n));
};
/** How grand a blow is, by the damage of its hit: 1 to 7, as in the companion's Sneak Attack. */
export const tierOf = (total: number): number => (total <= 10 ? 1 : total <= 20 ? 2 : total <= 30 ? 3 : total <= 50 ? 4 : total <= 80 ? 5 : total <= 100 ? 6 : 7);

type AttackMode = "advantage" | "disadvantage";
/** What attacks against someone have, from within 5 feet of them and from further off, by their conditions and effects (PHB p. 290 to 292). */
export interface Against {
  near: AttackMode[];
  far: AttackMode[];
}
export function against(e: { conditions?: readonly string[] | undefined; effects?: readonly { mods?: { attackers?: AttackMode | undefined } | undefined }[] | undefined }): Against | undefined {
  const has = new Set((e.conditions ?? []).map((c) => c.toLowerCase()));
  const all = new Set<AttackMode>((e.effects ?? []).flatMap((x) => (x.mods?.attackers ? [x.mods.attackers] : [])));
  if (["blinded", "restrained", "paralyzed", "stunned", "unconscious", "petrified"].some((c) => has.has(c))) all.add("advantage");
  if (has.has("invisible")) all.add("disadvantage");
  // Unconscious is prone too.
  const down = has.has("prone") || has.has("unconscious");
  const [near, far] = [[...new Set([...all, ...(down ? (["advantage"] as const) : [])])], [...new Set([...all, ...(down ? (["disadvantage"] as const) : [])])]];
  return near.length || far.length ? { near, far } : undefined;
}
/** What gives each of them, by name: "restrained", "Guiding Bolt", "prone, from more than 5 feet away". */
export function againstWhy(e: { conditions?: readonly string[] | undefined; effects?: readonly { name?: string | undefined; mods?: { attackers?: AttackMode | undefined } | undefined }[] | undefined }, near: boolean): Record<AttackMode, string[]> {
  const has = new Set((e.conditions ?? []).map((c) => c.toLowerCase()));
  const out: Record<AttackMode, string[]> = { advantage: ["blinded", "restrained", "paralyzed", "stunned", "unconscious", "petrified"].filter((c) => has.has(c)), disadvantage: has.has("invisible") ? ["invisible"] : [] };
  for (const x of e.effects ?? []) if (x.mods?.attackers) out[x.mods.attackers].push(x.name ?? "an effect");
  if (has.has("prone") || has.has("unconscious")) out[near ? "advantage" : "disadvantage"].push(near ? "prone, from within 5 feet" : "prone, from more than 5 feet away");
  return out;
}

/** E8: something to be seen on the map: a save asked for (`made`: its spell has gone off), a save or an attack answered. No numbers. `well`: it hit, or the save failed. */
export const Struck = z.object({
  id: z.string().max(100),
  from: z.string().max(100),
  to: z.string().max(100),
  kind: z.enum(["save", "attack", "darts", "flair", "burn"]),
  made: z.boolean().optional(),
  well: z.boolean().optional(),
  what: z.string().max(200),
  spell: z.string().max(100).optional(),
  types: z.array(z.string().max(20)).max(6).optional(),
  ranged: z.boolean().optional(),
  melee: z.boolean().optional(),
  many: z.number().int().min(1).max(12).optional(),
  /** A natural 20, a natural 1. */
  crit: z.boolean().optional(),
  fumble: z.boolean().optional(),
  /** The damage of a hit had one of these in it, and how grand it was (`tierOf`; not how much). */
  flair: z.enum(["sneak", "smite"]).optional(),
  tier: z.number().int().min(1).max(7).optional(),
  /** Fire touched its target: the damage of a hit, or of a save as it's asked for. What's there may catch. */
  fire: z.boolean().optional(),
});
export type Struck = z.infer<typeof Struck>;

/** Who stands in a character's spell on the map, by character's id or monster's key (none: it isn't set down), and who's there to be seen at all. Nobody hidden in either. */
export interface CaughtIn {
  inside?: string[];
  seen: string[];
}

/** What a monster is about to do to everyone in a place: `text`: its stat block's words (none: a spell, by its name). `off`: not after all. */
export interface Aimed {
  from: string;
  name: string;
  text?: string;
  off?: boolean;
}
/** What the companion calls at the tabletop (its Bell): a character of this campaign was saved. Nothing about it. */
export interface Bell {
  saved(campaignId: string): Promise<void>;
  /** 5a: its combat changed, began or ended. */
  fight(campaignId: string): Promise<void>;
  /** An ask of a character's was made, answered or moved on (none: an older tabletop). `landed`: with that, it hit, or its save failed. */
  asked?(campaignId: string, landed?: Landed, struck?: Struck, /** The characters it's of: their players hear of it too. */ to?: string[]): Promise<void>;
  /** Who's in the area of this one's spell (`characters` as in `near`). Null: they aren't on a map. */
  caught?(campaignId: string, from: string, spell: string, characters: string[] | null): Promise<CaughtIn | null>;
  /** A monster's breath or spell wants its place on the DM's map. */
  aimed?(campaignId: string, what: Aimed): Promise<void>;
  /** E6: how far everyone on the map is from someone there, by a character's id or a monster's key. `characters`: only those these see (none: the DM's, all). Null: they aren't on a map. */
  near?(campaignId: string, from: string, characters: string[] | null): Promise<Record<string, { feet: number; up?: number }> | null>;
}

/** The tabletop's own answers to its page. */
export const VttMe = z.object({ email: z.string(), dm: z.boolean(), companion: z.string() });
export type VttMe = z.infer<typeof VttMe>;
export const VttCampaigns = z.object({ campaigns: z.array(BridgeCampaign) });
export const VttCampaign = z.object({ campaign: BridgeCampaign, characters: z.array(BridgeCharacter) });
export type VttCampaign = z.infer<typeof VttCampaign>;

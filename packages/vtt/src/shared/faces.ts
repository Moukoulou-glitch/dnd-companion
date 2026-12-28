/** Which picture a token wears: one of those the DM keeps for it in the companion, by link, or its own. */
import type { Looks } from "@dnd/vtt-contract";
import { z } from "zod";

/** `auto`: by what's on; `hand`: the one picked, whatever's on; `own`: a picture given to the token here, and the links left alone. */
export const Face = z.object({ by: z.enum(["auto", "hand", "own"]), /** Which of its pictures (none, or "main": the first). */ slot: z.string().max(40).nullable(), /** What it wore before any link: back to it when none fits. */ base: z.string().max(100).nullable() }).strict();
export type Face = z.infer<typeof Face>;
export const MAIN = "main";

/** Whether something that's on is what a picture waits for: "Rage" for "Rage", "Form of Dread" for "Form of Dread (1 minute)". */
export const isOn = (when: string, active: readonly string[]) => {
  const w = when.trim().toLowerCase();
  return !!w && active.some((a) => a.toLowerCase() === w || a.toLowerCase().startsWith(`${w} (`) || a.toLowerCase().startsWith(`${w}:`));
};

export interface Wearer {
  image: string | null;
  face?: Face | null | undefined;
}
/**
 * What a token should wear (none: nothing to say of it). `own`: its pictures; `form`: those of the stat block it has
 * turned into; `active`: the names of what's on. `kept`: the links whose pictures are here, by link. `masked`: it's in
 * the combat under another name, which its own stat block's picture would give away.
 */
export function wanted(t: Wearer, { own, form, active, kept, masked = false }: { own?: Looks | undefined; form?: Looks | undefined; active: readonly string[]; kept: Readonly<Record<string, string>>; masked?: boolean }): { link: string | null; image: string | null; face: Face } | undefined {
  const was = t.face ?? undefined;
  if (was?.by === "own") return undefined;
  // A character's last look may be a link's: that's no picture of its own.
  const base = was ? was.base : t.image && Object.values(kept).includes(t.image) ? null : t.image;
  const wear = (link: string | null, by: Face["by"], slot: string | null) => ({ link, image: link ? (kept[link] ?? null) : base, face: { by, slot, base } });
  if (was?.by === "hand") {
    const link = was.slot === MAIN ? own?.main : own?.slots.find((s) => s.id === was.slot)?.url;
    if (link) return wear(link, "hand", was.slot);
  }
  if (masked) return undefined;
  const slot = own?.slots.find((s) => s.when && isOn(s.when, active));
  if (slot) return wear(slot.url, "auto", slot.id);
  const main = form?.main ?? own?.main;
  if (main) return wear(main, "auto", MAIN);
  // Nothing for it (any more): as it was before. One that never had any is none of ours.
  return was || own?.slots.length ? wear(null, "auto", null) : undefined;
}

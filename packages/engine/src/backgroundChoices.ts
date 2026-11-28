import type { BackgroundDef, ChoiceDef, ChoiceValues, Grant } from "@dnd/schema";
import { SKILL_NAMES } from "@dnd/schema";

/** The "No skill" / "No language" pick: it fills the rest of a choice and gives nothing. */
export const NO_PICK = "none";

/** Id of the choice a background's own skills turn into. */
export const BG_SKILLS = "bg-skills";

/**
 * A background as the character builds it: its set skills become one choice
 * (the book's skills already picked, any other skill with your DM, or none),
 * and its skill, language and tool choices offer "No skill" / "No language" / "No tool".
 * Saves made before this have no pick for it, so they keep the book's skills.
 */
export function backgroundForBuild(bg: BackgroundDef): BackgroundDef {
  const profs = bg.grant?.proficiencies ?? [];
  const fixed = profs.filter((p) => p.kind === "skill" && typeof p.target === "string").map((p) => p.target as string);
  const choices: ChoiceDef[] = (bg.choices ?? []).map((ch) => (ch.kind === "skill" || ch.kind === "language" || ch.kind === "tool" ? { ...ch, none: true } : ch));
  if (!fixed.length) return choices.length || bg.choices ? { ...bg, choices } : bg;
  const names = fixed.map((s) => SKILL_NAMES[s as keyof typeof SKILL_NAMES] ?? s).join(", ");
  choices.unshift({ id: BG_SKILLS, label: `Skills (the book's: ${names})`, kind: "skill", count: fixed.length, from: fixed, defaults: fixed, none: true });
  const grant: Grant = {
    ...bg.grant,
    proficiencies: [
      ...profs.filter((p) => !(p.kind === "skill" && typeof p.target === "string")),
      { kind: "skill" as const, target: { choice: BG_SKILLS } },
    ],
  };
  return { ...bg, grant, choices };
}

/** A background's picks with the book's skills filled in where the player hasn't picked. */
export function backgroundPicks(bg: BackgroundDef, picks: ChoiceValues): ChoiceValues {
  const out: ChoiceValues = { ...picks };
  for (const ch of bg.choices ?? []) if (ch.defaults && out[ch.id] === undefined) out[ch.id] = [...ch.defaults];
  return out;
}

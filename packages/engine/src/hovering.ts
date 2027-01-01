/**
 * Magic items that hover once their command word is spoken: the word is a bonus action, whatever the item was made
 * from (a book's text, a player's own, a renamed longsword). Worn or held, and attuned, isn't enough.
 */
import type { Grant } from "@dnd/schema";

type Action = NonNullable<Grant["actions"]>[number];
const WORDS: { name: RegExp; action: Action }[] = [
  {
    name: /\bdancing\b.*\b(sword|greatsword|longsword|shortsword|scimitar|rapier|blade)\b|\b(sword|greatsword|longsword|shortsword|scimitar|rapier|blade)\b.*\bdancing\b/i,
    action: {
      id: "dancing-sword",
      name: "Dancing Sword",
      economy: "bonus",
      toggles: ["dancing-sword"],
      note: "You toss it and speak the command word: it hovers, flies up to 30 ft and attacks a creature within 5 ft of it. On later turns, a bonus action moves it up to 30 ft and attacks. After its fourth attack it comes back: switch it off then.",
    } as Action,
  },
  {
    name: /\banimated shield\b/i,
    action: { id: "animated-shield", name: "Animated Shield", economy: "bonus", toggles: ["animated-shield"], duration: { rounds: 10 }, note: "It guards you as if you held it, for 1 minute or until you stop it or are incapacitated; then it falls or comes back to your hand." } as Action,
  },
];
/** What its names bring that its own text didn't. */
export function commandWord(names: readonly (string | undefined)[], grant: Grant | undefined): Grant | undefined {
  const name = names.filter(Boolean).join(", ");
  const add = WORDS.filter((w) => w.name.test(name) && !grant?.actions?.some((a) => a.id === w.action.id)).map((w) => w.action);
  return add.length ? { ...grant, actions: [...(grant?.actions ?? []), ...add] } : grant;
}

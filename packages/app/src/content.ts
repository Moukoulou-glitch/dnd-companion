import { bookPack, bundleBookFiles, ContentRegistry, missingRefs, standInPack, type BookReport } from "@dnd/engine";
import { Character } from "@dnd/schema";
// SRD first, then the table's pack; checked against the schema when the app is built (see vite.config.ts).
import packs from "virtual:content-packs";
import { registerContentThemes } from "./dice/featureThemes";

// Content and reference characters are bundled into the app, so it works offline.
const fixtureFiles = import.meta.glob("../../../content/fixtures/*.json", { eager: true, import: "default" });

/** SRD first; the table's pack loads second and can override it. */
function buildRegistry(): ContentRegistry {
  return ContentRegistry.fromValidated(packs);
}

export const registry = buildRegistry();
// Dice themes named in the content (an action's or resource's `diceTheme`): looks only.
registerContentThemes(registry);

/** What the book files on this device added, once they're loaded. */
export let bookReport: BookReport | undefined;

/**
 * Adds the book text the player loaded on this device. It's read fresh from
 * the stored files at every start, so the table pack always decides what's
 * protected (house rules, remastered feats).
 */
/** The book files as one file: duplicates and a second page for the same class left out. */
export function bookBundle(files: { name: string; text: string }[]) {
  return bundleBookFiles(files, buildRegistry());
}

export function addBooks(files: { name: string; text: string }[]): BookReport | undefined {
  if (!files.length) return undefined;
  const { pack, report } = bookPack(files, buildRegistry());
  registry.add(pack);
  registerContentThemes(registry);
  bookReport = report;
  return report;
}

/** The four reference characters, used to fill a new device. */
export const starterCharacters: Character[] = Object.values(fixtureFiles).map((data) => Character.parse(data));

/**
 * Things a character uses whose definition is gone (book text removed from
 * this device, or never loaded on it): items, book subclasses, backgrounds and
 * feats get a plain stand-in, so the character still opens.
 */
let stubPacks = 0;
export function stubMissing(refs: Iterable<{ id: string; class?: string }>): void {
  const missing = missingRefs(registry, refs);
  if (missing.length) registry.add(standInPack(missing, ++stubPacks));
}
export { referencesOf } from "@dnd/engine";

/** Items only: kept for callers that only know an inventory. */
export function stubMissingItems(ids: Iterable<string>): void {
  stubMissing([...ids].map((id) => ({ id })));
}

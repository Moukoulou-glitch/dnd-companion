import type { Character, ContentPack } from "@dnd/schema";
import type { ContentRegistry } from "./registry.js";

export interface ContentRef {
  id: string;
  class?: string;
}

/**
 * Things a character uses whose definition isn't here (book text removed from this device, or never loaded on it):
 * items, book subclasses, backgrounds and feats. With a stand-in the character still opens, but its numbers may
 * miss what they give.
 */
export function missingRefs(registry: Pick<ContentRegistry, "has">, refs: Iterable<ContentRef>): ContentRef[] {
  const seen = new Map<string, ContentRef>();
  for (const r of refs) if (!registry.has(r.id) && !seen.has(r.id)) seen.set(r.id, r);
  // A character's own items live on the character, not in the content: never a stand-in for those.
  return [...seen.values()].filter((r) => /^(item|subclass|background|feat):/.test(r.id) && !r.id.startsWith("item:custom-") && (!r.id.startsWith("subclass:") || r.class));
}

/** Plain stand-ins for them, as a pack to add. `n`: a number of its own (packs need different ids). */
export function standInPack(missing: ContentRef[], n: number): ContentPack {
  const nameOf = (id: string) => id.replace(/^[a-z]+:/, "").replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
  const summary = "This came from book text that isn't loaded on this device. Load the book files again to see its details.";
  return {
    id: `missing-${n}`,
    title: "Stand-ins for book entries whose text isn't on this device",
    ruleset: "5e-2014",
    license: "none",
    visibility: "private",
    definitions: missing.map((r) => {
      const base = { id: r.id, name: nameOf(r.id), summary, source: { pack: "missing-items" } };
      if (r.id.startsWith("item:")) return { ...base, kind: "item" as const, category: "gear" as const };
      if (r.id.startsWith("subclass:")) return { ...base, kind: "subclass" as const, class: r.class!, features: [] };
      if (r.id.startsWith("background:")) return { ...base, kind: "background" as const, features: [] };
      return { ...base, kind: "feat" as const, features: [] };
    }),
    } as ContentPack;
}

/** Every book-dependent thing a stored character refers to, in its snapshot and its recorded changes. */
export function referencesOf(snapshot: Character, ops: { type: string; payload: unknown }[]): ContentRef[] {
  const out: ContentRef[] = [];
  out.push(...(snapshot.inventory ?? []).map((i) => ({ id: i.item })));
  for (const cl of snapshot.classes ?? []) if (cl.subclass) out.push({ id: cl.subclass, class: cl.class });
  if (snapshot.background) out.push({ id: snapshot.background });
  for (const f of snapshot.feats ?? []) out.push({ id: f.feat });
  for (const x of snapshot.extras ?? []) if (x.kind === "feat") out.push({ id: x.value });
  const walk = (v: unknown, cls?: string): void => {
    if (typeof v === "string") {
      if (/^(item|subclass|background|feat):/.test(v)) out.push({ id: v, class: cls });
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, cls));
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      const c = typeof o.class === "string" ? o.class : cls;
      Object.values(o).forEach((x) => walk(x, c));
    }
  };
  for (const o of ops) walk(o.payload);
  return out;
}

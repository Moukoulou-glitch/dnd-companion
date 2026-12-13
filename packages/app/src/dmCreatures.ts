import { CreatureDef } from "@dnd/schema";
import { AdminApi } from "./cloud";
import { registry } from "./content";

/**
 * M3: the DM's own stat blocks (edited from the SRD's, or new): kept in the account, added to this device's content
 * so a monster in combat finds its stat block like any other. Each checked against the stat block's schema first.
 */
const api = new AdminApi();
let loaded: CreatureDef[] = [];
let packs = 0;

function register(list: CreatureDef[]) {
  if (!list.length) return;
  registry.add({ id: `dm-creatures-${++packs}`, title: "The DM's stat blocks", ruleset: "5e-2014", license: "none", visibility: "private", definitions: list });
}

/** Fetches them (once per call) and adds them; the ones that don't pass the schema are left out, and counted. */
export async function loadDmCreatures(): Promise<{ list: CreatureDef[]; bad: number } | { error: string }> {
  const r = await api.creatures();
  if ("error" in r) return { error: r.error };
  let bad = 0;
  const list = r.creatures.flatMap((x) => {
    const p = CreatureDef.safeParse(x);
    if (!p.success) bad++;
    return p.success ? [p.data] : [];
  });
  loaded = list;
  register(list);
  return { list, bad };
}

export const dmCreatures = () => loaded;

/** Saves one (new or changed): checked, kept in the account, and added here at once. */
export async function saveDmCreature(c: CreatureDef): Promise<string> {
  const p = CreatureDef.safeParse(c);
  if (!p.success) return `Not a valid stat block: ${p.error.issues[0]?.path.join(".")} ${p.error.issues[0]?.message}`;
  const r = await api.saveCreature(p.data);
  if ("error" in r) return r.error;
  loaded = [p.data, ...loaded.filter((x) => x.id !== p.data.id)];
  register([p.data]);
  return "";
}

export async function deleteDmCreature(id: string): Promise<string> {
  const r = await api.deleteCreature(id);
  if ("error" in r) return r.error;
  loaded = loaded.filter((x) => x.id !== id);
  return "";
}

/** A new id for one of the DM's stat blocks. */
export const newDmCreatureId = () => `creature:dm-${crypto.randomUUID()}`;

/**
 * Stat blocks from a file: one, a list, or a content pack's `definitions`. Each gets an id of the DM's own (a new one,
 * unless it already has one: importing the same file again replaces it, not a copy), is checked, and saved.
 */
export async function importDmCreatures(text: string): Promise<{ saved: string[]; failed: string[] }> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { saved: [], failed: ["the file isn't JSON"] };
  }
  const list: unknown[] = Array.isArray(raw) ? raw : raw && typeof raw === "object" && Array.isArray((raw as { definitions?: unknown }).definitions) ? (raw as { definitions: unknown[] }).definitions : [raw];
  const saved: string[] = [];
  const failed: string[] = [];
  for (const x of list) {
    if (!x || typeof x !== "object" || (x as { kind?: unknown }).kind !== "creature") continue;
    const c = x as CreatureDef;
    const id = typeof c.id === "string" && /^creature:dm-[A-Za-z0-9_-]{1,80}$/.test(c.id) ? c.id : newDmCreatureId();
    const e = await saveDmCreature({ ...c, id, source: { ...(c.source ?? {}), pack: "dm-creatures" } });
    if (e) failed.push(`${c.name ?? "a stat block"}: ${e}`);
    else saved.push(c.name);
  }
  return { saved, failed };
}

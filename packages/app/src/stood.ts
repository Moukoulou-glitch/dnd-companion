/**
 * Where the party's characters stood when the app was last open, on this device: a long log is then gone on with, not
 * worked out again from its start. Only a convenience: lost, refused or out of date, everything's worked out anew.
 */
import type { Stood } from "@dnd/store";

const NAME = "dnd-companion-stood";
const STORE = "stood";
const open = () =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
/** `made`: the app and the content that worked it out. Another one's isn't used: the rules may have changed. */
type Row = Stood & { made: string };

export async function stoodBefore(made: string): Promise<Map<string, Stood>> {
  const out = new Map<string, Stood>();
  try {
    const db = await open();
    await new Promise<void>((ok) => {
      const tx = db.transaction(STORE, "readwrite");
      const c = tx.objectStore(STORE).openCursor();
      c.onsuccess = () => {
        const at = c.result;
        if (!at) return;
        const row = at.value as Row;
        if (row.made === made) out.set(String(at.key), row);
        else at.delete();
        at.continue();
      };
      tx.oncomplete = tx.onerror = tx.onabort = () => ok();
    });
    db.close();
  } catch {
    /* from the start, then */
  }
  return out;
}
export async function keepStood(made: string, all: Map<string, Stood>): Promise<void> {
  try {
    const db = await open();
    await new Promise<void>((ok) => {
      const tx = db.transaction(STORE, "readwrite");
      for (const [id, s] of all) tx.objectStore(STORE).put({ ...s, made } satisfies Row, id);
      tx.oncomplete = tx.onerror = tx.onabort = () => ok();
    });
    db.close();
  } catch {
    /* worked out anew the next time */
  }
}

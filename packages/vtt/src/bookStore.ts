import type { BookFile } from "./shared/numbers";

/** The DM's book files, in this browser only: never sent anywhere (as in the companion, whose own copy isn't reachable from here). */
function run<T>(mode: IDBTransactionMode, body: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("tabletop", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("books", { keyPath: "name" });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("books", mode);
      const req = body(tx.objectStore("books"));
      tx.oncomplete = () => {
        open.result.close();
        resolve(req.result);
      };
      tx.onerror = tx.onabort = () => {
        open.result.close();
        reject(tx.error);
      };
    };
  });
}
export const bookStore = {
  all: () => run<BookFile[]>("readonly", (s) => s.getAll() as IDBRequest<BookFile[]>),
  put: (b: BookFile) => run("readwrite", (s) => s.put(b)),
  clear: () => run("readwrite", (s) => s.clear()),
};

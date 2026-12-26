import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { bookStore } from "./bookStore";
import type { Change, FromRules, Numbers, SavedCharacter, ToRules, Worked } from "./shared/numbers";

/** The companion rings when it saves a character, and it's asked then. In case a ring is lost, it's asked anyway: often while the campaign is in session, seldom otherwise; in the back only
 * while players are at the table (their bars come from here). */
const IN_SESSION_MS = 10_000;
const OTHERWISE_MS = 20_000;

export interface Books {
  files: string[];
  note?: string;
  bad?: boolean;
  load(files: File[]): Promise<void>;
  clear(): Promise<void>;
}

/** The numbers of a campaign's characters, as they are in the companion now. Read, never written. */
export function useNumbers(campaign: string, watched = false): { numbers: ReadonlyMap<string, Numbers | "unread">; books: Books; late?: string; now(): void; /** How many squares across creatures of the content here are; those it has. */ sizes(creatures: string[]): Promise<Record<string, number>>; /** What a change would do to a character, by the companion's rules; nothing is sent. */ work(character: string, change: Change): Promise<Worked | undefined> } {
  const [numbers, setNumbers] = useState<ReadonlyMap<string, Numbers | "unread">>(new Map());
  const [late, setLate] = useState<string>();
  const [files, setFiles] = useState<string[]>([]);
  const [note, setNote] = useState<{ text: string; bad?: boolean }>();
  const rules = useRef<Worker>();
  /** The last copy of each, to work out again when the book content changes. */
  const saved = useRef(new Map<string, SavedCharacter>());
  const round = useRef<() => void>(() => undefined);
  const telling = useRef(false);
  /** Waiting for sizes, answered in the order they asked. */
  const worked = useRef<((w: Worked | undefined) => void)[]>([]);
  const measured = useRef<((of: Record<string, number>) => void)[]>([]);
  const others = useRef(watched);
  others.current = watched;
  const send = (m: ToRules) => rules.current?.postMessage(m);

  useEffect(() => {
    const w = (rules.current = new Worker(new URL("./rules.worker.ts", import.meta.url), { type: "module" }));
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    /** Rung while it was asking: once more, for what was saved meanwhile. */
    let rung = false;
    let answered = Date.now();
    saved.current = new Map();
    setNumbers(new Map());
    w.onmessage = (e: MessageEvent<FromRules>) => {
      const m = e.data;
      if (m.is === "books") {
        if (telling.current || m.error) setNote(m.error ? { text: `That file can't be read: ${m.error}`, bad: true } : m.entries ? { text: `Loaded: ${m.entries.toLocaleString("en")} entries.` } : m.files ? { text: "No book content was found in that file. Use the one you load in the Companion.", bad: true } : undefined);
        telling.current = false;
      } else if (m.is === "sizes") measured.current.shift()?.(m.of);
      else if (m.is === "change") worked.current.shift()?.(m.worked);
      else setNumbers((was) => new Map(was).set(m.id, "numbers" in m ? m.numbers : "unread"));
    };
    const ask = async () => {
      if (busy || gone) return;
      busy = true;
      clearTimeout(timer);
      let wait = IN_SESSION_MS;
      try {
        for (let more = true; more && !gone; ) {
          const r = await api.saved(campaign, new Map([...saved.current].map(([id, c]) => [id, c.version])));
          if (gone) return;
          for (const c of r.changed) saved.current.set(c.id, c);
          if (r.changed.length) send({ do: "numbers", characters: r.changed });
          const left = [...saved.current.keys()].filter((id) => !(id in r.versions));
          for (const id of left) saved.current.delete(id);
          if (left.length) setNumbers((was) => new Map([...was].filter(([id]) => !left.includes(id))));
          more = r.more;
          if (!r.active) wait = OTHERWISE_MS;
        }
        answered = Date.now();
        setLate(undefined);
      } catch {
        // Once is a hiccup; for a while, it's said, with how old the numbers are.
        if (Date.now() - answered > 25_000) setLate(new Date(answered).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
      } finally {
        busy = false;
        if (rung && !gone) {
          rung = false;
          timer = setTimeout(() => void ask(), 50);
        } else if (!gone && (document.visibilityState === "visible" || (others.current && wait === IN_SESSION_MS))) timer = setTimeout(() => void ask(), wait);
      }
    };
    round.current = () => {
      if (busy) rung = true;
      else void ask();
    };
    const visible = () => (document.visibilityState === "visible" ? void ask() : others.current || clearTimeout(timer));
    document.addEventListener("visibilitychange", visible);
    void (async () => {
      const books = await bookStore.all().catch(() => []);
      if (gone) return;
      setFiles(books.map((b) => b.name));
      if (books.length) send({ do: "books", files: books });
      answered = Date.now();
      await ask();
    })();
    return () => {
      gone = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
      w.terminate();
      rules.current = undefined;
    };
  }, [campaign]);

  const again = useCallback(async () => {
    const books = await bookStore.all();
    setFiles(books.map((b) => b.name));
    telling.current = true;
    send({ do: "books", files: books });
    send({ do: "numbers", characters: [...saved.current.values()] });
  }, []);
  const load = useCallback(
    async (picked: File[]) => {
      if (!picked.length) return;
      try {
        const ok = picked.filter((f) => /\.(md|markdown|txt)$/i.test(f.name) || f.type.startsWith("text/"));
        if (!ok.length) return setNote({ text: "Book files are .md or .txt files, as in the Companion.", bad: true });
        for (const f of ok) await bookStore.put({ name: f.name, text: await f.text() });
        await again();
      } catch (e) {
        setNote({ text: `Couldn't keep it: ${e instanceof Error ? e.message : String(e)}`, bad: true });
      }
    },
    [again],
  );
  const clear = useCallback(async () => {
    await bookStore.clear();
    setNote(undefined);
    await again();
  }, [again]);
  const books: Books = useMemo(() => ({ files, ...(note ? { note: note.text, ...(note.bad ? { bad: true } : {}) } : {}), load, clear }), [files, note, load, clear]);
  const now = useCallback(() => round.current(), []);
  const sizes = useCallback(
    (creatures: string[]) =>
      new Promise<Record<string, number>>((done) => {
        if (!creatures.length || !rules.current) return done({});
        measured.current.push(done);
        send({ do: "sizes", creatures });
      }),
    [],
  );
  const work = useCallback(
    (character: string, change: Change) =>
      new Promise<Worked | undefined>((done) => {
        const c = saved.current.get(character);
        if (!c || !rules.current) return done(undefined);
        worked.current.push(done);
        send({ do: "change", character: c, change });
      }),
    [],
  );
  return { numbers, books, now, sizes, work, ...(late ? { late } : {}) };
}

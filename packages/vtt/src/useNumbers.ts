import { deeds } from "./shared/fx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import type { SpellArea } from "./shared/areas";
import { bookStore } from "./bookStore";
import { besideRef, ownerOf, type CharacterOp, type Landed } from "@dnd/vtt-contract";
import type { Shove } from "./shared/pushes";
import type { Change, CreatureFacts, FromRules, Numbers, SavedCharacter, ToRules, Worked } from "./shared/numbers";

/** The companion rings when it saves a character, and it's asked then. In case a ring is lost, it's asked anyway: often while the campaign is in session, seldom otherwise; in the back only
 * while players are at the table (their bars come from here). */
const IN_SESSION_MS = 10_000;
const OTHERWISE_MS = 20_000;

/** Changes of the DM's to characters, shown before the companion has them. */
export interface CharacterHand {
  /** What a change would do to a character, by the companion's rules; nothing is sent. */
  work(character: string, change: Change): Promise<Worked | undefined>;
  /** On its way: counted already. */
  lay(character: string, ops: CharacterOp[]): void;
  /** Being undone: not counted any more. */
  lift(character: string, ids: string[]): void;
  /** Done: the character is now at this version. */
  kept(character: string, ids: string[], version: number): void;
  /** It didn't go through: as it was. */
  drop(character: string, ids: string[]): void;
}
export interface Books {
  files: string[];
  note?: string;
  bad?: boolean;
  load(files: File[]): Promise<void>;
  clear(): Promise<void>;
}

/** The numbers of a campaign's characters, as they are in the companion now. Read, never written. */
export function useNumbers(campaign: string, watched = false, did?: (character: string, deed: { id: string; spell?: string }) => void): { numbers: ReadonlyMap<string, Numbers | "unread">; books: Books; late?: string; now(): void; /** What the content here says of creatures; those it has. */ facts(creatures: string[]): Promise<Record<string, CreatureFacts>>; hand: CharacterHand; /** The spells with an area, by the content here. */ spells(): Promise<SpellArea[]>; /** How far what landed pushes (none: it doesn't, by the content here). */ shoves(landed: Landed, creature?: string): Promise<Shove | undefined> } {
  const [numbers, setNumbers] = useState<ReadonlyMap<string, Numbers | "unread">>(new Map());
  const [late, setLate] = useState<string>();
  const [files, setFiles] = useState<string[]>([]);
  const [note, setNote] = useState<{ text: string; bad?: boolean }>();
  const rules = useRef<Worker>();
  /** The last copy of each, to work out again when the book content changes. */
  const saved = useRef(new Map<string, SavedCharacter>());
  /** On their way to the companion, or being undone there: over the last copy, till one comes that has them. */
  const pending = useRef(new Map<string, { add: CharacterOp[]; gone: string[] }>());
  const laid = (c: SavedCharacter): SavedCharacter => {
    const p = pending.current.get(c.id);
    if (!p) return c;
    const has = new Set((c.data.ops as { id?: string }[]).map((o) => o.id));
    return { ...c, data: { ...c.data, ops: [...(c.data.ops as { id?: string }[]).filter((o) => !p.gone.includes(o.id ?? "")), ...p.add.filter((o) => !has.has(o.id) && !p.gone.includes(o.id)).map((o) => ({ ...o, characterId: c.id, author: "dm" }))] } };
  };
  /** A newer copy: what it has already isn't pending. */
  const settle = (c: SavedCharacter) => {
    const p = pending.current.get(c.id);
    if (!p) return;
    const has = new Set((c.data.ops as { id?: string }[]).map((o) => o.id));
    const next = { add: p.add.filter((o) => !has.has(o.id)), gone: p.gone.filter((id) => has.has(id) || p.add.some((o) => o.id === id && !has.has(id))) };
    if (next.add.length || next.gone.length) pending.current.set(c.id, next);
    else pending.current.delete(c.id);
  };
  const round = useRef<() => void>(() => undefined);
  const telling = useRef(false);
  /** Waiting for sizes, answered in the order they asked. */
  const worked = useRef<((w: Worked | undefined) => void)[]>([]);
  const measured = useRef<((of: Record<string, CreatureFacts>) => void)[]>([]);
  const shoved = useRef<((s: Shove | undefined) => void)[]>([]);
  const listed = useRef<((spells: SpellArea[]) => void)[]>([]);
  const others = useRef(watched);
  others.current = watched;
  const tellDeed = useRef(did);
  tellDeed.current = did;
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
      } else if (m.is === "creatures") measured.current.shift()?.(m.of);
      else if (m.is === "shove") shoved.current.shift()?.(m.shove);
      else if (m.is === "areas") listed.current.shift()?.(m.spells);
      else if (m.is === "change") worked.current.shift()?.(m.worked);
      else
        setNumbers((was) => {
          if (!("numbers" in m)) return new Map(was).set(m.id, "unread");
          // Those beside it come and go with it.
          const next = new Map([...was].filter(([id]) => !besideRef(id) || ownerOf(id) !== m.id)).set(m.id, m.numbers);
          for (const [id, n] of Object.entries(m.beside)) next.set(id, n);
          return next;
        });
    };
    const ask = async () => {
      if (busy || gone) return;
      busy = true;
      clearTimeout(timer);
      let wait = IN_SESSION_MS;
      try {
        for (let more = true; more && !gone; ) {
          const r = await api.saved(campaign, new Map([...saved.current].flatMap(([id, c]) => (c.version < 0 ? [] : [[id, c.version]]))));
          if (gone) return;
          for (const c of r.changed) {
            // Read before a change of ours was saved, and here after it.
            if (c.version < (saved.current.get(c.id)?.version ?? 0)) continue;
            const was = saved.current.get(c.id);
            if (was && was.version >= 0) for (const d of deeds(was.data.ops, c.data.ops, Date.now())) tellDeed.current?.(c.id, d);
            saved.current.set(c.id, c);
            settle(c);
          }
          if (r.changed.length) send({ do: "numbers", characters: r.changed.map(laid) });
          const left = [...saved.current.keys()].filter((id) => !(id in r.versions));
          for (const id of left) saved.current.delete(id);
          if (left.length) setNumbers((was) => new Map([...was].filter(([id]) => !left.includes(ownerOf(id)))));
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
    send({ do: "numbers", characters: [...saved.current.values()].map(laid) });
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
  const facts = useCallback(
    (creatures: string[]) =>
      new Promise<Record<string, CreatureFacts>>((done) => {
        if (!creatures.length || !rules.current) return done({});
        measured.current.push(done);
        send({ do: "creatures", creatures });
      }),
    [],
  );
  const spells = useCallback(
    () =>
      new Promise<SpellArea[]>((done) => {
        if (!rules.current) return done([]);
        listed.current.push(done);
        send({ do: "areas" });
      }),
    [],
  );
  const shoves = useCallback(
    (landed: Landed, creature?: string) =>
      new Promise<Shove | undefined>((done) => {
        if (!rules.current) return done(undefined);
        shoved.current.push(done);
        send({ do: "shove", landed, ...(creature ? { creature } : {}) });
      }),
    [],
  );
  const now = useCallback(() => round.current(), []);
  const [hand] = useState<CharacterHand>(() => {
    const change = (id: string, to: (p: { add: CharacterOp[]; gone: string[] }) => { add: CharacterOp[]; gone: string[] }) => {
      const next = to(pending.current.get(id) ?? { add: [], gone: [] });
      if (next.add.length || next.gone.length) pending.current.set(id, next);
      else pending.current.delete(id);
      const c = saved.current.get(id);
      if (c) send({ do: "numbers", characters: [laid(c)] });
    };
    return {
      work: (character, what) =>
        new Promise((done) => {
          const c = saved.current.get(ownerOf(character));
          if (!c || !rules.current) return done(undefined);
          worked.current.push(done);
          send({ do: "change", character: laid(c), change: what, ...(besideRef(character) ? { beside: besideRef(character)! } : {}) });
        }),
      lay: (id, ops) => change(id, (p) => ({ ...p, add: [...p.add, ...ops] })),
      lift: (id, ids) => change(id, (p) => ({ ...p, gone: [...p.gone, ...ids] })),
      drop: (id, ids) => {
        change(id, (p) => ({ add: p.add.filter((o) => !ids.includes(o.id)), gone: p.gone.filter((x) => !ids.includes(x)) }));
        // Whether it went through or not isn't known for sure: the companion's copy says.
        const c = saved.current.get(id);
        if (c) saved.current.set(id, { ...c, version: -1 });
        now();
      },
      kept: (id, ids, version) => {
        const c = saved.current.get(id);
        const p = pending.current.get(id);
        // Nobody else changed it meanwhile: it's what's here with these on it, and needn't be asked for.
        if (c && p && version === c.version + 1) {
          const mine = { add: p.add.filter((o) => ids.includes(o.id) && !p.gone.includes(o.id)), gone: p.gone.filter((x) => ids.includes(x)) };
          const rest = { add: p.add.filter((o) => !mine.add.includes(o)), gone: p.gone.filter((x) => !mine.gone.includes(x)) };
          pending.current.set(id, mine);
          saved.current.set(id, { ...laid(c), version });
          if (rest.add.length || rest.gone.length) pending.current.set(id, rest);
          else pending.current.delete(id);
        } else now();
      },
    };
  });
  return { numbers, books, now, facts, hand, spells, shoves, ...(late ? { late } : {}) };
}

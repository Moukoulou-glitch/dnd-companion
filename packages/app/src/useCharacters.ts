import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { derive, partyTarget, type DerivedSheet, type FriendlyTarget } from "@dnd/engine";
import { Character as CharacterSchema, type Character, type Operation, type OperationType } from "@dnd/schema";
import { asParty, isPrivate, CharacterLog, HybridClock, OpenCharacters, parseOps, type Prompt, type Stood } from "@dnd/store";
import { addBooks, referencesOf, registry, starterCharacters, stubMissing } from "./content";
import { awake, FRAME, onNews } from "./frame";
import { keepStood, stoodBefore } from "./stood";
import { db, deviceId, requestPersistentStorage, type StoredCharacter } from "./db";
import { MAX_ROLLS, type RollRecord } from "./rolls";
import { CommitGuard } from "./commitGuard";
import { lastBackup, markBackup } from "./backup";
import { dmToast } from "./dmOps";
import { sentEvent } from "./crossEvents";
import { cachedMe, Cloud, mergeCopies, reconcile, toCloud, type CampaignClock, type CloudData, type Me, type ServerCharacter } from "./cloud";

export { lastBackup };

export interface Toast {
  id: number;
  text: string;
  canUndo: boolean;
}

/** What works characters out here (none in tests). */
const BUILD = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "";
/** This device, as it signs its changes (the end of each operation's clock stamp). */
export const THIS_DEVICE = deviceId();
const clock = new HybridClock(THIS_DEVICE);

/**
 * Where characters are kept: this device only (the app on GitHub Pages, as before), or the signed-in
 * account (the app on the Worker), with this device's copy for offline play.
 */
export type Account =
  | { kind: "local" }
  | { kind: "cloud"; me: Me; online: boolean; signedOut: boolean; waiting: number }
  | { kind: "signed-out" }
  | { kind: "no-access"; message: string };

/** Characters from before signing in, waiting to be moved to the account (or downloaded). */
export interface MoveOver {
  active: { id: string; name: string; summary: string; played: boolean }[];
  bin: { id: string; name: string }[];
  /** How many can go online (null: no limit). */
  room: number | null;
}

function readSelected(): string | null {
  try {
    return localStorage.getItem("selected-character");
  } catch {
    return null;
  }
}

/** Loads every character from the device, tracks the selected one, and records changes. */
/** What a feature also does at this level, with nothing to ask (Blessing of the Raven Queen from 3rd): recorded as its pick. */
export function withAutoChoice(type: OperationType, payload: unknown, c: Character): unknown {
  const p = payload as { action?: string; choice?: string };
  if (type !== "useAction" || p.choice) return payload;
  const auto = derive(c, registry).actions.find((a) => a.id === p.action)?.autoChoice;
  return auto ? { ...p, choice: auto } : payload;
}

export function useCharacters() {
  const logs = useRef(new Map<string, CharacterLog>());
  const rolls = useRef(new Map<string, RollRecord[]>());
  const fixtureHashes = useRef(new Map<string, string>());
  const guard = useRef(new CommitGuard());
  /** Deleted characters, kept whole (with their changes and rolls) so they can be restored. */
  const deleted = useRef(new Map<string, StoredCharacter & { deletedAt: number }>());
  const [ready, setReady] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(readSelected);
  const [version, setVersion] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cloud = useRef(new Cloud());
  /** Others' characters, read: each goes on from where it was, by what's new in it. Before the books are in, none. */
  const before = useRef(new Map<string, Stood>());
  const others = useRef(new OpenCharacters(registry, (refs) => stubMissing(refs), (id) => {
    // One of this account's own, open here: it's worked out already.
    const own = logs.current.get(id.replace(/^party:/, ""));
    if (!own) return before.current.get(id);
    const as = asParty({ snapshot: own.base, ops: [...own.operations] });
    return { snapshot: JSON.stringify(as.snapshot), ids: (as.ops as Operation[]).map((o) => o.id), character: own.character };
  }));
  const made = useRef(BUILD);
  const keeping = useRef<ReturnType<typeof setTimeout>>();
  const [account, setAccount] = useState<Account>({ kind: "local" });
  const acct = useRef<Account>(account);
  acct.current = account;
  /** Per character, on the account: the server's version, changed since, and a counter of local changes. */
  /** `player`: a player's character the DM opened (it stays theirs; kept in memory only, saved straight to their account). */
  const meta = useRef(new Map<string, { serverVersion?: number; dirty?: boolean; rev: number; blocked?: boolean; player?: string }>());
  /** The DM's ids for players' characters opened here, so they're never mistaken for the DM's own. */
  const isPlayers = (id: string) => !!meta.current.get(id)?.player;
  const pushing = useRef(new Set<string>());
  const again = useRef(new Set<string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const unowned = useRef<StoredCharacter[]>([]);
  const [moveOver, setMoveOver] = useState<MoveOver | null>(null);
  /** The other characters of my campaigns (fetched with each sync): their sheets, for targeting them. */
  const [party, setParty] = useState<PartyMate[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const books = await db.books();
        addBooks(books);
        made.current = `${BUILD} ${books.map((b) => `${b.name}:${b.text.length}`).join(" ")}`;
        before.current = await stoodBefore(made.current);
      } catch (e) {
        setError(`Couldn't read the book text on this device: ${(e as Error).message}`);
      }
      try {
        let stored = await db.all();
        // On the account's app: who's signed in (the server says, from the sign-in), or the last account offline.
        const who = await cloud.current.me();
        const me = who.kind === "cloud" ? who.me : who.kind === "offline" || who.kind === "signed-out" ? cachedMe() : undefined;
        if (who.kind === "no-access") {
          setAccount({ kind: "no-access", message: who.message });
          setReady(true);
          return;
        }
        if (who.kind === "signed-out" && !me) {
          setAccount({ kind: "signed-out" });
          setReady(true);
          return;
        }
        if (me) {
          const a: Account = { kind: "cloud", me, online: who.kind === "cloud", signedOut: who.kind === "signed-out", waiting: 0 };
          // Known at once (not only from the next render): the first sync below needs it.
          acct.current = a;
          setAccount(a);
          // This account's characters; ones from before signing in wait to be moved over; other accounts' stay hidden.
          unowned.current = stored.filter((r) => !r.owner);
          stored = stored.filter((r) => r.owner === me.email);
          for (const r of stored) meta.current.set(r.id, { ...(r.serverVersion !== undefined ? { serverVersion: r.serverVersion } : {}), ...(r.dirty ? { dirty: true } : {}), rev: 0 });
        } else if (stored.length === 0) {
          stored = starterCharacters.map((c) => ({ id: c.id, snapshot: c, ops: [], fixtureHash: hashOf(c) }));
          await Promise.all(stored.map((s) => db.put(s)));
        }
        // Reference characters updated in a new version: take the new snapshot and replay the player's changes on it.
        for (const rec of stored) {
          const fresh = starterCharacters.find((c) => c.id === rec.id);
          if (!fresh || rec.fixtureHash === hashOf(fresh)) continue;
          rec.snapshot = fresh;
          rec.fixtureHash = hashOf(fresh);
          await db.put(rec);
        }
        stubMissing(stored.flatMap((s) => referencesOf(s.snapshot, s.ops)));
        for (const s of stored) {
          if (s.deletedAt) {
            deleted.current.set(s.id, s as StoredCharacter & { deletedAt: number });
            continue;
          }
          if (s.fixtureHash) fixtureHashes.current.set(s.id, s.fixtureHash);
          // Re-parsing upgrades characters saved by an older version (new fields get their defaults).
          const snapshot = CharacterSchema.parse(s.snapshot);
          const ops = parseOps(s.ops);
          logs.current.set(s.id, new CharacterLog(snapshot, registry, clock, "player", ops, s.undone));
          rolls.current.set(s.id, s.rolls ?? []);
        }
        setSelectedId((cur) => (cur && logs.current.has(cur) ? cur : [...logs.current.keys()][0] ?? null));
        void requestPersistentStorage();
        if (me) {
          if (unowned.current.length) setMoveOver(moveOverOf(unowned.current, me, stored.filter((r) => !r.deletedAt).length));
          if (who.kind === "cloud") void syncAll();
        }
      } catch (e) {
        setError(`Couldn't open saved characters: ${(e as Error).message}`);
      }
      setReady(true);
    })();
  }, []);

  const selected = useRef(selectedId);
  selected.current = selectedId;
  const log = selectedId ? logs.current.get(selectedId) : undefined;

  const character: Character | undefined = useMemo(() => log?.character, [log, version]);
  const sheet: DerivedSheet | undefined = useMemo(() => (character ? derive(character, registry) : undefined), [character]);

  const persist = useCallback(async (l: CharacterLog, id: string) => {
    try {
      const rec: StoredCharacter = { id, snapshot: l.base, ops: [...l.operations], undone: l.undone, rolls: rolls.current.get(id) ?? [] };
      const hash = fixtureHashes.current.get(id);
      if (hash) rec.fixtureHash = hash;
      const a = acct.current;
      if (a.kind === "cloud") {
        // On the account: marked as changed here, and sent shortly (one send for a burst of taps).
        const m = meta.current.get(id) ?? { rev: 0 };
        m.rev += 1;
        m.dirty = true;
        meta.current.set(id, m);
        if (m.player) {
          schedulePush(id);
          return;
        }
        rec.owner = a.me.email;
        if (m.serverVersion !== undefined) rec.serverVersion = m.serverVersion;
        rec.dirty = true;
        await db.put(rec);
        schedulePush(id);
        return;
      }
      await db.put(rec);
    } catch (e) {
      setError(`Couldn't save: ${(e as Error).message}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- The account (the app on the Worker) ----

  /** This device's record of a character, as it would be saved. */
  const recordOf = (id: string): StoredCharacter | undefined => {
    const l = logs.current.get(id);
    if (!l) return undefined;
    const rec: StoredCharacter = { id, snapshot: l.base, ops: [...l.operations], undone: l.undone, rolls: rolls.current.get(id) ?? [] };
    const hash = fixtureHashes.current.get(id);
    if (hash) rec.fixtureHash = hash;
    return rec;
  };

  /** Puts a character from the account (or a merged copy) on this device. */
  const loadFrom = async (data: CloudData, serverVersion: number, dirty: boolean) => {
    const a = acct.current;
    if (a.kind !== "cloud") return;
    stubMissing(referencesOf(data.snapshot, data.ops));
    const l = new CharacterLog(CharacterSchema.parse(data.snapshot), registry, clock, "player", parseOps(data.ops), data.undone);
    // What a hit or the DM's change adds is gone on with: a long log worked out from its start holds everything up.
    const had = logs.current.get(data.id);
    logs.current.set(data.id, had ? l.after(had) : l);
    rolls.current.set(data.id, data.rolls ?? []);
    if (data.fixtureHash) fixtureHashes.current.set(data.id, data.fixtureHash);
    const m = meta.current.get(data.id) ?? { rev: 0 };
    m.serverVersion = serverVersion;
    m.dirty = dirty;
    meta.current.set(data.id, m);
    await db.put({ ...data, rolls: data.rolls ?? [], owner: a.me.email, serverVersion, ...(dirty ? { dirty: true } : {}) });
  };

  const setCloud = (change: (a: Extract<Account, { kind: "cloud" }>) => Partial<Extract<Account, { kind: "cloud" }>>) => {
    const cur = acct.current;
    if (cur.kind === "cloud") acct.current = { ...cur, ...change(cur) };
    setAccount((a) => (a.kind === "cloud" ? { ...a, ...change(a) } : a));
  };
  const waitingCount = () => [...meta.current.entries()].filter(([id, m]) => m.dirty && logs.current.has(id)).length;
  const ownCount = () => [...logs.current.keys()].filter((id) => !isPlayers(id)).length;
  const refreshCount = () => setCloud((a) => ({ waiting: waitingCount(), me: { ...a.me, count: ownCount() } }));

  const schedulePush = (id: string) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.set(id, setTimeout(() => void push(id), 500));
    refreshCount();
  };

  /** Sends one character's changes to the account. */
  const push = async (id: string): Promise<void> => {
    const a = acct.current;
    if (a.kind !== "cloud" || !a.online || a.signedOut) return;
    if (pushing.current.has(id)) {
      again.current.add(id);
      return;
    }
    const rec = recordOf(id);
    const m = meta.current.get(id);
    if (!rec || !m || m.blocked) return;
    pushing.current.add(id);
    const rev = m.rev;
    const data = toCloud(rec);
    const name = logs.current.get(id)!.character.name;
    try {
      const r = await cloud.current.save(data, name, m.serverVersion);
      if (r.kind === "saved") {
        // Changes from another device came along: this device's copy takes them in.
        if (r.data && r.data !== data) {
          const added = logs.current.get(id)?.merge(parseOps(r.data.ops), r.data.undone) ?? 0;
          if (r.data.rolls) rolls.current.set(id, r.data.rolls);
          if (added) {
            setVersion((v) => v + 1);
            setToast({ id: Date.now(), text: `${name}: changes from another device added.`, canUndo: false });
          }
        }
        m.serverVersion = r.version;
        if (m.rev === rev) m.dirty = false;
        const now = recordOf(id);
        if (now && !m.player) await db.put({ ...now, owner: a.me.email, serverVersion: r.version, ...(m.dirty ? { dirty: true } : {}) });
      } else if (r.kind === "limit") {
        // Made offline past the limit: it stays on this device only, not sent again.
        m.blocked = true;
        setToast({ id: Date.now(), text: `${name} couldn't be saved to your account: ${r.message} It's only on this device; export it as a file to keep it.`, canUndo: false });
      } else if (r.kind === "offline") setCloud(() => ({ online: false }));
      else if (r.kind === "signed-out") setCloud(() => ({ signedOut: true }));
      else if (r.kind === "foreign") setToast({ id: Date.now(), text: `${name} belongs to another account and can't be saved to yours.`, canUndo: false });
      else if (r.kind === "error") setToast({ id: Date.now(), text: `${name} wasn't saved to your account: ${r.message}`, canUndo: false });
    } finally {
      pushing.current.delete(id);
      refreshCount();
      if (again.current.delete(id)) void push(id);
    }
  };

  /** Reads the account and brings this device in step with it. */
  const syncAll = async (): Promise<void> => {
    const a = acct.current;
    if (a.kind !== "cloud") return;
    const list = await cloud.current.list();
    if (list === "offline") return setCloud(() => ({ online: false }));
    if (list === "signed-out") return setCloud(() => ({ signedOut: true }));
    setCloud(() => ({ online: true, signedOut: false }));
    const local = [...logs.current.keys()].filter((id) => !isPlayers(id)).map((id) => ({ ...recordOf(id)!, ...meta.current.get(id) }));
    const plan = reconcile(local, list);
    // Changes the DM made to one of mine: said so, with what the sheet says about them (a concentration check).
    // So are a party member's (author "party:<their character>").
    const fromDm = new Map<string, string[]>();
    // What ended on mine is named from how it was before ("Bless ended").
    const endedNames = new Map<string, string>();
    for (const s2 of [...plan.take, ...plan.merge.map((m) => m.server)]) {
      const had = logs.current.get(s2.id);
      if (!had) continue;
      for (const e of had.character.effects) endedNames.set(e.id, e.custom?.name ?? registry.find(registry.effectId(e.effect), "effect")?.name ?? "an effect");
      const known = new Set(had.operations.map((o) => o.id));
      // The feet of a token moved on the tabletop, and the like: they show where they're counted, no word on each.
      const ids = s2.data.ops.filter((o) => !known.has(o.id) && (o.author === "dm" || o.author.startsWith("party:")) && !(o.author === "dm" && o.type === "useEconomy")).map((o) => o.id);
      if (ids.length) fromDm.set(s2.id, ids);
    }
    for (const s2 of plan.take) await loadFrom(s2.data, s2.version, false);
    const told = () => {
      for (const [id, ids] of fromDm) {
        const l = logs.current.get(id);
        if (!l) continue;
        const entries = l.history.filter((h) => ids.includes(h.op.id));
        const byWho = new Map<string, typeof entries>();
        for (const h of entries) byWho.set(h.op.author, [...(byWho.get(h.op.author) ?? []), h]);
        const text = [...byWho.entries()]
          .map(([who, es]) => dmToast(l.character.name, es.map((h) => h.op), es.flatMap((h) => h.notes), (e) => registry.find(registry.effectId(e), "effect")?.name, who === "dm" ? "Your DM" : who.slice("party:".length), (i) => endedNames.get(i)))
          .join(" ");
        setToast({ id: Date.now(), text, canUndo: false });
      }
    };
    for (const d of plan.drop) {
      logs.current.delete(d.id);
      rolls.current.delete(d.id);
      meta.current.delete(d.id);
      await db.remove(d.id);
    }
    for (const { local: l, server: sv } of plan.merge) await loadFrom(mergeCopies(toCloud(l), sv.data), sv.version, true);
    told();
    for (const x of [...plan.send, ...plan.merge.map((p2) => p2.local)]) void push(x.id);
    // Players' characters the DM has open: their newer changes come in.
    let pulled = 0;
    for (const id of [...logs.current.keys()].filter(isPlayers)) pulled += await pullPlayers(id);
    pulled += await applyClocks();
    await refreshParty();
    if (plan.take.length || plan.drop.length || plan.merge.length || pulled) {
      setSelectedId((cur) => (cur && logs.current.has(cur) ? cur : [...logs.current.keys()][0] ?? null));
      setVersion((v) => v + 1);
    }
    refreshCount();
  };

  /**
   * The DM's campaign clocks: a character tagged with a campaign that has one takes its date and calendar
   * (recorded as a change, so everything that counts days uses it) and is locked; one whose clock is gone is free again.
   */
  const applyClocks = async (): Promise<number> => {
    const r = await cloud.current.clocks();
    if (typeof r !== "object") return 0;
    let n = 0;
    for (const [id, l] of logs.current) {
      const cal = l.character.story.calendar;
      const clock = r[id];
      let payload: { campaign: CampaignClock | null } | undefined;
      if (clock) {
        const same = cal.campaign && cal.kind === clock.kind && cal.minutes === clock.minutes && (clock.kind !== "custom" || JSON.stringify(cal.custom) === JSON.stringify(clock.custom));
        if (!same) payload = { campaign: clock };
      } else if (cal.campaign) payload = { campaign: null };
      if (!payload) continue;
      try {
        l.record("setCalendar", payload);
        void persist(l, id);
        n++;
      } catch {
        /* a clock the schema won't take: left as it was */
      }
    }
    if (n) setVersion((v) => v + 1);
    return n;
  };

  // Party members as last read, by their saved version: one that hasn't changed isn't read and worked out again
  // (replaying a whole character is slow on a phone), and the party isn't redrawn when nothing changed.
  const partyCache = useRef(new Map<string, { key: string; mate: PartyMate }>());
  const partyBusy = useRef(false);
  const partyAgain = useRef(false);
  /** One reading at a time: an older answer never lands on a newer one. */
  const refreshParty = async (): Promise<void> => {
    if (partyBusy.current) return void (partyAgain.current = true);
    partyBusy.current = true;
    try {
      await readParty();
    } finally {
      partyBusy.current = false;
    }
    if (partyAgain.current) {
      partyAgain.current = false;
      await refreshParty();
    }
  };
  const readParty = async () => {
    const r = await cloud.current.party([...partyCache.current].map(([id, x]) => [id, Number(x.key.split("|")[0])]));
    if (typeof r !== "object") return;
    const out: PartyMate[] = [];
    let changed = r.length !== partyCache.current.size;
    const keep = new Map<string, { key: string; mate: PartyMate }>();
    for (const m of r) {
      const key = `${m.version}|${m.name}|${m.with.join(",")}|${m.active !== false}|${m.friendlyFire !== false}|${m.campaign ?? ""}|${m.owner ?? ""}`;
      const was = partyCache.current.get(m.id);
      if (was && was.key === key) {
        out.push(was.mate);
        keep.set(m.id, was);
        continue;
      }
      changed = true;
      try {
        // No data: only what's around it changed (its campaign in session, say).
        const its = m.data ? others.current.open({ id: `party:${m.id}`, data: m.data }).character : was?.mate.character;
        if (!its) continue;
        const one: PartyMate = { ...mate(m.id, m.name, m.with, its, m.active !== false, m.friendlyFire !== false), ...(m.campaign ? { campaign: m.campaign } : {}), ...(m.owner ? { owner: m.owner } : {}) };
        out.push(one);
        keep.set(m.id, { key, mate: one });
        // A breath between two: the page goes on answering.
        if (m.data) await new Promise((ok) => setTimeout(ok));
      } catch {
        /* a character that can't be read here is left out */
      }
    }
    partyCache.current = keep;
    if (changed) {
      clearTimeout(keeping.current);
      keeping.current = setTimeout(() => void keepStood(made.current, new Map([...keep.keys()].flatMap((id) => {
        const s = others.current.standing(`party:${id}`);
        return s ? [[`party:${id}`, s] as const] : [];
      }))), 5000);
    }
    // A copy changed here meanwhile (sent to them): the next version from the server replaces it.
    if (changed) setParty(out);
  };

  /**
   * One of my characters does something to a party member's (a spell's effect, damage, healing, an item):
   * recorded as changes on a copy of theirs (so they're checked), and sent; their app takes it in on its next sync.
   */
  const partySend = useCallback(async (fromId: string, targetId: string, list: { type: OperationType; payload: unknown }[]): Promise<string | undefined> => {
    const m = party.find((p) => p.id === targetId);
    if (!m) return "That character isn't in your party.";
    const l = new CharacterLog(m.character, registry, clock, "party", []);
    try {
      for (const o of list) l.record(o.type, o.payload);
    } catch (e) {
      return (e as Error).message;
    }
    const r = await cloud.current.partySend(targetId, fromId, [...l.operations]);
    if ("error" in r) return r.error;
    // V1: kept in the sender's Recent rolls too (no roll in it): "To Δέος: healed 8".
    const ev = sentEvent(m.character.name, [...l.operations], {
      effectName: (e) => registry.find(registry.effectId(e), "effect")?.name,
      endedName: (i) => {
        const e = m.character.effects.find((x) => x.id === i);
        return e ? (e.custom?.name ?? registry.find(registry.effectId(e.effect), "effect")?.name) : undefined;
      },
    });
    if (ev) addRollTo(fromId, ev);
    // Our copy shows it at once; the next sync brings theirs.
    setParty((ps) => ps.map((p) => (p.id === targetId ? mate(p.id, p.name, p.with, l.character, p.active, p.friendlyFire) : p)));
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [party]);

  /**
   * Whether the server has a newer copy of one of the characters on this device (mine, a player's the DM has
   * open, or a party member's) than this device last saw: then it syncs at once instead of at the next round.
   */
  const behind = (versions: Record<string, number>): boolean => {
    for (const [id, v] of Object.entries(versions)) {
      const m = meta.current.get(id);
      if (m && logs.current.has(id) && !pushing.current.has(id) && (m.serverVersion ?? 0) < v) return true;
      const p = partyCache.current.get(id);
      if (p && Number(p.key.split("|")[0]) < v) return true;
    }
    return false;
  };

  /** One of this device's characters (not the selected one, say: a helper's prompt), with its sheet. */
  const sheetOf = (id: string): { character: Character; sheet: DerivedSheet } | undefined => {
    const l = logs.current.get(id);
    if (!l) return undefined;
    const character = l.character;
    return { character, sheet: derive(character, registry) };
  };

  /** A player's character the DM has open: the account's newer copy merged in. Returns how many changes came. */
  const pullPlayers = async (id: string): Promise<number> => {
    const m = meta.current.get(id);
    const l = logs.current.get(id);
    if (!m?.player || !l || pushing.current.has(id)) return 0;
    const r = await cloud.current.get(id);
    if (typeof r !== "object" || "error" in r || r.version === m.serverVersion) return 0;
    const added = l.merge(parseOps(r.data.ops), r.data.undone);
    if (r.data.rolls) rolls.current.set(id, r.data.rolls);
    m.serverVersion = r.version;
    if (added && m.dirty) schedulePush(id);
    return added + 1;
  };

  // Back online, or back to the app: send what's waiting and fetch what changed elsewhere.
  useEffect(() => {
    const wake = async () => {
      const a = acct.current;
      if (a.kind !== "cloud") return;
      const who = await cloud.current.me();
      if (who.kind === "cloud") {
        setCloud(() => ({ online: true, signedOut: false, me: { ...who.me, count: ownCount() } }));
        acct.current = { ...a, online: true, signedOut: false };
        await syncAll();
      } else if (who.kind === "signed-out") setCloud(() => ({ signedOut: true }));
      else if (who.kind === "offline") setCloud(() => ({ online: false }));
    };
    const visible = () => {
      if (document.visibilityState === "visible") void wake();
    };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", visible);
    // Also while the app is open: what the DM changed (or, for the DM, what the player did) comes in.
    // Word that something was saved elsewhere: what's open and the party, side by side, and no more than that. One of
    // this account's own open here: all of it is asked, as each time.
    const news = async () => {
      const a = acct.current;
      if (a.kind !== "cloud" || !a.online) return;
      const open = selected.current;
      if (open && !isPlayers(open)) return void syncAll();
      const pulled = await Promise.all([...logs.current.keys()].filter(isPlayers).map((id) => pullPlayers(id)));
      if (pulled.some((n) => n > 0)) setVersion((v) => v + 1);
      await refreshParty();
    };
    const off = onNews("saved", () => void news());
    const every = setInterval(() => {
      const a = acct.current;
      if (a.kind === "cloud" && (!a.online || waitingCount() > 0 || awake())) void wake();
    }, 20_000);
    return () => {
      off();
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", visible);
      clearInterval(every);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Moving over the characters from before signing in: the picked ones go to the account; the rest (and the
   * deleted ones) are downloaded together as one backup file, then removed from this device.
   */
  const doMoveOver = useCallback(async (picked: string[]): Promise<string> => {
    const a = acct.current;
    if (a.kind !== "cloud" || !a.online) return "Moving needs a connection.";
    const notes: string[] = [];
    const leave: StoredCharacter[] = [];
    for (const r of unowned.current) {
      if (r.deletedAt || !picked.includes(r.id)) {
        leave.push(r);
        continue;
      }
      let data: CloudData = toCloud(r);
      const nameOf = (d: CloudData) => {
        try {
          return new CharacterLog(CharacterSchema.parse(d.snapshot), registry, clock, "player", parseOps(d.ops)).character.name;
        } catch {
          return d.snapshot.name;
        }
      };
      let res = await cloud.current.save(data, nameOf(data));
      // The same id on another account (a shared file): saved as a copy with a new id.
      if (res.kind === "foreign") {
        const id = crypto.randomUUID();
        data = { ...data, id, snapshot: { ...data.snapshot, id } };
        res = await cloud.current.save(data, nameOf(data));
      }
      if (res.kind === "saved") await loadFrom(res.data ?? data, res.version, false);
      else {
        leave.push(r);
        notes.push(`${nameOf(data)}: ${res.kind === "limit" ? res.message : "not moved"}`);
        if (res.kind === "offline" || res.kind === "signed-out") break;
      }
    }
    if (leave.length) {
      const characters = leave.map((r) => fileOf(r));
      download(`D&D Companion, not moved ${new Date().toLocaleDateString("sv-SE")}.json`, { format: "table-companion/backup@1", exportedAt: new Date().toISOString(), characters });
    }
    // Everything from before signing in leaves this device: on the account, or in the downloaded file.
    for (const r of unowned.current) if (!logs.current.has(r.id) || leave.includes(r)) await db.remove(r.id);
    unowned.current = [];
    setMoveOver(null);
    setSelectedId((cur) => (cur && logs.current.has(cur) ? cur : [...logs.current.keys()][0] ?? null));
    setVersion((v) => v + 1);
    refreshCount();
    await syncAll();
    const said = [`${logs.current.size} character${logs.current.size === 1 ? "" : "s"} on your account.`, leave.length ? `${leave.length} downloaded as a file.` : "", ...notes].filter(Boolean).join(" ");
    setToast({ id: Date.now(), text: said, canUndo: false });
    return said;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Records an operation on the selected character and shows what happened. */
  /** Records an operation and returns any follow-up it asks for (a concentration check). */
  const act = useCallback(
    (type: OperationType, asked: unknown, label: string): Prompt[] => {
      if (!log || !selectedId) return [];
      const payload = withAutoChoice(type, asked, log.character);
      // A fast second tap on something that spends: recorded once (commitGuard.ts).
      if (!guard.current.allow(type, payload, Date.now())) {
        setToast({ id: Date.now(), text: "Second tap ignored: that was already recorded.", canUndo: false });
        return log.lastPrompts;
      }
      try {
        const before = log.character;
        const notes = log.record(type, payload);
        // For the app's flourishes (a golden glow on Channel Divinity, Rage's veins).
        window.dispatchEvent(new CustomEvent("dnd-op", { detail: { type, payload, before, after: log.character } }));
        setVersion((v) => v + 1);
        setToast({ id: Date.now(), text: [label, ...notes.filter((n) => n !== label)].join(" "), canUndo: true });
        void persist(log, selectedId);
        return log.lastPrompts;
      } catch (e) {
        setToast({ id: Date.now(), text: `Not saved: ${(e as Error).message}`, canUndo: false });
        return [];
      }
    },
    [log, selectedId, persist],
  );

  /** Records a change on any character on this device (not only the one open): a Sending's note. False if it isn't here. */
  const actOn = useCallback((id: string, type: OperationType, payload: unknown): boolean => {
    const l = logs.current.get(id);
    if (!l) return false;
    try {
      l.record(type, payload);
    } catch {
      return false;
    }
    setVersion((v) => v + 1);
    void persist(l, id);
    return true;
  }, [persist]);

  const undo = useCallback(() => {
    if (!log || !selectedId) return;
    const op = log.undo();
    if (!op) return;
    guard.current.reset();
    setVersion((v) => v + 1);
    setToast({ id: Date.now(), text: "Undone.", canUndo: false });
    void persist(log, selectedId);
  }, [log, selectedId, persist]);

  /** Saves a roll to the selected character's history (newest first, capped). */
  const addRoll = useCallback(
    (r: RollRecord) => {
      if (!log || !selectedId) return;
      rolls.current.set(selectedId, [r, ...(rolls.current.get(selectedId) ?? [])].slice(0, MAX_ROLLS));
      // For the flourishes (a crit, a natural 1, Sneak Attack): once, when the roll is saved.
      window.dispatchEvent(new CustomEvent("dnd-roll", { detail: r }));
      setVersion((v) => v + 1);
      void persist(log, selectedId);
    },
    [log, selectedId, persist],
  );

  /** Saves a roll to any character on this device (a save the app rolled for it while it was away). */
  const addRollTo = useCallback(
    (id: string, r: RollRecord) => {
      const l = logs.current.get(id);
      if (!l) return false;
      const list = rolls.current.get(id) ?? [];
      if (list.some((x) => x.id === r.id)) return true;
      rolls.current.set(id, [r, ...list].sort((a, b) => b.at - a.at).slice(0, MAX_ROLLS));
      setVersion((v) => v + 1);
      void persist(l, id);
      return true;
    },
    [persist],
  );

  // A roll changed after it was saved (Lucky, Inspiration, Favored by the Gods: Composer's "dnd-roll-update"): the
  // saved one is replaced, so the history shows what counted.
  useEffect(() => {
    const h = (e: Event) => {
      const r = (e as CustomEvent<RollRecord>).detail;
      if (!log || !selectedId) return;
      const list = rolls.current.get(selectedId) ?? [];
      if (!list.some((x) => x.id === r.id)) return;
      rolls.current.set(selectedId, list.map((x) => (x.id === r.id ? r : x)));
      setVersion((v) => v + 1);
      void persist(log, selectedId);
    };
    window.addEventListener("dnd-roll-update", h);
    return () => window.removeEventListener("dnd-roll-update", h);
  }, [log, selectedId, persist]);

  /**
   * The DM opens a player's character from the admin page: it stays on the player's account, changes go
   * straight there (marked as the DM's), and it's kept in memory on this device only, never in its saves.
   */
  const openPlayers = useCallback(async (id: string): Promise<string | undefined> => {
    const a = acct.current;
    if (a.kind !== "cloud" || !a.me.admin) return "Only the DM can open a player's character.";
    if (!a.online) return "Opening a player's character needs a connection.";
    if (logs.current.has(id)) {
      // Open already: shown at once, what changed on its account coming in behind.
      select(id);
      if (isPlayers(id)) void pullPlayers(id).then((n) => n && setVersion((v) => v + 1));
      return undefined;
    }
    const first = ![...logs.current.keys()].some(isPlayers);
    const r = await cloud.current.get(id);
    if (r === "offline") return "No connection.";
    if (r === "signed-out") return "Sign in again first.";
    if ("error" in r) return r.error;
    stubMissing(referencesOf(r.data.snapshot, r.data.ops));
    const l = new CharacterLog(CharacterSchema.parse(r.data.snapshot), registry, clock, "dm", parseOps(r.data.ops), r.data.undone);
    logs.current.set(id, l);
    rolls.current.set(id, r.data.rolls ?? []);
    if (r.data.fixtureHash) fixtureHashes.current.set(id, r.data.fixtureHash);
    meta.current.set(id, { serverVersion: r.version, rev: 0, player: r.owner });
    select(id);
    setVersion((v) => v + 1);
    // Said for the first one opened; going from one to the next, the banner says whose each is.
    if (first && !FRAME) setToast({ id: Date.now(), text: `${l.character.name} (${r.owner}) open: your changes go to their account.`, canUndo: false });
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * The DM sends something to players' characters (an effect, damage, healing): recorded on each as the DM's
   * change and saved to their account at once; their apps take it in on the next sync. A character the DM has
   * open here gets it in place. Each target gets its own effect instance.
   */
  const dmSend = useCallback(async (ids: string[], type: OperationType | { type: OperationType; payload: Record<string, unknown> }[], payload: Record<string, unknown> = {}): Promise<{ sent: string[]; failed: string[] }> => {
    // Several changes at once (Polymorph: the effect, then the form tied to it); "$instance" is each target's own effect id.
    const list = Array.isArray(type) ? type : [{ type, payload }];
    const sent: string[] = [];
    const failed: string[] = [];
    const a = acct.current;
    if (a.kind !== "cloud" || !a.me.admin) return { sent, failed: ["Only the DM can send."] };
    for (const id of ids) {
      const inst = crypto.randomUUID();
      const ops = list.map((o) => ({ type: o.type, payload: JSON.parse(JSON.stringify(o.payload).replaceAll('"$instance"', JSON.stringify(inst)).replaceAll('"instanceId":"x"', `"instanceId":${JSON.stringify(inst)}`)) as Record<string, unknown> }));
      const open = logs.current.get(id);
      try {
        if (open && isPlayers(id)) {
          for (const o of ops) open.record(o.type, o.payload);
          void persist(open, id);
          sent.push(open.character.name);
          continue;
        }
        const r = await cloud.current.get(id);
        if (typeof r !== "object" || "error" in r) {
          failed.push(`${id}: ${typeof r === "object" ? r.error : r}`);
          continue;
        }
        // As the party's reading has it opened already, unless it's their writing that's changed.
        const { character: ch } = others.current.open(ops.some((o) => isPrivate(o.type)) ? { id, data: r.data } : { id: `party:${id}`, data: asParty(r.data) });
        for (const o of r.data.ops as { at?: unknown }[]) if (typeof o?.at === "string" && /^\d+-\d+-/.test(o.at)) clock.observe(o.at);
        const l = new CharacterLog(ch, registry, clock, "dm");
        for (const o of ops) l.record(o.type, o.payload);
        const saved = await cloud.current.save({ ...r.data, ops: [...r.data.ops, ...l.operations] }, r.name, r.version);
        if (saved.kind === "saved") sent.push(l.character.name);
        else failed.push(`${l.character.name}: ${saved.kind === "error" ? saved.message : saved.kind}`);
      } catch (e) {
        failed.push(`${id}: ${(e as Error).message}`);
      }
    }
    setVersion((v) => v + 1);
    return { sent, failed };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * C3: a player's character as it stands now, for the DM's monsters (its AC, saves, and what it could react with):
   * the one open here, or the account's copy.
   */
  const dmRead = useRef(new Map<string, { version: number; sheet: DerivedSheet }>());
  const dmSheet = useCallback(async (id: string, version?: number): Promise<DerivedSheet | undefined> => {
    // With its temporary hit points (Armor of Agathys hits back only while there are some).
    const open = logs.current.get(id);
    if (open) return Object.assign(derive(open.character, registry), { tempHp: open.character.hp.temp, toggles: open.character.toggles ?? [] });
    // Read already at this version: by the party's reading, or here.
    const near = partyCache.current.get(id);
    if (version !== undefined && near && Number(near.key.split("|")[0]) === version) return { ...near.mate.sheet, tempHp: near.mate.character.hp.temp, toggles: near.mate.character.toggles ?? [] } as unknown as DerivedSheet;
    const had = dmRead.current.get(id);
    if (version !== undefined && had?.version === version) return had.sheet;
    const r = await cloud.current.get(id);
    if (typeof r !== "object" || "error" in r) return undefined;
    const { character: ch } = others.current.open({ id: `party:${id}`, data: asParty(r.data) });
    const sheet = Object.assign(derive(ch, registry), { tempHp: ch.hp.temp, toggles: ch.toggles ?? [] });
    dmRead.current.set(id, { version: r.version, sheet });
    return sheet;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** A character as it stands at the account (whoever stands beside it is read from it). */
  const dmCharacter = useCallback(async (id: string): Promise<Character | undefined> => {
    const open = logs.current.get(id);
    if (open) return open.character;
    const r = await cloud.current.get(id);
    if (typeof r !== "object" || "error" in r) return undefined;
    return others.current.open({ id: `party:${id}`, data: asParty(r.data) }).character;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** C5b: a character's snapshot and operations as the account has them now (the combat summary replays them). */
  const dmRaw = useCallback(async (id: string): Promise<{ snapshot: Character; ops: Operation[] } | undefined> => {
    const r = await cloud.current.get(id);
    if (typeof r === "object" && !("error" in r)) {
      stubMissing(referencesOf(r.data.snapshot, r.data.ops));
      return { snapshot: CharacterSchema.parse(r.data.snapshot), ops: parseOps(r.data.ops) };
    }
    const open = logs.current.get(id);
    return open ? { snapshot: open.base, ops: [...open.operations] } : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Closes a player's character on the DM's device (what's still unsent goes first). */
  const closePlayers = useCallback(async (id: string) => {
    const m = meta.current.get(id);
    if (!m?.player) return;
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    if (m.dirty) await push(id);
    if (meta.current.get(id)?.dirty) {
      setToast({ id: Date.now(), text: "Not closed: some changes haven't reached the player's account yet. Try again when online.", canUndo: false });
      return;
    }
    logs.current.delete(id);
    rolls.current.delete(id);
    meta.current.delete(id);
    setSelectedId((cur) => (cur === id ? ([...logs.current.keys()].find((k) => !isPlayers(k)) ?? [...logs.current.keys()][0] ?? null) : cur));
    setVersion((v) => v + 1);
    refreshCount();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const select = useCallback((id: string) => {
    setSelectedId(id);
    // In a window on the tabletop: the app itself stays with the one it had.
    if (FRAME) return;
    try {
      localStorage.setItem("selected-character", id);
    } catch {
      /* the choice just won't be remembered */
    }
  }, []);

  const roster = useMemo(
    () => [...logs.current.entries()].map(([id, l]) => ({ id, name: l.character.name, summary: summarize(l.character), character: l.character, ...(meta.current.get(id)?.player ? { player: meta.current.get(id)!.player } : {}) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, version],
  );

  const exportSelected = useCallback(() => {
    if (!log || !character) return;
    // (the same file as a deleted character's: fileOf)
    const data = { format: "table-companion/character@1", character, operations: log.operations, rolls: rolls.current.get(selectedId ?? "") ?? [] };
    download(`${character.name}.json`, data);
  }, [log, character, selectedId]);

  /** Every character on this device in one file: the backup to keep somewhere else. */
  const exportAll = useCallback(() => {
    const characters = [...logs.current.entries()].filter(([id]) => !isPlayers(id)).map(([id, l]) => ({ format: "table-companion/character@1", character: l.character, operations: l.operations, rolls: rolls.current.get(id) ?? [] }));
    if (!characters.length) return;
    download(`D&D Companion backup ${new Date().toLocaleDateString("sv-SE")}.json`, { format: "table-companion/backup@1", exportedAt: new Date().toISOString(), characters });
    markBackup();
    setVersion((v) => v + 1); // the reminder goes away
  }, []);

  /**
   * The oldest change not in a full backup yet: the earliest change recorded after
   * the last backup (with none ever, any change). Undefined: nothing to back up.
   */
  const oldestUnsaved = useMemo((): number | undefined => {
    if (!ready) return undefined;
    const since = lastBackup() ?? 0;
    let oldest: number | undefined;
    for (const l of logs.current.values()) {
      for (const op of l.operations) {
        const ms = HybridClock.parse(op.at).ms;
        if (ms > since && (oldest === undefined || ms < oldest)) oldest = ms;
      }
    }
    return oldest;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, version]);

  /**
   * Adds a character (a new one from the builder, or an imported file) and selects it. On the account,
   * a new one counts toward the limit: past it, it isn't added (false).
   */
  const create = useCallback(
    async (c: Character, label = `${c.name} created.`): Promise<boolean> => {
      const a = acct.current;
      if (a.kind === "cloud" && !logs.current.has(c.id)) {
        const limitMsg = (n: number) => `You've reached your limit of ${n} characters. Delete one, or ask your DM for more.`;
        if (a.me.limit !== null && logs.current.size >= a.me.limit) {
          setToast({ id: Date.now(), text: `${c.name} wasn't added. ${limitMsg(a.me.limit)}`, canUndo: false });
          return false;
        }
        if (a.online && !a.signedOut) {
          let data: CloudData = { id: c.id, snapshot: c, ops: [], rolls: [] };
          let r = await cloud.current.save(data, c.name);
          if (r.kind === "foreign") {
            // A file from another account's character: it comes in as a copy of its own.
            const id = crypto.randomUUID();
            c = { ...c, id };
            data = { ...data, id, snapshot: c };
            r = await cloud.current.save(data, c.name);
          }
          if (r.kind === "limit") {
            setToast({ id: Date.now(), text: `${c.name} wasn't added. ${limitMsg(r.limit)}`, canUndo: false });
            return false;
          }
          if (r.kind === "saved") meta.current.set(c.id, { serverVersion: r.version, rev: 0 });
        }
      }
      const l = new CharacterLog(CharacterSchema.parse(c), registry, clock, "player");
      logs.current.set(c.id, l);
      rolls.current.set(c.id, []);
      fixtureHashes.current.delete(c.id);
      deleted.current.delete(c.id);
      await persist(l, c.id);
      select(c.id);
      setVersion((v) => v + 1);
      setToast({ id: Date.now(), text: label, canUndo: false });
      return true;
    },
    [persist, select],
  );

  /**
   * Reads an exported character file. Returns the character, or why it can't be
   * read; `exists` says a character with that id is already on this device.
   */
  const readImport = useCallback((text: string): { character?: Character; exists?: boolean; error?: string } => {
    try {
      const data = JSON.parse(text) as { format?: string; character?: unknown };
      if (data.format !== "table-companion/character@1" || !data.character) return { error: "That isn't a character file exported from this app." };
      const character = CharacterSchema.parse(data.character);
      for (const cl of character.classes) if (!registry.has(cl.class)) return { error: `It uses a class this app doesn't have: ${cl.class}.` };
      if (!registry.has(character.race)) return { error: `It uses a race this app doesn't have: ${character.race}.` };
      stubMissing(referencesOf(character, ((data as { operations?: { type: string; payload: unknown }[] }).operations ?? [])));
      return { character, exists: logs.current.has(character.id) };
    } catch (e) {
      return { error: `Couldn't read it: ${(e as Error).message}` };
    }
  }, []);

  /** Deletes a character: it moves to the deleted list, with everything it had, and can be restored. */
  const remove = useCallback(
    async (id: string) => {
      const l = logs.current.get(id);
      if (!l) return;
      // A player's character the DM has open: only closed here, never deleted from their account.
      if (isPlayers(id)) return void closePlayers(id);
      const name = l.character.name;
      const a = acct.current;
      if (a.kind === "cloud") {
        // On the account: its file is downloaded, then it's deleted for good (no bin).
        if (!a.online || a.signedOut) {
          setToast({ id: Date.now(), text: `Deleting ${name} needs a connection: nothing was deleted.`, canUndo: false });
          return;
        }
        download(`${name}.json`, fileOf(recordOf(id)!));
        const r = meta.current.get(id)?.serverVersion !== undefined ? await cloud.current.remove(id) : "deleted";
        if (r !== "deleted") {
          setToast({ id: Date.now(), text: `${name} wasn't deleted: ${typeof r === "object" ? r.error : r === "offline" ? "no connection" : "sign in again"}. Its file was downloaded anyway.`, canUndo: false });
          return;
        }
        await db.remove(id);
        logs.current.delete(id);
        rolls.current.delete(id);
        meta.current.delete(id);
        const next = [...logs.current.keys()][0];
        if (next) select(next);
        else setSelectedId(null);
        setVersion((v) => v + 1);
        refreshCount();
        setToast({ id: Date.now(), text: `${name} deleted for good. Their file was downloaded: import it to bring them back.`, canUndo: false });
        return;
      }
      const rec: StoredCharacter & { deletedAt: number } = { id, snapshot: l.base, ops: [...l.operations], undone: l.undone, rolls: rolls.current.get(id) ?? [], deletedAt: Date.now() };
      const hash = fixtureHashes.current.get(id);
      if (hash) rec.fixtureHash = hash;
      try {
        await db.put(rec);
      } catch (e) {
        setError(`Couldn't delete: ${(e as Error).message}`);
        return;
      }
      deleted.current.set(id, rec);
      logs.current.delete(id);
      rolls.current.delete(id);
      const next = [...logs.current.keys()][0];
      if (next) select(next);
      else setSelectedId(null);
      setVersion((v) => v + 1);
      setToast({ id: Date.now(), text: `${name} deleted. You can restore them from Deleted characters.`, canUndo: false });
    },
    [select],
  );

  /** Brings a deleted character back exactly as they were. */
  const restore = useCallback(
    async (id: string) => {
      const rec = deleted.current.get(id);
      if (!rec) return;
      stubMissing(referencesOf(rec.snapshot, rec.ops));
      const snapshot = CharacterSchema.parse(rec.snapshot);
      const ops = parseOps(rec.ops);
      const l = new CharacterLog(snapshot, registry, clock, "player", ops, rec.undone);
      const back: StoredCharacter = { id, snapshot: rec.snapshot, ops: rec.ops, undone: rec.undone ?? {}, rolls: rec.rolls ?? [] };
      if (rec.fixtureHash) back.fixtureHash = rec.fixtureHash;
      await db.put(back);
      deleted.current.delete(id);
      logs.current.set(id, l);
      rolls.current.set(id, rec.rolls ?? []);
      if (rec.fixtureHash) fixtureHashes.current.set(id, rec.fixtureHash);
      select(id);
      setVersion((v) => v + 1);
      setToast({ id: Date.now(), text: `${l.character.name} restored.`, canUndo: false });
    },
    [select],
  );

  /** Removes a deleted character for good. */
  const purge = useCallback(async (id: string) => {
    const name = deleted.current.get(id)?.snapshot.name ?? "Character";
    await db.remove(id);
    deleted.current.delete(id);
    setVersion((v) => v + 1);
    setToast({ id: Date.now(), text: `${name} is gone for good.`, canUndo: false });
  }, []);

  const deletedList = useMemo(
    () =>
      [...deleted.current.values()]
        .sort((a, b) => b.deletedAt - a.deletedAt)
        .map((r) => {
          let summary = "";
          let name = r.snapshot.name;
          try {
            const c = new CharacterLog(CharacterSchema.parse(r.snapshot), registry, clock, "player", parseOps(r.ops)).character;
            name = c.name;
            summary = summarize(c);
          } catch {
            /* a class this device no longer has */
          }
          return { id: r.id, name, summary, deletedAt: r.deletedAt };
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, version],
  );

  return { ready, error, character, sheet, roster, selectedId, select, act, undo, canUndo: !!log?.canUndo, toast, setToast, history: log?.history ?? [], exportSelected, exportAll, oldestUnsaved, addRoll, addRollTo, rolls: (selectedId && rolls.current.get(selectedId)) || [], create, readImport, remove, restore, purge, deleted: account.kind === "cloud" ? [] : deletedList, account, moveOver, doMoveOver, retrySync: () => void syncAll(), syncNow: syncAll, behind, sheetOf, openPlayers, closePlayers, dmSend, dmSheet, dmRaw, dmCharacter, actOn, party, partySend, refreshParty: () => void refreshParty(), has: (id: string) => logs.current.has(id), playerOf: (id: string | null) => (id ? meta.current.get(id)?.player : undefined) };
}

/** Another character of my campaigns: its sheet as the party sees it, and as a target. */
export interface PartyMate {
  id: string;
  name: string;
  /** My characters in the same campaign. */
  with: string[];
  character: Character;
  sheet: DerivedSheet;
  target: FriendlyTarget;
  /** Their campaign is in session (the DM started it): only then can they be targeted. */
  active: boolean;
  /** Friendly fire in their campaign: off, they can be helped (healed, buffed) but not attacked or made to save. */
  friendlyFire: boolean;
  /** For the DM: its campaign, and its player's account. */
  campaign?: string;
  owner?: string;
}
function mate(id: string, name: string, withIds: string[], character: Character, active: boolean, friendlyFire = true): PartyMate {
  const sheet = derive(character, registry);
  return { id, name, with: withIds, character, sheet, target: partyTarget(id, character, sheet, registry), active, friendlyFire };
}

export function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}


/** The character files inside a backup (or the one character file), for importing. */
export function filesIn(text: string): string[] {
  try {
    const data = JSON.parse(text) as { format?: string; characters?: unknown[] };
    if (data.format === "table-companion/backup@1" && Array.isArray(data.characters)) return data.characters.map((x) => JSON.stringify(x));
  } catch {
    /* not JSON: readImport says so */
  }
  return [text];
}

function summarize(c: Character): string {
  return c.classes.map((cl) => `${registry.get(cl.class, "class").name} ${cl.level}`).join(" / ");
}

/** Short fingerprint of a reference character, to notice when a new version ships. */
function hashOf(c: Character): string {
  const text = JSON.stringify(c);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** A character's export file (the same as "Export as a file"), from a saved record. */
export function fileOf(r: StoredCharacter) {
  let character: Character = r.snapshot;
  try {
    character = new CharacterLog(CharacterSchema.parse(r.snapshot), registry, clock, "player", parseOps(r.ops)).character;
  } catch {
    /* a class this device no longer has: the starting snapshot */
  }
  return { format: "table-companion/character@1", character, operations: r.ops, rolls: r.rolls ?? [] };
}

/** The move-over screen's list: played characters first, untouched reference characters last. */
function moveOverOf(records: StoredCharacter[], me: Me, onAccount: number): MoveOver {
  const active = records
    .filter((r) => !r.deletedAt)
    .map((r) => {
      const f = fileOf(r);
      let summary = "";
      try {
        summary = summarize(f.character);
      } catch {
        /* unknown class */
      }
      return { id: r.id, name: f.character.name, summary, played: r.ops.length > 0 || !r.fixtureHash };
    })
    .sort((a, b) => Number(b.played) - Number(a.played));
  const bin = records.filter((r) => r.deletedAt).map((r) => ({ id: r.id, name: fileOf(r).character.name }));
  return { active, bin, room: me.limit === null ? null : Math.max(0, me.limit - Math.max(onAccount, me.count)) };
}

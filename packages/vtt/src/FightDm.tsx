import { useMemo, useRef, useState, type ReactNode } from "react";
import { dmName, isOf, settled, type Fight, type FightDo, type Fighter, type MonsterChange } from "@dnd/vtt-contract";
import { api, ApiError } from "./api";
import type { Away } from "./useBesides";
import type { Changes } from "./useChanges";
import { SentNote } from "./SentNote";
import { asError } from "./useLoaded";
import { FightList } from "./FightList";
import { Conditions, HurtForm } from "./HurtForm";
import { monsterMarks } from "./shared/turns";
import { TurnChips } from "./TurnChips";
import type { Shown } from "./TokenLayer";

const hpOf = (f: Fighter) => `${f.hp}${f.temp ? `+${f.temp}` : ""}/${f.maxHp}`;

type Points = Pick<Fighter, "hp" | "temp" | "conditions" | "used">;
/**
 * The companion's combat, and what the DM does to it: a monster's hit points and conditions show at once, worked out
 * as the companion will, and are sent one after the other; turns wait for its word.
 */
export function useFightDo(campaign: string, heard: Fight | null, failed: (e: ApiError) => void) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string>();
  /** What monsters come to by what's on its way. */
  const [laid, setLaid] = useState<Record<string, Points & { by: number }>>({});
  const count = useRef(0);
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const fight = useMemo(() => heard && { ...heard, order: heard.order.map((f) => (laid[f.key] ? (({ by: _, ...p }) => ({ ...f, ...p }))(laid[f.key]!) : f)) }, [heard, laid]);
  const latest = useRef(fight);
  latest.current = fight;
  const queue = <T,>(go: () => Promise<T>): Promise<T> => {
    const next = line.current.then(go);
    line.current = next.catch(() => undefined);
    return next;
  };
  const act = async (what: Extract<FightDo, { do: "begin" | "next" | "prev" }>) => {
    const f = latest.current;
    if (!f || busy) return;
    setBusy(true);
    try {
      const r = await queue(() => api.fight(campaign, f.id, what));
      if (what.do !== "prev") setSaid(r.said);
    } catch (e) {
      failed(asError(e));
    } finally {
      setBusy(false);
    }
  };
  /** Thrown when it doesn't go through: they're as they were. */
  const monsters = async (changes: MonsterChange[]): Promise<void> => {
    const f = latest.current;
    if (!f) throw new ApiError("The combat is over.", "refused");
    const by = ++count.current;
    const to: typeof laid = {};
    for (const c of changes) {
      const m = f.order.find((x) => x.key === c.key);
      const p = m && settled({ ...m, ...to[c.key] }, c);
      if (m && p) to[c.key] = { ...laid[c.key], ...to[c.key], ...p, by };
    }
    setLaid((was) => ({ ...was, ...to }));
    const lift = () => setLaid((was) => Object.fromEntries(Object.entries(was).filter(([, p]) => p.by !== by)));
    try {
      const r = await queue(() => api.fight(campaign, f.id, { do: "many", changes }));
      // By now the room has told of it, or is about to.
      setTimeout(lift, 500);
      if (r.missed) throw new ApiError(`${r.missed} of them ${r.missed === 1 ? "has" : "have"} changed or left the combat since.`, "refused");
    } catch (e) {
      if (!(e instanceof ApiError && e.code === "refused")) lift();
      else setTimeout(lift, 0);
      throw e;
    }
  };
  return { fight, act, monsters, busy, said };
}
export type FightHand = ReturnType<typeof useFightDo>;

/** The DM's: whose turn, on to the next, and the combat's monsters onto the map. */
export function FightDm({ fight, tokens, hand, find, place, besides, placeBeside, reveal, move, turn, counting, count }: { fight: Fight; tokens: Shown[]; hand: FightHand; find: (token: string) => void; place: (monsters: Fighter[], hidden: boolean) => Promise<void>; /** S1: those beside characters who aren't on the map. */ besides: Away[]; placeBeside: (all: Away[]) => Promise<void>; reveal: (tokens: string[]) => void; /** The movement of the one whose turn it is. */ move?: ReactNode; /** What it has left beside that. */ turn?: ReactNode; counting: boolean; count: (on: boolean) => void }) {
  const [hidden, setHidden] = useState(true);
  const [placing, setPlacing] = useState(false);
  const tokenOf = (f: Fighter) => tokens.find((t) => isOf(f, t));
  const away = fight.order.filter((f) => f.kind === "monster" && (f.hp ?? 0) > 0 && !tokenOf(f));
  const unseen = fight.order.flatMap((f) => (f.kind === "monster" && tokenOf(f)?.hidden ? [tokenOf(f)!.id] : []));
  return (
    <FightList
      round={fight.round}
      begun={fight.turn !== null}
      turn={fight.turn}
      find={find}
      rows={fight.order.map((f) => {
        const t = tokenOf(f);
        const n = t?.character ? t.numbers : undefined;
        return { key: f.key, name: dmName(f, f.name), init: f.init, monster: f.kind === "monster", ...(f.out ? { out: true } : {}), ...(f.after ? { after: true } : {}), ...(f.kind === "monster" ? { note: hpOf(f), down: f.hp === 0 } : n ? { note: f.kind === "summon" && (f.members?.length ?? 0) > 1 ? tokens.filter((x) => isOf(f, x) && x.numbers).map((x) => x.numbers!.hp).join(" · ") : `${n.hp}/${n.max}` } : {}), token: t?.id ?? null };
      })}
    >
      {turn}
      {hand.said && (
        <p className="fight-said" role="status">
          {hand.said}
        </p>
      )}
      {away.length > 0 && (
        <div className="fight-do">
          <button
            className="plain"
            disabled={placing}
            onClick={() => {
              setPlacing(true);
              void place(away, hidden).finally(() => setPlacing(false));
            }}
          >
            {away.length === 1 ? `Place ${dmName(away[0]!, away[0]!.name)}` : `Place ${away.length} monsters`}
          </button>
          <label className="check">
            <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
            <span>Hidden</span>
          </label>
        </div>
      )}
      {besides.length > 0 && (
        <div className="fight-do">
          <button
            className="plain"
            disabled={placing}
            onClick={() => {
              setPlacing(true);
              void placeBeside(besides).finally(() => setPlacing(false));
            }}
          >
            {besides.length === 1 ? `Place ${besides[0]!.name} beside ${besides[0]!.whose}` : `Place ${besides.length} beside ${[...new Set(besides.map((b) => b.whose))].join(", ")}`}
          </button>
        </div>
      )}
      {unseen.length > 0 && (
        <div className="fight-do">
          <button className="plain" onClick={() => reveal(unseen)}>
            {unseen.length === 1 ? "Reveal the hidden one" : `Reveal ${unseen.length} hidden`}
          </button>
        </div>
      )}
      {move}
      {fight.turn !== null && (
        <label className="check fight-count">
          <input type="checkbox" checked={counting} onChange={(e) => count(e.target.checked)} />
          <span>Count movement</span>
        </label>
      )}
      <div className="fight-do">
        {fight.turn === null ? (
          <button className="btn grow" disabled={hand.busy || !fight.order.length} onClick={() => void hand.act({ do: "begin" })}>
            Begin
          </button>
        ) : (
          <>
            <button className="plain" disabled={hand.busy} onClick={() => void hand.act({ do: "prev", from: fight.turn!, round: fight.round })}>
              Back
            </button>
            <button className="btn grow" disabled={hand.busy} onClick={() => void hand.act({ do: "next", from: fight.turn!, round: fight.round })}>
              Next turn
            </button>
          </>
        )}
      </div>
    </FightList>
  );
}

/** A monster of the combat, on its token's panel: its numbers are the companion's, and change there. */
export function FighterPart({ f, changes }: { f: Fighter; changes: Changes }) {
  const on = f.conditions ?? [];
  return (
    <div className="numbers">
      <p className="big">
        <strong>
          {f.hp}
          {!!f.temp && <span className="temp"> + {f.temp}</span>} / {f.maxHp}
        </strong>{" "}
        HP <strong>{f.ac}</strong> AC
      </p>
      <HurtForm act={(h) => changes.act(f.key, [{ name: dmName(f, f.name), monster: f, change: { do: h.do === "damage" ? "hurt" : h.do, key: f.key, amount: h.amount } }])} />
      <TurnChips marks={monsterMarks(f.used, true)} use={(what, used) => void changes.act(f.key, [{ name: dmName(f, f.name), monster: f, change: { do: "used", key: f.key, what, used } }])} />
      <SentNote changes={changes} on={f.key} />
      {!!f.effects?.length && <p>Effects: {f.effects.join(", ")}</p>}
      {f.concentration && <p>Concentrating on {f.concentration}</p>}
      <Conditions on={on} set={(c, to) => void changes.act(f.key, [{ name: dmName(f, f.name), monster: f, change: { do: "conditions", key: f.key, conditions: to ? [...on, c] : on.filter((x) => x !== c) } }])} />
    </div>
  );
}

import { useState } from "react";
import type { Fight, FightDo, Fighter } from "@dnd/vtt-contract";
import { api, type ApiError } from "./api";
import { asError } from "./useLoaded";
import { FightList } from "./FightList";
import { Conditions, HurtForm } from "./HurtForm";
import type { Shown } from "./TokenLayer";

const hpOf = (f: Fighter) => `${f.hp}${f.temp ? `+${f.temp}` : ""}/${f.maxHp}`;

/** Does something to the companion's combat, one at a time; what comes of it is told by the room. */
export function useFightDo(campaign: string, fight: Fight | null, failed: (e: ApiError) => void) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string>();
  const act = async (what: FightDo): Promise<boolean> => {
    if (!fight || busy) return false;
    setBusy(true);
    try {
      const r = await api.fight(campaign, fight.id, what);
      if (what.do === "next" || what.do === "begin") setSaid(r.said);
      return true;
    } catch (e) {
      failed(asError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { act, busy, said };
}
export type FightHand = ReturnType<typeof useFightDo>;

/** The DM's: whose turn, on to the next, and the combat's monsters onto the map. */
export function FightDm({ fight, tokens, hand, find, place, reveal }: { fight: Fight; tokens: Shown[]; hand: FightHand; find: (token: string) => void; place: (monsters: Fighter[], hidden: boolean) => Promise<void>; reveal: (tokens: string[]) => void }) {
  const [hidden, setHidden] = useState(true);
  const [placing, setPlacing] = useState(false);
  const tokenOf = (f: Fighter) => tokens.find((t) => (f.kind === "pc" ? !!f.characterId && t.character === f.characterId : t.monster === f.key));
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
        return { key: f.key, name: f.name, init: f.init, monster: f.kind === "monster", ...(f.out ? { out: true } : {}), ...(f.kind === "monster" ? { note: hpOf(f), down: f.hp === 0 } : n ? { note: `${n.hp}/${n.max}` } : {}), token: t?.id ?? null };
      })}
    >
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
            {away.length === 1 ? `Place ${away[0]!.name}` : `Place ${away.length} monsters`}
          </button>
          <label className="check">
            <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
            <span>Hidden</span>
          </label>
        </div>
      )}
      {unseen.length > 0 && (
        <div className="fight-do">
          <button className="plain" onClick={() => reveal(unseen)}>
            {unseen.length === 1 ? "Reveal the hidden one" : `Reveal ${unseen.length} hidden`}
          </button>
        </div>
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
export function FighterPart({ f, hand }: { f: Fighter; hand: FightHand }) {
  const [tests, setTests] = useState<string>();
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
      <HurtForm
        busy={hand.busy}
        act={async (h) => {
          setTests(undefined);
          const ok = await hand.act({ do: h.do === "damage" ? "hurt" : h.do, key: f.key, amount: h.amount });
          if (ok && h.do === "damage" && f.concentration) setTests(`${f.name} was concentrating on ${f.concentration}. Its Constitution save is DC ${Math.max(10, Math.floor(h.amount / 2))} (at 0 hit points it ends): settle it in the Companion.`);
          return ok;
        }}
      />
      {tests && (
        <p className="problem" role="status">
          {tests}
        </p>
      )}
      {!!f.effects?.length && <p>Effects: {f.effects.join(", ")}</p>}
      {f.concentration && <p>Concentrating on {f.concentration}</p>}
      <Conditions on={on} busy={hand.busy} set={(c, to) => void hand.act({ do: "conditions", key: f.key, conditions: to ? [...on, c] : on.filter((x) => x !== c) })} />
    </div>
  );
}

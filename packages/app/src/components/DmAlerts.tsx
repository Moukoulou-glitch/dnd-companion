import { awake } from "../frame";
import { useCallback, useEffect, useState } from "react";
import { AdminApi, type Encounter } from "../cloud";
import { attackOutcome, trueName } from "../monsterAsks";
import { answerTurnEnd, noteTurns, stillToAsk, useTurnEnds } from "../legendaryTurns";
import { LegendaryAsk } from "./DmCombat";
import { MonsterHits, MonsterIncoming, type MonsterAsks } from "./MonsterActs";

const api = new AdminApi();

/** The monsters' hits on characters whose damage isn't rolled yet. */
export const hitsToRoll = (ma: Pick<MonsterAsks, "asks" | "kept">) =>
  ma.asks.filter((a) => a.fromId.startsWith("m:") && a.body.kind === "attack" && (!!a.answer || a.turn === "done") && !!ma.kept[a.id]?.attack && !ma.kept[a.id]?.damaged && attackOutcome(a).hit);

/**
 * P1: what a monster waits on the DM for, at the top of the screen wherever they are (a player's sheet, the first
 * page): players' attacks, damage and saves to settle, its own hits to roll damage for, a legendary action at the
 * end of a turn. Answered here as on the Combat page; it folds to a line, and is gone when nothing's left.
 */
export function DmAlerts({ ma, onCombat, onMonster }: { ma: MonsterAsks; onCombat: () => void; onMonster: (enc: string, key: string) => void }) {
  const ends = useTurnEnds();
  const [list, setList] = useState<Encounter[]>([]);
  const [folded, setFolded] = useState(false);
  const incoming = ma.asks.filter((a) => a.targetId.startsWith("m:") && !a.answer);
  const hits = hitsToRoll(ma);
  const ended = Object.keys(ends);
  // The monsters' numbers are in the DM's own view of the combats: read while something waits.
  const waits = [...incoming, ...hits].map((a) => a.id).join() + "|" + ended.map((id) => `${id}:${ends[id]!.turn}:${ends[id]!.round}`).join();
  const any = waits !== "|";
  const load = useCallback(async () => {
    const r = await api.combats();
    if ("error" in r) return;
    setList(r.encounters);
    noteTurns(r.encounters);
  }, []);
  useEffect(() => {
    if (!any) return;
    void load();
    const every = setInterval(() => awake() && void load(), 3000);
    return () => clearInterval(every);
  }, [any, waits, load]);
  // A turn that ended with no legendary creature to ask: nothing to say.
  useEffect(() => {
    for (const id of Object.keys(ends)) {
      const e = list.find((x) => x.id === id);
      if (e && e.turn === ends[id]!.turn && !stillToAsk(e, ends[id]).length) answerTurnEnd(id);
    }
  }, [ends, list]);
  const has = (key: string) => list.some((e) => e.order.some((o) => o.key === key));
  const settle = incoming.filter((a) => has(a.targetId));
  const roll = hits.filter((a) => has(a.fromId));
  const legends = list.flatMap((e) => stillToAsk(e, ends[e.id]).map((x) => ({ e, x })));
  const n = settle.length + roll.length + legends.length;
  const shown = n > 0 || !!ma.note;
  useEffect(() => {
    if (!shown) setFolded(false);
  }, [shown]);
  if (!shown) return null;
  const nameOf = (key: string, or: string) => {
    const m = list.flatMap((e) => e.order).find((o) => o.key === key);
    return m ? trueName(m) : or;
  };
  const first = settle[0] ? `${settle[0].fromName} → ${nameOf(settle[0].targetId, settle[0].targetName)}` : roll[0] ? `${nameOf(roll[0].fromId, roll[0].fromName)} hits ${roll[0].targetName}` : legends[0] ? `Legendary action? ${trueName(legends[0].x)}` : ma.note;
  const run = async (p: Promise<unknown>) => {
    const r = (await p) as { error?: string } | undefined;
    if (r?.error) ma.say(r.error);
    await load();
  };
  return (
    <section className={`dm-alerts${folded ? " folded" : ""}`} aria-label="Monsters waiting for you">
      <button className="dm-alerts-head" aria-expanded={!folded} onClick={() => setFolded(!folded)}>
        <span aria-hidden="true">⚔</span>
        <span className="dm-alerts-title">{first}</span>
        {n > 1 && <b className="dm-alerts-count">{n}</b>}
        <span className="dm-alerts-arrow" aria-hidden="true">
          ▾
        </span>
      </button>
      {!folded && (
        <div className="dm-alerts-body">
          <MonsterIncoming encounters={list} ma={ma} reload={load} />
          <MonsterHits encounters={list} ma={ma} asks={roll} />
          {legends.map(({ e, x }) => (
            <LegendaryAsk key={`${x.key}:${e.turn}:${e.round}`} e={e} x={x} endedName={ends[e.id]!.endedName} run={run} onMonster={(key) => onMonster(e.id, key)} done={() => answerTurnEnd(e.id, x.key)} />
          ))}
          <button className="link" onClick={onCombat}>
            Open the combat ›
          </button>
        </div>
      )}
    </section>
  );
}

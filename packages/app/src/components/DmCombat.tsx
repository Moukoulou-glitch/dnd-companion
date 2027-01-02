import { awake, onNews } from "../frame";
import { pcLine, type DmPc } from "./DmCharacters";
import { useEffect, useMemo, useRef, useState } from "react";
import { ABILITIES, ABILITY_NAMES, SKILL_NAMES, type CreatureDef, type Skill } from "@dnd/schema";
import { AdminApi, MessagesApi, type CombatHistoryItem, type Encounter, type EncounterEntry } from "../cloud";
import { registry } from "../content";
import type { Ability } from "@dnd/schema";
import { rollOrThrow } from "../dice/quick";
import { rechargeAt, TextList } from "./Shapes";
import { concentrationSave, kindName, legendaryResistance, lrLeftOf, monsterDamage, monsterSheet, saveInText, trueName } from "../monsterAsks";
import { buildSummary, pcPart, type CombatSummary as FightSummary, type LogEntry } from "../fightSummary";
import { CombatLogView, PartySummary } from "./PartySummary";
import { GroupRoll, heldNoMore, MonsterEffects, MonsterRolls } from "./MonsterRolls";
import { StatBlockEditor } from "./StatBlockEditor";
import { loadDmCreatures } from "../dmCreatures";
import { MonsterActs, MonsterIncoming, type DmTools, type MonsterAsks } from "./MonsterActs";
import { DmSend } from "./DmSend";
import { answerTurnEnd, bareName, payLegendary, costNow, legendaryOptions, noteTurns, stillToAsk, useTurnEnds, type LegendaryOption } from "../legendaryTurns";
import type { AdminCampaign } from "../cloud";

const api = new AdminApi();
const mod = (score: number) => Math.floor((score - 10) / 2);
const crText = (n: number) => (n === 0.125 ? "1/8" : n === 0.25 ? "1/4" : n === 0.5 ? "1/2" : String(n));
const d = (sides: number) => (crypto.getRandomValues(new Uint32Array(1))[0]! % sides) + 1;
const CONDITIONS = ["blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious"];

/** The DM's own creatures (C2), kept on this device: a name, AC, hit points, Dexterity, CR and their stat block's text. */
export interface MyCreature {
  id: string;
  name: string;
  ac: number;
  hp: number;
  dex: number;
  cr?: number;
  text?: string;
  // C4: what settles players' attacks and spells on it: save bonuses, damage rules, Magic Resistance.
  saves?: Partial<Record<Ability, number>>;
  resist?: string[];
  immune?: string[];
  vulnerable?: string[];
  conditionImmune?: string[];
  magicResistance?: boolean;
}
const MINE_KEY = "dnd-dm-creatures";
function myCreatures(): MyCreature[] {
  try {
    return JSON.parse(localStorage.getItem(MINE_KEY) ?? "[]") as MyCreature[];
  } catch {
    return [];
  }
}
function saveMyCreatures(list: MyCreature[]) {
  try {
    localStorage.setItem(MINE_KEY, JSON.stringify(list));
  } catch {
    /* fine */
  }
}

/**
 * C1: the DM's Combat page. Only the DM starts a combat, for a campaign in session; the players' apps join it and
 * roll initiative, which arrives here in turn order. The DM begins the first round and moves the turn on (a player
 * ending their turn moves it on too); ending the combat ends it on every phone.
 */
export function DmCombat({ tools, ma, start, openSheet, send, pc }: { tools?: DmTools; /** C3: the monsters' asks of the players and theirs of the monsters, followed by the app (P1: on every page). */ ma: MonsterAsks; /** P1: opened at this monster. */ start?: { enc: string; key: string }; /** V1: a player's character opened on this device (its sheet, in the fight). */ openSheet?: (id: string) => Promise<string | undefined>; /** V1: effects, damage and healing sent to characters. */ send?: Parameters<typeof DmSend>[0]["send"]; /** N1: a character as it is now (hit points, AC, conditions). */ pc?: (id: string) => DmPc | undefined }) {
  const [data, setData] = useState<{ encounters: Encounter[]; campaigns: { name: string; characters: { id: string; name: string; owner: string }[] }[] } | null>(null);
  const [err, setErr] = useState("");
  const busy = useRef(false);
  const load = async (force = false) => {
    // A change of the DM's own shows at once, even with a poll under way.
    if (busy.current && !force) return;
    busy.current = true;
    const r = await api.combats();
    busy.current = false;
    if ("error" in r) setErr(r.error);
    else {
      setErr("");
      setData(r);
      ma.track(r.encounters);
      // L1: a turn that ended: legendary creatures are asked.
      noteTurns(r.encounters);
    }
  };
  useEffect(() => {
    void load();
    const every = setInterval(() => awake() && void load(), 3000);
    const off = onNews("saved", () => void load());
    return () => {
      clearInterval(every);
      off();
    };
  }, []);
  const run = async (p: Promise<unknown>) => {
    const r = (await p) as { error?: string };
    if (r && typeof r === "object" && "error" in r && r.error) setErr(r.error);
    await load(true);
  };
  const [view, setView] = useState<
    | { kind: "add"; enc: string; initial?: CreatureDef }
    | { kind: "monster"; enc: string; key: string }
    // M3: a stat block to edit (a monster's, from the list, or new), and what to do once it's saved.
    | { kind: "edit"; enc: string; start?: CreatureDef; key?: string }
    | { kind: "saved"; enc: string; def: CreatureDef; key?: string }
    // V1: effects, damage or healing for one character in the fight.
    | { kind: "send"; enc: string; id: string; name: string }
    | null
  >(start ? { kind: "monster", ...start } : null);
  // M3: the DM's own stat blocks, from the account, added to this device's content (once).
  const [, setCreatures] = useState(0);
  useEffect(() => {
    if (!tools) return;
    void loadDmCreatures().then((r) => setCreatures((n) => n + 1 + ("error" in r ? 0 : r.list.length)));
  }, [tools]);
  if (!data) return <p className="note">{err || "Loading…"}</p>;
  const vEnc = view ? data.encounters.find((e) => e.id === view.enc) : undefined;
  if (view && vEnc) {
    if (view.kind === "send" && send)
      return (
        <div className="dm-send-one">
          <button className="link back-link" onClick={() => setView(null)}>
            ‹ The combat
          </button>
          <p className="sub-head">For {view.name}</p>
          <DmSend send={send} only={[view.id]} />
        </div>
      );
    if (view.kind === "add") return <AddMonsters key={view.initial?.id ?? "add"} e={vEnc} back={() => setView(null)} run={run} {...(view.initial ? { initial: view.initial } : {})} onEdit={(start) => setView({ kind: "edit", enc: vEnc.id, ...(start ? { start } : {}) })} />;
    if (view.kind === "edit")
      return (
        <StatBlockEditor
          {...(view.start ? { start: view.start } : {})}
          back={() => setView(view.key ? { kind: "monster", enc: vEnc.id, key: view.key } : { kind: "add", enc: vEnc.id })}
          saved={(def) => {
            setCreatures((n) => n + 1);
            setView({ kind: "saved", enc: vEnc.id, def, ...(view.key ? { key: view.key } : {}) });
          }}
        />
      );
    if (view.kind === "saved") {
      const was = view.key ? vEnc.order.find((x) => x.key === view.key) : undefined;
      return (
        <div className="stat-saved">
          <p className="sub-head">Saved: {view.def.name}</p>
          <p className="note">In your account, among your stat blocks (in + Monsters).</p>
          {was && (
            <button
              className="big wide"
              onClick={() =>
                void run(api.combatDo(vEnc.id, "monster", { key: was.key, creature: view.def.id, ac: view.def.ac, ...(was.hp === was.maxHp ? { hp: view.def.hp, maxHp: view.def.hp } : { maxHp: view.def.hp }) })).then(() =>
                  setView({ kind: "monster", enc: vEnc.id, key: was.key }),
                )
              }
            >
              Use it for {trueName(was)}
            </button>
          )}
          <button className="big wide primary" onClick={() => setView({ kind: "add", enc: vEnc.id, initial: view.def })}>
            Add copies to the combat
          </button>
          <button className="link" onClick={() => setView(was ? { kind: "monster", enc: vEnc.id, key: was.key } : null)}>
            {was ? `◂ Back to ${trueName(was)}` : "◂ The combat"}
          </button>
        </div>
      );
    }
    const m = view.kind === "monster" ? vEnc.order.find((x) => x.key === view.key) : undefined;
    if (m)
      return (
        <>
          {tools && <MonsterIncoming encounters={data.encounters} ma={ma} reload={() => load(true)} />}
          <MonsterView e={vEnc} m={m} back={() => setView(null)} run={run} {...(pc ? { look: pc } : {})} {...(tools ? { ma } : {})} onEdit={(start) => setView({ kind: "edit", enc: vEnc.id, key: m.key, ...(start ? { start } : {}) })} />
        </>
      );
  }
  const fighting = new Set(data.encounters.map((e) => e.campaign));
  const idle = data.campaigns.filter((c) => !fighting.has(c.name));
  return (
    <div className="dm-combat">
      {err && <p className="note danger-text">{err}</p>}
      {tools && <MonsterIncoming encounters={data.encounters} ma={ma} reload={() => load(true)} />}
      <Sessions fighting={fighting} changed={() => load(true)} />
      {data.encounters.map((e) => (
        <EncounterCard
          key={e.id}
          e={e}
          run={run}
          {...(pc ? { look: pc } : {})}
          {...(tools ? { tools, ma } : {})}
          onAdd={() => setView({ kind: "add", enc: e.id })}
          onMonster={(key) => setView({ kind: "monster", enc: e.id, key })}
          missing={(data.campaigns.find((c) => c.name === e.campaign)?.characters ?? []).filter((c) => !e.order.some((x) => x.characterId === c.id))}
          {...(openSheet ? { onSheet: (id: string) => void openSheet(id).then((er) => er && setErr(er)) } : {})}
          {...(send ? { onSend: (id: string, name: string) => setView({ kind: "send", enc: e.id, id, name }) } : {})}
        />
      ))}
      {idle.length > 0 && (
        <>
          <p className="sub-head">{data.encounters.length ? "Other campaigns in session" : "Campaigns in session"}</p>
          {idle.map((c) => (
            <StartCombat key={c.name} c={c} run={run} />
          ))}
        </>
      )}
      <PastCombats />
      {!data.encounters.length && !idle.length && <p className="note">No campaign is in session. Start one's session (above, or Admin: Campaigns) to run a combat for it.</p>}
    </div>
  );
}

/**
 * L1: the end of a creature's turn: a legendary creature can take one of its legendary actions (its cost off what
 * it has left), or not now. One that makes an attack ("makes one Claw attack") opens the creature to roll it.
 */
export function LegendaryAsk({ e, x, endedName, run, onMonster, done }: { e: Encounter; x: EncounterEntry; endedName: string; run: (p: Promise<unknown>) => Promise<void>; onMonster: (key: string) => void; done: () => void }) {
  const def = x.creature ? registry.find(x.creature, "creature") : undefined;
  const opts = legendaryOptions(def);
  // Its own turn is the one starting: its legendary actions are already back (the server gave them back as its turn
  // began), so the one it takes now, just before, costs it nothing it would keep.
  const ownTurnNext = e.turn === x.key;
  const left = x.laLeft ?? 0;
  const [used, setUsed] = useState<{ name: string; attack?: string; save?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const use = async (o?: LegendaryOption) => {
    const cost = o ? costNow(o, x.hp ?? 0) : 1;
    setBusy(true);
    const name = o ? bareName(o.name) : "";
    await api.combatDo(e.id, "log", { kind: "legendary", text: `${x.name} takes a legendary action${name ? `: ${name}` : ""}.`, dmText: ownTurnNext ? `After ${endedName}'s turn, just before its own: they all come back now` : `After ${endedName}'s turn · cost ${cost} · ${left - cost} of ${x.laMax} left` });
    if (!ownTurnNext) await run(api.combatDo(e.id, "monster", { key: x.key, laLeft: Math.max(0, left - cost) }));
    else await run(Promise.resolve({}));
    setBusy(false);
    // An attack of its own by that name (Claw → Claws, Bite): rolled from the creature.
    const low = name.toLowerCase();
    const atk = low ? def?.actions?.find((a) => a.attack && (a.name.toLowerCase().startsWith(low) || low.startsWith(a.name.toLowerCase().replace(/s$/, "")))) : undefined;
    // One that asks a save: from its own page, paid already.
    if (o && saveInText(o.text)) {
      payLegendary(e, x.key, o.name);
      setUsed({ name, save: true });
    } else if (atk) setUsed({ name, attack: atk.name });
    else done();
  };
  if (used)
    return (
      <div className="lr-ask legendary-ask">
        <p>
          <b>{trueName(x)}</b>: {used.name}. {used.save ? `Ask its save from ${trueName(x)}: it's paid for already.` : `Roll the ${used.attack} attack from ${trueName(x)}.`}
        </p>
        <div className="enc-actions">
          <button className="big primary" onClick={() => {
            done();
            onMonster(x.key);
          }}>
            Open {trueName(x)}: {used.attack ?? used.name}
          </button>
          <button className="big" onClick={done}>
            Done
          </button>
        </div>
      </div>
    );
  return (
    <div className="lr-ask legendary-ask" role="group" aria-label={`${trueName(x)}: legendary action`}>
      <p>
        <b>End of {endedName}'s turn.</b> Does {trueName(x)} take a legendary action? {ownTurnNext ? "(its own turn is next: those it spends now come back as it starts)" : `(${left} of ${x.laMax} left this round)`}
      </p>
      {opts.length ? (
        <div className="group legendary-options">
          {opts.map((o) => {
            const cost = costNow(o, x.hp ?? 0);
            return (
              <button key={o.name} className="row" disabled={busy || (!ownTurnNext && cost > left)} onClick={() => void use(o)}>
                <div className="row-main">
                  <div className="row-title">{bareName(o.name)}</div>
                  <div className="row-sub">{o.text}</div>
                </div>
                <span className="num">{cost}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <button className="big wide" disabled={busy} onClick={() => void use()}>
          Use one (its options: on its stat block)
        </button>
      )}
      <button className="big wide" disabled={busy} onClick={done}>
        Not now
      </button>
    </div>
  );
}

/**
 * L1: a campaign's combat starts with the characters picked (all, to begin with): one left out isn't in it at all,
 * and can join it later (+ Characters).
 */
function StartCombat({ c, run }: { c: { name: string; characters: { id: string; name: string; owner: string }[] }; run: (p: Promise<unknown>) => Promise<void> }) {
  const [out, setOut] = useState<string[]>([]);
  const inIt = c.characters.filter((x) => !out.includes(x.id));
  return (
    <div className="group enc-start">
      <div className="row">
        <div className="row-main">
          <div className="row-title">{c.name}</div>
          <div className="row-sub">{c.characters.length ? (out.length ? `${inIt.length} of ${c.characters.length} in the combat: tap a name to leave them out or bring them in` : "Everyone in the combat: tap a name to leave them out") : "No characters tagged with it"}</div>
        </div>
      </div>
      {c.characters.length > 0 && (
        <div className="chips start-who" role="group" aria-label={`Who is in ${c.name}'s combat`}>
          {c.characters.map((x) => {
            const on = !out.includes(x.id);
            return (
              <button key={x.id} className={`chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => setOut(on ? [...out, x.id] : out.filter((y) => y !== x.id))}>
                {on ? "✓ " : ""}
                {x.name}
              </button>
            );
          })}
        </div>
      )}
      <button className="big primary wide" disabled={!inIt.length} onClick={() => void run(api.startCombat(c.name, out))}>
        ⚔ Start combat{out.length ? ` with ${inIt.length}` : ""}
      </button>
    </div>
  );
}

/**
 * V1: the campaigns' sessions, turned on and off here as on the Admin page. Out of session, a combat's characters
 * can't heal, attack or give effects to each other: turning off one that's fighting asks once more (warned, not stopped).
 */
function Sessions({ fighting, changed }: { fighting: Set<string>; changed: () => void }) {
  const [list, setList] = useState<AdminCampaign[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const load = async () => {
    const r = await api.campaigns();
    if ("error" in r) setMsg({ text: r.error, bad: true });
    else setList(r.campaigns.filter((c) => c.characters.length || c.active));
  };
  useEffect(() => {
    void load();
  }, []);
  const flip = async (cp: AdminCampaign) => {
    setAsking(null);
    setBusy(true);
    const r = await api.setActive(cp.name, !cp.active);
    setBusy(false);
    if ("error" in r) return setMsg({ text: r.error, bad: true });
    setMsg({ text: r.active ? `${cp.name} is in session.` : `${cp.name} is out of session.` });
    await load();
    changed();
  };
  if (!list) return null;
  const on = list.filter((c) => c.active).length;
  return (
    <details className="sessions-box">
      <summary>
        <span className="row-title">Sessions</span>
        <span className="row-sub"> {on ? `${on} in session` : "none in session"}</span>
      </summary>
      {msg && <p className={`note${msg.bad ? " danger-text" : ""}`}>{msg.text}</p>}
      {!list.length && <p className="note">No Campaign tags yet: give characters one under Admin → Characters.</p>}
      <div className="group">
        {list.map((cp) => (
          <div key={cp.name}>
            <label className="row check session-switch">
              <input type="checkbox" checked={!!cp.active} disabled={busy} aria-label={`${cp.name} in session`} onChange={() => (cp.active && fighting.has(cp.name) ? setAsking(cp.name) : void flip(cp))} />
              <div className="row-main">
                <div className="row-title">{cp.name}</div>
                <div className="row-sub">
                  {cp.active ? "In session" : "Not in session"}
                  {fighting.has(cp.name) ? " · in a combat" : ""} · {cp.characters.map((c) => c.name).join(", ") || "no characters"}
                </div>
              </div>
            </label>
            {asking === cp.name && (
              <div className="warn session-ask">
                {cp.name} is in a combat: out of session, its characters can't heal, attack or give effects to each other. The combat itself goes on.
                <div className="enc-actions">
                  <button className="big" onClick={() => setAsking(null)}>
                    Keep it in session
                  </button>
                  <button className="big danger" onClick={() => void flip(cp)}>
                    End the session
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}

function EncounterCard({ e, run, look, onAdd, onMonster, onSheet, onSend, tools, ma, missing = [] }: { e: Encounter; look?: (id: string) => DmPc | undefined; run: (p: Promise<unknown>) => Promise<void>; onAdd: () => void; onMonster: (key: string) => void; onSheet?: (id: string) => void; onSend?: (id: string, name: string) => void; tools?: DmTools; ma?: MonsterAsks; /** L1: the campaign's characters not in this combat (left out at the start, or taken out). */ missing?: { id: string; name: string; owner: string }[] }) {
  const [joining, setJoining] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  const pc = (op: "out" | "in" | "leave" | "join", extra: Record<string, unknown>) => {
    setPcMenu(null);
    setLeaving(null);
    void run(api.combatDo(e.id, "pc", { op, ...extra }));
  };
  const [group, setGroup] = useState(false);
  // V1: a character's row opened: its sheet, or effects, damage and healing for it.
  const [pcMenu, setPcMenu] = useState<string | null>(null);
  // L1: the turn that just ended: legendary creatures asked.
  const ends = useTurnEnds();
  const asking = stillToAsk(e, ends[e.id]);
  /**
   * C5b: ending it works out the summary first (each character's log over the fight, the combat log's settles),
   * kept for every character in it; without it (a character that can't be read), it ends all the same.
   */
  const [summing, setSumming] = useState(false);
  const endIt = async () => {
    setSumming(true);
    let summary: ReturnType<typeof buildSummary> | undefined;
    try {
      const lg = await new MessagesApi().combatLog(e.id);
      const log = "error" in lg ? [] : (lg.log as LogEntry[]);
      const endedAt = Date.now();
      const parts: ReturnType<typeof pcPart>[] = [];
      for (const p of e.order.filter((x) => x.kind === "pc" && x.characterId)) {
        const raw = await tools?.raw?.(p.characterId!);
        if (raw) parts.push(pcPart(p.characterId!, p.name, raw.snapshot, raw.ops, registry, e.startedAt, endedAt));
      }
      summary = buildSummary({ campaign: e.campaign, round: e.round, startedAt: e.startedAt, monsters: e.order.filter((x) => x.kind === "monster").map((x) => ({ key: x.key, name: x.name, down: (x.hp ?? 0) <= 0 })) }, parts, log, endedAt);
    } catch {
      summary = undefined;
    }
    await run(api.combatDo(e.id, "end", summary ? { summary } : {}));
    setSumming(false);
  };
  const [said, setSaid] = useState("");
  // The turn moves on; a monster whose turn it now is rolls its used recharges (5–6 on a d6 and the like).
  // C5: lair actions on initiative 20 (losing ties), for this combat: kept on this phone.
  const lairKey = `dnd-lair:${e.id}`;
  const [lair, setLair] = useState(() => localStorage.getItem(lairKey) === "1");
  const [lairNow, setLairNow] = useState(false);
  const next = async (action: "next" | "begin") => {
    const before = e.order.find((x) => x.key === e.turn);
    const r = await api.combatDo(e.id, action, action === "next" && e.turn ? { from: e.turn, round: e.round } : {});
    if ("error" in r || "ended" in r) return run(Promise.resolve(r));
    const now = r.order.find((x) => x.key === r.turn);
    // Initiative 20 passed: before the first one below it this round, or at the top of a round that starts below it.
    const newRound = action === "begin" || r.round !== e.round;
    setLairNow(lair && !!now && (now.init ?? 0) < 20 && (newRound ? true : (before?.init ?? 0) >= 20));
    if (now?.kind === "monster" && now.recharge?.length) {
      const back: string[] = [];
      const lines = now.recharge.map((name) => {
        const at = rechargeAt(name) ?? 6;
        const n = d(6);
        if (n >= at) back.push(name);
        return `${name.replace(/\s*\(recharge[^)]*\)/i, "")}: ${n}${n >= at ? ", ready" : ", not yet"}`;
      });
      setSaid(`${trueName(now)}'s recharge: ${lines.join("; ")}.`);
      if (back.length) return run(api.combatDo(e.id, "monster", { key: now.key, recharge: now.recharge.filter((x) => !back.includes(x)) }));
    } else setSaid("");
    return run(Promise.resolve(r));
  };
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [ending, setEnding] = useState(false);
  const waiting = e.order.filter((x) => x.init === null && !x.out && !x.after);
  const turnOf = e.order.find((x) => x.key === e.turn);
  const turnName = turnOf && trueName(turnOf);
  return (
    <section className="enc-card">
      <div className="enc-head">
        <div>
          <div className="enc-campaign">{e.campaign}</div>
          <div className="enc-round">{e.turn ? `Round ${e.round} · ${turnName}'s turn` : "Rolling initiative"}</div>
        </div>
        <span className="enc-badge">⚔</span>
      </div>
      {lairNow && (
        <p className="warn lair-now">
          Initiative 20: the lair acts (before {turnName}).{" "}
          {e.order
            .filter((x) => x.kind === "monster" && (x.hp ?? 0) > 0 && x.creature && registry.find(x.creature, "creature")?.lair)
            .map((x) => (
              <button key={x.key} className="link" onClick={() => onMonster(x.key)}>
                {trueName(x)}
              </button>
            ))}{" "}
          <button className="link" onClick={() => setLairNow(false)}>
            Done
          </button>
        </p>
      )}
      {asking.map((x) => (
        <LegendaryAsk key={`${x.key}:${e.turn}:${e.round}`} e={e} x={x} endedName={ends[e.id]!.endedName} run={run} onMonster={onMonster} done={() => answerTurnEnd(e.id, x.key)} />
      ))}
      {e.order
        .filter((x) => x.kind === "monster" && (x.laMax ?? 0) > 0 && (x.hp ?? 0) > 0 && x.key !== e.turn && !asking.some((y) => y.key === x.key))
        .map((x) => (
          <div key={x.key} className="row legendary-row">
            <div className="row-main">
              <div className="row-title">{trueName(x)}: legendary actions</div>
              <div className="row-sub">
                {x.laLeft ?? 0} of {x.laMax} left · at the end of another creature's turn
              </div>
            </div>
            <button className="big" disabled={(x.laLeft ?? 0) <= 0} onClick={() => void run(api.combatDo(e.id, "monster", { key: x.key, laLeft: (x.laLeft ?? 0) - 1 }))}>
              Use 1
            </button>
          </div>
        ))}
      {waiting.length > 0 && <p className="note">Waiting for {waiting.map((x) => x.name).join(", ")} to roll initiative (or set it yourself).</p>}
      <ol className="enc-order">
        {e.order.map((x) => (
          <li key={x.key} className={`enc-row${x.key === e.turn ? " now" : ""}${x.init === null && !x.after ? " waiting" : ""}${x.after ? " beside" : ""}${x.out ? " out" : ""}`}>
            <span className="enc-init">
              {editing === x.key ? (
                <input
                  type="number"
                  inputMode="numeric"
                  autoFocus
                  aria-label={`${x.name}'s initiative`}
                  value={value}
                  onChange={(ev) => setValue(ev.target.value)}
                  onBlur={() => {
                    const n = value.trim() === "" ? null : Math.trunc(Number(value));
                    setEditing(null);
                    if (n === null || Number.isFinite(n)) void run(api.combatDo(e.id, "init", { key: x.key, init: n }));
                  }}
                  onKeyDown={(ev) => ev.key === "Enter" && (ev.target as HTMLInputElement).blur()}
                />
              ) : (
                <button
                  className="enc-init-btn"
                  aria-label={x.after ? `${x.name} acts right after the one who summoned it` : `Set ${x.name}'s initiative`}
                  disabled={!!x.after}
                  onClick={() => {
                    setValue(x.init === null ? "" : String(x.init));
                    setEditing(x.key);
                  }}
                >
                  {x.after ? "↳" : (x.init ?? "?")}
                </button>
              )}
            </span>
            {x.kind === "monster" ? (
              <button className="enc-name enc-monster" onClick={() => onMonster(x.key)}>
                <span>
                  {trueName(x)}
                  {x.trueName && <span className="alias-tag">🎭 {x.name}</span>}
                  {x.form && <span className="alias-tag form">{x.form.name}</span>}
                  {(x.hp ?? 0) <= 0 && <em> · down</em>}
                </span>
                <small>
                  AC {x.ac} · HP {x.hp}/{x.maxHp}
                  {x.temp ? ` +${x.temp}` : ""}
                  {x.conditions?.length ? ` · ${x.conditions.join(", ")}` : ""}
                  {x.effects?.length ? ` · ${x.effects.map((f) => f.name).join(", ")}` : ""}
                  {x.recharge?.length ? ` · recharging` : ""}
                </small>
                {x.effects?.some((f) => heldNoMore(f, look)) && <small className="warn">Its caster stopped concentrating: {x.effects.filter((f) => heldNoMore(f, look)).map((f) => f.name).join(", ")}</small>}
                <span className="enc-hp" aria-hidden="true">
                  <i style={{ width: `${Math.max(0, Math.min(100, (100 * (x.hp ?? 0)) / Math.max(1, x.maxHp ?? 1)))}%` }} />
                </span>
              </button>
            ) : x.characterId ? (
              <button className="enc-name enc-pc" aria-expanded={pcMenu === x.key} onClick={() => setPcMenu(pcMenu === x.key ? null : x.key)}>
                <span>
                  {x.name}
                  {x.out && <em> · sitting out</em>}
                </span>
                {(() => {
                  const p = look?.(x.characterId);
                  return p ? (
                    <>
                      <small>
                        {pcLine(p)}
                        {p.hp <= 0 ? " · down" : ""}
                      </small>
                      <span className="enc-hp pc" aria-hidden="true">
                        <i style={{ width: `${Math.max(0, Math.min(100, (100 * p.hp) / Math.max(1, p.max)))}%` }} />
                      </span>
                    </>
                  ) : (
                    x.owner && <small>{x.owner}</small>
                  );
                })()}
              </button>
            ) : (
              <span className="enc-name">
                {x.name}
                {x.kind === "summon" ? <small>{besideLine(x, x.summoner ? look?.(x.summoner) : undefined)}</small> : x.owner && <small>{x.owner}</small>}
              </span>
            )}
            {x.key === e.turn && <span className="enc-now">now</span>}
            {x.kind === "pc" && x.characterId && onSheet && (
              <button className="chip enc-sheet" onClick={() => onSheet(x.characterId!)} aria-label={`Open ${x.name}'s sheet`}>
                Sheet
              </button>
            )}
            {pcMenu === x.key && x.characterId && (
              <div className="enc-pc-menu">
                {onSend && (
                  <button className="big" onClick={() => onSend(x.characterId!, x.name)}>
                    Effects, damage, healing
                  </button>
                )}
                {x.out ? (
                  <button className="big primary" onClick={() => pc("in", { key: x.key })}>
                    Back in the fight
                  </button>
                ) : (
                  <button className="big" onClick={() => pc("out", { key: x.key })}>
                    Sit out (skip their turns)
                  </button>
                )}
                {leaving === x.key ? (
                  <button className="big danger" onClick={() => pc("leave", { key: x.key })}>
                    Take {x.name} out: sure?
                  </button>
                ) : (
                  <button className="big" onClick={() => setLeaving(x.key)}>
                    Take out of the combat
                  </button>
                )}
                <p className="note small-note enc-pc-help">Sitting out keeps their place and initiative; taken out, they can join again with + Characters.</p>
              </div>
            )}
          </li>
        ))}
      </ol>
      {said && <p className="note gold-text">{said}</p>}
      <div className="enc-actions">
        <button className="big" onClick={onAdd}>
          + Monsters
        </button>
        {missing.length > 0 && (
          <button className="big" aria-expanded={joining} onClick={() => setJoining(!joining)}>
            + Characters
          </button>
        )}
        {e.order.some((x) => x.kind === "monster" && (x.hp ?? 0) > 0) && (
          <button className="big" aria-expanded={group} onClick={() => setGroup(!group)}>
            Group roll
          </button>
        )}
      </div>
      {joining && missing.length > 0 && (
        <div className="group enc-join">
          <p className="sub-head">Into the combat (they roll initiative, or set it)</p>
          {missing.map((c) => (
            <button key={c.id} className="row" onClick={() => {
              setJoining(false);
              pc("join", { characterId: c.id });
            }}>
              <div className="row-main">
                <div className="row-title">{c.name}</div>
                <div className="row-sub">{c.owner}</div>
              </div>
              <span className="num">+</span>
            </button>
          ))}
        </div>
      )}
      {group && <GroupRoll e={e} {...(ma ? { ma } : {})} run={run} onClose={() => setGroup(false)} />}
      {e.turn ? (
        <div className="enc-actions">
          <button className="big" onClick={() => void run(api.combatDo(e.id, "prev", e.turn ? { from: e.turn, round: e.round } : {}))}>
            ◂ Back
          </button>
          <button className="big primary" onClick={() => void next("next")}>
            Next turn ▸
          </button>
        </div>
      ) : (
        <button className="big primary wide" onClick={() => void next("begin")}>
          Begin round 1{waiting.length ? ` (${waiting.length} not rolled yet: last in the order)` : ""}
        </button>
      )}
      {ending ? (
        <div className="enc-actions">
          <button className="big" onClick={() => setEnding(false)}>
            Keep fighting
          </button>
          <button className="big danger" disabled={summing} onClick={() => void endIt()}>
            {summing ? "Working out the summary…" : "End it for everyone"}
          </button>
        </div>
      ) : (
        <button className="link" onClick={() => setEnding(true)}>
          End combat
        </button>
      )}
      <CombatLogView id={e.id} dm />
      <label className="row check">
        <input
          type="checkbox"
          checked={lair}
          onChange={() => {
            localStorage.setItem(lairKey, lair ? "0" : "1");
            setLair(!lair);
          }}
        />
        <div className="row-main">
          <div className="row-title">Lair actions</div>
          <div className="row-sub">A reminder when the turn passes initiative 20 (losing ties).</div>
        </div>
      </label>
    </section>
  );
}

/** Initiative for monsters being added: d20 + Dexterity, each its own or one for the group, or left for the DM. */
type InitWay = "each" | "group" | "later";

/** C2: monsters into the combat: from the bestiary (SRD and the book files on this device) or the DM's own. */
function AddMonsters({ e, back, run, initial, onEdit }: { e: Encounter; back: () => void; run: (p: Promise<unknown>) => Promise<void>; initial?: CreatureDef; onEdit?: (start?: CreatureDef) => void }) {
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<{ def?: CreatureDef; mine?: MyCreature } | null>(initial ? { def: initial } : null);
  const [count, setCount] = useState(1);
  const [way, setWay] = useState<InitWay>("group");
  const [rollHp, setRollHp] = useState(false);
  // P2: the name players are told instead of the creature's.
  const [alias, setAlias] = useState("");
  const [making, setMaking] = useState(false);
  const [mine, setMine] = useState<MyCreature[]>(() => myCreatures());
  // Yours first (M3: your stat blocks, in your account), then the rest by name.
  const all = useMemo(() => registry.list("creature").sort((a, b) => Number(b.id.startsWith("creature:dm-")) - Number(a.id.startsWith("creature:dm-")) || a.name.localeCompare(b.name)), []);
  const yours = all.filter((c) => c.id.startsWith("creature:dm-"));
  const query = q.trim().toLowerCase();
  const found = query ? all.filter((c) => c.name.toLowerCase().includes(query) || c.type.toLowerCase().includes(query)).slice(0, 40) : [];
  const mineFound = mine.filter((c) => !query || c.name.toLowerCase().includes(query));
  if (making)
    return (
      <MyCreatureForm
        back={() => setMaking(false)}
        save={(c) => {
          const list = [...mine.filter((x) => x.id !== c.id), c];
          saveMyCreatures(list);
          setMine(list);
          setMaking(false);
          setPick({ mine: c });
        }}
      />
    );
  if (pick) {
    const name = pick.def?.name ?? pick.mine!.name;
    const dex = pick.def ? mod(pick.def.abilities.dex ?? 10) : pick.mine!.dex;
    const hpDice = pick.def?.hitDice;
    const add = async () => {
      const groupRoll = d(20);
      const monsters = await Promise.all(
        Array.from({ length: count }, async (_, i) => {
          const r = way === "each" ? d(20) : groupRoll;
          const hp = rollHp && hpDice ? Math.max(1, (await rollOrThrow(hpDice.replace(/\s/g, ""), false)).total) : (pick.def?.hp ?? pick.mine!.hp);
          return {
            name: count > 1 ? `${name} ${i + 1}` : name,
            ...(alias.trim() ? { alias: count > 1 ? `${alias.trim()} ${i + 1}` : alias.trim() } : {}),
            ...(pick.def
              ? { creature: pick.def.id }
              : (() => {
                  const mn = pick.mine!;
                  return {
                    custom: {
                      ...(mn.text ? { text: mn.text } : {}),
                      ...(mn.cr !== undefined ? { cr: mn.cr } : {}),
                      // Older ones saved before C4: Dexterity saves from its modifier.
                      saves: mn.saves ?? { dex: mn.dex },
                      ...(mn.resist ? { resist: mn.resist } : {}),
                      ...(mn.immune ? { immune: mn.immune } : {}),
                      ...(mn.vulnerable ? { vulnerable: mn.vulnerable } : {}),
                      ...(mn.conditionImmune ? { conditionImmune: mn.conditionImmune } : {}),
                      ...(mn.magicResistance ? { magicResistance: true } : {}),
                    },
                  };
                })()),
            ac: pick.def?.ac ?? pick.mine!.ac,
            ...(legendaryResistance(pick.def) ? { lrMax: legendaryResistance(pick.def)! } : {}),
            ...(pick.def?.legendary ? { laMax: pick.def.legendary.count } : {}),
            hp,
            dex,
            ...(way === "later" ? {} : { init: r + dex, initNote: `d20 ${r} ${dex >= 0 ? "+" : "−"} ${Math.abs(dex)}${way === "group" && count > 1 ? " (the group's)" : ""}` }),
          };
        }),
      );
      await run(api.combatDo(e.id, "add", { monsters }));
      back();
    };
    return (
      <div className="add-monsters">
        <button className="link back-link" onClick={() => setPick(null)}>
          ‹ Another creature
        </button>
        <h3 className="level-head">{name}</h3>
        <p className="note">
          AC {pick.def?.ac ?? pick.mine!.ac} · HP {pick.def ? `${pick.def.hp}${hpDice ? ` (${hpDice})` : ""}` : pick.mine!.hp} · Dex {dex >= 0 ? "+" : "−"}
          {Math.abs(dex)}
          {pick.def ? ` · CR ${crText(pick.def.cr)}` : pick.mine!.cr !== undefined ? ` · CR ${crText(pick.mine!.cr)}` : ""}
        </p>
        <div className="row stepper-row">
          <span className="row-main">How many</span>
          <div className="stepper">
            <button onClick={() => setCount(Math.max(1, count - 1))} aria-label="Fewer">
              −
            </button>
            <b>{count}</b>
            <button onClick={() => setCount(Math.min(20, count + 1))} aria-label="More">
              +
            </button>
          </div>
        </div>
        <label className="alias-add">
          <span>
            🎭 Players see <small>(empty: {name})</small>
          </span>
          <input className="search" maxLength={55} placeholder="Another name, to hide what it is" aria-label="The name players see" value={alias} onChange={(ev) => setAlias(ev.target.value)} />
        </label>
        <p className="sub-head">Initiative</p>
        <div className="segmented" role="radiogroup" aria-label="Initiative">
          {(["group", "each", "later"] as const).map((w) => (
            <button key={w} role="radio" aria-checked={way === w} onClick={() => setWay(w)}>
              {w === "group" ? "One roll for all" : w === "each" ? "Each its own" : "I'll set it"}
            </button>
          ))}
        </div>
        {hpDice && (
          <label className="row check">
            <input type="checkbox" checked={rollHp} onChange={() => setRollHp(!rollHp)} />
            <div className="row-main">
              <div className="row-title">Roll their hit points</div>
              <div className="row-sub">{hpDice} each, instead of {pick.def!.hp}</div>
            </div>
          </label>
        )}
        <button className="big primary wide" style={{ marginTop: 12 }} onClick={() => void add()}>
          Add {count} to the combat
        </button>
        {onEdit && pick.def && (
          <button className="link" onClick={() => onEdit(pick.def)}>
            {pick.def.id.startsWith("creature:dm-") ? "Edit this stat block" : "Edit a copy of this stat block"}
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="add-monsters">
      <button className="link back-link" onClick={back}>
        ‹ The combat
      </button>
      <input className="search" type="search" placeholder="Search creatures (name or type)" aria-label="Search creatures" value={q} onChange={(ev) => setQ(ev.target.value)} autoFocus />
      {/* M3: your stat blocks (in your account), shown before a search too. */}
      {(query ? yours.filter((c) => c.name.toLowerCase().includes(query)) : yours).length > 0 && (
        <>
          <p className="sub-head">Your stat blocks</p>
          <div className="group">
            {(query ? yours.filter((c) => c.name.toLowerCase().includes(query)) : yours).map((c) => (
              <button key={c.id} className="row" onClick={() => setPick({ def: c })}>
                <div className="row-main">
                  <div className="row-title">{c.name}</div>
                  <div className="row-sub">
                    {c.size} {c.type} · CR {crText(c.cr)} · AC {c.ac} · HP {c.hp}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </>
      )}
      {mineFound.length > 0 && (
        <>
          <p className="sub-head">Your own (on this device)</p>
          <div className="group">
            {mineFound.map((c) => (
              <button key={c.id} className="row" onClick={() => setPick({ mine: c })}>
                <div className="row-main">
                  <div className="row-title">{c.name}</div>
                  <div className="row-sub">
                    AC {c.ac} · HP {c.hp}
                    {c.cr !== undefined ? ` · CR ${crText(c.cr)}` : ""}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </>
      )}
      {query && (
        <div className="group" style={{ marginTop: 8 }}>
          {found.filter((c) => !c.id.startsWith("creature:dm-")).length ? (
            found.filter((c) => !c.id.startsWith("creature:dm-")).map((c) => (
              <button key={c.id} className="row" onClick={() => setPick({ def: c })}>
                <div className="row-main">
                  <div className="row-title">{c.name}</div>
                  <div className="row-sub">
                    {c.size} {c.type} · CR {crText(c.cr)} · AC {c.ac} · HP {c.hp}
                  </div>
                </div>
              </button>
            ))
          ) : (
            <p className="note">No creature by that name: the bestiary has the SRD and the book files loaded on this device.</p>
          )}
        </div>
      )}
      {onEdit && (
        <button className="big wide" style={{ marginTop: 12 }} onClick={() => onEdit(undefined)}>
          + A new stat block (in your account)
        </button>
      )}
      <button className="big wide" style={{ marginTop: 8 }} onClick={() => setMaking(true)}>
        + A quick creature of your own (this device)
      </button>
    </div>
  );
}

/** The DM's own creature: its numbers and its stat block's text, kept on this device for the next combat too. */
function MyCreatureForm({ back, save }: { back: () => void; save: (c: MyCreature) => void }) {
  const [f, setF] = useState({ name: "", ac: "12", hp: "10", dex: "0", cr: "", text: "", resist: "", immune: "", vulnerable: "", conditionImmune: "", str: "", con: "", int: "", wis: "", cha: "" });
  const [mr, setMr] = useState(false);
  const list = (v: string) => v.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  const n = (v: string) => Math.trunc(Number(v));
  const ok = f.name.trim() && n(f.hp) > 0 && Number.isFinite(n(f.ac)) && Number.isFinite(n(f.dex));
  const field = (k: keyof typeof f, label: string, type = "number") => (
    <label className="form-field">
      <span>{label}</span>
      <input className="search" type={type} inputMode={type === "number" ? "numeric" : undefined} value={f[k]} onChange={(ev) => setF({ ...f, [k]: ev.target.value })} />
    </label>
  );
  return (
    <div className="add-monsters">
      <button className="link back-link" onClick={back}>
        ‹ Back
      </button>
      {field("name", "Name", "text")}
      <div className="form-grid">
        {field("ac", "AC")}
        {field("hp", "Hit points")}
        {field("dex", "Dex modifier")}
        {field("cr", "CR (optional)", "text")}
      </div>
      <p className="sub-head small">Saving throws (empty: +0; Dexterity: its modifier)</p>
      <div className="form-grid">
        {field("str", "Str")}
        {field("con", "Con")}
        {field("int", "Int")}
        {field("wis", "Wis")}
        {field("cha", "Cha")}
      </div>
      {field("resist", "Resistant to (fire, cold…)", "text")}
      {field("immune", "Immune to (poison…)", "text")}
      {field("vulnerable", "Vulnerable to", "text")}
      {field("conditionImmune", "Condition immunities (poisoned, charmed…)", "text")}
      <label className="row check">
        <input type="checkbox" checked={mr} onChange={() => setMr(!mr)} />
        <div className="row-main">
          <div className="row-title">Magic Resistance</div>
          <div className="row-sub">Advantage on saves against spells and other magical effects.</div>
        </div>
      </label>
      <label className="form-field">
        <span>Stat block (your own words: traits, actions)</span>
        <textarea className="search" rows={6} value={f.text} onChange={(ev) => setF({ ...f, text: ev.target.value })} />
      </label>
      <button
        className="big primary wide"
        disabled={!ok}
        onClick={() => {
          const cr = f.cr.trim() ? (f.cr.includes("/") ? Number(f.cr.split("/")[0]) / Number(f.cr.split("/")[1]) : Number(f.cr)) : undefined;
          const saves = Object.fromEntries((["str", "con", "int", "wis", "cha"] as const).filter((a) => f[a].trim() !== "" && Number.isFinite(n(f[a]))).map((a) => [a, n(f[a])]));
          save({
            id: crypto.randomUUID(),
            name: f.name.trim(),
            ac: n(f.ac),
            hp: n(f.hp),
            dex: n(f.dex),
            ...(cr !== undefined && Number.isFinite(cr) ? { cr } : {}),
            ...(f.text.trim() ? { text: f.text.trim() } : {}),
            saves: { dex: n(f.dex), ...saves },
            ...(list(f.resist).length ? { resist: list(f.resist) } : {}),
            ...(list(f.immune).length ? { immune: list(f.immune) } : {}),
            ...(list(f.vulnerable).length ? { vulnerable: list(f.vulnerable) } : {}),
            ...(list(f.conditionImmune).length ? { conditionImmune: list(f.conditionImmune) } : {}),
            ...(mr ? { magicResistance: true } : {}),
          });
        }}
      >
        Save it
      </button>
    </div>
  );
}

/** C2: one monster: its hit points (damage, healing, temporary), conditions, recharges, and its stat block. */
/**
 * P2: the name players are told instead of its own (a doppelganger as the innkeeper): in the order, the log, the
 * asks and the summary. Revealing it says so in the log; taking it off quietly doesn't.
 */
function AliasRow({ m, patch }: { m: EncounterEntry; patch: (p: Record<string, unknown>) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(m.trueName ? m.name : "");
  const done = (p: Record<string, unknown>) => {
    setOpen(false);
    void patch(p);
  };
  const typed = text.trim();
  return (
    <div className="alias-row">
      <div className="alias-now">
        <span>
          Players see: <b>{m.name}</b>
        </span>
        <span className="alias-buttons">
          <button className="chip" aria-expanded={open} onClick={() => (setText(m.trueName ? m.name : ""), setOpen(!open))}>
            🎭 {m.trueName ? "Change" : "Alias"}
          </button>
          {m.trueName && (
            <button className="chip gold" onClick={() => done({ alias: null, reveal: true })}>
              Reveal
            </button>
          )}
        </span>
      </div>
      {open && (
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            if (typed) done({ alias: typed });
          }}
        >
          <input className="search" autoFocus maxLength={60} placeholder="The name players see" aria-label="The name players see" value={text} onChange={(ev) => setText(ev.target.value)} />
          <div className="enc-actions">
            {m.trueName && (
              <button type="button" className="big" onClick={() => done({ alias: null })}>
                No alias
              </button>
            )}
            <button className="big primary" disabled={!typed}>
              Save
            </button>
          </div>
          <p className="note">What the log already said, and a token already on the map, keep the name they had.</p>
        </form>
      )}
    </div>
  );
}

/** The highest level among the fight's characters: what a form's CR is read against, until the DM says otherwise. */
/** S1: "of Μπέρεν · HP 20/20 · AC 13"; of several, each one's hit points. */
export const besideLine = (x: EncounterEntry, p: DmPc | undefined): string => {
  const its = (x.members ?? []).flatMap((m) => p?.beside?.find((b) => b.ref === m.ref) ?? []);
  const hp = its.map((b) => `${b.hp}/${b.max}${b.temp ? ` +${b.temp}` : ""}`);
  return [...(p ? [`of ${p.name}`] : []), ...(hp.length ? [`HP ${hp.join(", ")}`, `AC ${[...new Set(its.map((b) => b.ac))].join(", ")}`] : [])].join(" · ") || "summoned";
};
const tableLevel = (e: Encounter, look?: (id: string) => DmPc | undefined): number => {
  const levels = e.order.flatMap((x) => {
    const p = x.characterId ? look?.(x.characterId) : undefined;
    return p ? [(p.classes.match(/\d+/g) ?? []).reduce((n, l) => n + Number(l), 0)] : [];
  });
  return Math.min(20, Math.max(...levels, 0) || 20);
};

function MonsterView({ e, m, back, run, ma, onEdit, look }: { look?: (id: string) => DmPc | undefined; e: Encounter; m: EncounterEntry; back: () => void; run: (p: Promise<unknown>) => Promise<void>; ma?: MonsterAsks; onEdit?: (start?: CreatureDef) => void }) {
  const [amount, setAmount] = useState("");
  const [rolled, setRolled] = useState("");
  const def = m.creature ? registry.find(m.creature, "creature") : undefined;
  const patch = (p: Record<string, unknown>) => run(api.combatDo(e.id, "monster", { key: m.key, ...p }));
  const n = Math.max(0, Math.trunc(Number(amount)) || 0);
  const hp = m.hp ?? 0;
  const temp = m.temp ?? 0;
  const damage = () => {
    const fromTemp = Math.min(temp, n);
    const dealt = monsterDamage(m, n);
    // R1: a form at 0 isn't it at 0: it's back in its own form.
    const left = dealt.hp === 0 && !dealt.down ? 1 : dealt.hp;
    // C5: its concentration is tested (or ends at 0).
    let lost = false;
    if (m.concentration) {
      const c = concentrationSave(monsterSheet(m as never, def as never), n, 1 + Math.floor(Math.random() * 20), m.conditions ?? [], m.effects ?? []);
      lost = left === 0 || !c.holds;
      setRolled(`Concentration (${m.concentration}): ${left === 0 ? "it drops to 0, concentration ends" : c.text}.`);
      // L1: a failed concentration save, with Legendary Resistance left: asked first (at 0 hit points, it ends anyway).
      if (lost && left > 0 && lrLeftOf(m) > 0) {
        lost = false;
        setConcAsk(m.concentration);
      }
    }
    if (dealt.over !== undefined) setRolled((was) => `${was ? `${was} ` : ""}${m.form!.name}: ${dealt.text}.`);
    void patch({ temp: temp - fromTemp, hp: dealt.hp, ...(dealt.over !== undefined ? { over: dealt.over } : {}), ...(lost ? { concentration: null } : {}) });
    if (lost) void endHeld(m.concentration!);
    setAmount("");
  };
  const [concTyped, setConcTyped] = useState("");
  const [concAsk, setConcAsk] = useState<string | null>(null);
  /** Its concentration ends: what it held on characters comes off them (and the DM is told who's free). */
  const endHeld = async (spell: string) => {
    const said = ma ? await ma.release(m.key, spell, m.name) : "";
    setRolled((was) => `${was ? `${was} ` : ""}${said || `${spell} ends. Nothing of it was on a character here: end it by hand if it was.`}`);
  };
  const recharging = m.recharge ?? [];
  const onRecharge = (name: string, used: boolean) => void patch({ recharge: used ? [...new Set([...recharging, name])] : recharging.filter((x) => x !== name) });
  const roll = async (name: string, dice: string, type?: string) => {
    const r = await rollOrThrow(dice.replace(/\s/g, ""), false);
    setRolled(`${name}: ${r.total}${type ? ` ${type}` : ""} (${dice})`);
  };
  const withRecharge = [...(def?.traits ?? []), ...(def?.actions ?? []), ...(def?.bonusActions ?? []), ...(def?.reactions ?? [])].filter((x) => rechargeAt(x.name) !== undefined);
  return (
    <div className="monster-view">
      <button className="link back-link" onClick={back}>
        ‹ The combat
      </button>
      <div className="monster-head">
        <div>
          <h3 className="level-head">
            {trueName(m)}
            {m.trueName && <span className="alias-tag">🎭 {m.name}</span>}
            {m.form && <span className="alias-tag form">{m.form.name}</span>}
          </h3>
          <p className="note">
            {def ? `${def.size} ${def.type}${def.alignment ? `, ${def.alignment}` : ""} · CR ${crText(def.cr)}` : m.custom?.cr !== undefined ? `CR ${crText(m.custom.cr)}` : "Your own creature"}
            {m.initNote ? ` · initiative ${m.init} (${m.initNote})` : m.init !== null ? ` · initiative ${m.init}` : ""}
          </p>
        </div>
        <div className="monster-stats">
          <span>
            <b>{m.ac}</b>
            <small>AC</small>
          </span>
          <span className={hp <= 0 ? "down" : ""}>
            <b>
              {hp}
              {temp ? `+${temp}` : ""}
            </b>
            <small>/ {m.maxHp} HP</small>
          </span>
        </div>
      </div>
      <div className="hp-quick">
        <input className="search" type="number" inputMode="numeric" placeholder="Amount" aria-label="Amount" value={amount} onChange={(ev) => setAmount(ev.target.value)} />
        <button className="big damage" disabled={!n} onClick={damage}>
          Damage
        </button>
        <button className="big" disabled={!n} onClick={() => (void patch({ hp: Math.min(m.maxHp ?? hp + n, hp + n) }), setAmount(""))}>
          Heal
        </button>
        <button className="big" disabled={!n} onClick={() => (void patch({ temp: Math.max(temp, n) }), setAmount(""))}>
          Temp
        </button>
        {/* L4: its hit points set to the number typed (0 too), up to its maximum. */}
        <button className="big" disabled={amount.trim() === "" || !Number.isFinite(Number(amount))} onClick={() => (void patch({ hp: Math.max(0, Math.min(m.maxHp ?? n, Math.trunc(Number(amount)) || 0)) }), setAmount(""))}>
          Set
        </button>
      </div>
      <AliasRow key={m.key} m={m} patch={patch} />
      <p className="sub-head">Conditions</p>
      <div className="chips">
        {CONDITIONS.map((c) => {
          const on = (m.conditions ?? []).includes(c);
          const immune = def?.conditionImmune?.some((x) => x.toLowerCase().includes(c));
          return (
            <button key={c} className={`chip${on ? " on" : ""}${immune ? " immune" : ""}`} aria-pressed={on} onClick={() => void patch({ conditions: on ? (m.conditions ?? []).filter((x) => x !== c) : [...(m.conditions ?? []), c] })}>
              {c}
              {immune ? " (immune)" : ""}
            </button>
          );
        })}
        {/* Anything else it was given by name: a tap takes it off. */}
        {(m.conditions ?? [])
          .filter((c) => !(CONDITIONS as readonly string[]).includes(c))
          .map((c) => (
            <button key={c} className="chip on" aria-pressed onClick={() => void patch({ conditions: (m.conditions ?? []).filter((x) => x !== c) })}>
              {c} ×
            </button>
          ))}
      </div>
      <MonsterEffects m={m} def={def} patch={patch} {...(look ? { look } : {})} level={tableLevel(e, look)} />
      {withRecharge.length > 0 && (
        <div className="chips" style={{ marginTop: 8 }}>
          {withRecharge
            .filter((x) => !recharging.includes(x.name))
            .map((x) => (
              <button key={x.name} className="chip" onClick={() => onRecharge(x.name, true)}>
                {x.name.replace(/\s*\(recharge[^)]*\)/i, "")}: used
              </button>
            ))}
        </div>
      )}
      {rolled && <p className="note gold-text">{rolled}</p>}
      {concAsk && (
        <div className="lr-ask" role="group" aria-label="Legendary Resistance">
          <p>
            <b>{trueName(m)} fails the concentration save.</b> Use Legendary Resistance to keep {concAsk}? ({lrLeftOf(m)} of {m.lrMax} left today)
          </p>
          <div className="enc-actions">
            <button
              className="big gold-btn"
              onClick={() => {
                setConcAsk(null);
                setRolled((was) => `${was} Legendary Resistance: it keeps ${concAsk}.`);
                void patch({ lrUsed: (m.lrUsed ?? 0) + 1 });
              }}
            >
              Yes: keep it
            </button>
            <button
              className="big"
              onClick={() => {
                const spell = concAsk;
                setConcAsk(null);
                void patch({ concentration: null });
                void endHeld(spell);
              }}
            >
              No: it ends
            </button>
          </div>
        </div>
      )}
      <div className="monster-c5">
        {(["action", "bonus"] as const).map((k) => (
          <div className="row" key={k}>
            <div className="row-main">
              <div className="row-title">{k === "action" ? "Action" : "Bonus action"}</div>
              <div className="row-sub">{m.used?.[k] ? "Used this turn: back at the start of its next." : "Ready."}</div>
            </div>
            <button className="big" onClick={() => void patch({ used: { [k]: !m.used?.[k] } })}>
              {m.used?.[k] ? "Ready again" : "Mark used"}
            </button>
          </div>
        ))}
        <div className="row">
          <div className="row-main">
            <div className="row-title">Reaction</div>
            <div className="row-sub">{m.reactionUsed ? "Used this round: back at the start of its turn." : "Ready."}</div>
          </div>
          <button className="big" onClick={() => void patch({ reactionUsed: !m.reactionUsed })}>
            {m.reactionUsed ? "Ready again" : "Mark used"}
          </button>
        </div>
        <Counter label="Legendary Resistance" sub={m.lrMax ? `${(m.lrMax ?? 0) - (m.lrUsed ?? 0)} of ${m.lrMax} left (a day)` : "None"} value={m.lrMax ?? 0} onSet={(v) => void patch({ lrMax: v, lrUsed: Math.min(m.lrUsed ?? 0, v) })} {...(m.lrMax ? { spend: { left: (m.lrMax ?? 0) - (m.lrUsed ?? 0), onSpend: () => void patch({ lrUsed: (m.lrUsed ?? 0) + 1 }), onBack: () => void patch({ lrUsed: Math.max(0, (m.lrUsed ?? 0) - 1) }) } } : {})} />
        <Counter label="Legendary actions a round" sub={m.laMax ? `${m.laLeft ?? 0} of ${m.laMax} left: back at the start of its turn` : "None (the stat block's, from your book)"} value={m.laMax ?? 0} onSet={(v) => void patch({ laMax: v, laLeft: Math.max(0, Math.min(v, (m.laLeft ?? 0) + v - (m.laMax ?? 0))) })} {...(m.laMax ? { spend: { left: m.laLeft ?? 0, onSpend: () => void patch({ laLeft: (m.laLeft ?? 0) - 1 }), onBack: () => void patch({ laLeft: Math.min(m.laMax ?? 0, (m.laLeft ?? 0) + 1) }) } } : {})} />
        <div className="row">
          <div className="row-main">
            <div className="row-title">Concentration</div>
            <div className="row-sub">{m.concentration ? `On ${m.concentration}: damage makes it save (DC 10 or half the damage).` : "Not concentrating."}</div>
          </div>
          {m.concentration ? (
            <button className="big" onClick={() => (void patch({ concentration: null }), void endHeld(m.concentration!))}>
              End it
            </button>
          ) : null}
        </div>
        {!m.concentration && (
          <div className="enc-actions">
            <input className="search" placeholder="The spell (Hold Person)" aria-label="Concentrating on" value={concTyped} onChange={(ev) => setConcTyped(ev.target.value)} />
            <button className="big" disabled={!concTyped.trim()} onClick={() => (void patch({ concentration: concTyped.trim() }), setConcTyped(""))}>
              Concentrates
            </button>
          </div>
        )}
      </div>
      {ma && <MonsterActs e={e} m={m} def={def} ma={ma} patch={patch} />}
      <MonsterRolls m={m} def={def} patch={patch} />
      {def ? (
        <div className="stat-block">
          <p className="note">
            Speed {[def.speed.walk ? `${def.speed.walk} ft` : "", def.speed.fly ? `fly ${def.speed.fly}` : "", def.speed.swim ? `swim ${def.speed.swim}` : "", def.speed.climb ? `climb ${def.speed.climb}` : "", def.speed.burrow ? `burrow ${def.speed.burrow}` : ""].filter(Boolean).join(", ")}
          </p>
          <div className="ability-row">
            {ABILITIES.map((a) => (
              <span key={a}>
                <small>{a.toUpperCase()}</small>
                <b>{def.abilities[a] ?? 10}</b>
                <small>{mod(def.abilities[a] ?? 10) >= 0 ? "+" : "−"}{Math.abs(mod(def.abilities[a] ?? 10))}</small>
              </span>
            ))}
          </div>
          {def.saves && <p className="note">Saves {Object.entries(def.saves).map(([a, v]) => `${ABILITY_NAMES[a as keyof typeof ABILITY_NAMES].slice(0, 3)} ${v >= 0 ? "+" : ""}${v}`).join(", ")}</p>}
          {def.skills && <p className="note">Skills {Object.entries(def.skills).map(([k, v]) => `${SKILL_NAMES[k as Skill] ?? k} ${v >= 0 ? "+" : ""}${v}`).join(", ")}</p>}
          {def.resist?.length ? <p className="note">Resistant: {def.resist.join(", ")}</p> : null}
          {def.immune?.length ? <p className="note">Immune: {def.immune.join(", ")}</p> : null}
          {def.vulnerable?.length ? <p className="note">Vulnerable: {def.vulnerable.join(", ")}</p> : null}
          {def.senses && <p className="note">Senses {Object.entries(def.senses).map(([k, v]) => `${k} ${v}`).join(", ")}</p>}
          {def.languages && <p className="note">Languages {def.languages}</p>}
          <TextList title="Traits" items={def.traits} onRoll={(t, dd, ty) => void roll(t, dd, ty)} recharging={recharging} onRecharge={onRecharge} />
          <TextList title="Actions" items={def.actions} onRoll={(t, dd, ty) => void roll(t, dd, ty)} recharging={recharging} onRecharge={onRecharge} />
          {def.bonusActions && <TextList title="Bonus actions" items={def.bonusActions} onRoll={(t, dd, ty) => void roll(t, dd, ty)} recharging={recharging} onRecharge={onRecharge} />}
          {def.reactions && <TextList title="Reactions" items={def.reactions} onRoll={(t, dd, ty) => void roll(t, dd, ty)} recharging={recharging} onRecharge={onRecharge} />}
          {def.legendary && <TextList title={`Legendary actions (${def.legendary.count} a round)`} items={def.legendary.actions} onRoll={(t, dd, ty) => void roll(t, dd, ty)} recharging={recharging} onRecharge={onRecharge} />}
        </div>
      ) : m.custom?.text ? (
        <p className="note stat-text">{m.custom.text}</p>
      ) : m.creature ? (
        <p className="note">Its stat block isn't on this device (a book file that isn't loaded here).</p>
      ) : null}
      {onEdit && (def || m.custom || !m.creature) && (
        <button className="big wide" style={{ marginTop: 12 }} onClick={() => onEdit(def ?? defFromCustom(m))}>
          {def?.id.startsWith("creature:dm-") ? "Edit its stat block" : "Edit a copy of its stat block"}
        </button>
      )}
      <button className="link danger-text" style={{ marginTop: 12 }} onClick={() => void run(api.combatDo(e.id, "remove", { key: m.key })).then(back)}>
        Take {trueName(m)} out of the combat
      </button>
    </div>
  );
}

/** C5: a count the DM sets (Legendary Resistance, legendary actions a round), with its uses spent and given back. */
function Counter({ label, sub, value, onSet, spend }: { label: string; sub: string; value: number; onSet: (v: number) => void; spend?: { left: number; onSpend: () => void; onBack: () => void } }) {
  return (
    <div className="row counter-row">
      <div className="row-main">
        <div className="row-title">{label}</div>
        <div className="row-sub">{sub}</div>
      </div>
      {spend && (
        <>
          <button className="big" aria-label={`${label}: give one back`} onClick={spend.onBack}>
            ↺
          </button>
          <button className="big primary" disabled={spend.left <= 0} onClick={spend.onSpend}>
            Use 1
          </button>
        </>
      )}
      <div className="stepper" role="group" aria-label={`${label}: how many`}>
        <small>Total</small>
        <button aria-label="Fewer" disabled={value <= 0} onClick={() => onSet(value - 1)}>
          −
        </button>
        <b>{value}</b>
        <button aria-label="More" disabled={value >= 10} onClick={() => onSet(value + 1)}>
          +
        </button>
      </div>
    </div>
  );
}

/** C5b: the summaries of combats ended, newest first (all campaigns), to reread. */
function PastCombats() {
  const [list, setList] = useState<CombatHistoryItem[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = async () => {
    const r = await new MessagesApi().combatHistory();
    setList("error" in r ? [] : r.summaries);
  };
  return (
    <details className="log-details past-combats" onToggle={(ev) => (ev.target as HTMLDetailsElement).open && list === null && void load()}>
      <summary>Past combats{list ? ` (${list.length})` : ""}</summary>
      {list && !list.length && <p className="note">None kept yet.</p>}
      {list?.map((h) => {
        const s = h.summary as FightSummary;
        return (
          <div key={h.id} className="group">
            <button className="row" onClick={() => setOpen(open === h.id ? null : h.id)}>
              <div className="row-main">
                <div className="row-title">
                  {h.campaign} · {new Date(h.endedAt).toLocaleDateString()} {new Date(h.endedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </div>
                <div className="row-sub">
                  {s.rounds} {s.rounds === 1 ? "round" : "rounds"}{s.monstersDown?.length ? ` · defeated ${s.monstersDown.join(", ")}` : ""}
                </div>
              </div>
            </button>
            {open === h.id && <PartySummary s={s} />}
          </div>
        );
      })}
    </details>
  );
}

/** M3: the DM's quick creature (C2, numbers and text) as a stat block to start editing from. */
function defFromCustom(m: EncounterEntry): CreatureDef {
  const c = m.custom ?? {};
  const dexMod = c.saves?.dex ?? 0;
  return {
    id: "creature:quick",
    kind: "creature",
    name: kindName(m),
    source: { pack: "dm-creatures" },
    size: "Medium",
    type: "creature",
    ac: m.ac ?? 10,
    hp: Math.max(1, m.maxHp ?? m.hp ?? 1),
    speed: { walk: 30 },
    abilities: { str: 10, dex: 10 + 2 * dexMod, con: 10, int: 10, wis: 10, cha: 10 },
    ...(c.saves ? { saves: c.saves } : {}),
    cr: c.cr ?? 0,
    ...(c.resist ? { resist: c.resist } : {}),
    ...(c.immune ? { immune: c.immune } : {}),
    ...(c.vulnerable ? { vulnerable: c.vulnerable } : {}),
    ...(c.conditionImmune ? { conditionImmune: c.conditionImmune } : {}),
    traits: [...(c.magicResistance ? [{ name: "Magic Resistance", text: "Advantage on saving throws against spells and other magical effects." }] : []), ...(c.text ? [{ name: "Notes", text: c.text }] : [])],
    actions: [],
  } as CreatureDef;
}

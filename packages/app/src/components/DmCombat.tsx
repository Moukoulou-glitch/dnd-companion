import { useEffect, useRef, useState } from "react";
import { AdminApi, type Encounter } from "../cloud";

const api = new AdminApi();

/**
 * C1: the DM's Combat page. Only the DM starts a combat, for a campaign in session; the players' apps join it and
 * roll initiative, which arrives here in turn order. The DM begins the first round and moves the turn on (a player
 * ending their turn moves it on too); ending the combat ends it on every phone.
 */
export function DmCombat() {
  const [data, setData] = useState<{ encounters: Encounter[]; campaigns: { name: string; characters: { id: string; name: string; owner: string }[] }[] } | null>(null);
  const [err, setErr] = useState("");
  const busy = useRef(false);
  const load = async () => {
    if (busy.current) return;
    busy.current = true;
    const r = await api.combats();
    busy.current = false;
    if ("error" in r) setErr(r.error);
    else {
      setErr("");
      setData(r);
    }
  };
  useEffect(() => {
    void load();
    const every = setInterval(() => document.visibilityState === "visible" && void load(), 3000);
    return () => clearInterval(every);
  }, []);
  const run = async (p: Promise<unknown>) => {
    const r = (await p) as { error?: string };
    if (r && typeof r === "object" && "error" in r && r.error) setErr(r.error);
    await load();
  };
  if (!data) return <p className="note">{err || "Loading…"}</p>;
  const fighting = new Set(data.encounters.map((e) => e.campaign));
  const idle = data.campaigns.filter((c) => !fighting.has(c.name));
  return (
    <div className="dm-combat">
      {err && <p className="note danger-text">{err}</p>}
      {data.encounters.map((e) => (
        <EncounterCard key={e.id} e={e} run={run} />
      ))}
      {idle.length > 0 && (
        <>
          <p className="sub-head">{data.encounters.length ? "Other campaigns in session" : "Campaigns in session"}</p>
          {idle.map((c) => (
            <div key={c.name} className="group enc-start">
              <div className="row">
                <div className="row-main">
                  <div className="row-title">{c.name}</div>
                  <div className="row-sub">{c.characters.length ? c.characters.map((x) => x.name).join(", ") : "No characters tagged with it"}</div>
                </div>
              </div>
              <button className="big primary wide" disabled={!c.characters.length} onClick={() => void run(api.startCombat(c.name))}>
                ⚔ Start combat
              </button>
            </div>
          ))}
        </>
      )}
      {!data.encounters.length && !idle.length && <p className="note">No campaign is in session. Start one's session (Admin: Campaigns) to run a combat for it.</p>}
    </div>
  );
}

function EncounterCard({ e, run }: { e: Encounter; run: (p: Promise<unknown>) => Promise<void> }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [ending, setEnding] = useState(false);
  const waiting = e.order.filter((x) => x.init === null);
  const turnName = e.order.find((x) => x.key === e.turn)?.name;
  return (
    <section className="enc-card">
      <div className="enc-head">
        <div>
          <div className="enc-campaign">{e.campaign}</div>
          <div className="enc-round">{e.turn ? `Round ${e.round} · ${turnName}'s turn` : "Rolling initiative"}</div>
        </div>
        <span className="enc-badge">⚔</span>
      </div>
      {waiting.length > 0 && <p className="note">Waiting for {waiting.map((x) => x.name).join(", ")} to roll initiative (or set it yourself).</p>}
      <ol className="enc-order">
        {e.order.map((x) => (
          <li key={x.key} className={`enc-row${x.key === e.turn ? " now" : ""}${x.init === null ? " waiting" : ""}`}>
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
                  aria-label={`Set ${x.name}'s initiative`}
                  onClick={() => {
                    setValue(x.init === null ? "" : String(x.init));
                    setEditing(x.key);
                  }}
                >
                  {x.init ?? "?"}
                </button>
              )}
            </span>
            <span className="enc-name">
              {x.name}
              {x.owner && <small>{x.owner}</small>}
            </span>
            {x.key === e.turn && <span className="enc-now">now</span>}
          </li>
        ))}
      </ol>
      {e.turn ? (
        <div className="enc-actions">
          <button className="big" onClick={() => void run(api.combatDo(e.id, "prev"))}>
            ◂ Back
          </button>
          <button className="big primary" onClick={() => void run(api.combatDo(e.id, "next"))}>
            Next turn ▸
          </button>
        </div>
      ) : (
        <button className="big primary wide" onClick={() => void run(api.combatDo(e.id, "begin"))}>
          Begin round 1{waiting.length ? ` (${waiting.length} not rolled yet: last in the order)` : ""}
        </button>
      )}
      {ending ? (
        <div className="enc-actions">
          <button className="big" onClick={() => setEnding(false)}>
            Keep fighting
          </button>
          <button className="big danger" onClick={() => void run(api.combatDo(e.id, "end"))}>
            End it for everyone
          </button>
        </div>
      ) : (
        <button className="link" onClick={() => setEnding(true)}>
          End combat
        </button>
      )}
    </section>
  );
}

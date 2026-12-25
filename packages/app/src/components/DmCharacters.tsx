import { useEffect, useRef, useState } from "react";

/** N1: a character of the DM's campaigns, as the DM's bar, list and combat show it. */
export interface DmPc {
  id: string;
  name: string;
  /** Its campaign ("" for none). */
  campaign: string;
  /** The player's account; none for the DM's own. */
  owner?: string;
  /** "Ranger 4" */
  classes: string;
  hp: number;
  max: number;
  temp: number;
  ac: number;
  conditions: string[];
  concentration?: string;
  /** Its campaign is in session. */
  active: boolean;
}
/** The fight a campaign is in: its order, whose turn it is. */
export interface DmFight {
  campaign: string;
  order: string[];
  turn?: string;
}

const pct = (p: DmPc) => Math.max(0, Math.min(100, (100 * p.hp) / Math.max(1, p.max)));
const tier = (p: DmPc) => (p.hp <= 0 ? "down" : pct(p) <= 25 ? "low" : pct(p) <= 50 ? "half" : "well");
/** "18/40 HP · AC 17 · prone · ◎ Hex" */
export const pcLine = (p: DmPc) =>
  [`HP ${p.hp}/${p.max}${p.temp ? ` +${p.temp}` : ""}`, `AC ${p.ac}`, ...p.conditions, ...(p.concentration ? [`◎ ${p.concentration}`] : [])].join(" · ");

/** The campaign the bar shows: the open character's, else one fighting, in session, or the only one. */
export function barCampaign(list: DmPc[], currentId: string | null, fights: DmFight[]): string | undefined {
  const here = list.find((p) => p.id === currentId)?.campaign;
  return here || fights[0]?.campaign || list.find((p) => p.active)?.campaign || list.find((p) => p.campaign)?.campaign;
}
/** In a fight: by initiative; else by name. */
export function inOrder(list: DmPc[], fight?: DmFight): DmPc[] {
  const at = (p: DmPc) => {
    const i = fight?.order.indexOf(p.id) ?? -1;
    return i < 0 ? 999 : i;
  };
  return [...list].sort((a, b) => at(a) - at(b) || a.name.localeCompare(b.name));
}

/**
 * The DM's bar at the top of a character: everyone in its campaign, one tap away, with how hurt they are; in a
 * fight, in initiative order with whose turn it is. ☰ lists every campaign's characters.
 */
export function DmBar({ list, currentId, fights, onPick, onAll }: { list: DmPc[]; currentId: string | null; fights: DmFight[]; onPick: (id: string) => void; onAll: () => void }) {
  const row = useRef<HTMLDivElement>(null);
  const [going, setGoing] = useState<string | null>(null);
  useEffect(() => {
    setGoing(null);
    row.current?.querySelector("[aria-current=true]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [currentId]);
  // One that couldn't be opened (no connection): its chip doesn't stay busy.
  useEffect(() => {
    if (!going) return;
    const t = setTimeout(() => setGoing(null), 6000);
    return () => clearTimeout(t);
  }, [going]);
  const camp = barCampaign(list, currentId, fights);
  if (!camp) return null;
  const fight = fights.find((f) => f.campaign === camp);
  const shown = inOrder(list.filter((p) => p.campaign === camp), fight);
  return (
    <nav className="dm-bar" aria-label={`${camp}: characters`}>
      <button className="dm-bar-all" onClick={onAll} aria-label="Every campaign's characters">
        ☰
      </button>
      <div className="dm-bar-row" ref={row}>
        {shown.map((p) => (
          <button
            key={p.id}
            className={`dm-chip ${tier(p)}${fight?.turn === p.id ? " turn" : ""}${going === p.id ? " going" : ""}`}
            aria-current={p.id === currentId}
            aria-label={`${p.name}, ${pcLine(p)}${fight?.turn === p.id ? ", its turn" : ""}`}
            onClick={() => {
              if (p.id === currentId) return;
              setGoing(p.id);
              onPick(p.id);
            }}
          >
            <span className="dm-chip-name">{p.name.split(/\s+/)[0]}</span>
            <span className="dm-chip-hp">{p.hp}</span>
            <span className="dm-chip-bar" aria-hidden="true">
              <i style={{ width: `${pct(p)}%` }} />
            </span>
          </button>
        ))}
      </div>
    </nav>
  );
}

/** Every character the DM can open, by campaign (those in session first), searchable; one tap opens it. */
export function DmCharacters({ list, currentId, fights, onPick }: { list: DmPc[]; currentId: string | null; fights: DmFight[]; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = list.filter((p) => words.every((w) => `${p.name} ${p.classes} ${p.campaign} ${p.owner ?? ""}`.toLowerCase().includes(w)));
  const camps = [...new Set(shown.map((p) => p.campaign))].sort((a, b) => Number(!a) - Number(!b) || Number(shown.some((p) => p.campaign === b && p.active)) - Number(shown.some((p) => p.campaign === a && p.active)) || a.localeCompare(b));
  return (
    <div className="dm-chars">
      {list.length > 6 && <input className="search" type="search" placeholder="Name, class, campaign or player" aria-label="Search the characters" value={q} onChange={(e) => setQ(e.target.value)} />}
      {!shown.length && <p className="note">{list.length ? `No character matches “${q.trim()}”.` : "No characters yet."}</p>}
      {camps.map((camp) => {
        const fight = fights.find((f) => f.campaign === camp);
        const here = inOrder(shown.filter((p) => p.campaign === camp), fight);
        return (
          <section key={camp}>
            <h2 className="dm-chars-camp">
              {camp || "No campaign"}
              {fight ? <span className="tag">⚔ in combat</span> : here.some((p) => p.active) ? <span className="tag">in session</span> : null}
            </h2>
            <div className="group">
              {here.map((p) => (
                <button key={p.id} className="row dm-char-row" aria-current={p.id === currentId} onClick={() => onPick(p.id)}>
                  <div className="row-main">
                    <div className="row-title">
                      {p.name} <small>{p.classes}</small>
                    </div>
                    <div className="row-sub">{pcLine(p)}</div>
                    <div className="row-sub">{p.owner ?? "Yours"}</div>
                    <span className={`dm-chip-bar ${tier(p)}`} aria-hidden="true">
                      <i style={{ width: `${pct(p)}%` }} />
                    </span>
                  </div>
                  {p.id === currentId ? <span className="tag adv">open</span> : fight?.turn === p.id ? <span className="tag">turn</span> : null}
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

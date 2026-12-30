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
  /** S1: those who fight beside it. */
  beside?: { ref: string; name: string; hp: number; max: number; temp: number; ac: number }[];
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

/** O1: kept on this device (the bar's campaign, the campaigns folded away); without storage, for this visit only. */
const kept = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const keep = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* fine */
  }
};
const BAR_KEY = "dnd-dm-bar-campaign";
const FOLDED_KEY = "dnd-dm-folded-campaigns";
/** The folded campaigns from what was kept ("" is the characters with no campaign); anything unreadable: none. */
export function foldedFrom(text: string | null): string[] {
  try {
    const x: unknown = JSON.parse(text ?? "[]");
    return Array.isArray(x) ? x.filter((c): c is string => typeof c === "string") : [];
  } catch {
    return [];
  }
}
/** Campaigns by name, those in session first; characters with none last. */
export const campaignsOf = (list: DmPc[]): string[] => {
  const on = (c: string) => Number(list.some((p) => p.campaign === c && p.active));
  return [...new Set(list.map((p) => p.campaign))].sort((a, b) => Number(!a) - Number(!b) || on(b) - on(a) || a.localeCompare(b));
};

/**
 * The campaign the bar shows: the one the DM picked, as long as it has characters; else the open character's, one
 * fighting, in session, or the only one ("" when none is in a campaign).
 */
export function barCampaign(list: DmPc[], currentId: string | null, fights: DmFight[], picked?: string | null): string | undefined {
  if (picked && list.some((p) => p.campaign === picked)) return picked;
  const here = list.find((p) => p.id === currentId)?.campaign;
  return here || fights[0]?.campaign || list.find((p) => p.active)?.campaign || list.find((p) => p.campaign)?.campaign || (list.length ? "" : undefined);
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
 * fight, in initiative order with whose turn it is. ☰ lists every campaign's characters; the campaign's name picks
 * which one the bar shows (it stays on it whoever is open).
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
  const [picked, setPicked] = useState(() => kept(BAR_KEY));
  const camp = barCampaign(list, currentId, fights, picked);
  const pinned = !!picked && camp === picked;
  // Another campaign's row starts from its beginning (or from the open character, if it's there).
  useEffect(() => {
    const here = row.current?.querySelector("[aria-current=true]");
    if (here) here.scrollIntoView({ block: "nearest", inline: "center" });
    else row.current?.scrollTo({ left: 0 });
  }, [camp]);
  if (camp === undefined) return null;
  const camps = campaignsOf(list).filter(Boolean);
  const fight = fights.find((f) => f.campaign === camp);
  const shown = inOrder(list.filter((p) => p.campaign === camp), fight);
  return (
    <nav className="dm-bar" aria-label={`${camp || "No campaign"}: characters`}>
      <button className="dm-bar-all" onClick={onAll} aria-label="Every campaign's characters">
        ☰
      </button>
      {camps.length > 1 && (
        <label className={`dm-bar-camp${pinned ? " pinned" : ""}`}>
          <span aria-hidden="true">{camp || "No campaign"}</span>
          <select
            aria-label="Campaign shown in the bar"
            value={pinned ? picked! : ""}
            onChange={(e) => {
              const to = e.target.value || null;
              setPicked(to);
              keep(BAR_KEY, to);
            }}
          >
            <option value="">The open character's</option>
            {camps.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      )}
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
  const camps = campaignsOf(shown);
  const [folded, setFolded] = useState(() => foldedFrom(kept(FOLDED_KEY)));
  const fold = (camp: string) => {
    const next = folded.includes(camp) ? folded.filter((c) => c !== camp) : [...folded, camp];
    setFolded(next);
    keep(FOLDED_KEY, JSON.stringify(next));
  };
  return (
    <div className="dm-chars">
      {list.length > 6 && <input className="search" type="search" placeholder="Name, class, campaign or player" aria-label="Search the characters" value={q} onChange={(e) => setQ(e.target.value)} />}
      {!shown.length && <p className="note">{list.length ? `No character matches “${q.trim()}”.` : "No characters yet."}</p>}
      {camps.map((camp) => {
        const fight = fights.find((f) => f.campaign === camp);
        const here = inOrder(shown.filter((p) => p.campaign === camp), fight);
        // A search shows what it finds, folded or not.
        const open = words.length > 0 || !folded.includes(camp);
        return (
          <section key={camp}>
            <h2 className="dm-chars-camp">
              <button aria-expanded={open} disabled={words.length > 0} onClick={() => fold(camp)}>
                <span className="dm-camp-arrow" aria-hidden="true">
                  ▸
                </span>
                <span className="dm-camp-name">{camp || "No campaign"}</span>
                {fight ? <span className="tag">⚔ in combat</span> : here.some((p) => p.active) ? <span className="tag">in session</span> : null}
                <small aria-label={`${here.length} character${here.length === 1 ? "" : "s"}`}>{here.length}</small>
              </button>
            </h2>
            {open && <div className="group">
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
            </div>}
          </section>
        );
      })}
    </div>
  );
}

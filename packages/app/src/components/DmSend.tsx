import { useEffect, useState } from "react";
import type { EffectDef } from "@dnd/schema";
import type { OperationType } from "@dnd/schema";
import { AdminApi, type AdminCampaign, type AdminCharacter } from "../cloud";
import { registry } from "../content";
import { AddEffectPanel } from "./Effects";
import { countWords, SENDING_WORDS } from "./Sending";
import { playFx } from "../fx/FxLayer";

const api = new AdminApi();
const TYPES = ["slashing", "piercing", "bludgeoning", "fire", "cold", "lightning", "thunder", "acid", "poison", "necrotic", "radiant", "force", "psychic"];

type Send = (ids: string[], type: OperationType, payload: Record<string, unknown>) => Promise<{ sent: string[]; failed: string[] }>;

/**
 * The DM sends a spell or condition, damage, healing or temporary hit points to players' characters: a whole
 * campaign or the ones ticked. It lands on their sheets at once, marked "from your DM"; they can undo it.
 */
export function DmSend({ send }: { send: Send }) {
  const [campaigns, setCampaigns] = useState<AdminCampaign[]>([]);
  const [chars, setChars] = useState<AdminCharacter[]>([]);
  const [mode, setMode] = useState<"campaign" | "characters">("campaign");
  const [campaign, setCampaign] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [what, setWhat] = useState<"effect" | "sending" | "damage" | "heal" | "temp">("effect");
  const [qCampaign, setQCampaign] = useState("");
  const [qName, setQName] = useState("");
  const [from, setFrom] = useState("");
  const [words, setWords] = useState("");
  const [effect, setEffect] = useState<{ d: EffectDef; choice?: string; slotLevel?: number } | null>(null);
  const [amount, setAmount] = useState("");
  const [dtype, setDtype] = useState("fire");
  const [magical, setMagical] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);

  useEffect(() => {
    void (async () => {
      const [cp, ch, pl] = await Promise.all([api.campaigns(), api.characters(), api.players()]);
      if (!("error" in cp)) {
        setCampaigns(cp.campaigns.filter((c) => c.characters.length));
        setCampaign(cp.campaigns.find((c) => c.characters.length)?.name ?? "");
      }
      if (!("error" in ch) && !("error" in pl)) setChars(ch.characters.filter((c) => c.owner !== pl.admin.email));
    })();
  }, []);

  const ids = mode === "campaign" ? (campaigns.find((c) => c.name === campaign)?.characters.map((c) => c.id) ?? []) : picked;
  const n = Number(amount);
  const ready = ids.length > 0 && (what === "effect" ? !!effect : what === "sending" ? !!from.trim() && !!words.trim() : Number.isInteger(n) && n > 0);
  // Characters: narrowed by their Campaign tag and by name (or player).
  const has = (hay: string | undefined, q: string) => !q.trim() || (hay ?? "").toLowerCase().includes(q.trim().toLowerCase());
  const shownChars = chars.filter((c) => has(c.tags?.campaign, qCampaign) && (has(c.name, qName) || has(c.owner, qName)));
  const go = async () => {
    if (!ready) return;
    setBusy(true);
    setMsg(null);
    if (what === "sending") {
      const r = await api.sendSending(ids, from.trim(), words.trim());
      setBusy(false);
      if ("error" in r) return setMsg({ text: r.error, bad: true });
      // The words go off, as when a player casts it.
      playFx({ kind: "sending", words: words.trim().split(/\s+/).filter(Boolean).slice(0, 40) });
      setMsg({ text: `Sending from ${from.trim()} sent to ${r.sent.join(", ")}. Their answers come to your messages.` });
      setWords("");
      return;
    }
    const r =
      what === "effect" && effect
        ? await send(ids, "addEffect", { instanceId: "x", effect: effect.d.id, from: "your DM", ...(effect.choice ? { choice: effect.choice } : {}), ...(effect.slotLevel ? { castLevel: effect.slotLevel } : {}) })
        : what === "damage"
          ? await send(ids, "damage", { amount: n, damageType: dtype, ...(magical ? { magical: true } : {}) })
          : await send(ids, what === "heal" ? "heal" : "setTempHp", { amount: n });
    setBusy(false);
    const label = what === "effect" ? effect?.d.name : what === "damage" ? `${n} ${dtype} damage` : what === "heal" ? `${n} healing` : `${n} temporary HP`;
    setMsg({
      text: [r.sent.length ? `${label} sent to ${r.sent.join(", ")}.` : "", r.failed.length ? `Not sent: ${r.failed.join("; ")}.` : ""].filter(Boolean).join(" "),
      bad: r.failed.length > 0,
    });
    if (r.sent.length) {
      setEffect(null);
      setAmount("");
    }
  };

  return (
    <>
      <p className="sub-head">To</p>
      <div className="segmented" role="radiogroup" aria-label="Send to">
        <button role="radio" aria-checked={mode === "campaign"} onClick={() => setMode("campaign")}>
          A campaign
        </button>
        <button role="radio" aria-checked={mode === "characters"} onClick={() => setMode("characters")}>
          Characters
        </button>
      </div>
      {mode === "campaign" ? (
        campaigns.length ? (
          <select className="search" aria-label="Campaign" value={campaign} onChange={(e) => setCampaign(e.target.value)} style={{ marginTop: 8 }}>
            {campaigns.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name} ({c.characters.map((x) => x.name).join(", ")})
              </option>
            ))}
          </select>
        ) : (
          <p className="note">No Campaign tags yet: give characters one on the Admin page.</p>
        )
      ) : (
        <>
        <input className="search" type="search" placeholder="Campaign" aria-label="Search by campaign" value={qCampaign} onChange={(e) => setQCampaign(e.target.value)} style={{ marginTop: 8 }} />
        <input className="search" type="search" placeholder="Character or player" aria-label="Search by name" value={qName} onChange={(e) => setQName(e.target.value)} style={{ marginTop: 8 }} />
        {!shownChars.length && <p className="note">No character matches.</p>}
        <div className="group" style={{ marginTop: 8 }}>
          {shownChars.map((c) => (
            <label key={c.id} className="row check">
              <input type="checkbox" checked={picked.includes(c.id)} onChange={() => setPicked((p) => (p.includes(c.id) ? p.filter((x) => x !== c.id) : [...p, c.id]))} />
              <div className="row-main">
                <div className="row-title">{c.name}</div>
                <div className="row-sub">
                  {c.owner}
                  {c.tags?.campaign ? ` · ${c.tags.campaign}` : ""}
                </div>
              </div>
            </label>
          ))}
        </div>
        {picked.length > 0 && (
          <p className="note">
            {picked.length} picked{picked.some((id) => !shownChars.some((c) => c.id === id)) ? " (some hidden by the search)" : ""}.{" "}
            <button className="link" onClick={() => setPicked([])}>
              Clear
            </button>
          </p>
        )}
        </>
      )}

      <p className="sub-head" style={{ marginTop: 16 }}>
        What
      </p>
      <div className="segmented" role="radiogroup" aria-label="What to send">
        {(["effect", "sending", "damage", "heal", "temp"] as const).map((w) => (
          <button key={w} role="radio" aria-checked={what === w} onClick={() => setWhat(w)}>
            {w === "effect" ? "Effect" : w === "sending" ? "Sending" : w === "damage" ? "Damage" : w === "heal" ? "Healing" : "Temp HP"}
          </button>
        ))}
      </div>
      {what === "effect" &&
        (effect ? (
          <div className="group" style={{ marginTop: 8 }}>
            <div className="row">
              <div className="row-main">
                <div className="row-title">
                  {effect.d.name}
                  {effect.slotLevel ? ` (level ${effect.slotLevel})` : ""}
                  {effect.choice ? ` · ${effect.choice}` : ""}
                </div>
                {effect.d.summary && <div className="row-sub">{effect.d.summary}</div>}
              </div>
              <button className="chip" onClick={() => setEffect(null)}>
                Change
              </button>
            </div>
          </div>
        ) : (
          <AddEffectPanel registry={registry} act={() => []} close={() => undefined} onPick={(d, choice, slotLevel) => setEffect({ d, ...(choice ? { choice } : {}), ...(slotLevel ? { slotLevel } : {}) })} />
        ))}
      {what === "sending" && (
        <>
          <p className="note">The player hears it in their mind, sees who it's from (they can't change it) and can answer in 25 words. Both go in their notes; the answer comes to your messages.</p>
          <input className="search" placeholder="From (who they hear)" maxLength={120} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
          <textarea className="story-text sending-text" rows={4} placeholder="The words…" value={words} onChange={(e) => setWords(e.target.value)} aria-label="The words" />
          <p className={`word-count${countWords(words) > SENDING_WORDS ? " danger-text" : countWords(words) === SENDING_WORDS ? " full" : ""}`} aria-live="polite">
            {countWords(words)} / {SENDING_WORDS} words{countWords(words) > SENDING_WORDS ? `: ${countWords(words) - SENDING_WORDS} more than the spell carries.` : ""}
          </p>
        </>
      )}
      {what !== "effect" && what !== "sending" && (
        <div className="group" style={{ marginTop: 8 }}>
          <div className="row">
            <div className="row-main row-title">{what === "damage" ? "Damage" : what === "heal" ? "Hit points healed" : "Temporary hit points"}</div>
            <input className="search" inputMode="numeric" aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))} style={{ maxWidth: 100 }} />
          </div>
          {what === "damage" && (
            <>
              <div className="row">
                <div className="row-main row-title">Type</div>
                <select className="search" aria-label="Damage type" value={dtype} onChange={(e) => setDtype(e.target.value)} style={{ maxWidth: 160 }}>
                  {TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </div>
              <label className="row check">
                <input type="checkbox" checked={magical} onChange={() => setMagical(!magical)} />
                <div className="row-main">
                  <div className="row-title">Magical</div>
                  <div className="row-sub">Resistance to nonmagical attacks doesn't apply</div>
                </div>
              </label>
            </>
          )}
          {what === "damage" && <p className="note">Each sheet applies its own resistances, immunities and temporary HP.</p>}
        </div>
      )}
      {msg && <p className={`note${msg.bad ? " danger-text" : ""}`}>{msg.text}</p>}
      <button className="big primary wide" style={{ marginTop: 12 }} disabled={!ready || busy} onClick={() => void go()}>
        {busy ? "Sending…" : `Send to ${ids.length} character${ids.length === 1 ? "" : "s"}`}
      </button>
    </>
  );
}

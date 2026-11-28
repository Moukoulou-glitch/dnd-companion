import { useEffect, useRef, useState } from "react";
import type { AdminCampaign, AdminCharacter, Message, Thread } from "../cloud";
import { messagesAdminApi as dmApi, messagesPlayerApi as playerApi, when } from "../messages";

/** The thread itself: the DM's messages on one side, the player's on the other, newest at the bottom. */
function Bubbles({ messages, mine }: { messages: Message[]; mine: "dm" | "player" }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);
  if (!messages.length) return <p className="note">No messages yet.</p>;
  return (
    <div className="bubbles">
      {messages.map((m) => {
        const own = (mine === "dm") === m.fromDm;
        return (
          <div key={m.id} className={`bubble${own ? " own" : ""}`}>
            <div className="bubble-head">
              {own ? "You" : m.fromDm ? "Your DM" : m.player}
              {m.about ? ` · for ${m.about}` : ""} · {when(m.at)}
            </div>
            <div className="bubble-body">{m.body}</div>
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

function Reply({ onSend, placeholder }: { onSend: (text: string) => Promise<string | undefined>; placeholder: string }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div className="reply">
      <textarea className="search" rows={3} maxLength={4000} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} />
      {err && <p className="note danger-text">{err}</p>}
      <button
        className="big primary wide"
        disabled={busy || !text.trim()}
        onClick={async () => {
          setBusy(true);
          const e = await onSend(text.trim());
          setBusy(false);
          setErr(e ?? "");
          if (!e) setText("");
        }}
      >
        Send
      </button>
    </div>
  );
}

/** A player's messages with the DM: opening them marks the DM's as read. */
export function PlayerMessages({ onChange }: { onChange: () => void }) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const load = async () => {
    const r = await playerApi.list();
    setMessages("error" in r ? [] : r.messages);
  };
  useEffect(() => {
    void (async () => {
      await playerApi.markRead();
      await load();
      onChange();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!messages) return <p className="note">Loading…</p>;
  return (
    <>
      <Bubbles messages={messages} mine="player" />
      <Reply
        placeholder="Write to your DM"
        onSend={async (body) => {
          const r = await playerApi.send(body);
          if ("error" in r) return r.error;
          await load();
          onChange();
          return undefined;
        }}
      />
    </>
  );
}

/** The DM's messages: every player's thread, and new messages to players, characters or a campaign. */
export function DmMessages({ onChange }: { onChange: () => void }) {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const load = async () => {
    const r = await dmApi.threads();
    setThreads("error" in r ? [] : r.threads);
  };
  useEffect(() => {
    void load();
  }, []);
  if (open) return <DmThread player={open} back={() => { setOpen(null); void load(); onChange(); }} />;
  if (writing) return <Compose done={() => { setWriting(false); void load(); onChange(); }} />;
  return (
    <>
      <button className="big primary wide" onClick={() => setWriting(true)}>
        New message
      </button>
      {!threads ? (
        <p className="note">Loading…</p>
      ) : !threads.length ? (
        <p className="note">No messages yet.</p>
      ) : (
        <div className="group" style={{ marginTop: 12 }}>
          {threads.map((t) => (
            <button key={t.player} className="row" onClick={() => setOpen(t.player)}>
              <div className="row-main">
                <div className="row-title">{t.player}</div>
                {t.latest && (
                  <div className="row-sub">
                    {t.latest.fromDm ? "You: " : ""}
                    {t.latest.body.slice(0, 80)}
                    {t.latest.body.length > 80 ? "…" : ""} · {when(t.latest.at)}
                  </div>
                )}
              </div>
              {t.unread > 0 && <span className="tag adv">{t.unread} new</span>}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function DmThread({ player, back }: { player: string; back: () => void }) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const load = async () => {
    const r = await dmApi.thread(player);
    setMessages("error" in r ? [] : r.messages);
  };
  useEffect(() => {
    void (async () => {
      await dmApi.readThread(player);
      await load();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);
  return (
    <>
      <button className="link" onClick={back}>
        ‹ All messages
      </button>
      <h3 className="level-head">{player}</h3>
      {!messages ? <p className="note">Loading…</p> : <Bubbles messages={messages} mine="dm" />}
      <Reply
        placeholder={`Write to ${player}`}
        onSend={async (body) => {
          const r = await dmApi.sendMessage({ players: [player] }, body);
          if ("error" in r) return r.error;
          await load();
          return undefined;
        }}
      />
    </>
  );
}

/** A new message: to a whole campaign, to characters (their players), or to players. */
function Compose({ done }: { done: () => void }) {
  const [mode, setMode] = useState<"campaign" | "characters" | "players">("campaign");
  const [campaigns, setCampaigns] = useState<AdminCampaign[]>([]);
  const [chars, setChars] = useState<AdminCharacter[]>([]);
  const [players, setPlayers] = useState<string[]>([]);
  const [campaign, setCampaign] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    void (async () => {
      const [cp, ch, pl] = await Promise.all([dmApi.campaigns(), dmApi.characters(), dmApi.players()]);
      if (!("error" in cp)) {
        setCampaigns(cp.campaigns);
        setCampaign(cp.campaigns[0]?.name ?? "");
      }
      if (!("error" in pl)) {
        setPlayers(pl.players.map((p) => p.email));
        if (!("error" in ch)) setChars(ch.characters.filter((c) => c.owner !== pl.admin.email));
      }
    })();
  }, []);
  const toggle = (v: string) => setPicked((p) => (p.includes(v) ? p.filter((x) => x !== v) : [...p, v]));
  const to = mode === "campaign" ? (campaign ? { campaign } : undefined) : picked.length ? (mode === "characters" ? { characters: picked } : { players: picked }) : undefined;
  return (
    <>
      <button className="link" onClick={done}>
        ‹ All messages
      </button>
      <div className="segmented" role="radiogroup" aria-label="Send to" style={{ marginTop: 8 }}>
        {(["campaign", "characters", "players"] as const).map((m) => (
          <button key={m} role="radio" aria-checked={mode === m} onClick={() => { setMode(m); setPicked([]); }}>
            {m === "campaign" ? "A campaign" : m === "characters" ? "Characters" : "Players"}
          </button>
        ))}
      </div>
      {mode === "campaign" &&
        (campaigns.length ? (
          <select className="search" aria-label="Campaign" value={campaign} onChange={(e) => setCampaign(e.target.value)} style={{ marginTop: 8 }}>
            {campaigns.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name} ({c.characters.map((x) => x.name).join(", ")})
              </option>
            ))}
          </select>
        ) : (
          <p className="note">No Campaign tags yet: give characters one on the Admin page.</p>
        ))}
      {mode !== "campaign" && (
        <div className="group" style={{ marginTop: 8 }}>
          {(mode === "characters" ? chars.map((c) => ({ v: c.id, title: c.name, sub: c.owner })) : players.map((p) => ({ v: p, title: p, sub: "" }))).map((o) => (
            <label key={o.v} className="row check">
              <input type="checkbox" checked={picked.includes(o.v)} onChange={() => toggle(o.v)} />
              <div className="row-main">
                <div className="row-title">{o.title}</div>
                {o.sub && <div className="row-sub">{o.sub}</div>}
              </div>
            </label>
          ))}
        </div>
      )}
      {msg && <p className="note danger-text">{msg}</p>}
      <Reply
        placeholder="Your message"
        onSend={async (body) => {
          if (!to) return "Pick who it's for.";
          const r = await dmApi.sendMessage(to, body);
          if ("error" in r) return r.error;
          setMsg("");
          done();
          return undefined;
        }}
      />
    </>
  );
}

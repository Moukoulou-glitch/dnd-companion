import { useEffect, useRef, useState } from "react";
import { LANGUAGES } from "@dnd/engine";
import type { AdminCampaign, AdminCharacter, Message, Thread } from "../cloud";
import { messagesAdminApi as dmApi, messagesPlayerApi as playerApi, when } from "../messages";
import { matches, reading, type Reader } from "../languages";

/** Search the messages: their words (as you can read them), who they're for, their language. */
function Search({ q, setQ, label }: { q: string; setQ: (q: string) => void; label: string }) {
  return <input className="search" type="search" placeholder={label} aria-label={label} value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 8 }} />;
}

/** The thread itself: the DM's messages on one side, the player's on the other, newest at the bottom. */
function Bubbles({ messages, mine, readers = [], searching }: { messages: Message[]; mine: "dm" | "player"; readers?: Reader[]; searching?: boolean }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!searching) end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, searching]);
  if (!messages.length) return <p className="note">{searching ? "Nothing found." : "No messages yet."}</p>;
  return (
    <div className="bubbles">
      {messages.map((m) => {
        const own = (mine === "dm") === m.fromDm;
        // In a language: as this device's characters can read it (the DM always reads it).
        const r = reading(m, readers, mine === "dm");
        return (
          <div key={m.id} className={`bubble${own ? " own" : ""}`}>
            <div className="bubble-head">
              {own ? "You" : m.fromDm ? "Your DM" : m.player}
              {m.about ? ` · for ${m.about}` : ""} · {when(m.at)}
            </div>
            {m.language && (
              <div className={`bubble-lang${r.read ? "" : " unknown"}`}>
                in {m.language}
                {r.read ? (r.how ? ` · ${r.how}` : "") : " · none of your characters reads it"}
              </div>
            )}
            <div className={`bubble-body${r.read ? "" : " gibberish"}`}>{r.read ? m.body : r.text}</div>
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

export function Reply({ onSend, placeholder }: { onSend: (text: string, language?: string) => Promise<string | undefined>; placeholder: string }) {
  const [text, setText] = useState("");
  const [language, setLanguage] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div className="reply">
      <textarea className="search" rows={3} maxLength={4000} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} />
      <label className="lang-pick">
        <span>Written in</span>
        <select className="search" aria-label="Language" value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="">Any language (everyone reads it)</option>
          {[...LANGUAGES].sort((a, b) => a.localeCompare(b)).map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </label>
      {err && <p className="note danger-text">{err}</p>}
      <button
        className="big primary wide"
        disabled={busy || !text.trim()}
        onClick={async () => {
          setBusy(true);
          const e = await onSend(text.trim(), language || undefined);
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
export function PlayerMessages({ onChange, readers = [] }: { onChange: () => void; readers?: Reader[] }) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [q, setQ] = useState("");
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
      <Search q={q} setQ={setQ} label="Search your messages" />
      <Bubbles messages={messages.filter((m) => matches(m, readers, false, q))} mine="player" readers={readers} searching={!!q.trim()} />
      <Reply
        placeholder="Write to your DM"
        onSend={async (body, language) => {
          const r = await playerApi.send(body, language);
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
  const [q, setQ] = useState("");
  // Searching: every thread's messages, fetched once when the search starts.
  const [all, setAll] = useState<Message[] | null>(null);
  const load = async () => {
    const r = await dmApi.threads();
    setThreads("error" in r ? [] : r.threads);
  };
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (!q.trim() || all || !threads) return;
    void (async () => {
      const got = await Promise.all(threads.map((t) => dmApi.thread(t.player)));
      setAll(got.flatMap((r) => ("error" in r ? [] : r.messages)));
    })();
  }, [q, all, threads]);
  const found = q.trim() && all ? all.filter((m) => matches(m, [], true, q)).sort((a, b) => b.at - a.at) : null;
  if (open) return <DmThread player={open} back={() => { setOpen(null); void load(); onChange(); }} />;
  if (writing) return <Compose done={() => { setWriting(false); void load(); onChange(); }} />;
  return (
    <>
      <button className="big primary wide" onClick={() => setWriting(true)}>
        New message
      </button>
      <div style={{ marginTop: 12 }}>
        <Search q={q} setQ={setQ} label="Search all messages" />
      </div>
      {q.trim() ? (
        !found ? (
          <p className="note">Searching…</p>
        ) : !found.length ? (
          <p className="note">Nothing found.</p>
        ) : (
          <div className="group">
            {found.slice(0, 50).map((m) => (
              <button key={m.id} className="row" onClick={() => setOpen(m.player)}>
                <div className="row-main">
                  <div className="row-title">
                    {m.player}
                    {m.about ? ` · ${m.about}` : ""}
                  </div>
                  <div className="row-sub">
                    {m.fromDm ? "You: " : ""}
                    {m.language ? `[${m.language}] ` : ""}
                    {m.body.slice(0, 120)}
                    {m.body.length > 120 ? "…" : ""} · {when(m.at)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )
      ) : !threads ? (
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
  const [q, setQ] = useState("");
  /** Their characters: a message can be for one of them (none picked: for the player). */
  const [theirs, setTheirs] = useState<AdminCharacter[]>([]);
  const [forChar, setForChar] = useState<string | null>(null);
  const [findChar, setFindChar] = useState("");
  useEffect(() => {
    void (async () => {
      const r = await dmApi.characters();
      if (!("error" in r)) setTheirs(r.characters.filter((c) => c.owner === player).sort((a, b) => a.name.localeCompare(b.name)));
    })();
  }, [player]);
  const picked = theirs.find((c) => c.id === forChar);
  const shownChars = theirs.filter((c) => !findChar.trim() || c.name.toLowerCase().includes(findChar.trim().toLowerCase()) || c.id === forChar);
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
      <button className="link back-link" onClick={back}>
        ‹ All messages
      </button>
      <h3 className="level-head">{player}</h3>
      <Search q={q} setQ={setQ} label={`Search ${player}'s messages`} />
      {!messages ? <p className="note">Loading…</p> : <Bubbles messages={messages.filter((m) => matches(m, [], true, q))} mine="dm" searching={!!q.trim()} />}
      {theirs.length > 0 && (
        <div className="for-pick">
          <p className="filter-head">For</p>
          {theirs.length > 6 && <input className="search" type="search" placeholder="Find one of their characters" aria-label="Find a character" value={findChar} onChange={(e) => setFindChar(e.target.value)} />}
          <div className="filter-chips" role="radiogroup" aria-label="Who it's for">
            <button className="chip" role="radio" aria-checked={!forChar} aria-pressed={!forChar} onClick={() => setForChar(null)}>
              {player} (the player)
            </button>
            {shownChars.map((c) => (
              <button key={c.id} className="chip" role="radio" aria-checked={forChar === c.id} aria-pressed={forChar === c.id} onClick={() => setForChar(forChar === c.id ? null : c.id)}>
                {c.name || "(no name)"}
                {c.level ? ` · ${c.level}` : ""}
              </button>
            ))}
          </div>
        </div>
      )}
      <Reply
        placeholder={picked ? `Write to ${picked.name}` : `Write to ${player}`}
        onSend={async (body, language) => {
          const r = await dmApi.sendMessage(picked ? { characters: [picked.id] } : { players: [player] }, body, language);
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
      <button className="link back-link" onClick={done}>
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
        onSend={async (body, language) => {
          if (!to) return "Pick who it's for.";
          const r = await dmApi.sendMessage(to, body, language);
          if ("error" in r) return r.error;
          setMsg("");
          done();
          return undefined;
        }}
      />
    </>
  );
}

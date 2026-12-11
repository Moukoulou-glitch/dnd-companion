import { useEffect, useMemo, useState } from "react";
import { AdminApi, TAG_KINDS, type AdminCharacter, type AdminList, type TagKind } from "../cloud";
import { download, fileOf } from "../useCharacters";
import { CampaignClocks } from "./CampaignClocks";
import { Reply } from "./Messages";

const api = new AdminApi();
const when = (ms: number) => new Date(ms).toLocaleDateString();
const TAG_LABEL: Record<TagKind, string> = { player: "Player", character: "Character", level: "Level", campaign: "Campaign", general: "General" };
const LEVEL_BANDS = [
  { id: "1-4", label: "Levels 1–4", min: 1, max: 4 },
  { id: "5-10", label: "5–10", min: 5, max: 10 },
  { id: "11-16", label: "11–16", min: 11, max: 16 },
  { id: "17-20", label: "17–20", min: 17, max: 20 },
];
const NO_CAMPAIGN = "(none)";
/** A tag's several values ("Ravenloft, Curse"). */
const values = (v?: string) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);

type Tab = "characters" | "players" | "campaigns";
type View = { kind: "list" } | { kind: "character"; id: string } | { kind: "player"; email: string };

/**
 * The admin's page (only the admin's account can use it; the server checks), in three tabs:
 * Characters (search, filters, sort, several at once; tap one for its card), Players (who may sign in,
 * how many characters each may keep) and Campaigns (their characters, a message to all, the clocks).
 */
export function AdminPanel({ sync, openCharacter }: { sync?: () => Promise<void>; openCharacter?: (id: string) => Promise<string | undefined> } = {}) {
  const [list, setList] = useState<AdminList | null>(null);
  const [chars, setChars] = useState<AdminCharacter[]>([]);
  const [msg, setMsg] = useState("");
  /** The last message was a problem (shown in red), not a confirmation. */
  const [bad, setBad] = useState(false);
  const say = (text: string, problem = false) => {
    setMsg(text);
    setBad(problem);
  };
  const [tab, setTab] = useState<Tab>("characters");
  const [view, setView] = useState<View>({ kind: "list" });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [l, c] = await Promise.all([api.players(), api.characters()]);
    if ("error" in l) return say(l.error, true);
    setList(l);
    if (!("error" in c)) setChars(c.characters);
  };
  useEffect(() => {
    void load();
  }, []);

  /** Runs a call, then shows what it said and loads everything again. */
  const run = async (what: () => Promise<{ error: string } | object>, said?: (r: never) => string): Promise<boolean> => {
    setBusy(true);
    const r = await what();
    setBusy(false);
    if ("error" in r) {
      say(r.error as string, true);
      return false;
    }
    say(said ? said(r as never) : "");
    await load();
    return true;
  };

  const fileOfOne = async (c: AdminCharacter): Promise<boolean> => {
    const r = await api.character(c.id);
    if ("error" in r) {
      say(r.error, true);
      return false;
    }
    download(`${c.name || "Character"} (${c.owner}).json`, fileOf({ ...r.data, rolls: r.data.rolls ?? [] }));
    return true;
  };

  if (!list) return <p className="note">{msg || "Loading…"}</p>;
  const me = list.admin.email;
  const ctx: Ctx = { list, chars, me, busy, run, say, fileOfOne, sync, openCharacter, setView, load };
  const goTab = (t: Tab) => {
    setTab(t);
    setView({ kind: "list" });
  };

  return (
    <div className="admin">
      <div className="segmented admin-tabs" role="tablist" aria-label="Admin">
        {(["characters", "players", "campaigns"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} aria-checked={tab === t} onClick={() => goTab(t)}>
            {t === "characters" ? `Characters (${chars.length})` : t === "players" ? `Players (${list.players.length})` : "Campaigns"}
          </button>
        ))}
      </div>
      {msg && (
        <p className={`note${bad ? " warn" : " admin-said"}`} role="status">
          {msg}
          <button className="link admin-said-x" aria-label="Dismiss" onClick={() => say("")}>
            ✕
          </button>
        </p>
      )}
      {view.kind === "character" ? (
        <CharacterCard ctx={ctx} id={view.id} back={() => setView({ kind: "list" })} />
      ) : view.kind === "player" ? (
        <PlayerCard ctx={ctx} email={view.email} back={() => setView({ kind: "list" })} />
      ) : tab === "characters" ? (
        <CharacterList ctx={ctx} />
      ) : tab === "players" ? (
        <PlayerList ctx={ctx} />
      ) : (
        <Campaigns ctx={ctx} openCampaign={() => goTab("characters")} />
      )}
    </div>
  );
}

interface Ctx {
  list: AdminList;
  chars: AdminCharacter[];
  me: string;
  busy: boolean;
  run: (what: () => Promise<{ error: string } | object>, said?: (r: never) => string) => Promise<boolean>;
  say: (text: string, problem?: boolean) => void;
  fileOfOne: (c: AdminCharacter) => Promise<boolean>;
  sync: (() => Promise<void>) | undefined;
  openCharacter: ((id: string) => Promise<string | undefined>) | undefined;
  setView: (v: View) => void;
  load: () => Promise<void>;
}

/** A tag: typed by you, or filled in (Player: the account, Character: the name, Level: its level). */
const autoTag = (ctx: Ctx, c: AdminCharacter, k: TagKind) => (k === "player" ? (c.owner === ctx.me ? "you" : c.owner) : k === "character" ? c.name : k === "level" ? (c.level ? String(c.level) : "") : "");
const tagsOf = (ctx: Ctx, c: AdminCharacter) =>
  Object.fromEntries(TAG_KINDS.map((k) => [k, c.tags?.[k] ? { value: c.tags[k]!, typed: true } : { value: autoTag(ctx, c, k), typed: false }])) as Record<TagKind, { value: string; typed: boolean }>;
const ownerName = (ctx: Ctx, o: string) => (o === ctx.me ? "You" : o);

/** Filters kept while you open a card and come back (they live as long as the page). */
let kept: { q: string; players: string[]; campaigns: string[]; bands: string[]; sort: "name" | "changed" | "level" } = { q: "", players: [], campaigns: [], bands: [], sort: "name" };

function CharacterList({ ctx }: { ctx: Ctx }) {
  const { chars, list } = ctx;
  const [q, setQ] = useState(kept.q);
  const [players, setPlayers] = useState<string[]>(kept.players);
  const [campaigns, setCampaigns] = useState<string[]>(kept.campaigns);
  const [bands, setBands] = useState<string[]>(kept.bands);
  const [sort, setSort] = useState(kept.sort);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [bulk, setBulk] = useState<"message" | "campaign" | null>(null);
  const [campaignName, setCampaignName] = useState("");
  useEffect(() => {
    kept = { q, players, campaigns, bands, sort };
  }, [q, players, campaigns, bands, sort]);

  const owners = [ctx.me, ...list.players.map((p) => p.email), ...list.removed.map((r) => r.email)].filter((o) => chars.some((c) => c.owner === o));
  const allCampaigns = [...new Set(chars.flatMap((c) => values(c.tags?.campaign)))].sort((a, b) => a.localeCompare(b));
  const toggle = (set: (f: (p: string[]) => string[]) => void, v: string) => set((p) => (p.includes(v) ? p.filter((x) => x !== v) : [...p, v]));
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return chars
      .filter((c) => {
        if (players.length && !players.includes(c.owner)) return false;
        const cs = values(c.tags?.campaign);
        if (campaigns.length && !campaigns.some((x) => (x === NO_CAMPAIGN ? !cs.length : cs.includes(x)))) return false;
        if (bands.length && !bands.some((b) => {
          const band = LEVEL_BANDS.find((x) => x.id === b)!;
          return (c.level ?? 0) >= band.min && (c.level ?? 0) <= band.max;
        })) return false;
        if (!words.length) return true;
        const hay = [c.name, c.owner, ...TAG_KINDS.map((k) => tagsOf(ctx, c)[k].value)].join(" ").toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => (sort === "changed" ? b.updatedAt - a.updatedAt : sort === "level" ? (b.level ?? 0) - (a.level ?? 0) || a.name.localeCompare(b.name) : (a.name || "").localeCompare(b.name || "")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chars, q, players, campaigns, bands, sort]);
  const active = players.length + campaigns.length + bands.length;
  const clear = () => {
    setPlayers([]);
    setCampaigns([]);
    setBands([]);
  };
  const pickedChars = chars.filter((c) => picked.includes(c.id));
  const messageable = pickedChars.filter((c) => c.owner !== ctx.me);

  return (
    <>
      <input className="search" type="search" placeholder="Search: name, player, campaign, any tag" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search characters" />
      <div className="spell-filter admin-tools">
        <button className={`filter-toggle${active ? " active" : ""}`} aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}>
          <span aria-hidden="true">⚲</span> {active ? `Filters (${active})` : "Filters"}
          <span className="chev" aria-hidden="true">{filterOpen ? "▴" : "▾"}</span>
        </button>
        <label className="admin-sort">
          <span>Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort by">
            <option value="name">Name</option>
            <option value="changed">Last changed</option>
            <option value="level">Level</option>
          </select>
        </label>
        <button
          className={`filter-toggle${selecting ? " active" : ""}`}
          aria-pressed={selecting}
          onClick={() => {
            setSelecting(!selecting);
            setPicked([]);
            setBulk(null);
          }}
        >
          {selecting ? "Done selecting" : "Select"}
        </button>
        {active > 0 && !filterOpen && (
          <div className="filter-active">
            {[...players.map((v) => ({ v, l: ownerName(ctx, v), set: setPlayers })), ...campaigns.map((v) => ({ v, l: v === NO_CAMPAIGN ? "No campaign" : v, set: setCampaigns })), ...bands.map((v) => ({ v, l: LEVEL_BANDS.find((b) => b.id === v)!.label, set: setBands }))].map((x) => (
              <button key={x.v} className="chip small" onClick={() => toggle(x.set, x.v)} aria-label={`Remove ${x.l}`}>
                {x.l} ✕
              </button>
            ))}
            <button className="link filter-clear" onClick={clear}>
              Clear
            </button>
          </div>
        )}
        {filterOpen && (
          <div className="filter-panel" role="group" aria-label="Character filters">
            <p className="filter-head">Player</p>
            <div className="filter-chips">
              {owners.map((o) => (
                <button key={o} className="chip" aria-pressed={players.includes(o)} onClick={() => toggle(setPlayers, o)}>
                  {ownerName(ctx, o)}
                </button>
              ))}
            </div>
            <p className="filter-head">Campaign</p>
            <div className="filter-chips">
              {[...allCampaigns, NO_CAMPAIGN].map((v) => (
                <button key={v} className="chip" aria-pressed={campaigns.includes(v)} onClick={() => toggle(setCampaigns, v)}>
                  {v === NO_CAMPAIGN ? "No campaign" : v}
                </button>
              ))}
            </div>
            <p className="filter-head">Level</p>
            <div className="filter-chips">
              {LEVEL_BANDS.map((b) => (
                <button key={b.id} className="chip" aria-pressed={bands.includes(b.id)} onClick={() => toggle(setBands, b.id)}>
                  {b.label}
                </button>
              ))}
            </div>
            <div className="filter-actions">
              <button className="link" onClick={clear} disabled={!active}>
                Clear all
              </button>
              <button className="big primary" onClick={() => setFilterOpen(false)}>
                Show {shown.length} character{shown.length === 1 ? "" : "s"}
              </button>
            </div>
          </div>
        )}
      </div>

      {selecting && (
        <div className="admin-bulk">
          <div className="admin-bulk-head">
            <b>{picked.length} selected</b>
            <button className="link" onClick={() => setPicked(picked.length === shown.length ? [] : shown.map((c) => c.id))}>
              {picked.length === shown.length && shown.length ? "Select none" : `Select all ${shown.length}`}
            </button>
          </div>
          {picked.length > 0 && (
            <div className="admin-row">
              <button className="chip" aria-pressed={bulk === "message"} disabled={!messageable.length} onClick={() => setBulk(bulk === "message" ? null : "message")}>
                Message
              </button>
              <button className="chip" aria-pressed={bulk === "campaign"} onClick={() => setBulk(bulk === "campaign" ? null : "campaign")}>
                Set campaign
              </button>
              <button
                className="chip"
                disabled={ctx.busy}
                onClick={async () => {
                  for (const c of pickedChars) if (!(await ctx.fileOfOne(c))) return;
                  ctx.say(`${pickedChars.length} file${pickedChars.length === 1 ? "" : "s"} downloaded.`);
                }}
              >
                Download files
              </button>
            </div>
          )}
          {bulk === "message" && picked.length > 0 && (
            <>
              <p className="note">
                To {messageable.map((c) => c.name).join(", ")} (their players){messageable.length < pickedChars.length ? ". Your own characters are left out." : "."}
              </p>
              <Reply
                placeholder="Your message"
                onSend={async (body, language) => {
                  const r = await api.sendMessage({ characters: messageable.map((c) => c.id) }, body, language);
                  if ("error" in r) return r.error;
                  ctx.say(`Message sent to ${messageable.length} character${messageable.length === 1 ? "" : "s"}.`);
                  setBulk(null);
                  return undefined;
                }}
              />
            </>
          )}
          {bulk === "campaign" && picked.length > 0 && (
            <div className="admin-move">
              <label className="row-sub" htmlFor="bulk-campaign">
                Campaign tag for the {picked.length} selected (empty: take it off)
              </label>
              <input id="bulk-campaign" className="text" list="admin-campaigns" value={campaignName} placeholder={allCampaigns[0] ?? "Campaign name"} onChange={(e) => setCampaignName(e.target.value)} />
              <datalist id="admin-campaigns">
                {allCampaigns.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
              <div className="admin-row">
                <button
                  className="chip"
                  disabled={ctx.busy}
                  onClick={async () => {
                    const name = campaignName.trim();
                    for (const c of pickedChars) if (!(await ctx.run(() => api.setTags(c.id, { ...(c.tags ?? {}), campaign: name })))) return;
                    ctx.say(name ? `${pickedChars.length} character${pickedChars.length === 1 ? "" : "s"} now in ${name}.` : `Campaign taken off ${pickedChars.length} character${pickedChars.length === 1 ? "" : "s"}.`);
                    setBulk(null);
                    await ctx.sync?.();
                  }}
                >
                  Save
                </button>
                <button className="chip" onClick={() => setBulk(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {!shown.length ? (
        <p className="note">{chars.length ? "No character matches." : "No characters yet."}</p>
      ) : (
        <div className="group admin-list">
          {shown.map((c) => {
            const cs = values(c.tags?.campaign);
            const sub = [ownerName(ctx, c.owner), c.level ? `level ${c.level}` : "", ...cs].filter(Boolean).join(" · ");
            const on = picked.includes(c.id);
            return selecting ? (
              <label key={c.id} className={`row check${on ? " on" : ""}`}>
                <input type="checkbox" checked={on} onChange={() => toggle(setPicked, c.id)} />
                <div className="row-main">
                  <div className="row-title">{c.name || "(no name)"}</div>
                  <div className="row-sub">{sub}</div>
                </div>
              </label>
            ) : (
              <button key={c.id} className="row" onClick={() => ctx.setView({ kind: "character", id: c.id })}>
                <div className="row-main">
                  <div className="row-title">{c.name || "(no name)"}</div>
                  <div className="row-sub">{sub}</div>
                </div>
                <span className="admin-when">{when(c.updatedAt)}</span>
                <span className="chev" aria-hidden="true">›</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

/** One character's card: what it is, and everything you can do with it. */
function CharacterCard({ ctx, id, back }: { ctx: Ctx; id: string; back: () => void }) {
  const c = ctx.chars.find((x) => x.id === id);
  const [doing, setDoing] = useState<"message" | "tags" | "move" | "delete" | null>(null);
  const [tags, setTags] = useState<Partial<Record<TagKind, string>>>(c?.tags ?? {});
  const [moving, setMoving] = useState<{ to: string; copy: boolean }>({ to: "", copy: false });
  if (!c) {
    return (
      <>
        <button className="link back-link" onClick={back}>
          ‹ All characters
        </button>
        <p className="note">This character is gone.</p>
      </>
    );
  }
  const { list } = ctx;
  const mine = c.owner === ctx.me;
  const removed = list.removed.some((r) => r.email === c.owner);
  const owners = [ctx.me, ...list.players.map((p) => p.email)];
  const targets = (copy: boolean) => owners.filter((x) => copy || x !== c.owner);
  const shownTags = tagsOf(ctx, c);
  return (
    <>
      <button className="link back-link" onClick={back}>
        ‹ All characters
      </button>
      <h3 className="admin-card-title">{c.name || "(no name)"}</h3>
      <div className="admin-facts">
        <div>
          <span>Player</span>
          {mine ? (
            <b>You</b>
          ) : (
            <button className="link" onClick={() => ctx.setView({ kind: "player", email: c.owner })}>
              {c.owner}
              {removed ? " (no longer on the list)" : ""}
            </button>
          )}
        </div>
        <div>
          <span>Level</span>
          <b>{c.level ?? "?"}</b>
        </div>
        <div>
          <span>Campaign</span>
          <b>{values(c.tags?.campaign).join(", ") || "None"}</b>
        </div>
        <div>
          <span>Changed</span>
          <b>{when(c.updatedAt)}</b>
        </div>
      </div>
      <div className="admin-tags" aria-label="Tags">
        {TAG_KINDS.map((k) =>
          shownTags[k].value ? (
            <span key={k} className={`admin-tag${shownTags[k].typed ? "" : " auto"}`} title={shownTags[k].typed ? "typed by you" : "filled in by the app"}>
              <b>{TAG_LABEL[k]}</b> {shownTags[k].value}
            </span>
          ) : null,
        )}
      </div>

      <div className="admin-actions">
        {ctx.openCharacter && !mine && (
          <button
            className="big primary"
            disabled={ctx.busy}
            onClick={async () => {
              const err = await ctx.openCharacter!(c.id);
              if (err) ctx.say(err, true);
            }}
          >
            Open
          </button>
        )}
        {!mine && (
          <button className="big" aria-pressed={doing === "message"} onClick={() => setDoing(doing === "message" ? null : "message")}>
            Message
          </button>
        )}
        <button className="big" aria-pressed={doing === "tags"} onClick={() => setDoing(doing === "tags" ? null : "tags")}>
          Tags
        </button>
        <button
          className="big"
          aria-pressed={doing === "move"}
          onClick={() => {
            setMoving({ to: targets(false)[0] ?? ctx.me, copy: false });
            setDoing(doing === "move" ? null : "move");
          }}
        >
          Move or copy
        </button>
        <button className="big" onClick={() => void ctx.fileOfOne(c)}>
          Download file
        </button>
        <button className="big danger-text" aria-pressed={doing === "delete"} onClick={() => setDoing(doing === "delete" ? null : "delete")}>
          Delete
        </button>
      </div>

      {doing === "message" && (
        <>
          <p className="note">To {c.name} ({c.owner}): it shows in their messages, for this character.</p>
          <Reply
            placeholder={`Write to ${c.name}`}
            onSend={async (body, language) => {
              const r = await api.sendMessage({ characters: [c.id] }, body, language);
              if ("error" in r) return r.error;
              ctx.say(`Message sent to ${c.name}.`);
              setDoing(null);
              return undefined;
            }}
          />
        </>
      )}
      {doing === "tags" && (
        <div className="admin-move">
          {TAG_KINDS.map((k) => (
            <label key={k} className="admin-tag-field">
              <span className="row-sub">{TAG_LABEL[k]}</span>
              <input className="text" value={tags[k] ?? ""} placeholder={autoTag(ctx, c, k) || (k === "general" ? "anything (comma-separated)" : "")} onChange={(e) => setTags({ ...tags, [k]: e.target.value })} />
            </label>
          ))}
          <p className="note">Empty: Player, Character and Level fill themselves in (the account, the name, the level). Several values: separate them with commas. Only you see these.</p>
          <div className="admin-row">
            <button className="chip" disabled={ctx.busy} onClick={() => void ctx.run(() => api.setTags(c.id, tags), () => `Tags saved for ${c.name || "the character"}.`).then((ok) => ok && setDoing(null))}>
              Save tags
            </button>
            <button className="chip" onClick={() => setDoing(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {doing === "move" && (
        <div className="admin-move">
          <div className="segmented" role="radiogroup" aria-label="Move or copy">
            <button role="radio" aria-checked={!moving.copy} onClick={() => setMoving({ copy: false, to: moving.to === c.owner ? (targets(false)[0] ?? "") : moving.to })}>
              Move
            </button>
            <button role="radio" aria-checked={moving.copy} onClick={() => setMoving({ ...moving, copy: true })}>
              Copy
            </button>
          </div>
          <label className="row-sub" htmlFor={`move-${c.id}`}>
            {moving.copy ? "A copy of" : "Move"} {c.name || "it"} to
          </label>
          <select id={`move-${c.id}`} className="text" value={moving.to} onChange={(e) => setMoving({ ...moving, to: e.target.value })}>
            {targets(moving.copy).map((x) => {
              const p = list.players.find((y) => y.email === x);
              return (
                <option key={x} value={x}>
                  {x === ctx.me ? `${x} (you)` : `${x} (${p?.count ?? 0} of ${p?.limit ?? "?"})`}
                </option>
              );
            })}
          </select>
          <p className="note">
            {moving.copy
              ? "A new character with everything this one has (and your tags); the original stays where it is."
              : `It leaves ${mine ? "your" : `${c.owner}'s`} account (and their devices, the next time they open the app) and appears on the new owner's. Nothing is lost.`}
          </p>
          <div className="admin-row">
            <button
              className="chip"
              disabled={ctx.busy || !moving.to}
              onClick={async () => {
                // Your own: anything not yet on the account goes up first, so nothing is left behind.
                if (mine) await ctx.sync?.();
                const { to, copy } = moving;
                const ok = await ctx.run(() => api.moveCharacter(c.id, to, copy), (r: { owner: string }) => `${c.name || "The character"} ${copy ? "copied" : "moved"} to ${r.owner === ctx.me ? "you" : r.owner}.`);
                if (ok) setDoing(null);
                // Gone from this device when it was yours, here when it's now yours.
                await ctx.sync?.();
              }}
            >
              {moving.copy ? "Make the copy" : "Move"}
            </button>
            <button className="chip" onClick={() => setDoing(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {doing === "delete" && (
        <div className="admin-move">
          <p className="note warn">Delete {c.name} for good? Its file is downloaded first.</p>
          <div className="admin-row">
            <button
              className="chip danger-text"
              disabled={ctx.busy}
              onClick={async () => {
                // Its file first, then gone for good (like a player's own delete).
                if (await ctx.fileOfOne(c)) if (await ctx.run(() => api.deleteCharacter(c.id), () => `${c.name} deleted for good; their file was downloaded.`)) back();
              }}
            >
              Yes, delete
            </button>
            <button className="chip" onClick={() => setDoing(null)}>
              Keep
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function PlayerList({ ctx }: { ctx: Ctx }) {
  const { list, chars } = ctx;
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  const [limit, setLimit] = useState(list.defaultLimit);
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const needle = q.trim().toLowerCase();
  const hit = (email: string) => !needle || email.toLowerCase().includes(needle) || chars.some((c) => c.owner === email && c.name.toLowerCase().includes(needle));
  const names = (email: string) => chars.filter((c) => c.owner === email).map((c) => c.name).join(", ");
  return (
    <>
      {adding ? (
        <div className="admin-move">
          <p className="sub-head">Add a Google account</p>
          <input className="text" type="email" inputMode="email" autoCapitalize="none" placeholder="name@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          <div className="admin-row">
            <span>Characters they can keep</span>
            <LimitInput value={limit} onChange={setLimit} />
          </div>
          <div className="admin-row">
            <button
              className="big primary"
              disabled={!valid || ctx.busy}
              onClick={() =>
                void ctx.run(
                  () => api.setPlayer(email.trim(), limit),
                  (r: { email: string; limit: number }) => {
                    setEmail("");
                    setAdding(false);
                    return `${r.email} can sign in now (up to ${r.limit} characters).`;
                  },
                )
              }
            >
              Add
            </button>
            <button className="chip" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button className="big primary wide" onClick={() => setAdding(true)}>
          + Add a player
        </button>
      )}
      <input className="search" type="search" placeholder="Search players or their characters" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search players" style={{ marginTop: 10 }} />
      {list.players.length === 0 && <p className="note">Nobody yet. Add your players' Gmail addresses.</p>}
      <div className="group admin-list">
        {list.players.filter((p) => hit(p.email)).map((p) => (
          <button key={p.email} className="row" onClick={() => ctx.setView({ kind: "player", email: p.email })}>
            <div className="row-main">
              <div className="row-title">{p.email}</div>
              <div className="row-sub">
                {p.count} of {p.limit} characters{p.count > p.limit ? " (over the limit)" : ""}
                {names(p.email) ? ` · ${names(p.email)}` : ""}
              </div>
            </div>
            <span className="chev" aria-hidden="true">›</span>
          </button>
        ))}
      </div>
      {list.removed.some((r) => hit(r.email)) && (
        <>
          <p className="filter-head" style={{ marginTop: 14 }}>
            No longer on the list (their characters are kept)
          </p>
          <div className="group admin-list">
            {list.removed.filter((r) => hit(r.email)).map((r) => (
              <button key={r.email} className="row" onClick={() => ctx.setView({ kind: "player", email: r.email })}>
                <div className="row-main">
                  <div className="row-title">{r.email}</div>
                  <div className="row-sub">{r.count} character{r.count === 1 ? "" : "s"}</div>
                </div>
                <span className="chev" aria-hidden="true">›</span>
              </button>
            ))}
          </div>
        </>
      )}
      <p className="note">You ({list.admin.email}) can always sign in and have no limit. The default for new players is {list.defaultLimit}.</p>
    </>
  );
}

/** One player's card: their limit, their characters, a message, removing them. */
function PlayerCard({ ctx, email, back }: { ctx: Ctx; email: string; back: () => void }) {
  const { list, chars } = ctx;
  const p = list.players.find((x) => x.email === email);
  const removed = list.removed.find((x) => x.email === email);
  const [doing, setDoing] = useState<"message" | "remove" | null>(null);
  const theirs = chars.filter((c) => c.owner === email).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <button className="link back-link" onClick={back}>
        ‹ Back
      </button>
      <h3 className="admin-card-title">{email}</h3>
      {p ? (
        <div className="admin-facts">
          <div>
            <span>Characters</span>
            <b>
              {p.count} of {p.limit}
            </b>
          </div>
          <div>
            <span>Added</span>
            <b>{when(p.addedAt)}</b>
          </div>
        </div>
      ) : (
        <p className="note">{removed ? "No longer on the list: they can't sign in; their characters are kept." : "Not on the list."}</p>
      )}
      {p && (
        <div className="admin-row">
          <span>Characters they can keep</span>
          <LimitInput value={p.limit} onChange={(n) => void ctx.run(() => api.setPlayer(p.email, n), (r: { note?: string }) => r.note ?? `Limit: ${n}.`)} />
        </div>
      )}
      {p && p.count > p.limit && <p className="note">Over the limit: they keep them, but can't add more.</p>}
      <div className="admin-actions">
        <button className="big" aria-pressed={doing === "message"} onClick={() => setDoing(doing === "message" ? null : "message")}>
          Message
        </button>
        {p && (
          <button className="big danger-text" aria-pressed={doing === "remove"} onClick={() => setDoing(doing === "remove" ? null : "remove")}>
            Remove
          </button>
        )}
      </div>
      {doing === "message" && (
        <Reply
          placeholder={`Write to ${email}`}
          onSend={async (body, language) => {
            const r = await api.sendMessage({ players: [email] }, body, language);
            if ("error" in r) return r.error;
            ctx.say(`Message sent to ${email}.`);
            setDoing(null);
            return undefined;
          }}
        />
      )}
      {doing === "remove" && p && (
        <div className="admin-move">
          <p className="note warn">Take {email} off the list? They can't sign in any more; their characters are kept.</p>
          <div className="admin-row">
            <button className="chip danger-text" disabled={ctx.busy} onClick={() => void ctx.run(() => api.removePlayer(p.email), (r: { characters: number }) => `${p.email} can't sign in any more.${r.characters ? ` Their ${r.characters} character${r.characters === 1 ? " is" : "s are"} kept.` : ""}`).then((ok) => ok && setDoing(null))}>
              Yes, remove
            </button>
            <button className="chip" onClick={() => setDoing(null)}>
              Keep
            </button>
          </div>
        </div>
      )}
      <p className="filter-head" style={{ marginTop: 16 }}>
        Their characters
      </p>
      {!theirs.length ? (
        <p className="note">None yet.</p>
      ) : (
        <div className="group admin-list">
          {theirs.map((c) => (
            <button key={c.id} className="row" onClick={() => ctx.setView({ kind: "character", id: c.id })}>
              <div className="row-main">
                <div className="row-title">{c.name || "(no name)"}</div>
                <div className="row-sub">{[c.level ? `level ${c.level}` : "", ...values(c.tags?.campaign)].filter(Boolean).join(" · ")}</div>
              </div>
              <span className="chev" aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Campaigns (from the characters' Campaign tags): who's in each, a message to all, and the clocks. */
function Campaigns({ ctx, openCampaign }: { ctx: Ctx; openCampaign: () => void }) {
  const { chars } = ctx;
  const [writing, setWriting] = useState<string | null>(null);
  const names = [...new Set(chars.flatMap((c) => values(c.tags?.campaign)))].sort((a, b) => a.localeCompare(b));
  return (
    <>
      {!names.length && <p className="note">No campaigns yet: give characters a Campaign tag (a character's card → Tags, or Characters → Select → Set campaign).</p>}
      <div className="group admin-list">
        {names.map((n) => {
          const members = chars.filter((c) => values(c.tags?.campaign).includes(n));
          return (
            <div key={n} className="row admin-campaign">
              <div className="row-main">
                <div className="row-title">{n}</div>
                <div className="row-sub">{members.map((c) => c.name).join(", ")}</div>
                <div className="admin-row">
                  <button
                    className="chip"
                    onClick={() => {
                      kept = { ...kept, campaigns: [n], players: [], bands: [], q: "" };
                      openCampaign();
                    }}
                  >
                    Show its characters
                  </button>
                  <button className="chip" aria-pressed={writing === n} onClick={() => setWriting(writing === n ? null : n)}>
                    Message everyone
                  </button>
                </div>
                {writing === n && (
                  <Reply
                    placeholder={`Write to ${n}`}
                    onSend={async (body, language) => {
                      const r = await api.sendMessage({ campaign: n }, body, language);
                      if ("error" in r) return r.error;
                      ctx.say(`Message sent to ${n}.`);
                      setWriting(null);
                      return undefined;
                    }}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
      {/* After the tags change, the clocks see the new campaigns. */}
      <CampaignClocks key={chars.map((c) => `${c.id}:${c.tags?.campaign ?? ""}`).join("|")} {...(ctx.sync ? { onChanged: () => void ctx.sync!() } : {})} />
    </>
  );
}

/** A small number box with − and + (0 to 100). */
function LimitInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const set = (n: number) => onChange(Math.max(0, Math.min(100, n)));
  return (
    <span className="limit-input">
      <button className="chip" aria-label="One fewer" onClick={() => set(value - 1)} disabled={value <= 0}>
        −
      </button>
      <span className="limit-value">{value}</span>
      <button className="chip" aria-label="One more" onClick={() => set(value + 1)} disabled={value >= 100}>
        +
      </button>
    </span>
  );
}

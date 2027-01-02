import { useEffect, useMemo, useState } from "react";
import { ABILITIES, type CreatureAction, type CreatureDef } from "@dnd/schema";
import { registry } from "../content";
import { dmCreatures, importDmCreatures, loadDmCreatures } from "../dmCreatures";
import { StatBlockEditor } from "./StatBlockEditor";
import { TokenLooks } from "./TokenLooks";

/** A3: the DM's Monsters: the Bestiary to browse, and stat blocks of your own (new, or edited from a copy). */

const crText = (n: number) => (n === 0.125 ? "1/8" : n === 0.25 ? "1/4" : n === 0.5 ? "1/2" : String(n));
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
const mod = (score: number) => Math.floor((score - 10) / 2);
/** Experience points by challenge rating (the standard table). */
const XP: Record<string, number> = { "0": 10, "0.125": 25, "0.25": 50, "0.5": 100, "1": 200, "2": 450, "3": 700, "4": 1100, "5": 1800, "6": 2300, "7": 2900, "8": 3900, "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000, "14": 11500, "15": 13000, "16": 15000, "17": 18000, "18": 20000, "19": 22000, "20": 25000, "21": 33000, "22": 41000, "23": 50000, "24": 62000, "25": 75000, "26": 90000, "27": 105000, "28": 120000, "29": 135000, "30": 155000 };
const CR_BANDS = [
  { id: "0-1", label: "CR 0–1", min: 0, max: 1 },
  { id: "2-4", label: "2–4", min: 2, max: 4 },
  { id: "5-10", label: "5–10", min: 5, max: 10 },
  { id: "11-16", label: "11–16", min: 11, max: 16 },
  { id: "17+", label: "17+", min: 17, max: 99 },
];
const SIZES = ["Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan"];
/** "swarm of Tiny beasts" → beast; "humanoid (goblinoid)" → humanoid. */
const baseType = (t: string) => {
  const s = t.toLowerCase().replace(/\s*\(.*\)/, "");
  const m = /^swarm of \w+ (\w+?)s?$/.exec(s);
  return m ? m[1]! : s;
};
const CONDITIONS = ["Blinded", "Charmed", "Frightened", "Grappled", "Invisible", "Paralyzed", "Petrified", "Poisoned", "Prone", "Restrained", "Stunned", "Unconscious"];
const mine = (c: CreatureDef) => c.id.startsWith("creature:dm-");

type View = { kind: "list" } | { kind: "block"; id: string } | { kind: "edit"; start?: CreatureDef };

let kept: { tab: "bestiary" | "yours"; q: string; crs: string[]; types: string[]; sizes: string[]; tags: string[]; sort: "name" | "cr" } = { tab: "bestiary", q: "", crs: [], types: [], sizes: [], tags: [], sort: "name" };

export function Monsters({ start }: { /** Opened on this stat block. */ start?: string } = {}) {
  const [view, setView] = useState<View>(start ? { kind: "block", id: start } : { kind: "list" });
  const [n, setN] = useState(0);
  const [err, setErr] = useState("");
  // Your stat blocks: from the account, added to this device's content.
  useEffect(() => {
    void loadDmCreatures().then((r) => {
      if ("error" in r) setErr(r.error);
      setN((x) => x + 1);
    });
  }, []);
  const yours = useMemo(() => [...dmCreatures()].sort((a, b) => a.name.localeCompare(b.name)), [n]);
  const bestiary = useMemo(() => registry.list("creature").filter((c) => !mine(c)), []);
  const find = (id: string) => yours.find((x) => x.id === id) ?? bestiary.find((x) => x.id === id);

  if (view.kind === "edit")
    return (
      <StatBlockEditor
        {...(view.start ? { start: view.start } : {})}
        back={() => {
          setN((x) => x + 1);
          // Back to the one you were editing, while it's still there (not deleted).
          const id = view.start?.id;
          setView(id && dmCreatures().some((x) => x.id === id) ? { kind: "block", id } : id && !mine(view.start!) && id !== "creature:copy" ? { kind: "block", id } : { kind: "list" });
        }}
        saved={(def) => {
          kept = { ...kept, tab: "yours" };
          setN((x) => x + 1);
          setView({ kind: "block", id: def.id });
        }}
      />
    );
  if (view.kind === "block") {
    const c = find(view.id);
    if (!c)
      return (
        <>
          <button className="link back-link" onClick={() => setView({ kind: "list" })}>
            ‹ All monsters
          </button>
          <p className="note">This stat block is gone.</p>
        </>
      );
    return (
      <>
        <button className="link back-link" onClick={() => setView({ kind: "list" })}>
          ‹ All monsters
        </button>
        <StatBlockView c={c} />
        <TokenLooks key={c.id} of={c.id} whens={["Bloodied", "Down", ...CONDITIONS]} />
        <div className="admin-actions">
          {mine(c) ? (
            <>
              <button className="big primary" onClick={() => setView({ kind: "edit", start: c })}>
                Edit
              </button>
              <button className="big" onClick={() => setView({ kind: "edit", start: { ...c, id: "creature:copy" } })}>
                Make a copy
              </button>
            </>
          ) : (
            <button className="big primary" style={{ gridColumn: "1 / -1" }} onClick={() => setView({ kind: "edit", start: c })}>
              Edit a copy as your own
            </button>
          )}
        </div>
        <p className="note">{mine(c) ? "Yours: in your account. Add it to a fight from Combat → + Monsters (your stat blocks come first)." : "From the Bestiary: it stays as it is. Your copy is kept in your account and can be added to any fight."}</p>
      </>
    );
  }
  return <MonsterList yours={yours} bestiary={bestiary} err={err} open={(id) => setView({ kind: "block", id })} make={() => setView({ kind: "edit" })} imported={() => setN((x) => x + 1)} />;
}

/** Stat blocks from a file (one, or a list): checked like any other, then kept in your account. */
function ImportBlocks({ done }: { done: () => void }) {
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="import-blocks">
      <label className={`big wide file-button${busy ? " disabled" : ""}`}>
        {busy ? "Importing…" : "Import from a file (.json)"}
        <input
          type="file"
          accept=".json,application/json"
          aria-label="Import stat blocks from a file"
          disabled={busy}
          onChange={(ev) => {
            const file = ev.target.files?.[0];
            ev.target.value = "";
            if (!file) return;
            setBusy(true);
            void file
              .text()
              .then((t) => importDmCreatures(t))
              .then((r) => {
                setBusy(false);
                setMsg(r.saved.length ? { text: `Imported: ${r.saved.join(", ")}.${r.failed.length ? ` Not imported: ${r.failed.join("; ")}` : ""}`, ...(r.failed.length ? { bad: true } : {}) } : { text: `Nothing imported: ${r.failed.join("; ") || "no stat blocks in the file"}`, bad: true });
                done();
              });
          }}
        />
      </label>
      {msg && <p className={msg.bad ? "warn" : "note"}>{msg.text}</p>}
    </div>
  );
}

function MonsterList({ yours, bestiary, err, open, make, imported }: { yours: CreatureDef[]; bestiary: CreatureDef[]; err: string; open: (id: string) => void; make: () => void; imported: () => void }) {
  const [tab, setTab] = useState(kept.tab);
  const [q, setQ] = useState(kept.q);
  const [crs, setCrs] = useState(kept.crs);
  const [types, setTypes] = useState(kept.types);
  const [sizes, setSizes] = useState(kept.sizes);
  const [tags, setTags] = useState(kept.tags);
  const [sort, setSort] = useState(kept.sort);
  const [filterOpen, setFilterOpen] = useState(false);
  useEffect(() => {
    kept = { tab, q, crs, types, sizes, tags, sort };
  }, [tab, q, crs, types, sizes, tags, sort]);
  const source = tab === "yours" ? yours : bestiary;
  const allTypes = [...new Set(source.map((c) => baseType(c.type)))].sort((a, b) => a.localeCompare(b));
  const allSizes = SIZES.filter((s) => source.some((c) => c.size === s));
  const allTags = [...new Set(source.flatMap((c) => c.tags ?? []))].sort((a, b) => a.localeCompare(b));
  const toggle = (set: (f: (p: string[]) => string[]) => void, v: string) => set((p) => (p.includes(v) ? p.filter((x) => x !== v) : [...p, v]));
  const needle = q.trim().toLowerCase();
  const shown = source
    .filter((c) => {
      if (crs.length && !crs.some((b) => {
        const band = CR_BANDS.find((x) => x.id === b)!;
        return c.cr >= band.min && c.cr <= band.max;
      })) return false;
      if (types.length && !types.includes(baseType(c.type))) return false;
      if (sizes.length && !sizes.includes(c.size)) return false;
      // Every tag picked (Homebrew and Ero: the ones with both).
      if (tags.length && !tags.every((t) => c.tags?.includes(t))) return false;
      return !needle || c.name.toLowerCase().includes(needle) || c.type.toLowerCase().includes(needle) || !!c.tags?.some((t) => t.toLowerCase().includes(needle));
    })
    .sort((a, b) => (sort === "cr" ? a.cr - b.cr || a.name.localeCompare(b.name) : a.name.localeCompare(b.name)));
  const active = crs.length + types.length + sizes.length + tags.length;
  const clear = () => {
    setCrs([]);
    setTypes([]);
    setSizes([]);
    setTags([]);
  };
  const LIMIT = 150;
  return (
    <>
      <div className="segmented admin-tabs" role="tablist" aria-label="Monsters">
        <button role="tab" aria-selected={tab === "bestiary"} aria-checked={tab === "bestiary"} onClick={() => setTab("bestiary")}>
          Bestiary ({bestiary.length})
        </button>
        <button role="tab" aria-selected={tab === "yours"} aria-checked={tab === "yours"} onClick={() => setTab("yours")}>
          Your monsters ({yours.length})
        </button>
      </div>
      {err && <p className="note warn">Your stat blocks couldn't be loaded: {err}</p>}
      {tab === "yours" && (
        <>
          <button className="big primary wide" onClick={make}>
            + New monster
          </button>
          <ImportBlocks done={imported} />
        </>
      )}
      <input className="search" type="search" placeholder={`Search ${tab === "yours" ? "your monsters" : "the Bestiary"}: name, type or tag`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search monsters" style={{ marginTop: tab === "yours" ? 10 : 0 }} />
      <div className="spell-filter admin-tools">
        <button className={`filter-toggle${active ? " active" : ""}`} aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}>
          <span aria-hidden="true">⚲</span> {active ? `Filters (${active})` : "Filters"}
          <span className="chev" aria-hidden="true">{filterOpen ? "▴" : "▾"}</span>
        </button>
        <label className="admin-sort">
          <span>Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort by">
            <option value="name">Name</option>
            <option value="cr">Challenge</option>
          </select>
        </label>
        {active > 0 && !filterOpen && (
          <div className="filter-active">
            {[...crs.map((v) => ({ v, l: CR_BANDS.find((b) => b.id === v)!.label, set: setCrs })), ...types.map((v) => ({ v, l: v, set: setTypes })), ...sizes.map((v) => ({ v, l: v, set: setSizes })), ...tags.map((v) => ({ v, l: v, set: setTags }))].map((x) => (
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
          <div className="filter-panel" role="group" aria-label="Monster filters">
            <p className="filter-head">Challenge</p>
            <div className="filter-chips">
              {CR_BANDS.map((b) => (
                <button key={b.id} className="chip" aria-pressed={crs.includes(b.id)} onClick={() => toggle(setCrs, b.id)}>
                  {b.label}
                </button>
              ))}
            </div>
            <p className="filter-head">Type</p>
            <div className="filter-chips">
              {allTypes.map((t) => (
                <button key={t} className="chip" aria-pressed={types.includes(t)} onClick={() => toggle(setTypes, t)}>
                  {t.replace(/^./, (x) => x.toUpperCase())}
                </button>
              ))}
            </div>
            <p className="filter-head">Size</p>
            <div className="filter-chips">
              {allSizes.map((s) => (
                <button key={s} className="chip" aria-pressed={sizes.includes(s)} onClick={() => toggle(setSizes, s)}>
                  {s}
                </button>
              ))}
            </div>
            {allTags.length > 0 && (
              <>
                <p className="filter-head">Tag</p>
                <div className="filter-chips">
                  {allTags.map((t) => (
                    <button key={t} className="chip" aria-pressed={tags.includes(t)} onClick={() => toggle(setTags, t)}>
                      {t}
                    </button>
                  ))}
                </div>
              </>
            )}
            <div className="filter-actions">
              <button className="link" onClick={clear} disabled={!active}>
                Clear all
              </button>
              <button className="big primary" onClick={() => setFilterOpen(false)}>
                Show {shown.length}
              </button>
            </div>
          </div>
        )}
      </div>
      {!shown.length ? (
        <p className="note">{tab === "yours" && !yours.length ? "None yet: make a new one, or open one in the Bestiary and edit a copy." : "Nothing matches."}</p>
      ) : (
        <div className="group admin-list">
          {shown.slice(0, LIMIT).map((c) => (
            <button key={c.id} className="row" onClick={() => open(c.id)}>
              <div className="row-main">
                <div className="row-title">{c.name}</div>
                <div className="row-sub">
                  {c.size} {c.type} · AC {c.ac} · HP {c.hp}
                </div>
                {c.tags?.length ? <TagChips tags={c.tags} /> : null}
              </div>
              <span className="monster-cr">CR {crText(c.cr)}</span>
              <span className="chev" aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      )}
      {shown.length > LIMIT && <p className="note">Showing {LIMIT} of {shown.length}: search or filter to narrow it.</p>}
    </>
  );
}

/** A stat block's tags, as small chips. */
export function TagChips({ tags }: { tags: string[] }) {
  return (
    <span className="tag-chips">
      {tags.map((t) => (
        <span key={t} className="tag-chip">
          {t}
        </span>
      ))}
    </span>
  );
}

/** A stat block to read. */
export function StatBlockView({ c }: { c: CreatureDef }) {
  const speed = [`${c.speed.walk} ft.`, ...(["fly", "swim", "climb", "burrow"] as const).flatMap((k) => (c.speed[k] !== undefined ? [`${k} ${c.speed[k]} ft.${k === "fly" && c.speed.hover ? " (hover)" : ""}`] : []))].join(", ");
  const kv = (r?: Record<string, number>, plus = true) =>
    Object.entries(r ?? {})
      .map(([k, v]) => `${k.replace(/^./, (x) => x.toUpperCase())} ${plus ? signed(v) : `${v} ft.`}`)
      .join(", ");
  const line = (label: string, v?: string) => (v ? (
    <p>
      <b>{label}</b> {v}
    </p>
  ) : null);
  const acts = (title: string, xs?: CreatureAction[]) =>
    xs?.length ? (
      <>
        {title && <h4 className="stat-head">{title}</h4>}
        {xs.map((a) => (
          <p key={a.name}>
            <b>
              <i>{a.name}.</i>
            </b>{" "}
            {a.attack && !a.text ? `${a.attack.kind === "melee" ? "Melee" : "Ranged"} weapon attack: ${signed(a.attack.toHit)} to hit${a.attack.reach ? `, ${a.attack.reach}` : ""}. Hit: ${a.attack.damage}${a.attack.damageBonus ? ` ${signed(a.attack.damageBonus)}` : ""} ${a.attack.damageType} damage.` : a.text}
          </p>
        ))}
      </>
    ) : null;
  return (
    <div className="stat-block">
      <h3 className="stat-name">{c.name}</h3>
      <p className="stat-type">
        {c.size} {c.type}
        {c.alignment ? `, ${c.alignment}` : ""}
      </p>
      {c.tags?.length ? <TagChips tags={c.tags} /> : null}
      <div className="stat-rule" />
      {line("Armor Class", `${c.ac}${c.acNote ? ` (${c.acNote})` : ""}`)}
      {line("Hit Points", `${c.hp}${c.hitDice ? ` (${c.hitDice})` : ""}`)}
      {line("Speed", speed)}
      <div className="stat-rule" />
      <div className="stat-abilities">
        {ABILITIES.map((a) => (
          <div key={a}>
            <span>{a.toUpperCase()}</span>
            <b>{c.abilities[a] ?? 10}</b>
            <small>({signed(mod(c.abilities[a] ?? 10))})</small>
          </div>
        ))}
      </div>
      <div className="stat-rule" />
      {line("Saving Throws", c.saves ? Object.entries(c.saves).map(([k, v]) => `${k.toUpperCase()} ${signed(v)}`).join(", ") : undefined)}
      {line("Skills", kv(c.skills) || undefined)}
      {line("Damage Vulnerabilities", c.vulnerable?.join(", "))}
      {line("Damage Resistances", c.resist?.join(", "))}
      {line("Damage Immunities", c.immune?.join(", "))}
      {line("Condition Immunities", c.conditionImmune?.join(", "))}
      {line("Senses", kv(c.senses, false) || undefined)}
      {line("Languages", c.languages || "—")}
      {line("Challenge", `${crText(c.cr)} (${(XP[String(c.cr)] ?? 0).toLocaleString("en-US")} XP)`)}
      {c.traits.length > 0 && <div className="stat-rule" />}
      {c.traits.map((t) => (
        <p key={t.name}>
          <b>
            <i>{t.name}.</i>
          </b>{" "}
          {t.text}
        </p>
      ))}
      {acts("Actions", c.actions)}
      {acts("Bonus Actions", c.bonusActions)}
      {acts("Reactions", c.reactions)}
      {c.legendary && (
        <>
          <h4 className="stat-head">Legendary Actions</h4>
          <p>{c.legendary.text || `It can take ${c.legendary.count} legendary actions, one at a time, at the end of another creature's turn; spent ones come back at the start of its turn.`}</p>
          {acts("", c.legendary.actions)}
        </>
      )}
      {c.lair && (
        <>
          <h4 className="stat-head">Lair Actions</h4>
          <p>{c.lair.text || "On initiative count 20 (losing ties), it can take one lair action; not the same one two rounds in a row."}</p>
          {acts("", c.lair.actions)}
        </>
      )}
    </div>
  );
}

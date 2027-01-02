import { useEffect, useRef, useState } from "react";
import { LOOKS_MAX, notPicture, pictureLink, pinLink, type Looks } from "@dnd/vtt-contract";
import { AdminApi } from "../cloud";

/**
 * E3: the pictures a token wears on the tabletop, by link: the DM's alone, on a character or a stat block.
 * Kept beside the character, not in it: its player never gets them.
 */
const api = new AdminApi();
/** A row as it's typed: what can't be used yet stays here, and isn't sent. */
interface Row {
  id: string;
  name: string;
  link: string;
  when: string;
}
const NONE: Looks = { main: null, slots: [] };
const rowsOf = (l: Looks): Row[] => l.slots.map((s) => ({ id: s.id, name: s.name, link: s.url, when: s.when ?? "" }));

function Preview({ link }: { link: string }) {
  const url = pictureLink(link);
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [url]);
  return (
    <span className="look-face" aria-hidden="true">
      {url && !bad ? <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setBad(true)} /> : bad ? "!" : ""}
    </span>
  );
}

export function TokenLooks({ of, whens }: { /** A character's id, or a stat block's. */ of: string; /** What can be on, to pick from. */ whens: string[] }) {
  const [kept, setKept] = useState<Looks>();
  const [main, setMain] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [said, setSaid] = useState<{ text: string; bad?: boolean }>();
  useEffect(() => {
    let gone = false;
    setKept(undefined);
    setSaid(undefined);
    void api.looks().then((r) => {
      if (gone) return;
      if ("error" in r) return setSaid({ text: r.error, bad: true });
      const l = r.looks[of] ?? NONE;
      setKept(l);
      setMain(l.main ?? "");
      setRows(rowsOf(l));
    });
    return () => void (gone = true);
  }, [of]);
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef("");
  /** Kept as soon as it can be: a row with no name or no picture yet waits for them. */
  const save = (m: string, all: Row[]) => {
    const wrong = [m, ...all.map((r) => r.link)].find((x) => x.trim() && !pictureLink(x));
    if (wrong) return setSaid({ text: notPicture(wrong), bad: true });
    const next: Looks = { main: pictureLink(m) ?? null, slots: all.flatMap((r) => (r.name.trim() && pictureLink(r.link) ? [{ id: r.id, name: r.name.trim().slice(0, 40), url: pictureLink(r.link)!, when: r.when.trim().slice(0, 60) || null }] : [])) };
    const text = JSON.stringify(next);
    if (text === (latest.current || JSON.stringify(kept ?? NONE))) return setSaid(undefined);
    latest.current = text;
    setSaid({ text: "Saving…" });
    line.current = line.current.then(async () => {
      const r = await api.saveLooks(of, next);
      if ("error" in r) {
        latest.current = "";
        return setSaid({ text: `Not saved: ${r.error}`, bad: true });
      }
      setKept(next);
      setSaid({ text: "Saved." });
    });
  };
  useEffect(() => void (latest.current = ""), [of]);
  const shown = useRef(of);
  shown.current = of;
  /** A link typed or pasted: a pin's is changed for its picture's first. `i`: whose row; none: the token's own. */
  const linked = async (i?: number) => {
    const text = i === undefined ? main : rows[i]!.link;
    if (!pinLink(text)) return save(main, rows);
    setSaid({ text: "Looking for the pin's picture…" });
    const r = await api.findPicture(text);
    if (shown.current !== of) return;
    if ("error" in r) return setSaid({ text: r.error, bad: true });
    const next = i === undefined ? rows : rows.map((x, j) => (j === i ? { ...x, link: r.link } : x));
    if (i === undefined) setMain(r.link);
    else setRows(next);
    save(i === undefined ? r.link : main, next);
  };
  const change = (i: number, c: Partial<Row>) => setRows((was) => was.map((r, j) => (j === i ? { ...r, ...c } : r)));
  const list = `whens-${of.replace(/[^A-Za-z0-9]/g, "-")}`;
  return (
    <section className="token-looks">
      <h2 className="sub-head">Pictures on the tabletop</h2>
      <p className="note">Only you see these. Paste a picture's link, from any site: right-click it and &quot;Copy image address&quot;. A Pinterest pin's link works too, and a Google Drive one shared with &quot;Anyone with the link&quot;. The first is the token's, the others are for a form or while something is on (a condition, a spell or a feature by its name; left empty, you pick it on the map).</p>
      {kept && (
        <>
          <div className="look-row">
            <Preview link={main} />
            <label>
              <span>Its token</span>
              <input className="text" value={main} placeholder="https://…" inputMode="url" autoCapitalize="off" spellCheck={false} onChange={(e) => setMain(e.target.value)} onBlur={() => void linked()} />
            </label>
          </div>
          {rows.map((r, i) => (
            <div className="look-row" key={r.id}>
              <Preview link={r.link} />
              <div className="look-fields">
                <label>
                  <span>Name</span>
                  <input className="text" value={r.name} maxLength={40} placeholder="Werewolf" onChange={(e) => change(i, { name: e.target.value })} onBlur={() => save(main, rows)} />
                </label>
                <label>
                  <span>Picture</span>
                  <input className="text" value={r.link} placeholder="https://…" inputMode="url" autoCapitalize="off" spellCheck={false} onChange={(e) => change(i, { link: e.target.value })} onBlur={() => void linked(i)} />
                </label>
                <label>
                  <span>By itself while on</span>
                  <input className="text" value={r.when} maxLength={60} list={list} placeholder="Type or pick: Prone, Rage…" onChange={(e) => change(i, { when: e.target.value })} onBlur={() => save(main, rows)} />
                </label>
              </div>
              <button
                className="link"
                aria-label={`Remove ${r.name || "this picture"}`}
                onClick={() => {
                  const next = rows.filter((_, j) => j !== i);
                  setRows(next);
                  save(main, next);
                }}
              >
                Remove
              </button>
            </div>
          ))}
          <datalist id={list}>
            {[...new Set(whens)].map((w) => (
              <option key={w} value={w} />
            ))}
          </datalist>
          {rows.length < LOOKS_MAX && (
            <button className="big wide" onClick={() => setRows([...rows, { id: crypto.randomUUID(), name: "", link: "", when: "" }])}>
              + Another picture
            </button>
          )}
          {rows.length > 1 && rows.filter((r) => r.when.trim()).length > 1 && <p className="note">When two could show, the one higher up does.</p>}
        </>
      )}
      {said && (
        <p className={said.bad ? "warn" : "note"} role="status">
          {said.text}
        </p>
      )}
    </section>
  );
}

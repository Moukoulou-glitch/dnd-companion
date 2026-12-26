import type { BridgeCharacter } from "@dnd/vtt-contract";
import { useEffect, useRef, useState } from "react";
import { api, imageUrl, type ApiError } from "./api";
import { HandoutView } from "./HandoutView";
import { makePicture } from "./makePicture";
import { HANDOUT_NAME, HANDOUT_TEXT, type For, type Handout, type HandoutChange, type Showing } from "./shared/handouts";
import { nameOf } from "./upload";
import { asError } from "./useLoaded";

/** The DM's pictures and letters for the players: made here, and put before them. */
export function HandoutsPanel({ campaign, handouts, showing, characters, close }: { campaign: string; handouts: Handout[]; showing: Showing | null; characters: BridgeCharacter[]; close: () => void }) {
  const [open, setOpen] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  /** `quiet`: nothing is held up for it. (A button that goes grey as it's pressed loses the click.) */
  const run = async (go: () => Promise<unknown>, quiet = false) => {
    if (!quiet) setBusy(true);
    setError(undefined);
    try {
      await go();
    } catch (e) {
      setError(asError(e));
    } finally {
      if (!quiet) setBusy(false);
    }
  };
  const add = (files: File[]) =>
    files.length > 0 &&
    void run(async () => {
      for (const f of files) {
        const picture = await makePicture(campaign, f);
        const made = await api.addHandout(campaign, { name: nameOf(f.name).slice(0, HANDOUT_NAME).trim() || "Picture", text: "", picture, to: null });
        if (files.length === 1) setOpen(made.id);
      }
    });
  const chosen = handouts.find((h) => h.id === open);
  const says = (h: Handout) => (showing?.id === h.id ? "On their screens now" : h.to === "all" ? "Everyone has it" : h.to ? `Has it: ${names(h.to, characters)}` : "Only you");
  return (
    <section
      className={over ? "panel over" : "panel"}
      aria-label="Handouts"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        add([...e.dataTransfer.files]);
      }}
    >
      <div className="panel-head">
        <h2>Handouts</h2>
        <button className="plain" onClick={close}>
          Close
        </button>
      </div>
      {error && (
        <p className="problem" role="alert">
          {error.message}
        </p>
      )}
      {chosen ? (
        <One key={chosen.id} campaign={campaign} handout={chosen} showing={showing?.id === chosen.id} characters={characters} busy={busy} run={run} back={() => setOpen(undefined)} />
      ) : (
        <>
          <p>Pictures and letters for your players. Nobody sees one until you show it.</p>
          <div className="row">
            <button className="btn" disabled={busy} onClick={() => pick.current?.click()}>
              {busy ? "Adding…" : "Add pictures"}
            </button>
            <button className="plain" disabled={busy} onClick={() => void run(async () => setOpen((await api.addHandout(campaign, { name: "Letter", text: "", picture: null, to: null })).id))}>
              Write a letter
            </button>
          </div>
          <input
            ref={pick}
            type="file"
            hidden
            multiple
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              add([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          {handouts.length === 0 && <p className="muted small">None yet. You can also drop pictures here.</p>}
          <ul className="who-list handout-list">
            {handouts.map((h) => (
              <li key={h.id}>
                <button className="who-pick" onClick={() => setOpen(h.id)}>
                  <Thumb campaign={campaign} handout={h} />
                  <span className="grow">
                    {h.name}
                    <span className={showing?.id === h.id ? "small fits" : "muted small"}>{says(h)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

const names = (to: string[], characters: BridgeCharacter[]) => to.map((id) => characters.find((c) => c.id === id)?.name ?? "someone who left").join(", ");

export function Thumb({ campaign, handout: h }: { campaign: string; handout: Pick<Handout, "picture"> }) {
  return <span className="thumb">{h.picture ? <img src={imageUrl(campaign, h.picture.id)} alt="" loading="lazy" /> : <span aria-hidden="true">✉</span>}</span>;
}

function One({ campaign, handout: h, showing, characters, busy, run, back }: { campaign: string; handout: Handout; showing: boolean; characters: BridgeCharacter[]; busy: boolean; run: (go: () => Promise<unknown>, quiet?: boolean) => Promise<void>; back: () => void }) {
  const [name, setName] = useState(h.name);
  const [text, setText] = useState(h.text);
  const [to, setTo] = useState<Exclude<For, null>>(h.to ?? "all");
  const [look, setLook] = useState(false);
  const [sure, setSure] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const change = (c: HandoutChange) => run(() => api.changeHandout(campaign, h.id, c));
  /** What's been written and not kept yet. */
  const written = (): HandoutChange => ({ ...(name.trim() && name.trim() !== h.name ? { name: name.trim() } : {}), ...(text !== h.text ? { text } : {}) });
  const keep = () => {
    if (!name.trim()) setName(h.name);
    const c = written();
    if (Object.keys(c).length) void run(() => api.changeHandout(campaign, h.id, c), true);
  };
  // Closed in the middle of a word: kept all the same.
  const last = useRef(written);
  last.current = written;
  const gone = useRef(false);
  useEffect(
    () => () => {
      const c = last.current();
      if (!gone.current && Object.keys(c).length) void api.changeHandout(campaign, h.id, c).catch(() => undefined);
    },
    [],
  );
  const some = to === "all" ? [] : to;
  const toggle = (id: string) => setTo(some.includes(id) ? some.filter((x) => x !== id) : [...some, id]);
  return (
    <>
      <button className="plain back-to" onClick={back}>
        ← All handouts
      </button>
      {h.picture && (
        <button className="handout-look" onClick={() => setLook(true)} aria-label="See it as they will" title="See it as they will">
          <img src={imageUrl(campaign, h.picture.id)} alt="" />
        </button>
      )}
      <label className="stack">
        <span>Name (players read it)</span>
        <input className="field" value={name} maxLength={HANDOUT_NAME} onChange={(e) => setName(e.target.value)} onBlur={keep} />
      </label>
      <label className="stack">
        <span>{h.picture ? "Words under it" : "The letter"}</span>
        <textarea className="field" rows={h.picture ? 3 : 8} value={text} maxLength={HANDOUT_TEXT} onChange={(e) => setText(e.target.value)} onBlur={keep} />
      </label>
      <div className="row">
        <button className="plain" disabled={busy} onClick={() => pick.current?.click()}>
          {h.picture ? "Change the picture" : "Add a picture"}
        </button>
        {!h.picture && text && (
          <button className="plain" onClick={() => setLook(true)}>
            See it as they will
          </button>
        )}
      </div>
      <input
        ref={pick}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void run(async () => api.changeHandout(campaign, h.id, { picture: await makePicture(campaign, f) }));
          e.target.value = "";
        }}
      />
      <fieldset>
        <legend>Show it to</legend>
        <label className="row check">
          <input type="radio" name="to" checked={to === "all"} onChange={() => setTo("all")} />
          <span>Everyone, and the players' screen</span>
        </label>
        <label className="row check">
          <input type="radio" name="to" checked={to !== "all"} onChange={() => setTo([])} />
          <span>Only some, on their own devices</span>
        </label>
        {to !== "all" &&
          characters.map((c) => (
            <label key={c.id} className="row check inner">
              <input type="checkbox" checked={to.includes(c.id)} onChange={() => toggle(c.id)} />
              <span>{c.name}</span>
            </label>
          ))}
      </fieldset>
      {h.to && !showing && <p className="fits">{h.to === "all" ? "Everyone has it in their Handouts." : `In the Handouts of ${names(h.to, characters)}.`}</p>}
      {h.to && (
        <button className="plain" disabled={busy} onClick={() => void change({ to: null })}>
          Take it back from them
        </button>
      )}
      <div className="ask-do">
        <button
          className="plain"
          disabled={busy}
          onBlur={() => setSure(false)}
          onClick={() => {
            if (!sure) return setSure(true);
            gone.current = true;
            void run(async () => {
              await api.deleteHandout(campaign, h.id);
              back();
            });
          }}
        >
          {sure ? "Delete for good?" : "Delete"}
        </button>
        {showing ? (
          <button className="btn" disabled={busy} onClick={() => void run(() => api.putBefore(campaign, null))}>
            Put it away
          </button>
        ) : (
          <button
            className="btn"
            disabled={busy || (to !== "all" && !to.length)}
            onClick={() =>
              void run(async () => {
                await api.changeHandout(campaign, h.id, { ...written(), to });
                await api.putBefore(campaign, h.id);
              })
            }
          >
            Show it now
          </button>
        )}
      </div>
      {look && <HandoutView campaign={campaign} handout={{ ...h, name, text }} close={() => setLook(false)} />}
    </>
  );
}

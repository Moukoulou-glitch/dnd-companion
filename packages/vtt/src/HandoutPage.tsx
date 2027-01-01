import type { BridgeCharacter } from "@dnd/vtt-contract";
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { api, imageUrl } from "./api";
import { DocView } from "./DocView";
import { HandoutView } from "./HandoutView";
import { makePicture } from "./makePicture";
import { isEmpty, type Doc } from "./shared/doc";
import { HANDOUT_NAME, type For, type Handout, type HandoutChange } from "./shared/handouts";
import { usePage, type PageDesk } from "./usePage";

const WordsEditor = lazy(() => import("./WordsEditor"));
export type Run = (go: () => Promise<unknown>, quiet?: boolean) => Promise<void>;
export const names = (to: string[], characters: BridgeCharacter[]) => to.map((id) => characters.find((c) => c.id === id)?.name ?? "someone who left").join(", ");

const SAYS: Record<PageDesk["state"], string> = { loading: "", saved: "Saved", waiting: "Writing…", saving: "Saving…", failed: "Not saved" };

/** One document as the DM has it: its name, picture and words, the notes only they read, and who it's shown to. The same on the map's panel and in the journal. */
export function HandoutPage({ campaign, handout: h, showing, characters, busy, run }: { campaign: string; handout: Handout; showing: boolean; characters: BridgeCharacter[]; busy: boolean; run: Run }) {
  const desk = usePage(campaign, h.id, h.edition);
  const [name, setName] = useState(h.name);
  const [look, setLook] = useState<Doc>();
  const pick = useRef<HTMLInputElement>(null);
  /** As written here, for a look at it. */
  const words = useRef<Doc>();
  if (desk.page && !words.current) words.current = desk.page.doc;
  useEffect(() => void (words.current = desk.page?.doc), [desk.round]);
  // Renamed from elsewhere, while nobody's at it here.
  const naming = useRef(false);
  useEffect(() => {
    if (!naming.current) setName(h.name);
  }, [h.name]);
  const keepName = () => {
    naming.current = false;
    const n = name.trim();
    if (!n) setName(h.name);
    else if (n !== h.name) void run(() => api.changeHandout(campaign, h.id, { name: n }), true);
  };
  const last = useRef({ name, had: h.name });
  last.current = { name, had: h.name };
  useEffect(
    () => () => {
      const { name, had } = last.current;
      if (naming.current && name.trim() && name.trim() !== had) void api.changeHandout(campaign, h.id, { name: name.trim() }).catch(() => undefined);
    },
    [],
  );
  const binned = h.trashed !== null;
  return (
    <div className="sheet">
      <label className="stack">
        <span className="sheet-top">
          Name (players read it)
          <span role="status" className={desk.state === "failed" ? "problem" : "muted small"}>
            {SAYS[desk.state]}
          </span>
        </span>
        <input className="field name" value={name} maxLength={HANDOUT_NAME} disabled={binned} onFocus={() => (naming.current = true)} onChange={(e) => setName(e.target.value)} onBlur={keepName} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      </label>
      {desk.state === "failed" && desk.error && (
        <p className="problem" role="alert">
          {desk.error.message}{" "}
          <button className="plain" onClick={desk.again}>
            Try again
          </button>
        </p>
      )}
      {desk.other && (
        <section className="other" role="alert">
          <p>
            <strong>It was saved from another window since.</strong> Nothing more is saved here till you choose.
          </p>
          <div className="row">
            <button className="btn" onClick={desk.keepMine}>
              Keep what's here
            </button>
            <button className="plain" onClick={desk.takeOther}>
              Take the other
            </button>
          </div>
          <details>
            <summary>What the other says</summary>
            <DocView doc={desk.other.doc} />
            {!isEmpty(desk.other.secret) && (
              <div className="secret">
                <p className="secret-head">Secret notes</p>
                <DocView doc={desk.other.secret} />
              </div>
            )}
          </details>
        </section>
      )}
      {h.picture && (
        <button className="handout-look" onClick={() => setLook(words.current)} aria-label="See it as they will" title="See it as they will">
          <img src={imageUrl(campaign, h.picture.id)} alt="" />
        </button>
      )}
      {desk.page &&
        (binned ? (
          <>
            <DocView doc={desk.page.doc} />
            {!isEmpty(desk.page.secret) && (
              <section className="secret">
                <h3 className="secret-head">Secret notes</h3>
                <DocView doc={desk.page.secret} />
              </section>
            )}
          </>
        ) : (
          <Suspense fallback={<p className="muted">Opening…</p>}>
            <WordsEditor key={`doc ${desk.round}`} first={desk.page.doc} label="Words" hint="What they'll read…" change={(d) => ((words.current = d), desk.write("doc", d))} />
            <section className="secret">
              <h3 className="secret-head">
                Secret notes <span className="small">only you, always</span>
              </h3>
              <WordsEditor key={`secret ${desk.round}`} first={desk.page.secret} label="Secret notes" hint="What they mustn't…" change={(d) => desk.write("secret", d)} />
            </section>
          </Suspense>
        ))}
      {!binned && (
        <>
          <div className="row">
            <button className="plain" disabled={busy} onClick={() => pick.current?.click()}>
              {h.picture ? "Change the picture" : "Add a picture"}
            </button>
            {h.picture && (
              <button className="plain" disabled={busy} onClick={() => void run(() => api.changeHandout(campaign, h.id, { picture: null }))}>
                Take it off
              </button>
            )}
            {desk.page && (
              <button className="plain" onClick={() => setLook(words.current)}>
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
          <ShowTo campaign={campaign} handout={h} showing={showing} characters={characters} busy={busy} run={run} ready={desk.flush} />
        </>
      )}
      {look && <HandoutView campaign={campaign} handout={{ ...h, name }} doc={look} close={() => setLook(undefined)} />}
    </div>
  );
}

/** Who has it, and putting it before them. `ready`: its last words are saved first. */
function ShowTo({ campaign, handout: h, showing, characters, busy, run, ready }: { campaign: string; handout: Handout; showing: boolean; characters: BridgeCharacter[]; busy: boolean; run: Run; ready: () => Promise<boolean> }) {
  const [to, setTo] = useState<Exclude<For, null>>(h.to ?? "all");
  const [late, setLate] = useState(false);
  const change = (c: HandoutChange) => run(() => api.changeHandout(campaign, h.id, c));
  const some = to === "all" ? [] : to;
  const toggle = (id: string) => setTo(some.includes(id) ? some.filter((x) => x !== id) : [...some, id]);
  return (
    <div className="show-to">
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
      {late && <p className="problem">Its last words aren't saved yet, so it isn't shown.</p>}
      <div className="ask-do">
        {h.to && (
          <button className="plain" disabled={busy} onClick={() => void change({ to: null })}>
            Take it back from them
          </button>
        )}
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
                const ok = await ready();
                setLate(!ok);
                if (!ok) return;
                await api.changeHandout(campaign, h.id, { to });
                await api.putBefore(campaign, h.id);
              })
            }
          >
            Show it now
          </button>
        )}
      </div>
    </div>
  );
}

import { useCallback, useEffect, useState } from "react";
import type { BridgeCampaign, VttMe } from "@dnd/vtt-contract";
import { api, ApiError } from "./api";

type Loaded<T> = { is: "loading" } | { is: "ready"; value: T } | { is: "failed"; error: ApiError };

/** Something read from the server; read again when `key` changes, or on `again`. */
function useLoaded<T>(read: (s: AbortSignal) => Promise<T>, key: string): [Loaded<T>, () => void] {
  const [state, setState] = useState<Loaded<T>>({ is: "loading" });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    setState({ is: "loading" });
    read(stop.signal).then(
      (value) => !stop.signal.aborted && setState({ is: "ready", value }),
      (e) => !stop.signal.aborted && setState({ is: "failed", error: e instanceof ApiError ? e : new ApiError(String(e), "error") }),
    );
    return () => stop.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, turn]);
  return [state, useCallback(() => setTurn((t) => t + 1), [])];
}

/** The open campaign is in the address (#/c/<id>): a link to it, and the Back button, work. */
function useCampaignId(): string | undefined {
  const read = () => /^#\/c\/([0-9a-f-]{36})$/.exec(location.hash)?.[1];
  const [id, setId] = useState(read);
  useEffect(() => {
    const h = () => setId(read());
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);
  return id;
}

function Trouble({ error, again }: { error: ApiError; again: () => void }) {
  const out = error.code === "signed-out";
  return (
    <div className="trouble" role="alert">
      <p>{error.message}</p>
      <button className="btn" onClick={out ? () => location.reload() : again}>
        {out ? "Sign in again" : "Try again"}
      </button>
    </div>
  );
}

const count = (n: number) => `${n} ${n === 1 ? "character" : "characters"}`;

function Campaigns({ dm }: { dm: boolean }) {
  const [state, again] = useLoaded((s) => api.campaigns(s), "campaigns");
  if (state.is === "loading") return <p className="muted">Opening your campaigns…</p>;
  if (state.is === "failed") return <Trouble error={state.error} again={again} />;
  // The one being played now first.
  const list = [...state.value.campaigns].sort((a, b) => Number(b.active) - Number(a.active));
  return (
    <main>
      <h1>{dm ? "Your campaigns" : "Where do you play?"}</h1>
      {list.length === 0 && (
        <p className="muted">
          {dm ? "No campaigns yet. In the Companion, open Admin → Characters and give a character a Campaign tag." : "None of your characters is in a campaign yet. Your DM adds them in the Companion."}
        </p>
      )}
      <ul className="campaigns">
        {list.map((c) => (
          <li key={c.id}>
            <a className="campaign" href={`#/c/${c.id}`}>
              <span className="name">{c.name}</span>
              <span className="muted">{c.characters ? count(c.characters) : "No characters: this name isn't used any more"}</span>
              {c.active && <span className="live">In session</span>}
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}

function Campaign({ id, dm }: { id: string; dm: boolean }) {
  const [state, again] = useLoaded((s) => api.campaign(id, s), id);
  if (state.is === "loading") return <p className="muted">Opening the campaign…</p>;
  if (state.is === "failed")
    return (
      <main>
        <a className="back" href="#/">
          ← All campaigns
        </a>
        <Trouble error={state.error} again={again} />
      </main>
    );
  const { campaign, characters } = state.value;
  return (
    <main>
      <a className="back" href="#/">
        ← All campaigns
      </a>
      <h1>{campaign.name}</h1>
      <p className="muted">{campaign.active ? "In session now." : "Not in session."} Maps and tokens come next.</p>
      <h2>{dm ? "Characters" : "The party"}</h2>
      <ul className="characters">
        {characters.map((c) => (
          <li key={c.id} className={c.mine && !dm ? "character mine" : "character"}>
            <span className="name">{c.name}</span>
            {c.mine && !dm && <span className="yours">Yours</span>}
          </li>
        ))}
      </ul>
    </main>
  );
}

export function App() {
  const [me, again] = useLoaded<VttMe>((s) => api.me(s), "me");
  const id = useCampaignId();
  return (
    <div className="page">
      <header>
        <a className="brand" href="#/">
          Tabletop
        </a>
        {me.is === "ready" && (
          <span className="who">
            {me.value.email}
            {me.value.dm && " (DM)"}
            <a href={me.value.companion} target="_blank" rel="noreferrer">
              Open the Companion ↗
            </a>
          </span>
        )}
      </header>
      {me.is === "loading" && <p className="muted">One moment…</p>}
      {me.is === "failed" && <Trouble error={me.error} again={again} />}
      {me.is === "ready" && (id ? <Campaign id={id} dm={me.value.dm} /> : <Campaigns dm={me.value.dm} />)}
    </div>
  );
}

import { Suspense, lazy, useEffect, useState } from "react";
import type { VttMe } from "@dnd/vtt-contract";
import { api, screenOf } from "./api";
import { useLoaded } from "./useLoaded";
import { Trouble } from "./Trouble";
import { Scenes } from "./Scenes";

// The drawing engine comes only with the first map opened.
const SceneScreen = lazy(() => import("./SceneScreen"));
const PlayerScreen = lazy(() => import("./PlayerScreen"));
const Journal = lazy(() => import("./Journal"));
const PlayerJournal = lazy(() => import("./PlayerJournal"));

/** What's open is in the address (#/c/<campaign>, its /table, its /journal/<page>~<heading>, the DM's /s/<scene>): links to it and the Back button work. */
function usePlace(): { campaign?: string; scene?: string; table?: true; screen?: true; journal?: true; page?: string; at?: string } {
  const read = () => {
    const m = /^#\/c\/([0-9a-f-]{36})(?:\/s\/([0-9a-f-]{36})|(\/table)|(\/screen)|(\/journal)(?:\/([0-9a-f-]{36})(?:~([^/]+))?)?)?$/.exec(location.hash);
    return { ...(m?.[1] ? { campaign: m[1] } : {}), ...(m?.[2] ? { scene: m[2] } : {}), ...(m?.[3] ? { table: true as const } : {}), ...(m?.[4] ? { screen: true as const } : {}), ...(m?.[5] ? { journal: true as const } : {}), ...(m?.[6] ? { page: m[6] } : {}), ...(m?.[7] ? { at: plainly(m[7]) } : {}) };
  };
  const [place, setPlace] = useState(read);
  useEffect(() => {
    const h = () => setPlace(read());
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);
  return place;
}

function plainly(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return "";
  }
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
      <p className="muted">{campaign.active ? "In session now." : "Not in session."}</p>
      {!dm && (
        <p>
          <a className="btn join" href={`#/c/${campaign.id}/table`}>
            Join the table
          </a>{" "}
          <a className="btn plainer join" href={`#/c/${campaign.id}/journal`}>
            Your journal
          </a>
        </p>
      )}
      {dm && (
        <p>
          <a className="btn join" href={`#/c/${campaign.id}/journal`}>
            Journal
          </a>
        </p>
      )}
      {dm && <Scenes campaign={campaign.id} />}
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
  const { campaign: id, scene, table, screen, journal, page, at } = usePlace();
  if (id && scene && me.is === "ready" && me.value.dm)
    return (
      <Suspense fallback={<p className="page muted">Opening the scene…</p>}>
        <SceneScreen campaign={id} id={scene} companion={me.value.companion} />
      </Suspense>
    );
  if (id && table && me.is === "ready" && !me.value.dm)
    return (
      <Suspense fallback={<p className="page muted">Joining the table…</p>}>
        <PlayerScreen key={id} campaign={id} companion={me.value.companion} />
      </Suspense>
    );
  if (id && journal && me.is === "ready")
    return (
      <Suspense fallback={<p className="page muted">Opening the journal…</p>}>
        {me.value.dm ? <Journal key={id} campaign={id} one={page} at={at} /> : <PlayerJournal key={id} campaign={id} one={page} at={at} />}
      </Suspense>
    );
  if (id && screen && me.is === "ready" && me.value.dm)
    return (
      <Suspense fallback={<p className="page muted">Opening the players' screen…</p>}>
        <PlayerScreen key={`${id} screen`} campaign={screenOf(id)} shared />
      </Suspense>
    );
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

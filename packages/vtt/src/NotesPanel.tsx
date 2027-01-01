import { useState } from "react";
import { api, type ApiError } from "./api";
import { NotePage } from "./NotePage";
import type { Note, SeenHandout } from "./shared/handouts";
import { asError } from "./useLoaded";

/** A player's own notes, beside the map. `read`: opens one of the DM's. */
export function NotesPanel({ campaign, notes, handouts, read, close }: { campaign: string; notes: Note[]; handouts: SeenHandout[]; read: (id: string) => void; close: () => void }) {
  const [open, setOpen] = useState<string>();
  const [error, setError] = useState<ApiError>();
  const live = notes.filter((n) => n.trashed === null);
  const chosen = live.find((n) => n.id === open);
  return (
    <section className="panel" aria-label="Your notes">
      <div className="panel-head">
        <h2>Your notes</h2>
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
        <>
          <button className="plain back-to" onClick={() => setOpen(undefined)}>
            ← All your notes
          </button>
          <NotePage key={chosen.id} campaign={campaign} note={chosen} notes={notes} handouts={handouts} follow={(id) => (live.some((n) => n.id === id) ? setOpen(id) : read(id))} gone={() => setOpen(undefined)} />
        </>
      ) : (
        <>
          <p>
            You and your DM read these.{" "}
            <a href={`#/c/${campaign}/journal`} target="_blank" rel="noreferrer">
              Your whole journal ↗
            </a>
          </p>
          <button className="btn" onClick={() => void api.addNote(campaign, "Note").then((n) => setOpen(n.id), (e) => setError(asError(e)))}>
            New note
          </button>
          <ul className="who-list handout-list">
            {live.map((n) => (
              <li key={n.id}>
                <button className="who-pick" onClick={() => setOpen(n.id)}>
                  <span className="grow">{n.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

import type { Crowded } from "./useEnded";

/** Said when a turn ends in someone's space; gone by itself once they're apart. */
export function EndedNote({ crowded, close }: { crowded: Crowded[]; close?: (id: string) => void }) {
  if (!crowded.length) return null;
  return (
    <div className="ended" role="alert">
      {crowded.map((c) => (
        <div key={c.id}>
          <p>
            <strong>
              {c.name}'s turn ended in {c.with.join(" and ")}'s space.
            </strong>{" "}
            Nobody can stay there: it needs a free space.
          </p>
          {close && (
            <button type="button" className="plain" title="It may be there: say no more of it" onClick={() => close(c.id)}>
              It's fine
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

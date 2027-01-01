import { SentNote } from "./SentNote";
import type { Changes } from "./useChanges";
import type { Sanctuary } from "./useSanctuary";

/** Who ended their turn in a Twilight Sanctuary, and what they get. The DM's alone; the cleric's player has the same on their sheet. */
export function SanctuaryNote({ sanctuary, changes }: { sanctuary: Sanctuary; changes: Changes }) {
  const { grants, settle, drop } = sanctuary;
  if (!grants.length) return null;
  return (
    <div className="ended hazards" role="alert" aria-label="Twilight Sanctuary">
      {grants.map((g) => (
        <section key={g.id}>
          <p>
            <strong>{g.who}</strong> ended its turn in {g.of}'s <strong>Twilight Sanctuary</strong>
            {g.done ? `: ${g.said}.` : "."}
            {!g.done && <span className="small block">{g.said ?? (g.ask ? `${g.of} is asked. Or say it here:` : "Asking…")}</span>}
          </p>
          {!g.done && (
            <span className="caught-do">
              <button type="button" className="btn" onClick={() => settle(g.id, "roll")}>
                {g.dice} temporary HP
              </button>
              {g.ends.map((e) => (
                <button key={e.id ?? e.name} type="button" className="btn" onClick={() => settle(g.id, { end: e.name })}>
                  End {e.name}
                </button>
              ))}
              <button type="button" className="plain" onClick={() => settle(g.id, {})}>
                Nothing
              </button>
            </span>
          )}
          {g.done && (
            <button type="button" className="plain" aria-label="Leave it" title="Leave it" onClick={() => drop(g.id)}>
              ✕
            </button>
          )}
        </section>
      ))}
      {grants.some((g) => g.done) && <SentNote changes={changes} on="sanctuary" />}
    </div>
  );
}

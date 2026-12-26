import type { Changes } from "./useChanges";

/** What was just sent, and its undo. */
export function SentNote({ changes, on }: { changes: Changes; on: string }) {
  const s = changes.sent;
  if (s?.on !== on) return null;
  return (
    <div className="sent" role="status">
      {s.undone && <p>Undone.</p>}
      {s.lines.map((l) => (
        <div key={l.text} className={s.undone ? "was" : undefined}>
          <p>{l.text}</p>
          {!s.undone && l.notes.map((x) => (
            <p key={x} className="muted small">
              {x}
            </p>
          ))}
        </div>
      ))}
      {!s.undone && !s.empty && (
        <button className="plain" onClick={changes.undo}>
          Undo
        </button>
      )}
    </div>
  );
}

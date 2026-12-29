import { STEP, inWords } from "./shared/pushes";
import type { Pushes } from "./usePushes";

/** Who's pushed and where to, for the DM to say yes to: one press, or all of them. */
export function PushNote({ pushes }: { pushes: Pushes }) {
  const { planned, moved } = pushes;
  if (!planned.length)
    return moved ? (
      <div className="ended pushes" role="status">
        <div>
          <p>Moved: {moved.names.join(", ")}.</p>
          <button type="button" className="plain" onClick={pushes.back}>
            Put back
          </button>
        </div>
      </div>
    ) : null;
  return (
    <div className="ended pushes" role="alert">
      {planned.map((p) => (
        <div key={p.id}>
          <p>
            <strong>{p.name}</strong> {inWords(p)}.
          </p>
          {p.shove.feet > STEP && (
            <span className="push-feet" role="group" aria-label={`How far ${p.name} goes`}>
              <button type="button" className="plain" aria-label="Five feet less" disabled={p.feet <= STEP} onClick={() => pushes.feet(p.id, p.feet - STEP)}>
                −
              </button>
              {p.feet}
              <button type="button" className="plain" aria-label="Five feet more" disabled={p.feet >= p.shove.feet} onClick={() => pushes.feet(p.id, p.feet + STEP)}>
                +
              </button>
            </span>
          )}
          {p.to.feet > 0 && (
            <button type="button" className="btn" onClick={() => pushes.apply(p.id)}>
              {p.shove.toward ? "Pull" : "Push"}
            </button>
          )}
          <button type="button" className="plain" aria-label={`Leave ${p.name} where it is`} title="Leave it where it is" onClick={() => pushes.drop(p.id)}>
            ✕
          </button>
        </div>
      ))}
      {new Set(planned.filter((p) => p.to.feet > 0).map((p) => p.target)).size > 1 && (
        <div className="push-all">
          <button type="button" className="btn" onClick={() => pushes.apply()}>
            Move all {new Set(planned.map((p) => p.target)).size}
          </button>
          <button type="button" className="plain" onClick={() => pushes.drop()}>
            None
          </button>
        </div>
      )}
    </div>
  );
}

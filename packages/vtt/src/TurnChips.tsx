import { KINDS, KIND_NAMES, type Kind, type Marks } from "./shared/turns";

/** The same three as on the tokens (TokenLayer): a circle, a triangle, a diamond. */
const SHAPE: Record<Kind, JSX.Element> = { action: <circle cx="8" cy="8" r="6" />, bonus: <path d="M8 1.5 15 14H1Z" />, reaction: <path d="M8 .8 15.2 8 8 15.2.8 8Z" /> };

/** What's left of someone's turn. `use`: the DM's, to mark one used or give it back; without it, it only says. */
export function TurnChips({ marks, use }: { marks: Marks; use?: (kind: Kind, used: boolean) => void }) {
  return (
    <div className="turn-left" role="group" aria-label="Left of its turn">
      {KINDS.filter((k) => marks[k] !== undefined).map((k) => {
        const left = !!marks[k];
        const inside = (
          <>
            <svg className={k} viewBox="0 0 16 16" aria-hidden="true">
              {SHAPE[k]}
            </svg>
            {k === "bonus" ? "Bonus" : KIND_NAMES[k]}
          </>
        );
        const says = `${KIND_NAMES[k]}: ${left ? "free" : "used"}`;
        return use ? (
          <button key={k} type="button" className="turn-chip" data-used={!left} aria-label={says} title={`${says}. Click to ${left ? "mark it used" : "give it back"}.`} onClick={() => use(k, left)}>
            {inside}
          </button>
        ) : (
          <span key={k} className="turn-chip" data-used={!left} title={says}>
            {inside}
            <span className="sr-only">{left ? "free" : "used"}</span>
          </span>
        );
      })}
    </div>
  );
}

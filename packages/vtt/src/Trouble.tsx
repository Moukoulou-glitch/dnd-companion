import type { ApiError } from "./api";

export function Trouble({ error, again }: { error: ApiError; again: () => void }) {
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

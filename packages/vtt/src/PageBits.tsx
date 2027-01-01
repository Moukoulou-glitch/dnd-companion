import { useEffect, useRef, useState } from "react";
import { DocView } from "./DocView";
import { isEmpty } from "./shared/doc";
import { HANDOUT_NAME } from "./shared/handouts";
import type { PageDesk } from "./usePage";

const SAYS: Record<PageDesk["state"], string> = { loading: "", saved: "Saved", waiting: "Writing…", saving: "Saving…", failed: "Not saved" };

/** A page's name, written in place, and whether its words are saved. `writing`: told of each letter. */
export function PageName({ label, name: had, desk, off, fresh, keep, writing }: { label: string; name: string; desk: PageDesk; off: boolean; /** Just made: its name is the first thing to write. */ fresh?: boolean; keep: (name: string) => Promise<unknown>; writing?: (name: string) => void }) {
  const [name, setName] = useState(had);
  const naming = useRef(false);
  const write = (n: string) => {
    setName(n);
    writing?.(n);
  };
  // Renamed from elsewhere, while nobody's at it here.
  useEffect(() => {
    if (!naming.current) write(had);
  }, [had]);
  const last = useRef({ name, had, keep });
  last.current = { name, had, keep };
  const end = () => {
    const { name, had, keep } = last.current;
    const was = naming.current;
    naming.current = false;
    const n = name.trim();
    if (was && n && n !== had) void keep(n);
    return n;
  };
  // Left in the middle of it: kept all the same.
  useEffect(() => () => void end(), []);
  return (
    <label className="stack">
      <span className="sheet-top">
        {label}
        <span role="status" className={desk.state === "failed" ? "problem" : "muted small"}>
          {SAYS[desk.state]}
        </span>
      </span>
      <input className="field name" value={name} maxLength={HANDOUT_NAME} disabled={off} autoFocus={!!fresh} onFocus={(e) => ((naming.current = true), fresh && e.target.select())} onChange={(e) => write(e.target.value)} onBlur={() => !end() && write(had)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
    </label>
  );
}
/** What's in the way of its being saved. */
export function PageTrouble({ desk }: { desk: PageDesk }) {
  return (
    <>
    </>
  );
}

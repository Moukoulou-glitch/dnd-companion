import { useEffect, useRef, useState } from "react";

/**
 * O1: Messages, for everyone on an account: a small round button at the bottom left. With nothing new it's faint and
 * tucks into the edge as the page scrolls down; a new message opens it for a few seconds (from whom, its first
 * words), then its count stays on it.
 */
export function MessageBubble({ unread, newest, onOpen }: { unread: number; newest?: { id: string; text: string }; onOpen: () => void }) {
  const [shown, setShown] = useState(false);
  const [away, setAway] = useState(false);
  const id = newest?.id;
  useEffect(() => {
    if (!id) return setShown(false);
    setShown(true);
    const t = setTimeout(() => setShown(false), 8000);
    return () => clearTimeout(t);
  }, [id]);
  const last = useRef(0);
  useEffect(() => {
    last.current = window.scrollY;
    const on = () => {
      const y = window.scrollY;
      if (Math.abs(y - last.current) < 12) return;
      setAway(y > last.current && y > 40);
      last.current = y;
    };
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const open = shown && !!newest;
  return (
    <button className={`msg-bubble${unread ? " new" : away ? " away" : ""}${open ? " open" : ""}`} onClick={onOpen} aria-label={unread ? `Messages: ${unread} new${newest ? `. ${newest.text}` : ""}` : "Messages"}>
      <span className="msg-bubble-icon" aria-hidden="true">
        ✉
        {unread > 0 && <b>{unread > 9 ? "9+" : unread}</b>}
      </span>
      {open && <span className="msg-bubble-text">{newest.text}</span>}
    </button>
  );
}

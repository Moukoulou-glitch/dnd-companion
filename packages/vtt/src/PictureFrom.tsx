import { useEffect, useRef, useState } from "react";
import { asError } from "./useLoaded";
import { pasted } from "./webPicture";

/** A picture from the web: its link, or the picture itself, copied. `anywhere`: Ctrl+V with nothing else in hand is for this too. */
export function PictureFrom({ campaign, take, anywhere }: { campaign: string; take: (f: File) => void; anywhere?: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const get = async (from: { files?: Iterable<File>; text?: string }) => {
    setBusy(true);
    setError(undefined);
    try {
      const f = await pasted(campaign, from);
      if (!alive.current) return;
      if (f) {
        setText("");
        now.current.take(f);
      }
    } catch (e) {
      if (alive.current) setError(asError(e).message);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const alive = useRef(true);
  useEffect(() => ((alive.current = true), () => void (alive.current = false)), []);
  const now = useRef({ take, get });
  now.current = { take, get };
  useEffect(() => {
    if (!anywhere) return;
    const h = (e: ClipboardEvent) => {
      const at = e.target as HTMLElement | null;
      if (e.defaultPrevented || !e.clipboardData || at?.closest?.("input, textarea, select, dialog, [contenteditable]")) return;
      const files = [...e.clipboardData.files];
      const words = e.clipboardData.getData("text/plain").trim();
      if (!files.some((f) => f.type.startsWith("image/")) && !/^https?:\/\/\S+$/i.test(words)) return;
      e.preventDefault();
      void now.current.get({ files, text: words });
    };
    window.addEventListener("paste", h);
    return () => window.removeEventListener("paste", h);
  }, [anywhere]);
  return (
    <div className="stack picture-from">
      <input
        className="field"
        type="text"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        aria-label="A picture's link, or the picture itself, pasted"
        placeholder={busy ? "Fetching it…" : "Or paste a link or a picture (Ctrl+V)"}
        value={text}
        disabled={busy}
        onChange={(e) => (setText(e.target.value), setError(undefined))}
        onPaste={(e) => {
          const files = [...e.clipboardData.files];
          const words = e.clipboardData.getData("text/plain").trim();
          if (!files.length && !/^https?:\/\/\S+$/i.test(words)) return;
          e.preventDefault();
          if (!files.length) setText(words);
          void get({ files, text: words });
        }}
        onKeyDown={(e) => e.key === "Enter" && text.trim() && void get({ text })}
      />
      {error && (
        <p className="problem small" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

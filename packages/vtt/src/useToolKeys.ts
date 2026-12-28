import { useEffect, useRef } from "react";

/** A tool for each key, by where the key is: the same on a Greek keyboard. Not while one types, or a dialog is open. */
export function useToolKeys(tools: { key?: string; act: () => void }[], off: (letter: string) => boolean = () => false) {
  const now = useRef({ tools, off });
  now.current = { tools, off };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented || !e.code.startsWith("Key") || document.querySelector("dialog[open]")) return;
      const t = e.target;
      // A select goes by its options' letters.
      if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLElement && t.isContentEditable) || (t instanceof HTMLInputElement && !["checkbox", "radio", "range", "button", "color"].includes(t.type))) return;
      const letter = e.code.slice(3);
      const tool = now.current.off(letter) ? undefined : now.current.tools.find((x) => x.key === letter);
      if (!tool) return;
      e.preventDefault();
      tool.act();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
}

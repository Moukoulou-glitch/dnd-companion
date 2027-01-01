import { useEffect, useRef, useState } from "react";
import { findIn, webAddress } from "./shared/doc";

/** What links may lead to, and what opening and making one does. */
export interface Linking {
  pages: { id: string; name: string; where: string }[];
  follow: (id: string, at?: string) => void;
  headings: (id: string) => Promise<string[]>;
  make: (name: string) => Promise<{ id: string } | undefined>;
}
export interface Picked {
  name: string;
  id?: string;
  at?: string;
  href?: string;
}
const SHOWN = 8;

/** What to link to: a page by its name, a heading of it, a new page, or an address on the web. */
export function LinkPick({ linking, done }: { linking: Linking; done: (p: Picked | undefined) => void }) {
  const [q, setQ] = useState("");
  const [on, setOn] = useState(0);
  const [inside, setInside] = useState<{ id: string; name: string; headings?: string[] }>();
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), [inside?.id]);
  const asked = q.trim();
  const web = webAddress(asked) ?? (/^(www\.)?[\w-]+(\.[\w-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(asked) ? webAddress(`https://${asked}`) : undefined);
  const openPage = (p: { id: string; name: string }) => {
    setInside({ id: p.id, name: p.name });
    setQ("");
    setOn(0);
    void linking.headings(p.id).then((headings) => setInside((i) => (i?.id === p.id ? { ...i, headings } : i)), () => setInside((i) => (i?.id === p.id ? { ...i, headings: [] } : i)));
  };
  const make = async () => {
    const made = await linking.make(asked);
    done(made ? { name: asked, id: made.id } : undefined);
  };
  const items: { key: string; face: string; under?: string; go: () => void; more?: () => void }[] = inside
    ? [...new Set(inside.headings ?? [])].filter((h) => !asked || findIn(h, asked) !== undefined).map((h) => ({ key: h, face: h, go: () => done({ name: h, id: inside.id, at: h }) }))
    : [
        ...(web ? [{ key: "web", face: web, under: "On the web", go: () => done({ name: asked, href: web }) }] : []),
        ...linking.pages
          .filter((p) => !asked || findIn(p.name, asked) !== undefined)
          .slice(0, SHOWN)
          .map((p) => ({ key: p.id, face: p.name, under: p.where, go: () => done({ name: p.name, id: p.id }), more: () => openPage(p) })),
        ...(asked && !web && !linking.pages.some((p) => p.name === asked) ? [{ key: "new", face: `New page: ${asked}`, go: () => void make() }] : []),
      ];
  const at = Math.min(on, items.length - 1);
  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Link to"
      onBlur={(e) => !box.current?.contains(e.relatedTarget as globalThis.Node | null) && e.relatedTarget && done(undefined)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          if (inside) setInside(undefined);
          else done(undefined);
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          setOn((at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % Math.max(1, items.length));
        } else if (e.key === "Enter" && e.target === field.current) {
          e.preventDefault();
          items[at]?.go();
        }
      }}
    >
      {inside && (
        <button className="plain back-to" onClick={() => setInside(undefined)}>
          ← {inside.name}
        </button>
      )}
      <input
        ref={field}
        className="field"
        placeholder={inside ? "Which heading?" : "A page's name, or a web address"}
        aria-label={inside ? "Which heading" : "What to link to"}
        maxLength={2000}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOn(0);
        }}
      />
      <ul>
        {items.map((i, n) => (
          <li key={i.key} className={n === at ? "on" : ""} onPointerMove={() => setOn(n)}>
            <button className="grow" onClick={i.go}>
              {i.face}
              {i.under && <span className="muted small block">{i.under}</span>}
            </button>
            {i.more && (
              <button title="To a heading of it" aria-label={`To a heading of ${i.face}`} onClick={i.more}>
                H ›
              </button>
            )}
          </li>
        ))}
        {!items.length && <li className="muted nothing">{inside ? (inside.headings ? "It has no such heading." : "…") : "Type a name."}</li>}
      </ul>
      <button className="plain" onClick={() => done(undefined)}>
        Cancel
      </button>
    </div>
  );
}

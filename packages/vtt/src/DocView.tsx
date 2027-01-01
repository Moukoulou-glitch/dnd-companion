import { createElement, memo, type ReactNode } from "react";
import { fold, type Doc, type Mark, type Node } from "./shared/doc";

/** Opens another page of the journal (`at`: at this heading). */
export type Follow = (id: string, at?: string) => void;

const TAGS: Record<string, string> = { paragraph: "p", bulletList: "ul", orderedList: "ol", listItem: "li", blockquote: "blockquote", tableRow: "tr", tableHeader: "th", tableCell: "td" };
const MARKS = { bold: "strong", italic: "em", underline: "u", strike: "s" } as const;
function marked(m: Mark, inside: ReactNode, key: number, follow: Follow | undefined): ReactNode {
  if (m.type === "web")
    return (
      <a key={key} className="to-web" href={m.attrs.href} target="_blank" rel="noopener noreferrer" title={m.attrs.href}>
        {inside}
      </a>
    );
  if (m.type !== "page") return createElement(MARKS[m.type], { key }, inside);
  return follow ? (
    <button key={key} type="button" className="to-page" onClick={() => follow(m.attrs.id, m.attrs.at)}>
      {inside}
    </button>
  ) : (
    <span key={key} className="to-page">
      {inside}
    </span>
  );
}
/** To the heading with these words in `root`. False: it isn't there (yet). */
export function toHeading(root: Element | null, at: string): boolean {
  const h = [...(root?.querySelectorAll(".doc :is(h1, h2, h3, h4, h5)") ?? [])].find((e) => fold(e.textContent?.trim() ?? "").startsWith(fold(at)));
  h?.scrollIntoView({ block: "start" });
  return !!h;
}
function show(n: Node, key: number, follow: Follow | undefined): ReactNode {
  if (n.type === "text") return (n.marks ?? []).reduce<ReactNode>((inside, m) => marked(m, inside, key, follow), n.text);
  if (n.type === "hardBreak") return <br key={key} />;
  if (n.type === "horizontalRule") return <hr key={key} />;
  const inside = n.content?.map((c, i) => show(c, i, follow));
  if (n.type === "table")
    return (
      <div key={key} className="doc-table">
        <table>
          <tbody>{inside}</tbody>
        </table>
      </div>
    );
  // An empty line is as tall as a full one.
  if (n.type === "paragraph" && !inside?.length) return <p key={key}>&nbsp;</p>;
  // The document's own name is above its headings.
  const tag = n.type === "heading" ? `h${Number(n.attrs?.level ?? 1) + 2}` : TAGS[n.type];
  if (!tag) return null;
  const { start, colspan, rowspan } = (n.attrs ?? {}) as Record<string, number>;
  return createElement(tag, { key, ...(start ? { start } : {}), ...(colspan ? { colSpan: colspan } : {}), ...(rowspan ? { rowSpan: rowspan } : {}) }, inside);
}
/** A document's words, to read. Made of our own parts alone: nothing in it is taken as HTML. */
export const DocView = memo(({ doc, follow }: { doc: Doc; follow?: Follow }) => <div className="doc">{doc.content.map((n, i) => show(n, i, follow))}</div>);

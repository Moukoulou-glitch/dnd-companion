import { createElement, memo, type ReactNode } from "react";
import type { Doc, Node } from "./shared/doc";

const TAGS: Record<string, string> = { paragraph: "p", bulletList: "ul", orderedList: "ol", listItem: "li", blockquote: "blockquote", tableRow: "tr", tableHeader: "th", tableCell: "td" };
const MARKS = { bold: "strong", italic: "em", underline: "u", strike: "s" } as const;
function show(n: Node, key: number): ReactNode {
  if (n.type === "text") return (n.marks ?? []).reduce<ReactNode>((inside, m) => createElement(MARKS[m.type], { key }, inside), n.text);
  if (n.type === "hardBreak") return <br key={key} />;
  if (n.type === "horizontalRule") return <hr key={key} />;
  const inside = n.content?.map(show);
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
export const DocView = memo(({ doc }: { doc: Doc }) => <div className="doc">{doc.content.map(show)}</div>);

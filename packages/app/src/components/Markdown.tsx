import { Fragment, useMemo, type ReactNode } from "react";
import { parseMarkdown, type Block, type Callout, type Inline } from "../markdown";

/** The callouts' icons, drawn with a line. */
const CALLOUT_ICONS: Record<Callout, string> = {
  note: "M4 20l1-4L16 5l3 3L8 19l-4 1M14 7l3 3",
  abstract: "M7 4h10v16H7zM10 8h4M10 12h4M10 16h2",
  info: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 11v5M12 8v.01",
  todo: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M8 12l3 3l5-6",
  tip: "M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4c0 2 1 3 2 3c1-2 0-5 1-9",
  success: "M5 13l4 4L19 7",
  question: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17v.01",
  warning: "M12 4L2.5 20h19zM12 10v4M12 17v.01",
  failure: "M6 6l12 12M18 6L6 18",
  danger: "M13 2L5 14h6l-1 8l8-12h-6z",
  bug: "M8 9a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0zM8 11H4M20 11h-4M8 15l-3 3M16 15l3 3M9 6L7 3M15 6l2-3",
  example: "M9 6h11M9 12h11M9 18h11M4 6v.01M4 12v.01M4 18v.01",
  quote: "M5 17c3-1 4-3 4-6V7H4v5h5M15 17c3-1 4-3 4-6V7h-5v5h5",
};

/** `text` with `q` marked (search results). */
function marked(text: string, q: string | undefined, key: string): ReactNode {
  if (!q) return text;
  const parts: ReactNode[] = [];
  const low = text.toLowerCase();
  let at = 0;
  for (let i = low.indexOf(q); i >= 0; i = low.indexOf(q, at)) {
    parts.push(text.slice(at, i), <mark key={`${key}-${i}`}>{text.slice(i, i + q.length)}</mark>);
    at = i + q.length;
  }
  parts.push(text.slice(at));
  return parts;
}

function inlines(xs: Inline[], q: string | undefined, key: string): ReactNode[] {
  return xs.map((x, i) => {
    const k = `${key}.${i}`;
    switch (x.t) {
      case "text":
        return <Fragment key={k}>{marked(x.v, q, k)}</Fragment>;
      case "br":
        return <br key={k} />;
      case "code":
        return <code key={k}>{marked(x.v, q, k)}</code>;
      case "b":
        return <strong key={k}>{inlines(x.c, q, k)}</strong>;
      case "i":
        return <em key={k}>{inlines(x.c, q, k)}</em>;
      case "a":
        return (
          // A tap on a link opens it, and doesn't also open what the text sits in (a note to edit).
          <a key={k} href={x.href} target="_blank" rel="noopener noreferrer nofollow" onClick={(e) => e.stopPropagation()}>
            {inlines(x.c, q, k)}
          </a>
        );
      case "badlink":
        return (
          <span key={k} className="md-badlink" title={`Not opened: only web (http, https) and email links open. ${x.url}`}>
            {inlines(x.c, q, k)}
          </span>
        );
    }
  });
}

function block(b: Block, q: string | undefined, key: string): ReactNode {
  switch (b.t) {
    case "h": {
      // Headings sit inside a page that already has its own: h3 and smaller.
      const H = b.level <= 1 ? "h3" : b.level === 2 ? "h4" : "h5";
      return (
        <H key={key} className={`md-h md-h${Math.min(b.level, 3)}`}>
          {inlines(b.c, q, key)}
        </H>
      );
    }
    case "p":
      return <p key={key}>{inlines(b.c, q, key)}</p>;
    case "hr":
      return <hr key={key} />;
    case "quote":
      return <blockquote key={key}>{b.c.map((x, i) => block(x, q, `${key}.${i}`))}</blockquote>;
    case "callout": {
      const head = (
        <>
          <svg className="callout-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d={CALLOUT_ICONS[b.kind]} />
          </svg>
          <span>{inlines(b.title, q, `${key}.t`)}</span>
        </>
      );
      const body = b.c.length > 0 && <div className="callout-body">{b.c.map((x, i) => block(x, q, `${key}.${i}`))}</div>;
      // One that folds: open while searching, so what's found shows.
      return b.fold && body ? (
        <details key={key} className={`callout ${b.kind}`} open={b.fold === "open" || !!q}>
          <summary className="callout-title" onClick={(e) => e.stopPropagation()}>
            {head}
          </summary>
          {body}
        </details>
      ) : (
        <div key={key} className={`callout ${b.kind}`}>
          <div className="callout-title">{head}</div>
          {body}
        </div>
      );
    }
    case "ul":
    case "ol": {
      const items = b.items.map((it, i) => (
        <li key={i}>
          {inlines(it.c, q, `${key}.${i}`)}
          {it.sub && block(it.sub, q, `${key}.${i}.s`)}
        </li>
      ));
      return b.t === "ol" ? (
        <ol key={key} start={b.start === 1 ? undefined : b.start}>
          {items}
        </ol>
      ) : (
        <ul key={key}>{items}</ul>
      );
    }
  }
}

/** Text written with a little Markdown, shown formatted. `highlight`: a search term to mark (lower case). */
export function Markdown({ text, highlight, className }: { text: string; highlight?: string; className?: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return <div className={`md${className ? ` ${className}` : ""}`}>{blocks.map((b, i) => block(b, highlight || undefined, String(i)))}</div>;
}

/** What can be typed, folded away under a text box. */
export function MarkdownHelp() {
  return (
    <details className="md-help">
      <summary>Formatting</summary>
      <table>
        <tbody>
          <tr>
            <td><code># Heading</code></td>
            <td>a heading (## and ### smaller)</td>
          </tr>
          <tr>
            <td><code>**bold**</code></td>
            <td><strong>bold</strong></td>
          </tr>
          <tr>
            <td><code>*italic*</code></td>
            <td><em>italic</em></td>
          </tr>
          <tr>
            <td><code>- item</code> or <code>1. item</code></td>
            <td>a list (two spaces in front for a list inside it)</td>
          </tr>
          <tr>
            <td><code>[text](https://…)</code></td>
            <td>a link; web addresses also work on their own</td>
          </tr>
          <tr>
            <td><code>&gt; quote</code>, <code>---</code></td>
            <td>a quote, a line across</td>
          </tr>
          <tr>
            <td><code>&gt; [!tip] Title</code></td>
            <td>an Obsidian callout, its text in the &gt; lines under it (note, info, tip, success, question, warning, danger, quote…); <code>[!tip]-</code> folds</td>
          </tr>
        </tbody>
      </table>
      <p className="note">Only web (http, https) and email (mailto) links open; any other link shows as plain text.</p>
    </details>
  );
}

/**
 * A document's words: kept as JSON of a few allowed parts, never HTML, so that nothing that isn't in this list can be
 * kept or shown. The same for the page that writes it, the room that keeps it and whoever reads it.
 */
import { z } from "zod";

/** `page`: a link to another page of the journal, by id, so that neither a new name nor another folder breaks it (`at`: to this heading of it). `web`: one out of here. */
export type Mark = { type: "bold" | "italic" | "underline" | "strike" } | { type: "page"; attrs: { id: string; at?: string } } | { type: "web"; attrs: { href: string } };
export interface Node {
  type: string;
  text?: string;
  marks?: Mark[];
  attrs?: Record<string, number | number[]>;
  content?: Node[];
}
/** `v`: the list of parts it's written with. */
export interface Doc {
  v: 1;
  content: Node[];
}
/** As JSON: a row of the room's database holds two million bytes, and a letter of Greek takes two. */
export const DOC_LENGTH = 300_000;
const DEEP = 24;
const MARKS: readonly unknown[] = ["bold", "italic", "underline", "strike"];
export const HEADING_LENGTH = 200;
/** An address on the web as it may be linked to (none: it isn't one). */
export function webAddress(s: unknown): string | undefined {
  if (typeof s !== "string" || s.length > 2000) return undefined;
  try {
    const u = new URL(s.trim());
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.href : undefined;
  } catch {
    return undefined;
  }
}
function readMark(x: unknown): Mark | undefined {
  const m = x as { type?: unknown; attrs?: Record<string, unknown> } | null | undefined;
  if (MARKS.includes(m?.type)) return { type: m!.type as "bold" };
  if (m?.type === "web") {
    const href = webAddress(m.attrs?.href);
    return href ? { type: "web", attrs: { href } } : undefined;
  }
  const { id, at } = m?.type === "page" ? (m.attrs ?? {}) : {};
  if (typeof id !== "string" || !/^[0-9a-z-]{1,100}$/i.test(id)) return undefined;
  return { type: "page", attrs: { id, ...(typeof at === "string" && at && at.length <= HEADING_LENGTH ? { at } : {}) } };
}
const BLOCKS = ["paragraph", "heading", "bulletList", "orderedList", "blockquote", "horizontalRule", "table"];
/** What each may hold. */
const HOLDS: Record<string, readonly string[]> = {
  paragraph: ["text", "hardBreak"],
  heading: ["text", "hardBreak"],
  bulletList: ["listItem"],
  orderedList: ["listItem"],
  listItem: BLOCKS,
  blockquote: BLOCKS,
  horizontalRule: [],
  hardBreak: [],
  table: ["tableRow"],
  tableRow: ["tableHeader", "tableCell"],
  tableHeader: BLOCKS,
  tableCell: BLOCKS,
};
const whole = (x: unknown, low: number, high: number): x is number => typeof x === "number" && Number.isInteger(x) && x >= low && x <= high;
/** Which of its attributes are kept, and what they may be. Others are passed over: an editor adds its own. */
function attrsOf(type: string, a: Record<string, unknown>): Node["attrs"] | undefined | null {
  if (type === "heading") return whole(a.level, 1, 3) ? { level: a.level } : null;
  if (type === "orderedList") return whole(a.start, 2, 9999) ? { start: a.start } : undefined;
  if (type !== "tableCell" && type !== "tableHeader") return undefined;
  const out: Node["attrs"] = {};
  for (const k of ["colspan", "rowspan"] as const) if (whole(a[k], 2, 50)) out[k] = a[k] as number;
  if (Array.isArray(a.colwidth) && a.colwidth.length <= 50 && a.colwidth.every((w) => whole(w, 1, 4000))) out.colwidth = a.colwidth as number[];
  return Object.keys(out).length ? out : undefined;
}
function readNode(x: unknown, may: readonly string[], deep: number): Node | undefined {
  if (!x || typeof x !== "object" || deep > DEEP) return undefined;
  const n = x as Record<string, unknown>;
  if (typeof n.type !== "string" || !may.includes(n.type)) return undefined;
  if (n.type === "text") {
    if (typeof n.text !== "string" || !n.text) return undefined;
    const marks = n.marks === undefined ? [] : Array.isArray(n.marks) ? n.marks.map(readMark) : [undefined];
    if (marks.some((m) => !m)) return undefined;
    return { type: "text", text: n.text, ...(marks.length ? { marks: marks as Mark[] } : {}) };
  }
  const attrs = attrsOf(n.type, (n.attrs ?? {}) as Record<string, unknown>);
  if (attrs === null) return undefined;
  const inside = n.content === undefined ? [] : Array.isArray(n.content) ? n.content.map((c) => readNode(c, HOLDS[n.type as string]!, deep + 1)) : undefined;
  if (!inside || inside.some((c) => !c)) return undefined;
  return { type: n.type, ...(attrs ? { attrs } : {}), ...(inside.length ? { content: inside as Node[] } : {}) };
}
/** It as it may be kept (none: something in it isn't allowed). */
export function readDoc(x: unknown): Doc | undefined {
  const d = x as { v?: unknown; content?: unknown } | null | undefined;
  if (d?.v !== 1 || !Array.isArray(d.content)) return undefined;
  const content = d.content.map((c) => readNode(c, BLOCKS, 0));
  if (content.some((c) => !c)) return undefined;
  const doc: Doc = { v: 1, content: content as Node[] };
  return JSON.stringify(doc).length <= DOC_LENGTH ? doc : undefined;
}
export const DocIn = z.unknown().transform((x, ctx): Doc => {
  const d = readDoc(x);
  if (!d) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Not a document" });
  return d ?? EMPTY;
});
export const EMPTY: Doc = { v: 1, content: [] };

/** Its words alone, a line for each block. */
export function plain(d: Doc): string {
  const lines: string[] = [];
  const inline = (n: Node): string => (n.type === "text" ? n.text! : n.type === "hardBreak" ? "\n" : "");
  const go = (n: Node) => {
    if (n.type === "paragraph" || n.type === "heading") lines.push((n.content ?? []).map(inline).join(""));
    else if (n.type === "horizontalRule") return;
    else n.content?.forEach(go);
  };
  d.content.forEach(go);
  return lines.join("\n").trim();
}
const words = (n: Node): string => (n.type === "text" ? n.text! : (n.content ?? []).map(words).join(""));
const everyNode = (d: Doc): Node[] => {
  const out = [...d.content];
  for (let i = 0; i < out.length; i++) out.push(...(out[i]!.content ?? []));
  return out;
};
/** The words of its headings, as one may be linked to. */
export const headingsOf = (d: Doc) => everyNode(d).flatMap((n) => (n.type === "heading" ? [words(n).trim().slice(0, HEADING_LENGTH)] : [])).filter(Boolean);
/** The pages it links to, each once. */
export const linksIn = (d: Doc) => [...new Set(everyNode(d).flatMap((n) => (n.marks ?? []).flatMap((m) => (m.type === "page" ? [m.attrs.id] : []))))];
/**
 * With each link as `to` has it (none: its words stay, as any others). Words that only a link set apart are one again:
 * nothing shows that there was one.
 */
export function relinked(d: Doc, to: (link: { id: string; at?: string }) => { id: string; at?: string } | undefined): Doc {
  const go = (nodes: Node[]): Node[] => {
    const out: Node[] = [];
    for (const n of nodes) {
      const marks = n.marks?.flatMap((m): Mark[] => {
        if (m.type !== "page") return [m];
        const attrs = to(m.attrs);
        return attrs ? [{ type: "page", attrs }] : [];
      });
      const { marks: _, ...bare } = n;
      const made: Node = { ...bare, ...(marks?.length ? { marks } : {}), ...(n.content ? { content: go(n.content) } : {}) };
      const last = out.at(-1);
      if (made.type === "text" && last?.type === "text" && JSON.stringify(last.marks) === JSON.stringify(made.marks)) out[out.length - 1] = { ...last, text: last.text! + made.text! };
      else out.push(made);
    }
    return out;
  };
  return { v: 1, content: go(d.content) };
}
/** Plain words as a document: a paragraph for each line. */
export const docOf = (text: string): Doc => (text.trim() ? { v: 1, content: text.split("\n").map((l) => ({ type: "paragraph", ...(l ? { content: [{ type: "text", text: l }] } : {}) })) } : EMPTY);
export const isEmpty = (d: Doc | null | undefined) => !d || !d.content.some((n) => n.type !== "paragraph" || n.content?.length);

/** For searching: no accents, no capitals, one sigma. As long as what it's made from, letter for letter. */
export const fold = (s: string) => s.normalize("NFC").replace(/[\u00c0-\u1fff]/g, (c) => c.normalize("NFD")[0]!).toLowerCase().replace(/ς/g, "σ");
/** Where every word of `q` is, and a bit of the text round the first. Nothing: not all of them are. */
export function findIn(text: string, q: string): string | undefined {
  const t = fold(text);
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length || !words.every((w) => t.includes(w))) return undefined;
  const at = t.indexOf(words[0]!);
  const from = Math.max(0, at - 40);
  const to = Math.min(text.length, at + words[0]!.length + 60);
  return `${from ? "…" : ""}${text.normalize("NFC").slice(from, to).replace(/\s+/g, " ").trim()}${to < text.length ? "…" : ""}`;
}

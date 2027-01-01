/**
 * A document's words: kept as JSON of a few allowed parts, never HTML, so that nothing that isn't in this list can be
 * kept or shown. The same for the page that writes it, the room that keeps it and whoever reads it.
 */
import { z } from "zod";

export type Mark = "bold" | "italic" | "underline" | "strike";
export interface Node {
  type: string;
  text?: string;
  marks?: { type: Mark }[];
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
const MARKS: readonly string[] = ["bold", "italic", "underline", "strike"];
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
    const marks = n.marks === undefined ? [] : n.marks;
    if (!Array.isArray(marks) || !marks.every((m) => MARKS.includes((m as { type?: string } | null)?.type ?? ""))) return undefined;
    return { type: "text", text: n.text, ...(marks.length ? { marks: marks.map((m) => ({ type: (m as { type: Mark }).type })) } : {}) };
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

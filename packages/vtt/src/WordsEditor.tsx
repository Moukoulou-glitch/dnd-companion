import { Editor } from "@tiptap/core";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import type { Doc, Node } from "./shared/doc";

const KIT = [StarterKit.configure({ heading: { levels: [1, 2, 3] }, code: false, codeBlock: false, link: false }), TableKit.configure({ table: { resizable: false } })];

/** Where a document is written. It's made once, with `first`: another document (or one brought back) needs another of these. */
export default function WordsEditor({ first, change, label, hint }: { first: Doc; change: (d: Doc) => void; label: string; hint: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<Editor>();
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const latest = useRef(change);
  latest.current = change;
  const start = useRef({ first, label, hint });
  useEffect(() => {
    const { first, label, hint } = start.current;
    const e = new Editor({
      element: host.current!,
      extensions: [...KIT, Placeholder.configure({ placeholder: hint })],
      content: { type: "doc", content: first.content.length ? first.content : [{ type: "paragraph" }] },
      editorProps: { attributes: { class: "doc", role: "textbox", "aria-multiline": "true", "aria-label": label } },
      onUpdate: ({ editor: e }) => latest.current({ v: 1, content: (e.getJSON().content ?? []) as unknown as Node[] }),
      onTransaction: redraw,
    });
    setEditor(e);
    return () => e.destroy();
  }, []);
  const at = (name: string, attrs?: object) => !!editor?.isActive(name, attrs);
  const go = (f: (c: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>) => () => editor && f(editor.chain().focus()).run();
  const button = (name: string, face: ReactNode, on: boolean | undefined, press: () => void, off = false) => (
    // Pressed without taking the cursor from the words.
    <button key={name} type="button" title={name} aria-label={name} {...(on === undefined ? {} : { "aria-pressed": on })} disabled={off} onMouseDown={(e) => e.preventDefault()} onClick={press}>
      {face}
    </button>
  );
  const inTable = at("table");
  return (
    <div className="writer">
      <div className="writer-bar" role="toolbar" aria-label={`${label}: formatting`}>
        {([1, 2, 3] as const).map((level) => button(`Heading ${level}`, `H${level}`, at("heading", { level }), go((c) => c.toggleHeading({ level }))))}
        <span className="gap" />
        {button("Bold (Ctrl+B)", <b>B</b>, at("bold"), go((c) => c.toggleBold()))}
        {button("Italic (Ctrl+I)", <i>I</i>, at("italic"), go((c) => c.toggleItalic()))}
        {button("Underline (Ctrl+U)", <u>U</u>, at("underline"), go((c) => c.toggleUnderline()))}
        {button("Struck out", <s>S</s>, at("strike"), go((c) => c.toggleStrike()))}
        <span className="gap" />
        {button("List", "•≡", at("bulletList"), go((c) => c.toggleBulletList()))}
        {button("Numbered list", "1.", at("orderedList"), go((c) => c.toggleOrderedList()))}
        {button("Quote", "❝", at("blockquote"), go((c) => c.toggleBlockquote()))}
        {button("Line across", "—", undefined, go((c) => c.setHorizontalRule()))}
        {button("Table", "▦", inTable, inTable ? () => undefined : go((c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })))}
        <span className="gap" />
        {button("Undo (Ctrl+Z)", "↶", undefined, go((c) => c.undo()), !editor?.can().undo())}
        {button("Redo (Ctrl+Y)", "↷", undefined, go((c) => c.redo()), !editor?.can().redo())}
      </div>
      {inTable && (
        <div className="writer-bar" role="toolbar" aria-label="Table">
          {button("Add a row", "+ row", undefined, go((c) => c.addRowAfter()))}
          {button("Add a column", "+ column", undefined, go((c) => c.addColumnAfter()))}
          {button("Delete this row", "− row", undefined, go((c) => c.deleteRow()))}
          {button("Delete this column", "− column", undefined, go((c) => c.deleteColumn()))}
          {button("Delete the table", "Delete the table", undefined, go((c) => c.deleteTable()))}
        </div>
      )}
      <div ref={host} />
    </div>
  );
}

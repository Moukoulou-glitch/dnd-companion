import { Editor, Mark } from "@tiptap/core";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { LinkPick, type Linking, type Picked } from "./LinkPick";
import { webAddress, type Doc, type Node } from "./shared/doc";

const PageLink = Mark.create({
  name: "page",
  inclusive: false,
  excludes: "page web",
  addAttributes: () => ({ id: { default: null, parseHTML: (e) => e.getAttribute("data-page") }, at: { default: null, parseHTML: (e) => e.getAttribute("data-at") } }),
  parseHTML: () => [{ tag: "a[data-page]" }],
  renderHTML: ({ mark }) => ["a", { class: "to-page", "data-page": mark.attrs.id as string, ...(mark.attrs.at ? { "data-at": mark.attrs.at as string } : {}), title: "Ctrl + click opens it" }, 0],
});
const WebLink = Mark.create({
  name: "web",
  inclusive: false,
  excludes: "page web",
  addAttributes: () => ({ href: { default: null, parseHTML: (e) => webAddress(e.getAttribute("href")) ?? null } }),
  // Pasted from elsewhere: only what may be kept.
  parseHTML: () => [{ tag: "a[href]:not([data-page])", getAttrs: (e) => (webAddress(e.getAttribute("href")) ? null : false) }],
  renderHTML: ({ mark }) => ["a", { class: "to-web", href: mark.attrs.href as string, rel: "noopener noreferrer", title: `${mark.attrs.href as string} (Ctrl + click opens it)` }, 0],
});

const KIT = [StarterKit.configure({ heading: { levels: [1, 2, 3] }, code: false, codeBlock: false, link: false }), PageLink, WebLink, TableKit.configure({ table: { resizable: false } })];

/** Where a document is written. It's made once, with `first`: another document (or one brought back) needs another of these. */
export default function WordsEditor({ first, change, label, hint, linking }: { first: Doc; change: (d: Doc) => void; label: string; hint: string; linking: Linking }) {
  const host = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<Editor>();
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const latest = useRef(change);
  latest.current = change;
  const links = useRef(linking);
  links.current = linking;
  /** A link being put: over these letters, its list under them. */
  const [picking, setPicking] = useState<{ from: number; to: number; x: number; y: number }>();
  const box = useRef<HTMLDivElement>(null);
  const pick = useRef((_e: Editor, _from: number, _to: number) => undefined as void);
  pick.current = (e, from, to) => {
    const b = box.current!.getBoundingClientRect();
    const c = e.view.coordsAtPos(to);
    setPicking({ from, to, x: Math.max(0, Math.min(c.left - b.left, b.width - 320)), y: c.bottom - b.top + 4 });
  };
  const start = useRef({ first, label, hint });
  useEffect(() => {
    const { first, label, hint } = start.current;
    const e = new Editor({
      element: host.current!,
      extensions: [...KIT, Placeholder.configure({ placeholder: hint })],
      content: { type: "doc", content: first.content.length ? first.content : [{ type: "paragraph" }] },
      editorProps: {
        attributes: { class: "doc", role: "textbox", "aria-multiline": "true", "aria-label": label },
        handleKeyDown: (_, k) => {
          // By where the key is: a Greek keyboard has another letter there.
          if (!(k.ctrlKey || k.metaKey) || k.altKey || k.shiftKey || k.code !== "KeyK") return false;
          k.preventDefault();
          pick.current(e, ...range(e));
          return true;
        },
        handleClick: (_, __, m) => {
          const a = (m.target as Element).closest?.("a");
          if (!a || !(m.ctrlKey || m.metaKey)) return false;
          const id = a.getAttribute("data-page");
          if (id) links.current.follow(id, a.getAttribute("data-at") ?? undefined);
          else window.open(a.href, "_blank", "noopener,noreferrer");
          return true;
        },
      },
      onUpdate: ({ editor: e, transaction }) => {
        const { from, empty } = e.state.selection;
        if (empty && from > 2 && !transaction.getMeta("paste") && e.state.doc.textBetween(from - 2, from) === "[[") pick.current(e, from - 2, from);
        latest.current({ v: 1, content: (e.getJSON().content ?? []) as unknown as Node[] });
      },
      onTransaction: redraw,
    });
    // A link to a page that's gone, or in the trash, shows it.
    e.registerPlugin(
      new Plugin({
        props: {
          decorations: (state) => {
            const out: Decoration[] = [];
            state.doc.descendants((n, at) => {
              const m = n.marks.find((m) => m.type.name === "page");
              if (m && !links.current.pages.some((p) => p.id === m.attrs.id)) out.push(Decoration.inline(at, at + n.nodeSize, { class: "broken", title: "That page isn't in the journal any more" }));
            });
            return DecorationSet.create(state.doc, out);
          },
        },
      }),
    );
    setEditor(e);
    return () => e.destroy();
  }, []);
  // Pages come and go while it's open.
  const known = linking.pages.map((p) => p.id).join();
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false));
  }, [known, editor]);
  const put = (p: Picked) => {
    if (!editor || !picking) return;
    const { from, to } = picking;
    const mark = p.href ? { type: "web", attrs: { href: p.href } } : { type: "page", attrs: { id: p.id!, at: p.at ?? null } };
    const had = editor.state.doc.textBetween(from, to);
    setPicking(undefined);
    // At once: what's typed next is the editor's.
    editor.view.focus();
    if (had && had !== "[[") editor.chain().focus().setTextSelection({ from, to }).unsetMark("page").unsetMark("web").setMark(mark.type, mark.attrs).setTextSelection(to).run();
    else editor.chain().focus().insertContentAt({ from, to }, { type: "text", text: p.name, marks: [mark] }).run();
  };
  const to = editor?.isActive("page") ? editor.getAttributes("page") : undefined;
  const web = editor?.isActive("web") ? (editor.getAttributes("web").href as string) : undefined;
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
    <div className="writer" ref={box}>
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
        {button("Link to a page or the web: [[ or Ctrl+K", "🔗", at("page") || at("web"), () => editor && pick.current(editor, ...range(editor)))}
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
      {/* Under the words: over them it would push them down from under the pointer. */}
      {(to ?? web) !== undefined && (
        <div className="writer-bar link-bar" role="toolbar" aria-label="Link">
          <span className="grow">
            → {to ? (linking.pages.find((p) => p.id === to.id)?.name ?? "A page that isn't here any more") : web}
            {to?.at && `: ${to.at as string}`}
          </span>
          {button("Open it", "Open", undefined, () => (to ? linking.follow(to.id as string, (to.at as string | null) ?? undefined) : window.open(web, "_blank", "noopener,noreferrer")))}
          {button("Link to something else", "Change", undefined, () => editor && pick.current(editor, ...range(editor)))}
          {button("Keep the words without the link", "Take it off", undefined, go((c) => (to ? c.extendMarkRange("page").unsetMark("page") : c.extendMarkRange("web").unsetMark("web"))))}
        </div>
      )}
      {picking && (
        <div className="link-pick" style={{ left: picking.x, top: picking.y }}>
          <LinkPick linking={linking} done={(p) => (p ? put(p) : (setPicking(undefined), editor?.view.focus()))} />
        </div>
      )}
    </div>
  );
}
/** What a link goes over: what's selected, else the whole of the link the cursor's in, else nothing. */
function range(e: Editor): [number, number] {
  for (const name of ["page", "web"])
    if (e.isActive(name)) {
      e.commands.extendMarkRange(name);
      break;
    }
  return [e.state.selection.from, e.state.selection.to];
}

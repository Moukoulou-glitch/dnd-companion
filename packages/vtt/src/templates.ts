import type { Doc, Node } from "./shared/doc";

const h = (text: string): Node => ({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] });
const p = (text?: string): Node => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) });
const list = (...items: string[]): Node => ({ type: "bulletList", content: items.map((i) => ({ type: "listItem", content: [p(i)] })) });
const doc = (...content: Node[]): Doc => ({ v: 1, content });
const parts = (...names: string[]) => doc(...names.flatMap((n) => [h(n), p()]));

/** What a new document may begin with. Their headings are in the table's language: players read them. */
export const TEMPLATES: { name: string; title: string; doc: Doc; secret: Doc }[] = [
  { name: "NPC", title: "Νέος NPC", doc: parts("Εμφάνιση", "Πρώτη εντύπωση", "Τι ξέρετε γι' αυτόν"), secret: doc(h("Τι θέλει"), p(), h("Τι κρύβει"), p(), h("Φωνή και συνήθειες"), p(), h("Αν τον πιέσουν"), list("…")) },
  { name: "Place", title: "Νέο μέρος", doc: parts("Τι βλέπετε", "Τι ακούτε και μυρίζετε", "Ποιοι είναι εδώ"), secret: doc(h("Τι συμβαίνει στ' αλήθεια"), p(), h("Κρυμμένα και παγίδες"), list("…"), h("Θησαυρός"), list("…")) },
  { name: "Quest", title: "Νέα αποστολή", doc: parts("Ποιος τη ζητάει", "Τι ζητάει", "Ανταμοιβή"), secret: doc(h("Η αλήθεια πίσω της"), p(), h("Βήματα"), list("…"), h("Αν αποτύχουν ή αργήσουν"), p()) },
  { name: "Letter", title: "Νέο γράμμα", doc: doc(p("Αγαπητέ …,"), p(), p(), p("Με εκτίμηση,"), p("…")), secret: doc(h("Ποιος το έγραψε στ' αλήθεια"), p()) },
  { name: "Item", title: "Νέο αντικείμενο", doc: parts("Πώς μοιάζει", "Τι κάνει"), secret: doc(h("Ιδιότητες που δεν ξέρουν ακόμα"), p(), h("Ιστορία"), p()) },
];

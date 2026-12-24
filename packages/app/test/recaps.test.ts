import { describe, expect, it } from "vitest";
import type { Note } from "@dnd/schema";
import { parseMarkdown, plainText } from "../src/markdown.js";
import { recapNotes, withRecaps } from "../src/recaps.js";

const ses = (over: object) => ({ id: "s1", campaign: "C", number: 1, title: "The pond", playedOn: "", inGame: "", publicNotes: "They met.", createdAt: 1000, updatedAt: 1000, ...over });
const note = (over: Partial<Note>): Note => ({ id: "n", category: "none", title: "", body: "", pinned: false, ...over });

describe("L7: Obsidian callouts", () => {
  it("type, title, text; folding; the type's name when there's no title; other names; one inside another", () => {
    expect(parseMarkdown("> [!tip] Do **this**\n> Text\n> - a")).toMatchObject([{ t: "callout", kind: "tip", title: [{ t: "text", v: "Do " }, { t: "b" }], c: [{ t: "p" }, { t: "ul" }] }]);
    expect(parseMarkdown("> [!FAQ]- Why?\n> Because")[0]).toMatchObject({ kind: "question", fold: "closed" });
    expect(parseMarkdown("> [!warning]+\n> x")[0]).toMatchObject({ kind: "warning", fold: "open", title: [{ v: "Warning" }] });
    expect(parseMarkdown("> [!λαφυρα] Λάφυρα\n> x")[0]).toMatchObject({ kind: "note", title: [{ v: "Λάφυρα" }] });
    expect(parseMarkdown("> [!question] A\n> > [!todo] B\n> > > [!example] C")[0]).toMatchObject({ c: [{ kind: "todo", c: [{ kind: "example", c: [] }] }] });
    expect(parseMarkdown("> just a quote")[0]).toMatchObject({ t: "quote" });
    expect(plainText("> [!note] Title\n> Text")).toBe("Title Text");
  });
});

describe("L7: recaps among the notes", () => {
  const camps = [{ campaign: "C", characters: ["a", "b"], sessions: [ses({}), ses({ id: "d", number: 2, draft: true }), ses({ id: "e", number: 3, publicNotes: " " })] }];
  it("every character of the campaign has them; drafts and empty ones aren't there; others don't", () => {
    for (const id of ["a", "b"]) expect(recapNotes(camps, id)).toMatchObject([{ id: "recap:s1", category: "recap", title: "The pond", session: 1, byDm: true }]);
    expect(recapNotes(camps, "z")).toEqual([]);
  });
  it("a copy put in by hand isn't shown twice; the player's own notes always are", () => {
    const r = recapNotes(camps, "a");
    const copy = note({ id: "c", body: "They met.\n" });
    const older = note({ id: "o", byDm: true, session: 1, title: "The pond", body: "They  met, older" });
    const own = note({ id: "p", session: 1, title: "The pond", body: "My view" });
    expect(withRecaps([copy, older, own], r).map((n) => n.id)).toEqual(["p", "recap:s1"]);
    expect(withRecaps([copy], [])).toEqual([copy]);
  });
});

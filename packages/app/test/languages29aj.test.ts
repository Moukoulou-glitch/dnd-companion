import { describe, expect, it } from "vitest";
import { gibberish, matches, reading, type Reader } from "../src/languages";
import type { Message } from "../src/cloud";

const msg = (extra: Partial<Message> = {}): Message => ({ id: "m1", player: "p@x.com", fromDm: true, body: "Meet me at the old mill, at dusk.", at: 1, ...extra });
const r = (name: string, langs: string[], magic?: string): Reader => ({ name, langs: new Set(langs.map((l) => l.toLowerCase())), ...(magic ? { magic } : {}) });

describe("29aj: messages in a language", () => {
  it("one who knows the language reads it", () => {
    expect(reading(msg({ language: "Draconic" }), [r("Ana", ["Common", "Draconic"])], false)).toEqual({ read: true, how: "Ana knows Draconic" });
  });
  it("magic reads it when nobody knows it", () => {
    expect(reading(msg({ language: "Draconic" }), [r("Ana", ["Common"], "Comprehend Languages")], false)).toEqual({ read: true, how: "Ana reads it through Comprehend Languages" });
  });
  it("otherwise it's gibberish: the same each time, with its spaces and punctuation", () => {
    const g = reading(msg({ language: "Dwarvish" }), [r("Ana", ["Common"])], false);
    expect(g.read).toBe(false);
    const text = (g as { text: string }).text;
    expect(text).not.toContain("mill");
    expect(text.split(" ").map((w) => [...w].length)).toEqual("Meet me at the old mill, at dusk.".split(" ").map((w) => [...w].length));
    expect(text.endsWith(".")).toBe(true);
    expect(gibberish("Meet me", "Dwarvish", "m1")).toBe(gibberish("Meet me", "Dwarvish", "m1"));
  });
  it("only the characters it's for count", () => {
    const readers = [r("Ana", ["Elvish"]), r("Bo", ["Common"])];
    expect(reading(msg({ language: "Elvish", about: "Bo" }), readers, false).read).toBe(false);
    expect(reading(msg({ language: "Elvish", about: "Ana, Bo" }), readers, false).read).toBe(true);
  });
  it("the DM, and your own messages, always read as written", () => {
    expect(reading(msg({ language: "Abyssal" }), [], true)).toEqual({ read: true });
    expect(reading(msg({ language: "Abyssal", fromDm: false }), [], false)).toEqual({ read: true });
  });
  it("search finds what you can read, not a scrambled message's real words", () => {
    expect(matches(msg(), [], false, "mill")).toBe(true);
    expect(matches(msg({ language: "Giant" }), [r("Ana", ["Common"])], false, "mill")).toBe(false);
    expect(matches(msg({ language: "Giant" }), [r("Ana", ["Common"])], false, "giant")).toBe(true);
    expect(matches(msg({ language: "Giant" }), [], true, "mill")).toBe(true);
  });
});

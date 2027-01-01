/**
 * The companion in a window on the tabletop's map (one of possibly several): it opens on one thing, and asks the
 * server only while it's used or when the tabletop says something changed. Alone, nothing here changes a thing.
 */
/** `warm`: made ready before it's needed, and told later what to open. */
export type Frame = { open: "warm" } | { open: "character"; id: string; /** A companion ("c.<id>") or a summoned creature ("s.<id>") of theirs, opened over the sheet. */ beside?: string } | { open: "monster"; enc: string; key: string } | { open: "creature"; id: string };

/** From "?window=warm", "?window=character:<id>", "?window=monster:<combat>:<key>" or "?window=creature:<id>". */
export function frameOf(search: string): Frame | undefined {
  return frameFrom(new URLSearchParams(search).get("window") ?? "");
}
export function frameFrom(text: string): Frame | undefined {
  if (text === "warm") return { open: "warm" };
  const [, open, rest] = /^(character|monster|creature):(.+)$/.exec(text) ?? [];
  if (!open || !rest) return undefined;
  if (open === "character") {
    const [id, beside] = rest.split("~", 2) as [string, string?];
    return { open, id, ...(beside ? { beside } : {}) };
  }
  if (open !== "monster") return { open, id: rest } as Frame;
  const cut = rest.indexOf(":");
  return cut > 0 && cut < rest.length - 1 ? { open, enc: rest.slice(0, cut), key: rest.slice(cut + 1) } : undefined;
}
const here = typeof window === "undefined" ? undefined : window;
export const FRAME = here && frameOf(here.location.search);

/** After the last touch it goes on asking this long (an attack waits for its target's answer), and after a word from the tabletop, this. */
export const USED_MS = 120_000;
export const NEWS_MS = 4_000;
/** When it may ask by itself: till then. */
export class Wakes {
  private till: number;
  constructor(now: number, ms = USED_MS) {
    this.till = now + ms;
  }
  awake(now: number) {
    return now < this.till;
  }
  /** Whether it was asleep: what it shows may be old. */
  wake(now: number, ms: number): boolean {
    const slept = !this.awake(now);
    this.till = Math.max(this.till, now + ms);
    return slept;
  }
}
const wakes = new Wakes(Date.now(), FRAME?.open === "warm" ? NEWS_MS : USED_MS);
/** Whether what's asked every few seconds is to be asked now. */
export const awake = () => document.visibilityState === "visible" && (!FRAME || wakes.awake(Date.now()));

/**
 * Something changed at the server, by another open copy of the app (another window or tab here) or, by the tabletop's
 * word, by someone else: an ask made or answered, or a character or combat saved. Asked for at once, not at the next
 * round of asking.
 */
export type News = "asks" | "saved" | "moved";
const listening = { asks: new Set<() => void>(), saved: new Set<() => void>(), moved: new Set<() => void>() };
export function onNews(kind: News, f: () => void): () => void {
  listening[kind].add(f);
  return () => void listening[kind].delete(f);
}
/** The first at once; those right behind it together, a moment later. */
const SOON_MS = 250;
const told: Record<News, { at: number; later?: ReturnType<typeof setTimeout> | undefined }> = { asks: { at: 0 }, saved: { at: 0 }, moved: { at: 0 } };
function heard(kind: News) {
  if (document.visibilityState !== "visible") return;
  // Where everyone stands is only for one that's in use.
  if (kind === "moved" && !awake()) return;
  const t = told[kind];
  const go = () => {
    t.at = Date.now();
    t.later = undefined;
    if (kind !== "moved") wakes.wake(Date.now(), NEWS_MS);
    for (const f of [...listening[kind]]) f();
  };
  if (Date.now() - t.at >= SOON_MS) go();
  else t.later ??= setTimeout(go, SOON_MS);
}
const others = here && "BroadcastChannel" in here ? new BroadcastChannel("dnd-companion-news") : undefined;
if (others) others.onmessage = (e) => (e.data === "asks" || e.data === "saved") && heard(e.data);
/** This copy changed something: the others here ask for it now. */
export const tellNews = (kind: News) => others?.postMessage(kind);

/** To the tabletop: it's here, or it can't be. Nothing about anyone. */
export const tellTable = (companion: "ready" | "signed-out") => {
  if (FRAME && here && here.parent !== here) here.parent.postMessage({ companion }, "*");
};
if (FRAME && here) {
  /** All that asks when the app comes to the front asks now. */
  const ask = () => document.dispatchEvent(new Event("visibilitychange"));
  const used = () => {
    if (wakes.wake(Date.now(), USED_MS)) ask();
  };
  for (const e of ["pointerdown", "keydown", "wheel"]) here.addEventListener(e, used, { passive: true, capture: true });
  here.addEventListener("message", (e) => {
    if (e.source !== here.parent) return;
    const m = e.data as { tabletop?: unknown; window?: unknown } | null;
    if (m?.tabletop === "news") heard("saved");
    else if (m?.tabletop === "asks" || m?.tabletop === "moved") heard(m.tabletop);
    else if (m?.tabletop === "open" && typeof m.window === "string") {
      const f = frameFrom(m.window);
      wakes.wake(Date.now(), USED_MS);
      if (f) opening?.(f);
    }
  });
}
let opening: ((f: Frame) => void) | undefined;
/** Made ready before, and told now what to open. */
export const onOpen = (f: (to: Frame) => void) => void (opening = f);

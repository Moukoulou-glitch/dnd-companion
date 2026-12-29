/**
 * The companion in a window on the tabletop's map (one of possibly several): it opens on one thing, and asks the
 * server only while it's used or when the tabletop says something changed. Alone, nothing here changes a thing.
 */
export type Frame = { open: "character"; id: string } | { open: "monster"; enc: string; key: string } | { open: "creature"; id: string };

/** From "?window=character:<id>", "?window=monster:<combat>:<key>" or "?window=creature:<id>". */
export function frameOf(search: string): Frame | undefined {
  const [, open, rest] = /^(character|monster|creature):(.+)$/.exec(new URLSearchParams(search).get("window") ?? "") ?? [];
  if (!open || !rest) return undefined;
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
  constructor(now: number) {
    this.till = now + USED_MS;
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
const wakes = new Wakes(Date.now());
/** Whether what's asked every few seconds is to be asked now. */
export const awake = () => document.visibilityState === "visible" && (!FRAME || wakes.awake(Date.now()));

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
  let waiting: ReturnType<typeof setTimeout> | undefined;
  here.addEventListener("message", (e) => {
    if (e.source !== here.parent || (e.data as { tabletop?: unknown } | null)?.tabletop !== "news") return;
    // Several at once (a hit on six) are one question.
    waiting ??= setTimeout(() => {
      waiting = undefined;
      wakes.wake(Date.now(), NEWS_MS);
      ask();
    }, 400);
  });
}

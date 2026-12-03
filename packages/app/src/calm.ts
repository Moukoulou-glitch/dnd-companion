/**
 * Calm while busy: the app's ambient animations (the crest, the slot knots, companions, ongoing spell scenery) are
 * drawn on the phone's main thread, so they compete with taps, panels and dice. While you're tapping or scrolling,
 * while a panel or a prompt is open, and while the app is in the background, `html.calm` holds them still; they
 * move again a moment after you stop.
 */
const QUIET_MS = 2500;

export function calmWhileBusy(doc: Document = document): () => void {
  const root = doc.documentElement;
  let last = 0;
  const touch = () => {
    last = Date.now();
    root.classList.add("calm");
  };
  const check = () => {
    const busy = doc.hidden || Date.now() - last < QUIET_MS || !!doc.querySelector(".sheet, .ask-prompt");
    root.classList.toggle("calm", busy);
  };
  const events = ["pointerdown", "keydown", "wheel", "touchmove", "scroll"] as const;
  for (const e of events) doc.addEventListener(e, touch, { passive: true, capture: true });
  doc.addEventListener("visibilitychange", check);
  const t = setInterval(check, 500);
  check();
  return () => {
    for (const e of events) doc.removeEventListener(e, touch, { capture: true });
    doc.removeEventListener("visibilitychange", check);
    clearInterval(t);
  };
}

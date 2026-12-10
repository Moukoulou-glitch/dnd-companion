import { useEffect, useState } from "react";

/** The running build (undefined in tests and the dev server's first load). */
const RUNNING = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : undefined;
const BASE = import.meta.env.BASE_URL ?? "/";

/** Whether the server has a newer build than this one: its version.json, never from a cache. */
export async function newerBuild(fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!RUNNING) return false;
  try {
    const r = await fetcher(`${BASE}version.json`, { cache: "no-store" });
    if (!r.ok) return false;
    const v = (await r.json()) as { build?: unknown };
    return typeof v.build === "string" && v.build !== RUNNING;
  } catch {
    return false;
  }
}

/** Reloads into the new version: the new offline copy takes over first (or the page reloads after a few seconds anyway). */
export async function reloadToNew() {
  const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
  const reg = await sw?.getRegistration().catch(() => undefined);
  if (!sw || !reg) return location.reload();
  sw.addEventListener("controllerchange", () => location.reload());
  setTimeout(() => location.reload(), 4000);
  await reg.update().catch(() => undefined);
  reg.waiting?.postMessage({ type: "SKIP_WAITING" });
}

/**
 * A new version of the app is out: asks to reload (checked every 5 minutes, and when the app comes back to the
 * front). An older copy can't read some of what the newer one records (a hit's source), so it shouldn't linger.
 */
export function UpdateBanner() {
  const [newer, setNewer] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!RUNNING) return;
    const check = () => void newerBuild().then((n) => n && setNewer(true));
    check();
    const every = setInterval(check, 5 * 60_000);
    const onShow = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);
  if (!newer) return null;
  return (
    <div className="update-banner" role="status">
      <span>A new version of the app is ready.</span>
      <button
        className="big primary"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void reloadToNew();
        }}
      >
        {busy ? "Reloading…" : "Reload"}
      </button>
    </div>
  );
}

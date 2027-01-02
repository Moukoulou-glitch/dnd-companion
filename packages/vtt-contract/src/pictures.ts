import { z } from "zod";

/**
 * E3: a picture on the web that a token may wear. The DM's alone to give: a picture's own file on any public site, and
 * the pages of a few sites whose picture can be told from the link (imgur, Google Drive) or looked up (a Pinterest pin).
 */
const ENDING = /\.(?:png|jpe?g|webp|gif|avif)(?:\/revision\/[^?#]*)?$/i;
export const LINK_MAX = 600;

/** A link anyone on the web may open: a name with a dot, no address by number, no port, nobody's sign-in, no name of a private network. */
export function publicUrl(text: string): URL | undefined {
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return undefined;
  }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || u.port || u.username || u.password) return undefined;
  if (!/^(?:[a-z0-9_](?:[a-z0-9_-]*[a-z0-9])?\.)+(?:[a-z]{2,24}|xn--[a-z0-9-]+)$/.test(host)) return undefined;
  return /\.(?:local|localhost|internal|intranet|lan|home|corp|private|test|invalid|arpa|onion)$/.test(host) ? undefined : u;
}
const typed = (text: string) => {
  const t = text.trim();
  return t && !/\s/.test(t) ? publicUrl(/^https?:\/\//i.test(t) ? t.replace(/^http:/i, "https:") : /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`) : undefined;
};
const isImgur = (host: string) => /(?:^|\.)imgur\.com$/.test(host);
const isPinterest = (host: string) => host === "pin.it" || /^(?:[a-z]{2,3}\.)?pinterest\.(?:com|[a-z]{2}|com?\.[a-z]{2})$/.test(host);
const isTools = (host: string) => /(?:^|\.)5e\.tools$/.test(host);

/** A link as it's pasted, made the picture's own. An album's or a folder's isn't one picture's. */
export function pictureLink(text: string): string | undefined {
  const u = typed(text);
  if (!u) return undefined;
  const host = u.hostname;
  if (isImgur(host)) {
    const m = /^(?:(?:www|m|i)\.)?imgur\.com$/.test(host) && /^\/([A-Za-z0-9]{4,20})(?:\.(png|jpe?g|webp|gif|gifv))?$/i.exec(u.pathname);
    // Only small letters after the dot; a moving one gives its first picture as a .png.
    const ending = m ? m[2]?.toLowerCase() : undefined;
    return m ? `https://i.imgur.com/${m[1]}.${ending && !ending.startsWith("gif") ? ending : "png"}` : undefined;
  }
  // Google Drive: the page of a file, in any of its ways. Shared with "anyone with the link", it gives its picture here.
  const drive = host === "lh3.googleusercontent.com" ? /^\/d\/([\w-]{20,80})(?:=[\w-]*)?$/.exec(u.pathname)?.[1] : /^(?:drive|docs)\.google\.com$/.test(host) ? (/^\/(?:a\/[^/]+\/)?file\/(?:u\/\d+\/)?d\/([\w-]{20,80})(?:\/|$)/.exec(u.pathname)?.[1] ?? (/^\/(?:u\/\d+\/)?(?:open|uc|thumbnail)$/.test(u.pathname) ? /^[\w-]{20,80}$/.exec(u.searchParams.get("id") ?? "")?.[0] : undefined)) : undefined;
  if (drive) {
    const key = /^[\w-]{1,80}$/.exec(u.searchParams.get("resourcekey") ?? "")?.[0];
    return `https://lh3.googleusercontent.com/d/${drive}=w1600${key ? `?resourcekey=${key}` : ""}`;
  }
  // A picture picked in Google's search: the picture's own.
  if (/^(?:www\.)?google\.[a-z.]+$/.test(host) && u.pathname === "/imgres") {
    const own = u.searchParams.get("imgurl");
    return own && !own.includes("/imgres") ? pictureLink(own) : undefined;
  }
  if (!ENDING.test(u.pathname)) return undefined;
  u.hash = "";
  return u.href.length <= LINK_MAX ? u.href : undefined;
}
export const PictureLink = z.string().max(LINK_MAX).refine((t) => pictureLink(t) === t, "Not a picture's link");

/** A Pinterest pin's page: its picture has to be looked up. */
export function pinLink(text: string): string | undefined {
  const u = typed(text);
  if (!u || !isPinterest(u.hostname)) return undefined;
  if (u.hostname === "pin.it") return /^\/[A-Za-z0-9]{3,20}\/?$/.test(u.pathname) ? `https://pin.it${u.pathname.replace(/\/$/, "")}` : undefined;
  const id = /^\/pin\/(?:[^/]*--)?(\d{5,30})(?:\/|$)/.exec(u.pathname)?.[1];
  return id ? `https://www.pinterest.com/pin/${id}/` : undefined;
}

/** What to do with a link that's no picture's, in words. */
export function notPicture(text: string): string {
  const host = typed(text)?.hostname ?? "";
  if (isImgur(host)) return "That's an album or a page of imgur, not one picture. Right-click the picture itself and choose \"Copy image address\".";
  if (isPinterest(host)) return "That's a page of Pinterest, not one pin. Open the pin and paste its link.";
  if (isTools(host)) return "That's a page of 5etools, not its picture. Right-click the picture there and choose \"Copy image address\".";
  if (/(?:^|\.)google\.[a-z.]+$/.test(host)) return "That's not one picture's link. In Google Drive: right-click the picture, Share, \"Anyone with the link\", Copy link.";
  return `Not a picture's link: ${text.trim().slice(0, 60)}. Right-click the picture and choose "Copy image address".`;
}

/** What's fetched, at most `most` bytes of it. Redirects are followed only to public links that `may` be. */
export async function fetchPublic(link: string, accept: string, most: number, may: (u: URL) => boolean = () => true, go: typeof fetch = (u, i) => fetch(u, i)): Promise<Uint8Array | undefined> {
  let at = publicUrl(link);
  for (let hop = 0; at && may(at) && hop < 6; hop++) {
    const res = await go(at.href, { redirect: "manual", headers: { accept } }).catch(() => undefined);
    const to = res && res.status >= 300 && res.status < 400 ? res.headers.get("location") : undefined;
    if (to) {
      await res!.body?.cancel().catch(() => undefined);
      try {
        at = publicUrl(new URL(to, at).href);
      } catch {
        return undefined;
      }
      continue;
    }
    if (!res?.ok || !res.body || Number(res.headers.get("content-length") ?? 0) > most) return undefined;
    const parts: Uint8Array[] = [];
    let size = 0;
    const reader = res.body.getReader();
    for (;;) {
      const r = await reader.read().catch(() => undefined);
      if (!r) return undefined;
      if (r.done) break;
      size += r.value.length;
      if (size > most) {
        await reader.cancel().catch(() => undefined);
        return undefined;
      }
      parts.push(r.value);
    }
    const all = new Uint8Array(size);
    let from = 0;
    for (const p of parts) {
      all.set(p, from);
      from += p.length;
    }
    return all;
  }
  return undefined;
}
/** The picture of a pin, by what its page says of itself to whoever shows its link. */
export async function pinPicture(text: string, go?: typeof fetch): Promise<string | undefined> {
  const pin = pinLink(text);
  const page = pin && (await fetchPublic(pin, "text/html", 5_000_000, (u) => isPinterest(u.hostname), go));
  if (!page) return undefined;
  const html = new TextDecoder().decode(page);
  const meta = (html.match(/<meta\b[^>]*>/gi) ?? []).find((m) => /["']og:image["']/i.test(m)) ?? "";
  const own = /https:\/\/i\.pinimg\.com\/[\w/.-]+/i;
  const found = own.exec(meta)?.[0] ?? /https:\/\/i\.pinimg\.com\/(?:originals|736x|564x)\/[\w/.-]+/i.exec(html)?.[0];
  return found && pictureLink(found);
}

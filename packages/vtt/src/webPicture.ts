import { notPicture, pictureLink, pinLink } from "@dnd/vtt-contract";
import { api, ApiError } from "./api";

/** A picture by its link: asked for by this browser, or, when that site lets no other page read it, by the tabletop. */
export async function webPicture(campaign: string, link: string): Promise<Blob> {
  const own = pictureLink(link);
  const here = own && (await fetch(own, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" }).then((r) => (r.ok ? r.blob() : undefined), () => undefined));
  // Some answer with a page of words: a sign-in, a refusal.
  return here && !/^text\//.test(here.type) ? here : api.webPicture(campaign, own ?? link);
}
const plain = (t: string) => {
  try {
    return decodeURIComponent(t);
  } catch {
    return "";
  }
};
/** What's pasted, as a file: the picture itself, or the one its link leads to. */
export async function pasted(campaign: string, from: { files?: Iterable<File>; text?: string }): Promise<File | undefined> {
  const file = [...(from.files ?? [])].find((f) => f.type.startsWith("image/"));
  if (file) return new File([file], "Picture.png", { type: file.type });
  const text = from.text?.trim();
  if (!text) return undefined;
  if (!pictureLink(text) && !pinLink(text)) throw new ApiError(notPicture(text), "bad-file");
  const blob = await webPicture(campaign, text).catch(() => {
    throw new ApiError("That site doesn't let the picture be fetched. Right-click it, \"Copy image\", and paste it here with Ctrl+V. From Google Drive, share it with \"Anyone with the link\" first.", "bad-file");
  });
  const name = plain(/([^/]+)\.[a-z]+$/i.exec(new URL(pictureLink(text) ?? "https://x.y/").pathname)?.[1] ?? "").replace(/[_+]/g, " ");
  // Names made by a machine say nothing.
  return new File([blob], `${/^[\p{L}' ()-]{3,60}$/u.test(name) ? name : "Picture"}.png`, { type: blob.type });
}

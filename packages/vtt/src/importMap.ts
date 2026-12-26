import { api, ApiError } from "./api";
import { nameOf, uploadMap } from "./upload";
import { Uvtt, fromUvtt } from "./shared/uvtt";

const refuse = (text: string) => new ApiError(text, "bad-file");
const some = (n: number, one: string, many = `${one}s`) => (n ? [`${n} ${n === 1 ? one : many}`] : []);
/** What a picture is, by its first bytes. */
const typeOf = (b: Uint8Array) => (b[0] === 0x89 ? "image/png" : b[0] === 0xff ? "image/jpeg" : b[0] === 0x52 ? "image/webp" : "");

/** A map with its walls, doors, windows and lights, from one file. What came, in words. One that doesn't come whole isn't left behind. */
export async function importMap(campaign: string, file: File, progress: (done: number) => void, signal: AbortSignal): Promise<string> {
  let raw: unknown;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    throw refuse("This file can't be read. Export the map again as UniversalVTT.");
  }
  const u = Uvtt.safeParse(raw);
  if (!u.success) throw refuse("This isn't a UniversalVTT map, or something in it is missing. Export it again as UniversalVTT.");
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = Uint8Array.from(atob(u.data.image.replace(/^data:[^,]*,/, "")), (c) => c.charCodeAt(0));
  } catch {
    throw refuse("The picture in this file is damaged. Export the map again.");
  }
  const name = nameOf(file.name);
  const scene = await uploadMap(campaign, new File([bytes], `${name}.x`, { type: typeOf(bytes) }), (d) => progress(d * 0.95), signal);
  try {
    const { grid, walls, lights, left } = fromUvtt(u.data, scene.map.width, () => crypto.randomUUID());
    await api.changeScene(campaign, scene.id, { grid });
    if (walls.length) await api.changeWalls(campaign, scene.id, { remove: [], put: walls });
    if (lights.length) await api.changeLights(campaign, scene.id, { remove: [], put: lights });
    progress(1);
    const count = (k: string) => walls.filter((w) => w.kind === k).length;
    const came = [...some(count("wall"), "wall"), ...some(count("door"), "door"), ...some(count("window"), "window"), ...some(lights.length, "light")];
    return `${name}: added${came.length ? ` with ${came.length > 1 ? `${came.slice(0, -1).join(", ")} and ${came.at(-1)}` : came[0]}` : ", with no walls or lights in the file"}.${left ? ` ${left} more didn't fit.` : ""}${walls.length ? " Turn on Vision in the scene when you want players to see only what their characters do." : ""}`;
  } catch (e) {
    await api.deleteScene(campaign, scene.id).catch(() => undefined);
    throw e;
  }
}

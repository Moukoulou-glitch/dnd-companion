import { api } from "./api";
import { cutTile } from "./cutTiles";
import { COVERED, OPEN, cutState, tileIndex, toText, touched, type Shape } from "./shared/fog";
import { BATCH_BYTES, BATCH_TILES, packTiles, type TileOf } from "./shared/table";

/** Cuts the tiles an area touches anew, sends them, and then makes the change: the players get it all at once. */
export async function saveCover(campaign: string, scene: string, map: { id: string; width: number; height: number }, was: { edition: number; states: Uint8Array }, on: boolean, shapes: Shape[], area?: Shape): Promise<{ on: boolean; edition: number; shapes: Shape[]; states: Uint8Array }> {
  const states = shapes.length ? was.states.slice() : new Uint8Array(was.states.length);
  const edition = was.edition + 1;
  let drew = 0;
  if (area && shapes.length) {
    const cuts: TileOf[] = [];
    for (const t of touched(map, shapes, area)) t.now === "cut" ? cuts.push(t) : (states[tileIndex(map, t)] = t.now);
    let batch: (TileOf & { body: Uint8Array })[] = [];
    let bytes = 0;
    const send = async () => {
      if (batch.length) await api.fogTiles(campaign, scene, edition, drew === 0, packTiles(batch));
      drew += batch.length;
      batch = [];
      bytes = 0;
    };
    for (let i = 0; i < cuts.length; i += 8) {
      const some = cuts.slice(i, i + 8);
      const cut = await Promise.all(some.map((t) => cutTile(campaign, map, shapes, t)));
      for (const [n, c] of cut.entries()) {
        const t = some[n]!;
        states[tileIndex(map, t)] = c instanceof Uint8Array ? cutState(edition) : c === OPEN ? OPEN : COVERED;
        if (!(c instanceof Uint8Array)) continue;
        if (batch.length === BATCH_TILES || bytes + c.length > BATCH_BYTES) await send();
        batch.push({ z: t.z, x: t.x, y: t.y, body: c });
        bytes += c.length;
      }
    }
    await send();
  }
  await api.changeFog(campaign, scene, { on, edition: was.edition, shapes, states: toText(states), drew });
  return { on, edition, shapes, states };
}

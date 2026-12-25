// Fills the local table (npm run table, in another window) with made-up players and the four reference characters.
import { readFileSync } from "node:fs";
export const BASE = process.env.TABLE ?? "http://localhost:8788";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error("Only for the local table.");
export const PLAYERS = ["p1", "p2", "p3", "p4", "p5", "p6"];
export const CAMPAIGN = "Test Campaign";

export async function call(who, method, path, body) {
  const res = await fetch(BASE + path, { method, headers: { "x-table-who": who, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : undefined, read: Number(res.headers.get("x-rows-read") ?? 0), written: Number(res.headers.get("x-rows-written") ?? 0) };
}
const ok = async (...a) => {
  const r = await call(...a);
  if (r.status >= 400) throw new Error(`${a[0]} ${a[1]} ${a[2]}: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};

/** One character for each player in the campaign, and as many others elsewhere as a DM with several groups has. */
export async function seed() {
  const names = ["agaklis", "aristotelis", "beren", "elissaios"];
  const sheet = (n) => JSON.parse(readFileSync(new URL(`../../../content/fixtures/${names[n % 4]}.json`, import.meta.url), "utf8"));
  let n = 0;
  for (const p of PLAYERS) {
    await ok("dm", "PUT", `/api/admin/players/${p}@table.test`, {});
    for (let i = 0; i < 5; i++, n++) {
      const id = `${p}-${i}`;
      const s = sheet(n);
      const had = await call(p, "GET", `/api/characters/${id}`);
      if (had.status === 404) await ok(p, "PUT", `/api/characters/${id}`, { data: { id, snapshot: { ...s, id }, ops: [] }, name: i ? `${s.name} ${p}/${i}` : s.name });
      await ok("dm", "PUT", `/api/admin/characters/${id}/tags`, { campaign: i ? `Other ${i}` : CAMPAIGN });
    }
  }
  await ok("dm", "PUT", `/api/admin/campaigns/${encodeURIComponent(CAMPAIGN)}/active`, { active: true });
  return n;
}
if (process.argv[1]?.endsWith("seed.mjs")) console.log(`${await seed()} characters, 6 players. Open ${BASE} and pick who you are.`);

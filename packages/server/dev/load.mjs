// A session on the local table, compressed: the DM and six players with their screens on, in combat, asking the
// server as often as the app's timers do. Says what a day like it takes of Cloudflare's free limits.
// npm run table:load -w @dnd/server -- <minutes of play>
import { CAMPAIGN, PLAYERS, call, seed } from "./seed.mjs";
const MINUTES = Number(process.argv[2] ?? 240);
await seed();
for (const e of (await call("dm", "GET", "/api/admin/combat")).data.encounters) await call("dm", "POST", `/api/admin/combat/${e.id}`, { action: "end" });
const fight = (await call("dm", "POST", "/api/admin/combat", { campaign: CAMPAIGN })).data;
const withM = (await call("dm", "POST", `/api/admin/combat/${fight.id}`, { action: "add", monsters: [{ name: "Ogre", hp: 5000, ac: 11 }] })).data;
const ogre = withM.order.find((e) => e.kind === "monster").key;

const total = { requests: 0, read: 0, written: 0, failed: 0 };
const by = new Map();
const hit = async (who, method, path, body) => {
  const r = await call(who, method, path, body);
  const k = `${method} ${path.replace(/\?.*/, "").replace(/\/(p\d-\d|[0-9a-f-]{36})/g, "/:id")}`;
  const b = by.get(k) ?? { requests: 0, read: 0 };
  b.requests++;
  b.read += r.read;
  by.set(k, b);
  total.requests++;
  total.read += r.read;
  total.written += r.written;
  if (r.status >= 400) total.failed++;
  return r;
};
const known = new Map();
const party = async (who) => {
  const k = known.get(who);
  const r = await hit(who, "GET", `/api/party${k ? `?known=${k}` : ""}`);
  known.set(who, r.data.party.map((p) => `${p.id}:${p.version}`).join(","));
};
const every = (s, sec) => s % sec === 0;
const at = [];
for (let m = 0; m < MINUTES; m++) {
  for (let s = 0; s < 60; s++) {
    await Promise.all(
      ["dm", ...PLAYERS].map(async (who) => {
        // The timers in the app: partyAsks 3 s, encounter 4 s, useCharacters 20 s, messages 20 s, recaps 30 s.
        if (every(s, 3)) await hit(who, "GET", "/api/asks");
        if (every(s, 4)) await hit(who, "GET", "/api/combat");
        if (every(s, 20)) {
          for (const p of ["me", "characters", "clocks"]) await hit(who, "GET", `/api/${p}`);
          await party(who);
          await hit(who, "GET", who === "dm" ? "/api/admin/messages" : "/api/messages");
        }
        if (every(s, 30)) await hit(who, "GET", "/api/sessions?v=x");
        // The DM's Combat page: DmCombat 3 s, MonsterActs 2 s, the party 5 s.
        if (who === "dm") {
          if (every(s, 3)) await hit(who, "GET", "/api/admin/combat");
          if (every(s, 2)) await hit(who, "GET", "/api/asks");
          if (every(s, 5)) await party(who);
        }
      }),
    );
    // An exchange every 30 seconds: the ogre attacks, or is attacked.
    if (every(s, 30)) {
      const p = PLAYERS[(m * 2 + s / 30) % 6];
      const mine = s === 0;
      const a = await hit(mine ? "dm" : p, "POST", "/api/asks", { from: mine ? ogre : `${p}-0`, target: mine ? `${p}-0` : ogre, kind: "attack", body: { total: 15 } });
      const id = a.data.ask?.id;
      if (id) {
        await hit(mine ? p : "dm", "POST", `/api/asks/${id}/answer`, { side: "target", answer: { hit: true } });
        await hit(mine ? "dm" : p, "POST", `/api/asks/${id}/seen`, { side: "from" });
      }
    }
  }
  if ((m + 1) % 60 === 0 || m + 1 === MINUTES) at.push({ minutes: m + 1, requests: total.requests, rowsRead: total.read, rowsWritten: total.written, failed: total.failed });
}
console.table(at);
console.table([...by].map(([what, b]) => ({ what, requests: b.requests, rowsRead: b.read, each: Math.round(b.read / b.requests) })).sort((a, b) => b.rowsRead - a.rowsRead).slice(0, 12));
const pc = (n, of) => `${Math.round((100 * n) / of)}%`;
console.log(`Of a free day: requests ${pc(total.requests, 100_000)}, rows read ${pc(total.read, 5_000_000)}, rows written ${pc(total.written, 100_000)}.`);

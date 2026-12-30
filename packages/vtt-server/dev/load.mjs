// A session at the local tabletop, compressed: the DM and six players at the table, with real sockets. Says how
// long a move takes to reach everyone, and what a day like it takes of Cloudflare's free limits.
// Both local tables running, then: npm run table:load -w @dnd/vtt-server -- <minutes of play>
import WebSocket from "ws";
const MINUTES = Number(process.argv[2] ?? 240);
const [VTT, COMPANION] = ["http://localhost:8789", "http://localhost:8788"];
const PLAYERS = ["p1", "p2", "p3", "p4", "p5", "p6"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const count = { worker: 0, room: 0, messages: 0, tiles: 0, sent: 0, sentBytes: 0, failed: 0 };
const raw = async (base, who, method, path, body) => {
  const res = await fetch(base + path, { method, headers: { "x-table-who": who, origin: base, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  if (res.status >= 400) count.failed++;
  return res;
};
/** A request to the tabletop: one of its Worker's; `room`: it goes on to the room too. */
const ask = async (who, method, path, body, room = true) => {
  count.worker++;
  if (room) count.room++;
  return raw(VTT, who, method, path, body);
};
const campaign = (await (await raw(VTT, "dm", "GET", "/api/campaigns")).json()).campaigns.find((c) => c.name === "Test Campaign").id;
const C = `/api/campaigns/${campaign}`;
const { scenes } = await (await raw(VTT, "dm", "GET", `${C}/scenes`)).json();
const scene = scenes.sort((a, b) => b.map.width * b.map.height - a.map.width * a.map.height)[0];
const S = `${C}/scenes/${scene.id}`;
for (const t of (await (await raw(VTT, "dm", "GET", `${S}/tokens`)).json()).tokens) await raw(VTT, "dm", "DELETE", `${C}/tokens/${t.id}`);
const cell = scene.grid.size;
const at = (i) => ({ x: scene.map.width / 2 + (i % 8) * cell, y: scene.map.height / 2 + Math.floor(i / 8) * cell });
const token = async (i, more) => (await (await raw(VTT, "dm", "POST", `${S}/tokens`, { ...at(i), ...more })).json()).id;
const own = {};
for (const [i, p] of PLAYERS.entries()) own[p] = await token(i, { character: `${p}-0` });
const monsters = [];
for (let i = 6; i < 26; i++) monsters.push(await token(i, { label: `Monster ${i}`, hidden: i > 20 }));
await raw(VTT, "dm", "PUT", `${C}/shown`, { scene: scene.id });
const cover = await (await raw(VTT, "dm", "GET", `${S}/cover`)).json();
if (cover.on) await raw(VTT, "dm", "PUT", `${S}/cover`, { on: false, edition: cover.edition, shapes: cover.shapes, states: cover.states, drew: 0 });

/** Only when the local companion counts it (branch vtt-load, packages/server/dev/local.ts). */
const bridgeCost = async () => (await (await fetch(`${COMPANION}/bridge-cost`)).json().catch(() => undefined)) ?? { read: 0, written: 0 };
const { sight, dark } = JSON.parse(process.env.LOAD ?? "{}");
// LOAD='{"sight":true,"dark":true}' adds the night, 20 lights and a torch for everyone. LOAD='{"sight":true}': with eyes, and as many walls as a big dungeon has. (The map made ready first, in Vision.)
if (sight) {
  const put = Array.from({ length: 300 }, (_, i) => {
    const [x, y] = [((i * 733) % 88) * cell, ((i * 389) % 100) * cell];
    return { id: crypto.randomUUID(), kind: "wall", points: [[x, y], [x + (i % 2 ? cell * 3 : 0), y + (i % 2 ? 0 : cell * 3)]] };
  });
  const old = (await (await raw(VTT, "dm", "GET", `${S}/walls`)).json()).walls;
  await raw(VTT, "dm", "PATCH", `${S}/walls`, { remove: old.map((w) => w.id), put });
  await raw(VTT, "dm", "DELETE", `${S}/seen`);
}
if (dark) {
  const old = (await (await raw(VTT, "dm", "GET", `${S}/lights`)).json()).lights;
  const put = Array.from({ length: 20 }, (_, i) => ({ id: crypto.randomUUID(), x: ((i * 733) % 88) * cell, y: ((i * 389) % 100) * cell, bright: 20, dim: 20, color: "#ffb469", effect: "flame" }));
  await raw(VTT, "dm", "PATCH", `${S}/lights`, { remove: old.map((l) => l.id), put });
  for (const p of PLAYERS) await raw(VTT, "dm", "PATCH", `${C}/tokens/${own[p]}`, { glow: { bright: 20, dim: 20, color: "#ffb469", effect: "flame" } });
}
const r1 = await raw(VTT, "dm", "PUT", `${S}/sight`, { on: !!sight, shared: false, memory: false, ambient: dark ? "dark" : "day" });
if (!r1.ok) throw new Error("Open the scene and turn Vision on once first.");
const before = { room: await (await fetch(`${VTT}/cost`)).json(), bridge: await bridgeCost() };
const people = {};
const waiting = [];
let known = {};
const numbers = async () => {
  const r = await (await ask("dm", "GET", `${C}/saved?known=${Object.entries(known).map(([k, v]) => `${k}:${v}`).join(",")}`, undefined, false)).json();
  known = r.versions;
  return r.changed.length;
};
for (const who of ["dm", ...PLAYERS]) {
  count.worker++;
  count.room++;
  const s = new WebSocket(`${VTT.replace("http", "ws")}${C}/live?v=27`, { headers: { "x-table-who": who, origin: VTT } });
  await new Promise((r, f) => (s.once("open", r), s.once("error", f)));
  s.on("close", (code) => {
    console.log(who, "was shown out:", code);
    process.exit(1);
  });
  s.on("message", (d) => {
    const text = String(d);
    count.sent++;
    count.sentBytes += text.length;
    for (const w of [...waiting]) if (w.left.has(who) && text.includes(w.sign)) {
      w.left.delete(who);
      if (!w.left.size) {
        waiting.splice(waiting.indexOf(w), 1);
        w.done(performance.now() - w.from);
      }
    }
  });
  people[who] = (m) => {
    count.messages++;
    s.send(JSON.stringify(m));
  };
}
people.dm({ type: "look", scene: scene.id });
const told = (sign, all) => new Promise((done) => waiting.push({ sign, left: new Set(all), from: performance.now(), done }));
const took = [];
const drags = [];
await numbers();
const TURNS = MINUTES * 2;
console.time("ran for");
let hp = 100;
for (let turn = 0; turn < TURNS; turn++) {
  // Every half minute someone drags a token for two seconds, and something happens to somebody's hit points.
  const who = turn % 2 ? "dm" : PLAYERS[(turn / 2) % 6];
  const id = who === "dm" ? monsters[turn % 14] : own[who];
  const to = { x: Math.round(scene.map.width / 2 + ((turn * 37) % 20) * cell) + turn / 1000, y: Math.round(scene.map.height / 2 + ((turn * 17) % 20) * cell) };
  const others = ["dm", ...PLAYERS].filter((w) => w !== who);
  for (let i = 1; i <= 24; i++) {
    const x = to.x - 24 + i + 0.25;
    if (i === 12 && !sight) drags.push(told(`"x":${x}`, others));
    people[who]({ type: "drag", token: id, x, y: to.y });
    await sleep(4);
  }
  const seen = told(`"x":${to.x}`, sight ? [...new Set(["dm", who])] : ["dm", ...PLAYERS]);
  if (who === "dm") await ask("dm", "PATCH", `${C}/tokens/${id}`, to);
  else people[who]({ type: "move", token: id, ...to });
  took.push(await seen);
  // The companion's bell rings, and the DM's browser asks, works it out, and tells the room.
  count.room++;
  await numbers();
  hp = hp > 5 ? hp - 1 : 100;
  people.dm({ type: "numbers", of: { [`${PLAYERS[turn % 6]}-0`]: { hp, max: 100, temp: 0, ac: 15, conditions: [], size: 1 } } });
  // By the clock: the DM's browser every 10 s, and everyone's word every 4 minutes.
  await numbers();
  await numbers();
  if (turn % 8 === 0) for (const w of ["dm", ...PLAYERS]) people[w]({ type: "here" });
  // No faster than the room lets one person talk (30 messages a second).
  await sleep(700);
  if (turn % 120 === 119) console.log(`${(turn + 1) / 2} minutes`);
}
console.timeEnd("ran for");
const pings = (7 * MINUTES * 60) / 25;
const dragged = (await Promise.race([Promise.all(drags), sleep(3000).then(() => [])])).sort((a, b) => a - b);
took.sort((a, b) => a - b);
const after = { room: await (await fetch(`${VTT}/cost`)).json(), bridge: await bridgeCost() };
const part = (list, p) => list.length ? `${Math.round(list[Math.floor(list.length * p)])} ms` : "?";
console.log(`A move at everyone's: usually ${part(took, 0.5)}, 95 in 100 within ${part(took, 0.95)}, at worst ${part(took, 0.9999)}. A drag: ${part(dragged, 0.5)}, ${part(dragged, 0.95)}.`);
const pc = (n, of) => `${Math.round(n).toLocaleString("en")} (${((100 * n) / of).toFixed(1)}%)`;
const read = (k, w) => after[k][w] - before[k][w];
console.table({
  "requests to the Worker (100,000 a day, both apps)": pc(count.worker, 100_000),
  "requests to the room (100,000)": pc(count.room + (count.messages + pings) / 20, 100_000),
  "room rows read (5 million)": pc(read("room", "read"), 5_000_000),
  "room rows written (100,000)": pc(read("room", "written"), 100_000),
  "companion rows read for it (5 million)": pc(read("bridge", "read"), 5_000_000),
  "room awake the whole time, GB-s (13,000)": pc(MINUTES * 60 * 0.128, 13_000),
});
console.log(`Messages in ${count.messages}, out ${count.sent} (${(count.sentBytes / 1e6).toFixed(1)} MB). Failed ${count.failed}. Tiles aren't counted: they're asked for once per screen and map.`);
process.exit(0);

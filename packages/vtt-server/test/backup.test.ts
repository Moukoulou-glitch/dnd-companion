import { describe, expect, it } from "vitest";
import { Backup, allTiles, safeName, scenesIn, tileName } from "../../vtt/src/shared/backup.js";
import { NO_GRID, tileCount } from "../../vtt/src/shared/table.js";
import { unzip, zip } from "../../vtt/src/shared/zip.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const join1 = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
};
const text = (s: string) => new TextEncoder().encode(s);
const files = [{ name: "Κρύπτη του Λιτς/scene.json", body: text('{"a":1}') }, { name: "Κρύπτη του Λιτς/map/0/0_0.webp", body: Uint8Array.from({ length: 5000 }, (_, i) => (i * 31) & 255) }, { name: "empty", body: new Uint8Array() }];

describe("3d: a backup's file", () => {
  it("comes back as it went in; one byte changed, and that file is said to be damaged", async () => {
    const data = join1(zip(files));
    const back = unzip(data)!;
    expect([...back.keys()]).toEqual(files.map((f) => f.name));
    for (const f of files) expect(await back.get(f.name)!()).toEqual(f.body);
    data[700] = data[700]! ^ 1;
    await expect(unzip(data)!.get(files[1]!.name)!()).rejects.toThrow("damaged");
    expect(await unzip(data)!.get(files[0]!.name)!()).toEqual(files[0]!.body);
  });
  it("is a ZIP to others too, and one that others packed is read", async () => {
    const dir = mkdtempSync(join(tmpdir(), "zip-"));
    writeFileSync(join(dir, "a.zip"), join1(zip(files)));
    // Python's own reader checks every sum; then it packs the same files its own way.
    const py = "import zipfile,sys\na=zipfile.ZipFile(sys.argv[1])\nassert a.testzip() is None\nb=zipfile.ZipFile(sys.argv[2],'w',zipfile.ZIP_DEFLATED)\nfor n in a.namelist(): b.writestr(n,a.read(n))\nb.comment=b'packed again'\nb.close()\nprint('|'.join(a.namelist()))";
    let names: string;
    try {
      names = execFileSync("python3", ["-c", py, join(dir, "a.zip"), join(dir, "b.zip")], { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } }).trim();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return; // No Python where the tests run.
      throw e;
    }
    expect(names).toBe(files.map((f) => f.name).join("|"));
    const again = unzip(new Uint8Array(readFileSync(join(dir, "b.zip"))))!;
    for (const f of files) expect(await again.get(f.name)!()).toEqual(f.body);
  });
  it("anything else isn't one", () => {
    expect(unzip(text("not a zip at all, but long enough to look into"))).toBeUndefined();
    expect(unzip(new Uint8Array())).toBeUndefined();
    expect(unzip(join1(zip(files)).slice(0, 4000))).toBeUndefined();
  });
  it("finds its scenes, whatever a computer put around them", () => {
    expect(scenesIn(["Mill/scene.json", "__MACOSX/Mill/scene.json", "backup/Crypt/scene.json", "Mill/map/0/0_0.webp", "myscene.json"])).toEqual(["backup/Crypt/", "Mill/"]);
    expect(scenesIn(["scene.json"])).toEqual([""]);
    expect([safeName('Ο "Μύλος": μέρος 1/2'), safeName("..."), safeName("Lair.")]).toEqual(["Ο Μύλος μέρος 1 2", "Scene", "Lair"]);
    const map = { width: 1300, height: 700 };
    expect(new Set(allTiles(map).map(tileName)).size).toBe(tileCount(1300, 700));
  });
  it("what isn't a scene's isn't taken for one", () => {
    const ok = { format: "tabletop-scene", version: 1, name: "Mill", map: { width: 9, height: 9 }, grid: NO_GRID, sight: { on: false, shared: false, memory: false, ambient: "day" }, tokens: [], walls: [], lights: [], cover: { on: false, shapes: [] } };
    expect(Backup.safeParse(ok).success).toBe(true);
    for (const bad of [{ ...ok, version: 2 }, { ...ok, format: "x" }, { ...ok, map: { width: 99999, height: 9 } }, { ...ok, tokens: [{ hp: 3 }] }]) expect(Backup.safeParse(bad).success).toBe(false);
  });
});

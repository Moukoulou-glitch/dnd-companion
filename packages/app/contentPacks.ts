import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { build as esbuild } from "esbuild";

/**
 * The app's own content packs, checked against the schema here, once, when the
 * app is built (and in dev). The app gets exactly what the check returns, so
 * phones don't check the same packs again at every start (about a third of
 * start-up time). Book text loaded on a device is still checked there.
 */
export function contentPacks(): Plugin {
  const id = "virtual:content-packs";
  const packsDir = fileURLToPath(new URL("../../content/packs/", import.meta.url));
  return {
    name: "content-packs",
    resolveId: (source) => (source === id ? "\0" + id : undefined),
    async load(source) {
      if (source !== "\0" + id) return undefined;
      // The schema and registry are TypeScript in the workspace: bundled here so Node can run the check.
      const bundled = await esbuild({
        stdin: { contents: `export { ContentPack } from "./schema/src/index.ts"; export { ContentRegistry } from "./engine/src/registry.ts";`, resolveDir: fileURLToPath(new URL("..", import.meta.url)), loader: "ts" },
        bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent",
      });
      const { ContentPack, ContentRegistry } = await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0]!.text).toString("base64"));
      const packs = ["srd-5.1", "table-2014"].map((dir) => {
        const read = (f: string) => {
          this.addWatchFile(packsDir + dir + "/" + f);
          return JSON.parse(readFileSync(packsDir + dir + "/" + f, "utf8"));
        };
        const parts = readdirSync(packsDir + dir).filter((f) => f.endsWith(".json") && f !== "pack.json").sort().map(read);
        return ContentPack.parse(ContentRegistry.mergePack(read("pack.json"), parts));
      });
      // As one JSON string: phones parse JSON.parse("…") much faster than the same data written as code.
      return `export default JSON.parse(${JSON.stringify(JSON.stringify(packs))});`;
    },
  };
}

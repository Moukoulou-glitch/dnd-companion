import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { contentPacks } from "./contentPacks";

// BASE_PATH is "/dnd-companion/" on GitHub Pages, "/" locally.
const base = process.env.BASE_PATH ?? "/";

/**
 * The build's id, in the app (__BUILD_ID__) and in version.json beside it: an open app that finds a different one
 * there asks to reload (an older copy can't read what a newer one records).
 */
const BUILD_ID = `${Date.now().toString(36)}-${(process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA ?? "local").slice(0, 7)}`;
function buildVersion(): Plugin {
  return {
    name: "build-version",
    config: () => ({ define: { __BUILD_ID__: JSON.stringify(BUILD_ID) } }),
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build: BUILD_ID }) });
    },
  };
}

export default defineConfig({
  base,
  plugins: [
    buildVersion(),
    contentPacks(),
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg", "apple-touch-icon.png"],
      manifest: {
        name: "Table Companion",
        short_name: "Companion",
        description: "Character sheet and table tools for D&D 5e (2014).",
        theme_color: "#141a26",
        background_color: "#141a26",
        display: "standalone",
        orientation: "portrait",
        start_url: base,
        scope: base,
        icons: [
          { src: "icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" },
          // PNGs for systems that don't take SVG icons (iOS home screen, older Android launchers).
          { src: "icon-192.png", sizes: "192x192", type: "image/png", purpose: "any maskable" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
        ],
      },
      // The content packs make the app bundle large; it still has to work offline.
      // 3D dice (public/dice-box) aren't precached: they load only when switched on, then stay cached for offline use.
      // The cache name changes when the dice files do (dice-box-4: the patched world that can turn a die to a face, reports a lost WebGL context, and reads a face the ray missed from how the die lies).
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff,woff2}"],
        globIgnores: ["dice-box/**"],
        // The account's server and Cloudflare's sign-in pages are never answered from the offline copy.
        navigateFallbackDenylist: [/^\/api\//, /^\/cdn-cgi\//],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        runtimeCaching: [{ urlPattern: ({ url }) => url.pathname.includes("/dice-box/"), handler: "CacheFirst", options: { cacheName: "dice-box-4" } }],
      },
    }),
  ],
  server: { fs: { allow: ["../.."] } },
});

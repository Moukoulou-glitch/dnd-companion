import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { contentPacks } from "../app/contentPacks";

// The companion's rules and content, for the DM's numbers: in a worker of their own, loaded when a map opens.
export default defineConfig({ plugins: [react()], worker: { format: "es", plugins: () => [contentPacks()] }, server: { fs: { allow: ["../.."] } } });

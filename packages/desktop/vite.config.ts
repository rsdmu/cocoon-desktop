import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const here = path.dirname(fileURLToPath(import.meta.url));
const renderer = path.resolve(here, "src/renderer");

/** Two pages: the workspace (window, browser, phone) and the Word pane. `/dev` is never built. */
export default defineConfig({
  root: renderer,
  base: "./",
  plugins: [react()],
  build: {
    outDir: path.resolve(here, "dist/renderer"),
    emptyOutDir: true,
    target: "es2022",
    sourcemap: false,
    rollupOptions: {
      input: { index: path.join(renderer, "index.html"), word: path.join(renderer, "word.html") },
      // React does not change with Cocoon: its own file is read and compiled once.
      output: { manualChunks: (id) => (/node_modules\/(react|react-dom|scheduler)\//.test(id) ? "react" : undefined) },
    },
  },
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
});

import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const packages = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The interface: the kit and the pages. */
export default defineConfig({
  plugins: [react()],
  root: packages,
  test: {
    environment: "jsdom",
    include: ["kit/src/**/*.test.{ts,tsx}", "desktop/src/renderer/**/*.test.{ts,tsx}"],
    restoreMocks: true,
    testTimeout: 30_000,
  },
});

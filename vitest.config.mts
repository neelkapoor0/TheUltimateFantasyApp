import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // server-only throws outside a React Server environment; it's a no-op in tests.
      "server-only": fileURLToPath(new URL("./tests/support/empty.ts", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}", "tests/**/*.test.{ts,tsx}"],
    environment: "node",
    // Database tests boot an in-process Postgres (PGlite); give them room.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Keep resource use modest: PGlite instances are memory-hungry.
    maxWorkers: 2,
  },
});

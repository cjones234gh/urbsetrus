import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // The full deterministic run is the point of the suite; give it room but
    // keep the whole command finishing in a single, exiting pass.
    testTimeout: 60000,
    hookTimeout: 60000,
    pool: "forks",
  },
});

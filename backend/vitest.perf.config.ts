import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

// `npm run perf:search -w backend` — kept out of `npm test`: it builds a 12-month dataset first.
export default defineConfig({
  test: {
    env: loadEnv("test", process.cwd(), ""),
    include: ["tests/perf/**/*.perf.ts"],
    fileParallelism: false,
    testTimeout: 300_000,
    hookTimeout: 300_000,
  },
});

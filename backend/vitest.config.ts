import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Loads backend/.env so integration tests find TEST_DATABASE_URL; they are skipped without it.
    env: loadEnv("test", process.cwd(), ""),
    // Integration tests share one database: run files one after another.
    fileParallelism: false,
  },
});

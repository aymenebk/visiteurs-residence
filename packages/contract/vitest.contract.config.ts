import { defineConfig } from "vitest/config";

// Contract suites (001:T018): `npm run test:contract -- --target=mock|real`.
export default defineConfig({
  test: {
    include: ["tests/contract/**/*.contract.test.ts"],
    globalSetup: ["tests/contract/global-setup.ts"],
    // Suites share one server and its state: run files one after another.
    fileParallelism: false,
  },
});

import { configDefaults, defineConfig } from "vitest/config";

// Unit tests (`npm test`). The contract suites run separately (vitest.contract.config.ts).
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "tests/contract/**"],
  },
});

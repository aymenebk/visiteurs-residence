/* global process, console -- Node.js script */
// Runs the Expo CLI with `--api=mock|real` turned into EXPO_PUBLIC_API, which
// `resolveApiConfig` reads (src/config.ts, then @visiteurs/mobile-core).
// Usage: npm run start -w @visiteurs/guard -- --api=real
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const apiArg = args.find((a) => a.startsWith("--api="));
const api = apiArg ? apiArg.slice("--api=".length) : (process.env.EXPO_PUBLIC_API ?? "mock");

if (api !== "mock" && api !== "real") {
  console.error(`--api must be "mock" or "real", got "${api}"`);
  process.exit(1);
}

const result = spawnSync("npx", ["expo", ...args.filter((a) => a !== apiArg)], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, EXPO_PUBLIC_API: api },
});
process.exit(result.status ?? 1);

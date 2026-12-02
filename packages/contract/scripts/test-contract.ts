/// <reference types="node" />
// npm run test:contract -- --target=mock|real [--base-url=http://localhost:3000]
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const option = (name: string) =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

const target = option("target") ?? "mock";
if (target !== "mock" && target !== "real") {
  console.error(`--target must be "mock" or "real" (got "${target}")`);
  process.exit(2);
}
const baseUrl = option("base-url");
const passThrough = args.filter((a) => !a.startsWith("--target=") && !a.startsWith("--base-url="));

const result = spawnSync(
  "npx",
  ["vitest", "run", "--config", "vitest.contract.config.ts", ...passThrough],
  {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    stdio: "inherit",
    shell: process.platform === "win32",
    env: {
      ...process.env,
      CONTRACT_TARGET: target,
      ...(baseUrl && { CONTRACT_BASE_URL: baseUrl }),
    },
  },
);
process.exit(result.status ?? 1);

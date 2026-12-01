// Usage: npm start -- --api=mock|real   (default: mock)
// Sets EXPO_PUBLIC_API, which `resolveApiConfig` in @visiteurs/mobile-core reads.
import { spawn } from "node:child_process";
import process from "node:process";

const rest = [];
let api = "mock";
for (const arg of process.argv.slice(2)) {
  if (arg.startsWith("--api=")) api = arg.slice("--api=".length);
  else rest.push(arg);
}
if (api !== "mock" && api !== "real") {
  process.stderr.write(`Invalid --api=${api}: expected mock or real
`);
  process.exit(1);
}

const child = spawn("npx", ["expo", "start", ...rest], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, EXPO_PUBLIC_API: api },
});
child.on("exit", (code) => process.exit(code ?? 0));

// npm run mock -w packages/contract → http://localhost:4010/v1 (PORT to change it).
import { createMockServer } from "./server";
import { MOCK_ACCOUNTS } from "./state";

const port = Number(process.env["PORT"] ?? 4010);
// `--rich` (npm run mock:rich): the 60-day history of feature 003 for the supervisor app.
const richSeed = process.argv.includes("--rich") || process.env["MOCK_SEED"] === "rich";
const { app, state } = createMockServer({ richSeed });
await app.listen({ port, host: "0.0.0.0" });

console.log(`Contract mock on http://localhost:${port}/v1 — scenarios:
  guard g01 / ${MOCK_ACCOUNTS.guards[0].password}       normal guard
  guard g02 / ${MOCK_ACCOUNTS.guards[1].password}       4 failures: the next wrong password locks it
  guard glocked                 locked for ${state.config.guardLockoutSeconds / 60} min
  supervisor / ${MOCK_ACCOUNTS.supervisorPassword}  idle timeout ${state.config.supervisorIdleSeconds} s
  plate 1234567.123.16          known, exited (3 past visits, last Bloc 05 / Apt 12)
  plate 7654321.456.16          inside (Bloc 09 / Apt 41)
Controls: POST /v1/__mock/reset · /v1/__mock/clock?advance=N · /v1/__mock/revoke?guard=g01 · /v1/__mock/network?down=true`);

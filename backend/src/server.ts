// Entry point: `npm run dev -w backend` (watch) or `npm run start -w backend`.
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db/client.js";

const config = loadConfig();
const handle = createDb(config.databaseUrl);
const app = await buildApp({ db: handle.db, config });

const shutdown = async () => {
  await app.close();
  await handle.close();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

await app.listen({ port: config.port, host: "0.0.0.0" });

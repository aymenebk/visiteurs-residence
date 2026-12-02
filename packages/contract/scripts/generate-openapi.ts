/// <reference types="node" />
// npm run openapi:generate -w packages/contract → writes packages/contract/openapi.json
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { buildOpenApi } from "../src/openapi";

const target = fileURLToPath(new URL("../openapi.json", import.meta.url));
writeFileSync(target, `${JSON.stringify(buildOpenApi(), null, 2)}\n`);
console.log(`Wrote ${target}`);

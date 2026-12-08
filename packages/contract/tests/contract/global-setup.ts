/// <reference types="node" />
// Starts the mock in-process for `--target=mock`; points the suites at CONTRACT_BASE_URL otherwise.
import type { TestProject } from "vitest/node";

import { createMockServer } from "../../mock/server";

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const target = process.env["CONTRACT_TARGET"] === "real" ? "real" : "mock";
  project.provide("target", target);

  if (target === "real") {
    project.provide("baseUrl", process.env["CONTRACT_BASE_URL"] ?? "http://localhost:3000");
    return async () => {};
  }

  const { app } = createMockServer({ richSeed: true });
  const address = await app.listen({ port: 0, host: "127.0.0.1" });
  project.provide("baseUrl", address);
  return async () => {
    await app.close();
  };
}

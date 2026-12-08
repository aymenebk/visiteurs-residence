/// <reference types="node" />
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { buildOpenApi } from "../src/openapi";
import { routeList } from "../src/routes";

const fromRoot = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));

// The frozen design files of batches 1, 2 and 3. CI fails if the code drifts from them (PWD-3).
const DESIGN_FILES = [
  "specs/001-auth-rbac/contracts/auth.openapi.yaml",
  "specs/002-vehicle-entry-exit/contracts/visits.openapi.yaml",
  "specs/003-monitoring-search-history/contracts/monitoring.openapi.yaml",
  "specs/004-account-admin-contacts/contracts/admin.openapi.yaml",
  "specs/005-offline-sync/contracts/sync.openapi.yaml",
  "specs/006-reports-exports/contracts/exports.openapi.yaml",
];

interface DesignOperation {
  operationId?: string;
  "x-roles"?: string[];
  responses?: Record<string, unknown>;
}

function designOperations(): Map<string, DesignOperation> {
  const operations = new Map<string, DesignOperation>();
  for (const file of DESIGN_FILES) {
    const doc = parse(readFileSync(fromRoot(file), "utf8")) as {
      paths: Record<string, Record<string, DesignOperation>>;
    };
    for (const [path, methods] of Object.entries(doc.paths)) {
      for (const [method, op] of Object.entries(methods)) {
        operations.set(`${method.toUpperCase()} ${path}`, op);
      }
    }
  }
  return operations;
}

describe("contract vs frozen design files", () => {
  const design = designOperations();
  const code = new Map(routeList.map((r) => [`${r.method} ${r.path}`, r]));

  it("has exactly the same endpoints", () => {
    expect([...code.keys()].sort()).toEqual([...design.keys()].sort());
  });

  it.each([...design.entries()])("%s: same operationId, roles and statuses", (key, op) => {
    const route = code.get(key)!;
    expect(route.operationId).toBe(op.operationId);
    expect([...route.roles].sort()).toEqual([...(op["x-roles"] ?? [])].sort());
    expect(Object.keys(route.responses).sort()).toEqual(Object.keys(op.responses ?? {}).sort());
  });
});

describe("generated openapi.json", () => {
  it("is committed and up to date (run: npm run openapi:generate -w packages/contract)", () => {
    const committed: unknown = JSON.parse(
      readFileSync(fromRoot("packages/contract/openapi.json"), "utf8"),
    );
    expect(committed).toEqual(buildOpenApi());
  });

  it("gives every operation a unique operationId", () => {
    const ids = routeList.map((r) => r.operationId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

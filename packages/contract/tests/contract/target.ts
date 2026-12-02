/// <reference types="node" />
// Helpers shared by the contract suites. The same suites run against the mock (`--target=mock`,
// started in-process) and the real backend (`--target=real`, freshly migrated and seeded).
import { randomUUID } from "node:crypto";

import { expect, inject, it } from "vitest";

import { ApiError, createApiClient, type ApiClient } from "../../src";

declare module "vitest" {
  export interface ProvidedContext {
    target: "mock" | "real";
    baseUrl: string;
  }
}

export const target = inject("target");
export const baseUrl = inject("baseUrl");

/** Tests that need the mock's clock or revoke controls; the backend covers them in its own tests. */
export const mockOnly = target === "mock" ? it : it.skip;

export function client(token?: string): ApiClient {
  return createApiClient({ baseUrl, getToken: () => token });
}

export const newDeviceId = (): string => randomUUID();

/** A random identifier nobody uses: lockout tests on it leave no state behind. */
export const unknownIdentifier = (): string => `nobody-${randomUUID().slice(0, 8)}`;

async function control(path: string): Promise<void> {
  if (target !== "mock") throw new Error(`${path} is a mock-only control`);
  const response = await fetch(`${baseUrl}/v1/__mock/${path}`, { method: "POST" });
  expect(response.ok).toBe(true);
}

/** Mock: back to the quickstart scenarios. Real: no-op (run `npm run db:seed -w backend` first). */
export async function resetTarget(): Promise<void> {
  if (target === "mock") await control("reset");
}

export const advanceClock = (seconds: number) => control(`clock?advance=${seconds}`);
export const revokeGuard = (identifier: string) => control(`revoke?guard=${identifier}`);

/** Sends a raw request, bypassing the client's own validation. */
export async function rawRequest(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; headers: Headers; body: Record<string, unknown> }> {
  const response = await fetch(`${baseUrl}/v1${path}`, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: (text ? JSON.parse(text) : {}) as Record<string, unknown>,
  };
}

/** Awaits a call expected to fail with this status and problem code; returns the ApiError. */
export async function expectProblem(
  call: Promise<unknown>,
  status: number,
  code: string,
): Promise<ApiError> {
  const error: unknown = await call.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error, `expected ${status} ${code}`).toBeInstanceOf(ApiError);
  const apiError = error as ApiError;
  expect({ status: apiError.status, code: apiError.problem.code }).toEqual({ status, code });
  return apiError;
}

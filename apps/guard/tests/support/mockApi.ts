// Runs the contract mock (packages/contract/mock) in-process: the typed client talks to it through
// Fastify inject(), so these tests use the mock's real rules (lockout, revoke, expiry).
import { createApiClient } from "@visiteurs/contract";
import { createMockServer } from "@visiteurs/contract/mock/server";
import { SessionStore } from "@visiteurs/mobile-core/session";
import { createMemoryStorage } from "@visiteurs/mobile-core/testing";

export function setupMock() {
  const { app, state, visits } = createMockServer();
  const store = new SessionStore(
    createMemoryStorage(),
    () => "6f1c2a4e-1b2c-4d3e-8f90-123456789abc",
  );
  let networkDown = false;

  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    if (networkDown) throw new TypeError("Network request failed");
    const url = new URL(input instanceof Request ? input.url : String(input));
    let headers = { ...(init?.headers as Record<string, string> | undefined) };
    let payload: string | Buffer | undefined = init?.body as string | undefined;
    if (init?.body instanceof FormData) {
      // Entries and exits are multipart (data + photo): encode them as the phone would.
      const encoded = new Response(init.body);
      payload = Buffer.from(await encoded.arrayBuffer());
      headers = { ...headers, "content-type": encoded.headers.get("content-type") ?? "" };
    }
    const res = await app.inject({
      method: (init?.method ?? "GET") as "GET" | "POST",
      url: url.pathname + url.search,
      headers,
      payload,
    });
    return { status: res.statusCode, text: () => Promise.resolve(res.body) } as Response;
  }) as typeof globalThis.fetch;

  const api = createApiClient({
    baseUrl: "http://mock.test",
    getToken: () => store.getToken(),
    fetch,
  });
  return {
    app,
    state,
    /** 002 data of the mock (vehicles, visits, calls…). */
    visits,
    store,
    api,
    setNetworkDown: (down: boolean) => {
      networkDown = down;
    },
  };
}

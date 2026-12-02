// Typed fetch client, platform-neutral: used by both apps and by the contract test suite.
// Requests are validated before sending; responses are parsed with the same schemas.
import type { z } from "zod";

import type { GuardLoginRequest, LoginResponse, SessionInfo, SupervisorLoginRequest } from "./auth";
import type { Bloc } from "./blocs";
import type { CallRequest } from "./calls";
import { Problem } from "./errors";
import { BASE_PATH, routes, type RouteDef } from "./routes";
import type {
  EntryRequest,
  ExitRequest,
  ExitWithoutEntryEvent,
  PresentVisits,
  Quarantined,
  VehicleLookupRequest,
  VehicleRecord,
  Visit,
} from "./visits";

/** A file for multipart uploads: a Blob, or React Native's `{ uri, name, type }` object. */
export type PhotoUpload = Blob | { uri: string; name: string; type: string };

export interface ApiClientOptions {
  /** Server root, e.g. `https://api.example` or the mock `http://localhost:4010` (no `/v1`). */
  baseUrl: string;
  /** Returns the current bearer token, if any. */
  getToken?: () => string | null | undefined | Promise<string | null | undefined>;
  fetch?: typeof fetch;
}

export interface CallOptions {
  /** Set on requests triggered by a user action (research 001 R-3). */
  userInteraction?: boolean;
  signal?: AbortSignal;
}

/** The server answered with an error status; `problem.code` says why. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Problem,
  ) {
    super(`${status} ${problem.code}`);
    this.name = "ApiError";
  }
}

/** No answer from the server (network down, DNS, timeout). Apps show « Serveur injoignable ». */
export class NetworkError extends Error {
  readonly code = "NETWORK_UNREACHABLE";
  constructor(cause: unknown) {
    super("Network unreachable", { cause });
    this.name = "NetworkError";
  }
}

export type EntryResult =
  { status: 201 | 200; visit: Visit } | { status: 202; quarantined: Quarantined };

export type ExitResult =
  | { status: 200; visit: Visit }
  | { status: 201; exitWithoutEntry: ExitWithoutEntryEvent }
  | { status: 202; quarantined: Quarantined };

interface Sent {
  status: number;
  body: unknown;
}

export function createApiClient(options: ApiClientOptions) {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);

  async function send(
    route: RouteDef,
    call: CallOptions,
    payload?: { json: unknown } | { multipart: unknown; photo?: PhotoUpload },
  ): Promise<Sent> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (!route.roles.includes("anonymous")) {
      const token = await options.getToken?.();
      if (token) headers["Authorization"] = `Bearer ${token}`;
    }
    if (call.userInteraction) headers["X-User-Interaction"] = "1";

    let body: string | FormData | undefined;
    if (payload && "json" in payload) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(payload.json);
    } else if (payload) {
      const form = new FormData();
      form.append("data", JSON.stringify(payload.multipart));
      if (payload.photo) form.append("photo", payload.photo as Blob);
      body = form;
    }

    let response: Response;
    try {
      response = await doFetch(`${options.baseUrl}${BASE_PATH}${route.path}`, {
        method: route.method,
        headers,
        body,
        signal: call.signal,
      });
    } catch (error) {
      if (call.signal?.aborted) throw error;
      throw new NetworkError(error);
    }

    const text = await response.text();
    const parsed: unknown = text ? JSON.parse(text) : undefined;
    if (!(response.status in route.responses) || response.status >= 400) {
      const problem = Problem.safeParse(parsed);
      throw new ApiError(
        response.status,
        problem.success
          ? problem.data
          : {
              type: "about:blank",
              title: "Unexpected response",
              status: response.status,
              code: "INTERNAL_ERROR",
            },
      );
    }
    return { status: response.status, body: parsed };
  }

  function parse<T>(route: RouteDef, sent: Sent): T {
    const schema = route.responses[sent.status]?.schema as z.ZodType<T> | undefined;
    return (schema ? schema.parse(sent.body) : undefined) as T;
  }

  const json = <S extends z.ZodType>(route: { request: { json: S } }, value: z.input<S>) => ({
    json: route.request.json.parse(value),
  });

  return {
    async guardLogin(body: GuardLoginRequest, call: CallOptions = {}): Promise<LoginResponse> {
      const r = routes.guardLogin;
      return parse(r, await send(r, call, json(r, body)));
    },

    async supervisorLogin(
      body: SupervisorLoginRequest,
      call: CallOptions = {},
    ): Promise<LoginResponse> {
      const r = routes.supervisorLogin;
      return parse(r, await send(r, call, json(r, body)));
    },

    async getSession(call: CallOptions = {}): Promise<SessionInfo> {
      const r = routes.getSession;
      return parse(r, await send(r, call));
    },

    async logout(call: CallOptions = {}): Promise<void> {
      await send(routes.logout, call);
    },

    async lookupVehicle(
      body: VehicleLookupRequest,
      call: CallOptions = {},
    ): Promise<VehicleRecord> {
      const r = routes.lookupVehicle;
      return parse(r, await send(r, call, json(r, body)));
    },

    async registerEntry(
      input: { data: EntryRequest; photo?: PhotoUpload },
      call: CallOptions = {},
    ): Promise<EntryResult> {
      const r = routes.registerEntry;
      const sent = await send(r, call, {
        multipart: r.request.multipart.parse(input.data),
        photo: input.photo,
      });
      if (sent.status === 202) return { status: 202, quarantined: parse(r, sent) };
      return { status: sent.status as 201 | 200, visit: parse(r, sent) };
    },

    async registerExit(
      input: { data: ExitRequest; photo?: PhotoUpload },
      call: CallOptions = {},
    ): Promise<ExitResult> {
      const r = routes.registerExit;
      const sent = await send(r, call, {
        multipart: r.request.multipart.parse(input.data),
        photo: input.photo,
      });
      if (sent.status === 202) return { status: 202, quarantined: parse(r, sent) };
      if (sent.status === 201) return { status: 201, exitWithoutEntry: parse(r, sent) };
      return { status: 200, visit: parse(r, sent) };
    },

    async listPresentVisits(call: CallOptions = {}): Promise<PresentVisits> {
      const r = routes.listPresentVisits;
      return parse(r, await send(r, call));
    },

    async listBlocs(call: CallOptions = {}): Promise<Bloc[]> {
      const r = routes.listBlocs;
      return parse(r, await send(r, call));
    },

    async recordCall(body: CallRequest, call: CallOptions = {}): Promise<{ status: 201 | 200 }> {
      const r = routes.recordCall;
      const sent = await send(r, call, json(r, body));
      return { status: sent.status as 201 | 200 };
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

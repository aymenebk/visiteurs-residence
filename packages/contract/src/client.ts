// Typed fetch client, platform-neutral: used by both apps and by the contract test suite.
// Requests are validated before sending; responses are parsed with the same schemas.
import type { z } from "zod";

import type {
  ChangeOwnPasswordRequest,
  CreateGuardRequest,
  GuardAccount,
  GuardList,
  ResetGuardPasswordRequest,
  UpdateBlocRequest,
} from "./admin";
import type { GuardLoginRequest, LoginResponse, SessionInfo, SupervisorLoginRequest } from "./auth";
import type { Bloc } from "./blocs";
import type { CallRequest } from "./calls";
import { Problem } from "./errors";
import type { CreateExportRequest, ExportJob, ExportJobList } from "./exports";
import type {
  MonitoringSummary,
  ResolveReviewItemRequest,
  ReviewItem,
  ReviewItemList,
  ReviewItemsQuery,
  SearchResult,
  VehicleHistory,
  VisitSearch,
} from "./monitoring";
import type { QuarantinedItemDetail } from "./quarantine";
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

/** Dashboard summary: 304 when unchanged since `ifNoneMatch` (feature 003, 1 s polling). */
export type MonitoringSummaryResult =
  { status: 200; summary: MonitoringSummary; etag: string | null } | { status: 304 };

interface Request {
  params?: Record<string, string | number>;
  query?: Record<string, string | number | undefined>;
  headers?: Record<string, string>;
  json?: unknown;
  multipart?: unknown;
  photo?: PhotoUpload;
}

interface Sent {
  status: number;
  headers: Headers;
  body: unknown;
}

/** `/vehicles/{vehicleId}` + `{ vehicleId: "…" }` → `/vehicles/…` (values URL-encoded). */
function fillPath(path: string, params: Request["params"] = {}): string {
  return path.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`Missing path parameter "${name}"`);
    return encodeURIComponent(String(value));
  });
}

function queryString(query: Request["query"] = {}): string {
  const pairs = Object.entries(query).filter(([, value]) => value !== undefined);
  if (pairs.length === 0) return "";
  return `?${pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&")}`;
}

export function createApiClient(options: ApiClientOptions) {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);

  async function send(route: RouteDef, call: CallOptions, request: Request = {}): Promise<Sent> {
    const headers: Record<string, string> = { Accept: "application/json", ...request.headers };
    const needsBearer = !route.roles.includes("anonymous") && !route.roles.includes("signed-url");
    if (needsBearer) {
      const token = await options.getToken?.();
      if (token) headers["Authorization"] = `Bearer ${token}`;
    }
    if (call.userInteraction) headers["X-User-Interaction"] = "1";

    let body: string | FormData | undefined;
    if (request.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(request.json);
    } else if (request.multipart !== undefined) {
      const form = new FormData();
      form.append("data", JSON.stringify(request.multipart));
      if (request.photo) form.append("photo", request.photo as Blob);
      body = form;
    }

    const url = `${options.baseUrl}${BASE_PATH}${fillPath(route.path, request.params)}${queryString(request.query)}`;
    let response: Response;
    try {
      response = await doFetch(url, { method: route.method, headers, body, signal: call.signal });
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
    return { status: response.status, headers: response.headers, body: parsed };
  }

  function parse<T>(route: RouteDef, sent: Sent): T {
    const schema = route.responses[sent.status]?.schema as z.ZodType<T> | undefined;
    return (schema ? schema.parse(sent.body) : undefined) as T;
  }

  const json = <S extends z.ZodType>(route: { request: { json: S } }, value: z.input<S>) => ({
    json: route.request.json.parse(value),
  });

  return {
    // ── 001 ──────────────────────────────────────────────────────────────────────────────────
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

    // ── 002 ──────────────────────────────────────────────────────────────────────────────────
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
        ...(input.photo && { photo: input.photo }),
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
        ...(input.photo && { photo: input.photo }),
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

    // ── 003 ──────────────────────────────────────────────────────────────────────────────────
    /** Background polling: never pass `userInteraction` here (research 001 R-3). */
    async getMonitoringSummary(
      input: { ifNoneMatch?: string } = {},
      call: CallOptions = {},
    ): Promise<MonitoringSummaryResult> {
      const r = routes.getMonitoringSummary;
      const sent = await send(r, call, {
        ...(input.ifNoneMatch && { headers: { "If-None-Match": input.ifNoneMatch } }),
      });
      if (sent.status === 304) return { status: 304 };
      return { status: 200, summary: parse(r, sent), etag: sent.headers.get("etag") };
    },

    async searchVisits(body: VisitSearch, call: CallOptions = {}): Promise<SearchResult> {
      const r = routes.searchVisits;
      return parse(r, await send(r, call, json(r, body)));
    },

    async getVehicleHistory(vehicleId: string, call: CallOptions = {}): Promise<VehicleHistory> {
      const r = routes.getVehicleHistory;
      return parse(r, await send(r, call, { params: r.params.parse({ vehicleId }) }));
    },

    async deleteVehicleHistory(vehicleId: string, call: CallOptions = {}): Promise<void> {
      const r = routes.deleteVehicleHistory;
      await send(r, call, { params: r.params.parse({ vehicleId }) });
    },

    async deleteVisit(visitId: string, call: CallOptions = {}): Promise<void> {
      const r = routes.deleteVisit;
      await send(r, call, { params: r.params.parse({ visitId }) });
    },

    async deletePhoto(photoId: string, call: CallOptions = {}): Promise<void> {
      const r = routes.deletePhoto;
      await send(r, call, { params: r.params.parse({ photoId }) });
    },

    async listReviewItems(
      query: ReviewItemsQuery = {},
      call: CallOptions = {},
    ): Promise<ReviewItemList> {
      const r = routes.listReviewItems;
      return parse(r, await send(r, call, { query: r.query.parse(query) }));
    },

    async resolveReviewItem(
      id: string,
      body: ResolveReviewItemRequest = {},
      call: CallOptions = {},
    ): Promise<ReviewItem> {
      const r = routes.resolveReviewItem;
      return parse(r, await send(r, call, { params: r.params.parse({ id }), ...json(r, body) }));
    },

    // ── 004 ──────────────────────────────────────────────────────────────────────────────────
    async changeOwnPassword(body: ChangeOwnPasswordRequest, call: CallOptions = {}): Promise<void> {
      const r = routes.changeOwnPassword;
      await send(r, call, json(r, body));
    },

    async listGuards(call: CallOptions = {}): Promise<GuardList> {
      const r = routes.listGuards;
      return parse(r, await send(r, call));
    },

    async createGuard(body: CreateGuardRequest, call: CallOptions = {}): Promise<GuardAccount> {
      const r = routes.createGuard;
      return parse(r, await send(r, call, json(r, body)));
    },

    async resetGuardPassword(
      guardId: string,
      body: ResetGuardPasswordRequest,
      call: CallOptions = {},
    ): Promise<void> {
      const r = routes.resetGuardPassword;
      await send(r, call, { params: r.params.parse({ guardId }), ...json(r, body) });
    },

    async deactivateGuard(guardId: string, call: CallOptions = {}): Promise<void> {
      const r = routes.deactivateGuard;
      await send(r, call, { params: r.params.parse({ guardId }) });
    },

    async reactivateGuard(guardId: string, call: CallOptions = {}): Promise<void> {
      const r = routes.reactivateGuard;
      await send(r, call, { params: r.params.parse({ guardId }) });
    },

    async unlockGuard(guardId: string, call: CallOptions = {}): Promise<void> {
      const r = routes.unlockGuard;
      await send(r, call, { params: r.params.parse({ guardId }) });
    },

    async updateBloc(
      number: number,
      body: UpdateBlocRequest,
      call: CallOptions = {},
    ): Promise<Bloc> {
      const r = routes.updateBloc;
      return parse(
        r,
        await send(r, call, { params: r.params.parse({ number }), ...json(r, body) }),
      );
    },

    // ── 005 ──────────────────────────────────────────────────────────────────────────────────
    async getQuarantinedItem(id: string, call: CallOptions = {}): Promise<QuarantinedItemDetail> {
      const r = routes.getQuarantinedItem;
      return parse(r, await send(r, call, { params: r.params.parse({ id }) }));
    },

    // ── 006 ──────────────────────────────────────────────────────────────────────────────────
    // The file itself is downloaded from `ExportJob.download.url` (signed, no bearer token).
    async createExport(body: CreateExportRequest, call: CallOptions = {}): Promise<ExportJob> {
      const r = routes.createExport;
      return parse(r, await send(r, call, json(r, body)));
    },

    async listExports(call: CallOptions = {}): Promise<ExportJobList> {
      const r = routes.listExports;
      return parse(r, await send(r, call));
    },

    async getExport(exportId: string, call: CallOptions = {}): Promise<ExportJob> {
      const r = routes.getExport;
      return parse(r, await send(r, call, { params: r.params.parse({ exportId }) }));
    },

    async deleteExport(exportId: string, call: CallOptions = {}): Promise<void> {
      const r = routes.deleteExport;
      await send(r, call, { params: r.params.parse({ exportId }) });
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

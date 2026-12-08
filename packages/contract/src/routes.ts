// The route table: one entry per endpoint. The permission table (permissions.ts), the generated
// OpenAPI document (openapi.ts) and the typed client (client.ts) are all derived from it.
import type { z } from "zod";

import {
  BlocNumberParams,
  ChangeOwnPasswordRequest,
  CreateGuardRequest,
  GuardAccount,
  GuardIdParams,
  GuardList,
  ResetGuardPasswordRequest,
  UpdateBlocRequest,
} from "./admin";
import { GuardLoginRequest, LoginResponse, SessionInfo, SupervisorLoginRequest } from "./auth";
import { Bloc, BlocList } from "./blocs";
import { CallRequest } from "./calls";
import { Problem } from "./errors";
import {
  CreateExportRequest,
  ExportFileQuery,
  ExportIdParams,
  ExportJob,
  ExportJobList,
} from "./exports";
import {
  MonitoringSummary,
  PhotoIdParams,
  PhotoQuery,
  ResolveReviewItemRequest,
  ReviewItem,
  ReviewItemIdParams,
  ReviewItemList,
  ReviewItemsQuery,
  SearchResult,
  VehicleHistory,
  VehicleIdParams,
  VisitIdParams,
  VisitSearch,
} from "./monitoring";
import { QuarantinedItemDetail, QuarantinedItemIdParams } from "./quarantine";
import {
  EntryRequest,
  ExitRequest,
  ExitWithoutEntryEvent,
  PresentVisits,
  Quarantined,
  VehicleLookupRequest,
  VehicleRecord,
  Visit,
} from "./visits";

export const BASE_PATH = "/v1";

/**
 * `anonymous` = no session needed (login routes); `signed-url` = no bearer token, authorised by a
 * short-lived signature in the query (photo files, batch 2 Q7); everything else needs a bearer token.
 */
export type RouteRole = "anonymous" | "guard" | "supervisor" | "signed-url";

export interface RouteResponse {
  description: string;
  /** Success body; problem+json bodies are implied for error statuses (>= 400). */
  schema?: z.ZodType;
  /** Non-JSON success body, e.g. `image/jpeg` for photos. */
  mediaType?: string;
}

export interface RouteDef {
  operationId: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Relative to BASE_PATH; path parameters as `{name}`. */
  path: string;
  summary: string;
  roles: readonly RouteRole[];
  feature: "001" | "002" | "003" | "004" | "005" | "006";
  /** Path parameters (`{name}` in `path`). */
  params?: z.ZodType;
  /** Query-string parameters. */
  query?: z.ZodType;
  request?: { json: z.ZodType } | { multipart: z.ZodType };
  responses: Readonly<Record<number, RouteResponse>>;
  /** Still reachable while the session is restricted by mustChangePassword (feature 004, Q4). */
  allowedWhenRestricted?: boolean;
}

const problem = (description: string): RouteResponse => ({ description, schema: Problem });

export const routes = {
  guardLogin: {
    operationId: "guardLogin",
    method: "POST",
    path: "/auth/guard/login",
    summary: "Gardien sign-in (Suivi Visiteurs)",
    roles: ["anonymous"],
    feature: "001",
    request: { json: GuardLoginRequest },
    responses: {
      200: { description: "Signed in", schema: LoginResponse },
      400: problem("VALIDATION_FAILED"),
      401: problem("INVALID_CREDENTIALS — same answer for any wrong identifier or password"),
      423: problem("ACCOUNT_TEMPORARILY_LOCKED — 5 failures, 15 min; retryAfterSeconds"),
    },
  },
  supervisorLogin: {
    operationId: "supervisorLogin",
    method: "POST",
    path: "/auth/supervisor/login",
    summary: "Responsable sign-in (Gestion Visiteurs)",
    roles: ["anonymous"],
    feature: "001",
    request: { json: SupervisorLoginRequest },
    responses: {
      200: { description: "Signed in", schema: LoginResponse },
      400: problem("VALIDATION_FAILED"),
      401: problem("INVALID_CREDENTIALS"),
      429: problem("LOGIN_THROTTLED — too early after repeated failures; Retry-After"),
    },
  },
  getSession: {
    operationId: "getSession",
    allowedWhenRestricted: true,
    method: "GET",
    path: "/auth/session",
    summary: "Current session (also used by the apps at start-up)",
    roles: ["guard", "supervisor"],
    feature: "001",
    responses: {
      200: { description: "Session is usable", schema: SessionInfo },
      401: problem("UNAUTHENTICATED, SESSION_EXPIRED or SESSION_REVOKED"),
    },
  },
  logout: {
    operationId: "logout",
    allowedWhenRestricted: true,
    method: "POST",
    path: "/auth/logout",
    summary: "End the current session",
    roles: ["guard", "supervisor"],
    feature: "001",
    responses: {
      204: { description: "Session ended" },
      401: problem("UNAUTHENTICATED, SESSION_EXPIRED or SESSION_REVOKED"),
    },
  },
  lookupVehicle: {
    operationId: "lookupVehicle",
    method: "POST",
    path: "/vehicles/lookup",
    summary: "Find a vehicle by plate (plate in the body, never in the URL)",
    roles: ["guard", "supervisor"],
    feature: "002",
    request: { json: VehicleLookupRequest },
    responses: {
      200: { description: "Known vehicle", schema: VehicleRecord },
      404: problem("VEHICLE_NOT_FOUND"),
    },
  },
  registerEntry: {
    operationId: "registerEntry",
    method: "POST",
    path: "/visits/entries",
    summary: "Register an entry (multipart: data + optional JPEG photo)",
    roles: ["guard"],
    feature: "002",
    request: { multipart: EntryRequest },
    responses: {
      201: { description: "Visit opened", schema: Visit },
      200: { description: "Idempotent replay of an earlier success", schema: Visit },
      202: { description: "Quarantined (capturedOffline = true only)", schema: Quarantined },
      400: problem("VALIDATION_FAILED, PHOTO_REQUIRED, PHOTO_INVALID"),
      409: problem("VISIT_ALREADY_OPEN — body carries openVisit (online only)"),
      422: problem("PLATE_NONSTANDARD_UNCONFIRMED, IDEMPOTENCY_KEY_REUSED, ATTRIBUTION_REJECTED"),
    },
  },
  registerExit: {
    operationId: "registerExit",
    method: "POST",
    path: "/visits/exits",
    summary: "Register an exit (closes the open visit of the plate)",
    roles: ["guard"],
    feature: "002",
    request: { multipart: ExitRequest },
    responses: {
      200: { description: "Visit closed (or idempotent replay)", schema: Visit },
      201: {
        description: "Exit without entry recorded (recordWithoutEntry = true)",
        schema: ExitWithoutEntryEvent,
      },
      202: { description: "Quarantined (capturedOffline = true only)", schema: Quarantined },
      400: problem("VALIDATION_FAILED, PHOTO_REQUIRED, PHOTO_INVALID"),
      404: problem("NO_OPEN_VISIT (online, recordWithoutEntry = false)"),
      422: problem("PLATE_NONSTANDARD_UNCONFIRMED, IDEMPOTENCY_KEY_REUSED, ATTRIBUTION_REJECTED"),
    },
  },
  listPresentVisits: {
    operationId: "listPresentVisits",
    method: "GET",
    path: "/visits/present",
    summary: "Vehicles currently inside",
    roles: ["guard", "supervisor"],
    feature: "002",
    responses: { 200: { description: "Open visits, oldest first", schema: PresentVisits } },
  },
  listBlocs: {
    operationId: "listBlocs",
    method: "GET",
    path: "/blocs",
    summary: "Blocs 01–11 with their representative (Cache-Control: no-store)",
    roles: ["guard", "supervisor"],
    feature: "002",
    responses: { 200: { description: "Always fresh", schema: BlocList } },
  },
  recordCall: {
    operationId: "recordCall",
    method: "POST",
    path: "/calls",
    summary: "Record a call to a representative (CDC-OPT reason)",
    roles: ["guard"],
    feature: "002",
    request: { json: CallRequest },
    responses: {
      201: { description: "Recorded" },
      200: { description: "Idempotent replay" },
    },
  },
  // 003 Monitoring, search & history (supervisor)
  getMonitoringSummary: {
    operationId: "getMonitoringSummary",
    method: "GET",
    path: "/monitoring/summary",
    summary:
      "Vehicles present, entries today, open review items (ETag = version; If-None-Match gives 304)",
    roles: ["supervisor"],
    feature: "003",
    responses: {
      200: { description: "Current figures", schema: MonitoringSummary },
      304: { description: "Unchanged since If-None-Match" },
    },
  },
  searchVisits: {
    operationId: "searchVisits",
    method: "POST",
    path: "/visits/search",
    summary: "Search visits with combinable filters (plate input normalized by the server, Q1)",
    roles: ["supervisor"],
    feature: "003",
    request: { json: VisitSearch },
    responses: {
      200: { description: "One page of results", schema: SearchResult },
      400: problem("SEARCH_INVALID"),
    },
  },
  getVehicleHistory: {
    operationId: "getVehicleHistory",
    method: "GET",
    path: "/vehicles/{vehicleId}",
    summary: "Complete history of a vehicle with photo links",
    roles: ["supervisor"],
    feature: "003",
    params: VehicleIdParams,
    responses: {
      200: {
        description: "History (visits [] for an exit-without-entry vehicle, Q2)",
        schema: VehicleHistory,
      },
      404: problem("VEHICLE_NOT_FOUND"),
    },
  },
  deleteVehicleHistory: {
    operationId: "deleteVehicleHistory",
    method: "DELETE",
    path: "/vehicles/{vehicleId}",
    summary: "Delete a vehicle's whole history (visits, photos, events, calls)",
    roles: ["supervisor"],
    feature: "003",
    params: VehicleIdParams,
    responses: { 204: { description: "Deleted" }, 404: problem("VEHICLE_NOT_FOUND") },
  },
  deleteVisit: {
    operationId: "deleteVisit",
    method: "DELETE",
    path: "/visits/{visitId}",
    summary: "Delete one visit with its photos",
    roles: ["supervisor"],
    feature: "003",
    params: VisitIdParams,
    responses: { 204: { description: "Deleted" }, 404: problem("VISIT_NOT_FOUND") },
  },
  getPhoto: {
    operationId: "getPhoto",
    method: "GET",
    path: "/photos/{photoId}",
    summary: "Photo file, authorised by a short-lived signature (no bearer token)",
    roles: ["signed-url"],
    feature: "003",
    params: PhotoIdParams,
    query: PhotoQuery,
    responses: {
      200: { description: "JPEG (private, max-age 600)", mediaType: "image/jpeg" },
      403: problem("SIGNATURE_INVALID or expired"),
      404: problem("PHOTO_NOT_FOUND (also after deletion)"),
    },
  },
  deletePhoto: {
    operationId: "deletePhoto",
    method: "DELETE",
    path: "/photos/{photoId}",
    summary: "Delete one photo (the visit then shows « photo supprimée »)",
    roles: ["supervisor"],
    feature: "003",
    params: PhotoIdParams,
    responses: { 204: { description: "Deleted" }, 404: problem("PHOTO_NOT_FOUND") },
  },
  listReviewItems: {
    operationId: "listReviewItems",
    method: "GET",
    path: "/review-items",
    summary: "« À vérifier »: flagged items (open by default)",
    roles: ["supervisor"],
    feature: "003",
    query: ReviewItemsQuery,
    responses: { 200: { description: "One page of items", schema: ReviewItemList } },
  },
  resolveReviewItem: {
    operationId: "resolveReviewItem",
    method: "POST",
    path: "/review-items/{id}/resolve",
    summary: "Mark a flagged item resolved, with an optional note (idempotent)",
    roles: ["supervisor"],
    feature: "003",
    params: ReviewItemIdParams,
    request: { json: ResolveReviewItemRequest },
    responses: {
      200: { description: "Resolved", schema: ReviewItem },
      404: problem("REVIEW_ITEM_NOT_FOUND"),
    },
  },

  // 004 Administration & contacts
  changeOwnPassword: {
    operationId: "changeOwnPassword",
    method: "POST",
    path: "/auth/password",
    summary: "Change own password (guard while mustChangePassword, or supervisor)",
    roles: ["guard", "supervisor"],
    feature: "004",
    allowedWhenRestricted: true,
    request: { json: ChangeOwnPasswordRequest },
    responses: {
      204: { description: "Changed; other sessions of the account ended" },
      400: problem("PASSWORD_POLICY, CURRENT_PASSWORD_WRONG, PASSWORD_UNCHANGED"),
      403: problem("FORBIDDEN_ROLE: guard without mustChangePassword"),
    },
  },
  listGuards: {
    operationId: "listGuards",
    method: "GET",
    path: "/guards",
    summary: "Guard accounts with active count, limit and lock state",
    roles: ["supervisor"],
    feature: "004",
    responses: { 200: { description: "Guards", schema: GuardList } },
  },
  createGuard: {
    operationId: "createGuard",
    method: "POST",
    path: "/guards",
    summary: "Create a guard account (the guard must change the initial password)",
    roles: ["supervisor"],
    feature: "004",
    request: { json: CreateGuardRequest },
    responses: {
      201: { description: "Created", schema: GuardAccount },
      400: problem("VALIDATION_FAILED, PASSWORD_POLICY"),
      409: problem("IDENTIFIER_TAKEN, ACTIVE_GUARD_LIMIT"),
    },
  },
  resetGuardPassword: {
    operationId: "resetGuardPassword",
    method: "PUT",
    path: "/guards/{guardId}/password",
    summary: "Set a new password for a guard (must change it; sessions revoked; lock cleared)",
    roles: ["supervisor"],
    feature: "004",
    params: GuardIdParams,
    request: { json: ResetGuardPasswordRequest },
    responses: {
      204: { description: "Effective immediately" },
      400: problem("PASSWORD_POLICY"),
      404: problem("GUARD_NOT_FOUND"),
    },
  },
  deactivateGuard: {
    operationId: "deactivateGuard",
    method: "POST",
    path: "/guards/{guardId}/deactivate",
    summary: "Deactivate a guard (idempotent; sessions ended)",
    roles: ["supervisor"],
    feature: "004",
    params: GuardIdParams,
    responses: { 204: { description: "Deactivated" }, 404: problem("GUARD_NOT_FOUND") },
  },
  reactivateGuard: {
    operationId: "reactivateGuard",
    method: "POST",
    path: "/guards/{guardId}/reactivate",
    summary: "Reactivate a guard (idempotent)",
    roles: ["supervisor"],
    feature: "004",
    params: GuardIdParams,
    responses: {
      204: { description: "Reactivated" },
      404: problem("GUARD_NOT_FOUND"),
      409: problem("ACTIVE_GUARD_LIMIT"),
    },
  },
  unlockGuard: {
    operationId: "unlockGuard",
    method: "POST",
    path: "/guards/{guardId}/unlock",
    summary: "Unlock a locked guard before the 15 minutes are over (idempotent)",
    roles: ["supervisor"],
    feature: "004",
    params: GuardIdParams,
    responses: { 204: { description: "Unlocked" }, 404: problem("GUARD_NOT_FOUND") },
  },
  updateBloc: {
    operationId: "updateBloc",
    method: "PATCH",
    path: "/blocs/{number}",
    summary: "Change a Bloc's representative name and/or phone (used at once by the guards)",
    roles: ["supervisor"],
    feature: "004",
    params: BlocNumberParams,
    request: { json: UpdateBlocRequest },
    responses: {
      200: { description: "Updated Bloc", schema: Bloc },
      400: problem("PHONE_INVALID, VALIDATION_FAILED"),
    },
  },

  // 005 Offline sync (002's endpoints are reused unchanged)
  getQuarantinedItem: {
    operationId: "getQuarantinedItem",
    method: "GET",
    path: "/quarantined-items/{id}",
    summary: "Detail of an item quarantined at sync (resolution screen)",
    roles: ["supervisor"],
    feature: "005",
    params: QuarantinedItemIdParams,
    responses: {
      200: { description: "The quarantined item", schema: QuarantinedItemDetail },
      404: problem("QUARANTINED_ITEM_NOT_FOUND"),
    },
  },

  // 006 Exports of search results (supervisor)
  createExport: {
    operationId: "createExport",
    method: "POST",
    path: "/exports",
    summary: "Queue an export (CSV or PDF) of the visits a search matches",
    roles: ["supervisor"],
    feature: "006",
    request: { json: CreateExportRequest },
    responses: {
      202: { description: "Accepted: the job is queued", schema: ExportJob },
      400: problem("SEARCH_INVALID, VALIDATION_FAILED"),
      409: problem("EXPORT_QUEUE_FULL: 3 jobs already queued or running"),
    },
  },
  listExports: {
    operationId: "listExports",
    method: "GET",
    path: "/exports",
    summary: "Recent export jobs that have not expired, newest first",
    roles: ["supervisor"],
    feature: "006",
    responses: { 200: { description: "Jobs", schema: ExportJobList } },
  },
  getExport: {
    operationId: "getExport",
    method: "GET",
    path: "/exports/{exportId}",
    summary: "One export job: progress, then the download link when done",
    roles: ["supervisor"],
    feature: "006",
    params: ExportIdParams,
    responses: {
      200: { description: "The job", schema: ExportJob },
      404: problem("EXPORT_NOT_FOUND (also after expiry)"),
    },
  },
  deleteExport: {
    operationId: "deleteExport",
    method: "DELETE",
    path: "/exports/{exportId}",
    summary: "Cancel a running job, or delete a finished file (idempotent)",
    roles: ["supervisor"],
    feature: "006",
    params: ExportIdParams,
    responses: { 204: { description: "Cancelled or deleted" } },
  },
  getExportFile: {
    operationId: "getExportFile",
    method: "GET",
    path: "/export-files/{exportId}",
    summary: "The export file, authorised by a short-lived signature (no bearer token)",
    roles: ["signed-url"],
    feature: "006",
    params: ExportIdParams,
    query: ExportFileQuery,
    responses: {
      200: {
        description:
          "text/csv; charset=utf-8 (UTF-8 with BOM) or application/pdf, as attachment (Content-Disposition)",
        mediaType: "text/csv",
      },
      403: problem("SIGNATURE_INVALID or expired"),
      404: problem("EXPORT_NOT_FOUND (also after the job was deleted or expired)"),
    },
  },
} as const satisfies Record<string, RouteDef>;

export type OperationId = keyof typeof routes;

export const routeList: readonly RouteDef[] = Object.values(routes);

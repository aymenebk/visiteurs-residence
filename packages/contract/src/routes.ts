// The route table: one entry per endpoint. The permission table (permissions.ts), the generated
// OpenAPI document (openapi.ts) and the typed client (client.ts) are all derived from it.
import type { z } from "zod";

import { GuardLoginRequest, LoginResponse, SessionInfo, SupervisorLoginRequest } from "./auth";
import { BlocList } from "./blocs";
import { CallRequest } from "./calls";
import { Problem } from "./errors";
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

/** `anonymous` = no session needed (login routes); everything else needs a bearer token. */
export type RouteRole = "anonymous" | "guard" | "supervisor";

export interface RouteResponse {
  description: string;
  /** Success body; problem+json bodies are implied for error statuses (>= 400). */
  schema?: z.ZodType;
}

export interface RouteDef {
  operationId: string;
  method: "GET" | "POST";
  /** Relative to BASE_PATH. */
  path: string;
  summary: string;
  roles: readonly RouteRole[];
  feature: "001" | "002";
  request?: { json: z.ZodType } | { multipart: z.ZodType };
  responses: Readonly<Record<number, RouteResponse>>;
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
} as const satisfies Record<string, RouteDef>;

export type OperationId = keyof typeof routes;

export const routeList: readonly RouteDef[] = Object.values(routes);

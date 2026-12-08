// Permission table, deny by default (research 001 R-8; rbac-and-errors.md). Derived from the route
// table: the backend registers its role check from here, and a route missing from it must make the
// backend refuse to start. Later features only add routes; the generated RBAC test covers them.
import { routeList, type RouteDef, type RouteRole } from "./routes";

export type Permissions = Readonly<Record<string, readonly RouteRole[]>>;

/**
 * Contract paths write parameters as `{name}`; Fastify writes them as `:name`. Keys always use the
 * contract form, so `/vehicles/:vehicleId` and `/vehicles/{vehicleId}` find the same row.
 */
export function routeKey(method: string, path: string): string {
  return `${method.toUpperCase()} ${fromFastifyPath(path)}`;
}

/** `/vehicles/{vehicleId}` → `/vehicles/:vehicleId` (to register a route in Fastify). */
export function toFastifyPath(path: string): string {
  return path.replace(/\{(\w+)\}/g, ":$1");
}

/** `/vehicles/:vehicleId` → `/vehicles/{vehicleId}` (to look a Fastify route up in the table). */
export function fromFastifyPath(path: string): string {
  return path.replace(/:(\w+)/g, "{$1}");
}

/** "METHOD /path" (relative to BASE_PATH, contract form) → allowed roles. */
export const permissions: Permissions = Object.fromEntries(
  routeList.map((route) => [routeKey(route.method, route.path), route.roles]),
);

const routeByKey = new Map<string, RouteDef>(
  routeList.map((route) => [routeKey(route.method, route.path), route]),
);

/** The contract route for a method and path (contract or Fastify form), if any. */
export function findRoute(method: string, path: string): RouteDef | undefined {
  return routeByKey.get(routeKey(method, path));
}

/**
 * Whether a bearer-token role may call the route. `anonymous` routes are open to everyone;
 * `signed-url` routes accept no bearer token at all (the signature decides). Unknown routes: denied.
 */
export function isAllowed(role: RouteRole, method: string, path: string): boolean {
  const roles = permissions[routeKey(method, path)];
  if (!roles) return false;
  return roles.includes("anonymous") || roles.includes(role);
}

/** Whether the route stays reachable while a session is restricted by mustChangePassword (004). */
export function isAllowedWhenRestricted(method: string, path: string): boolean {
  return findRoute(method, path)?.allowedWhenRestricted === true;
}

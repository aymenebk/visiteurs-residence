// Permission table, deny by default (research 001 R-8; rbac-and-errors.md). Derived from the route
// table: the backend registers its role check from here, and a route missing from it must make the
// backend refuse to start. Later features only add routes; the generated RBAC test covers them.
import { routeList, type RouteRole } from "./routes";

export type Permissions = Readonly<Record<string, readonly RouteRole[]>>;

export function routeKey(method: string, path: string): string {
  return `${method.toUpperCase()} ${path}`;
}

/** "METHOD /path" (relative to BASE_PATH) → allowed roles. */
export const permissions: Permissions = Object.fromEntries(
  routeList.map((route) => [routeKey(route.method, route.path), route.roles]),
);

/** `anonymous` routes are open to everyone, signed in or not. Unknown routes are denied. */
export function isAllowed(role: RouteRole, method: string, path: string): boolean {
  const roles = permissions[routeKey(method, path)];
  if (!roles) return false;
  return roles.includes("anonymous") || roles.includes(role);
}

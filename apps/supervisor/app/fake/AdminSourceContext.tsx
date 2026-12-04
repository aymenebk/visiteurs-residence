import { createContext, useContext, useState, type ReactNode } from "react";
import { createFakeAdmin, type AdminSource } from "./admin";

const AdminSourceContext = createContext<AdminSource | null>(null);

/** Provides the data source of the admin screens (the mock or the backend later). */
export function AdminSourceProvider({
  source,
  children,
}: {
  source: AdminSource;
  children: ReactNode;
}) {
  return <AdminSourceContext.Provider value={source}>{children}</AdminSourceContext.Provider>;
}

/**
 * Without a provider, one fake source lives as long as the component that first asks for it, so
 * edits made on one admin screen show on the others (003:T005 style fake data, 004:T005).
 */
let sharedFake: AdminSource | undefined;
export function useAdminSource(): AdminSource {
  const provided = useContext(AdminSourceContext);
  const [fallback] = useState(() => (sharedFake ??= createFakeAdmin()));
  return provided ?? fallback;
}

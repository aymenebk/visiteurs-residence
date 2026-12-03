import { createContext, useContext, type ReactNode } from "react";
import { fakeSource, type MonitoringSource } from "./monitoring";

const MonitoringSourceContext = createContext<MonitoringSource>(fakeSource);

/** Provides the data source of the signed-in screens; defaults to the fake one (003:T005). */
export function MonitoringSourceProvider({
  source,
  children,
}: {
  source: MonitoringSource;
  children: ReactNode;
}) {
  return (
    <MonitoringSourceContext.Provider value={source}>{children}</MonitoringSourceContext.Provider>
  );
}

export function useMonitoringSource(): MonitoringSource {
  return useContext(MonitoringSourceContext);
}

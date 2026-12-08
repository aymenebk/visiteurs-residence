import { createContext, useContext, useState, type ReactNode } from "react";
import { createFakeQuarantine, type QuarantineSource } from "./quarantine";

const QuarantineSourceContext = createContext<QuarantineSource | null>(null);

/** Provides the data source of the quarantine detail screen (the contract mock or the backend). */
export function QuarantineSourceProvider({
  source,
  children,
}: {
  source: QuarantineSource;
  children: ReactNode;
}) {
  return (
    <QuarantineSourceContext.Provider value={source}>{children}</QuarantineSourceContext.Provider>
  );
}

/** Without a provider, one fake source lives as long as the component that first asks for it. */
export function useQuarantineSource(): QuarantineSource {
  const provided = useContext(QuarantineSourceContext);
  const [fallback] = useState(() => createFakeQuarantine());
  return provided ?? fallback;
}

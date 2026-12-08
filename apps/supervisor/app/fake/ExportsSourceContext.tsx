import { createContext, useContext, useState, type ReactNode } from "react";
import { createFakeExports, type ExportsSource } from "./exports";

const ExportsSourceContext = createContext<ExportsSource | null>(null);

/** Provides the data source of the export screen (the contract mock or the backend). */
export function ExportsSourceProvider({
  source,
  children,
}: {
  source: ExportsSource;
  children: ReactNode;
}) {
  return <ExportsSourceContext.Provider value={source}>{children}</ExportsSourceContext.Provider>;
}

/** Without a provider, one fake source lives as long as the component that first asks for it. */
export function useExportsSource(): ExportsSource {
  const provided = useContext(ExportsSourceContext);
  const [fallback] = useState(() => createFakeExports());
  return provided ?? fallback;
}

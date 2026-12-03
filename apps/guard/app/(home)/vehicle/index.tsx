import { useRouter } from "expo-router";

import { LookupScreen } from "../../../src/screens/LookupScreen";

// Lookup by typed plate (002:T023). The record route does the lookup once the plate is validated.
export default function LookupRoute() {
  const router = useRouter();
  return (
    <LookupScreen
      onSubmit={(plate) => router.push({ pathname: "/vehicle/[plate]", params: { plate } })}
    />
  );
}

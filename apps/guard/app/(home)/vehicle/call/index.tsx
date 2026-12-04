import { useFocusEffect, useRouter } from "expo-router";
import { useCallback } from "react";

import { useBlocs } from "../../../../src/calls/hooks";
import { BlocListScreen } from "../../../../src/screens/BlocListScreen";

// Bloc list (002:T024): call the representative of any Bloc. Fetched each time it is shown.
export default function BlocListRoute() {
  const router = useRouter();
  const { blocs, loading, message, reload } = useBlocs();
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  return (
    <BlocListScreen
      blocs={blocs}
      loading={loading}
      message={message}
      onRefresh={() => void reload()}
      onOpen={(bloc) =>
        router.push({ pathname: "/vehicle/call/[bloc]", params: { bloc: String(bloc) } })
      }
    />
  );
}

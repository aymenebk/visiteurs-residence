import { useFocusEffect, useRouter } from "expo-router";
import { useCallback } from "react";

import { PresentScreen } from "../../src/screens/PresentScreen";
import { usePresentVisits } from "../../src/vehicles/hooks";

// Vehicles present (002:T023), refreshed each time the screen is shown and by pulling down.
export default function PresentRoute() {
  const router = useRouter();
  const { data, dataFrom, loading, message, reload } = usePresentVisits();
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  return (
    <PresentScreen
      data={data}
      dataFrom={dataFrom}
      loading={loading}
      message={message}
      onRefresh={() => void reload()}
      onOpen={(plate) => router.push({ pathname: "/vehicle/[plate]", params: { plate } })}
    />
  );
}

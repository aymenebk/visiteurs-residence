/* global output, METRO_URL -- provided by the Maestro JavaScript runtime */
// Development-client link that opens the app on a given Metro server (`-e METRO_URL=http://<PC>:8081`).
// Needed on phones whose development launcher does not reopen the last server by itself.
output.metroLink =
  typeof METRO_URL !== "undefined" && METRO_URL
    ? "exp+suivi-visiteurs://expo-development-client/?url=" + encodeURIComponent(METRO_URL)
    : "";

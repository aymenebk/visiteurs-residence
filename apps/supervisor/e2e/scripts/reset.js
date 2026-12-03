/* global http, MOCK_URL, API -- provided by the Maestro JavaScript runtime */
// Puts the contract mock back to its quickstart scenarios (g01, g02 at 4 failures, glocked).
// Runs on the computer, so the mock is reached at localhost (the app itself uses 10.0.2.2).
// With `-e API=real` the backend has no mock controls: nothing to reset (re-seed it by hand).
if (typeof API !== "undefined" && API === "real") {
  console.log("API=real: skipping the mock reset");
} else {
  runReset();
}

function runReset() {
  const base = typeof MOCK_URL !== "undefined" ? MOCK_URL : "http://localhost:4010";
  const res = http.post(base + "/v1/__mock/reset", { body: "" });
  if (res.status !== 204)
    throw new Error("Mock reset failed: " + res.status + " (is `npm run mock` running?)");
}

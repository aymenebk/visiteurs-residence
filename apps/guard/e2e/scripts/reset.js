/* global http, MOCK_URL -- provided by the Maestro JavaScript runtime */
// Puts the contract mock back to its quickstart scenarios (g01, g02 at 4 failures, glocked).
// Runs on the computer, so the mock is reached at localhost (the app itself uses 10.0.2.2).
const base = typeof MOCK_URL !== "undefined" ? MOCK_URL : "http://localhost:4010";
const res = http.post(base + "/v1/__mock/reset", { body: "" });
if (res.status !== 204)
  throw new Error("Mock reset failed: " + res.status + " (is `npm run mock` running?)");

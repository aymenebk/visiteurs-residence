/* global http, MOCK_URL -- provided by the Maestro JavaScript runtime */
// Ends g01's sessions on the mock, as a password change would (feature 004).
const base = typeof MOCK_URL !== "undefined" ? MOCK_URL : "http://localhost:4010";
const res = http.post(base + "/v1/__mock/revoke?guard=g01", { body: "" });
if (res.status !== 200) throw new Error("Mock revoke failed: " + res.status);

/* global http, MOCK_URL, API_URL, NEW_PHONE -- provided by the Maestro JavaScript runtime */
// Plays the Responsable (feature 004): changes Bloc 05's representative number on the mock, as the
// admin screen does (PATCH /v1/blocs/5). Runs on the computer, like the other scripts.
// The API: the mock by default; on the real backend `-e API_URL=http://localhost:3000` (MOCK_URL is
// then the real-control server, which only has the test controls).
const base =
  typeof API_URL !== "undefined" && API_URL
    ? API_URL
    : typeof MOCK_URL !== "undefined"
      ? MOCK_URL
      : "http://localhost:4010";
const json = { "Content-Type": "application/json" };
const login = http.post(base + "/v1/auth/supervisor/login", {
  headers: json,
  body: JSON.stringify({
    password: "Responsable01",
    deviceId: "6f1c2a4e-1b2c-4d3e-8f90-123456789abd",
  }),
});
if (login.status !== 200) throw new Error("Supervisor login failed: " + login.status);
const token = JSON.parse(login.body).token;
// Maestro's `http` has no `patch` shortcut: `request` takes the method.
const res = http.request(base + "/v1/blocs/5", {
  method: "PATCH",
  headers: Object.assign({ Authorization: "Bearer " + token }, json),
  body: JSON.stringify({ representativePhone: NEW_PHONE }),
});
if (res.status !== 200) throw new Error("Bloc change failed: " + res.status + " " + res.body);

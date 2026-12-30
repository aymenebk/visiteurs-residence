/* global http, MOCK_URL, DOWN -- provided by the Maestro JavaScript runtime */
// Cuts the mock with the phone's network: over `adb reverse` the server stays reachable in airplane
// mode. The real backend's controls have no such switch (404): the phone alone is offline there.
const base = typeof MOCK_URL !== "undefined" ? MOCK_URL : "http://localhost:4010";
const res = http.post(base + "/v1/__mock/network?down=" + DOWN, { body: "" });
if (res.status !== 200 && res.status !== 404) throw new Error("Network switch: " + res.status);

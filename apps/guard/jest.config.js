/* global module, require -- CommonJS config file read by Jest */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS file read by Jest
const expoPreset = require("jest-expo/android/jest-preset");

/** @type {import('jest').Config} */
module.exports = {
  preset: "jest-expo/android",
  testMatch: ["<rootDir>/tests/**/*.test.{ts,tsx}"],
  // The in-process contract mock (tests/support/mockApi.ts) pulls `cookie`, published as ESM only.
  transformIgnorePatterns: expoPreset.transformIgnorePatterns.map((pattern) =>
    pattern.replace("/node_modules/(?!(", "/node_modules/(?!(cookie|"),
  ),
};

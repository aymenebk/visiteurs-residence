/* global module -- CommonJS config file read by Jest */
/** @type {import('jest').Config} */
module.exports = {
  preset: "jest-expo/android",
  testMatch: ["<rootDir>/tests/**/*.test.{ts,tsx}"],
};

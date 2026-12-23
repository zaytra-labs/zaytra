/** @type {import("jest").Config} */
const config = {
  preset: "ts-jest/presets/default-esm",
  testEnvironment: "node",
  reporters: ["default", "<rootDir>/../../scripts/test-results/jest.mjs"],
  roots: ["<rootDir>/src"],
  // Shared fixtures live next to the suites but are not suites themselves.
  testPathIgnorePatterns: ["/node_modules/", "/__tests__/support/"],
  extensionsToTreatAsEsm: [".ts"],
  transform: {
    "^.+\\.ts$": [
      "ts-jest",
      {
        tsconfig: "tsconfig.json",
        useESM: true,
      },
    ],
  },
  moduleNameMapper: {
    "^@src/(.*)\\.js$": "<rootDir>/src/$1",
    "^(\\.{1,2}/.*)\\.js$": "$1",
  },
};

export default config;

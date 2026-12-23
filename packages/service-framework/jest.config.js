/** @type {import('jest').Config} */
const config = {
  preset: "ts-jest/presets/default-esm",
  testEnvironment: "node",
  reporters: ["default", "<rootDir>/../../scripts/test-results/jest.mjs"],
  roots: ["<rootDir>/src"],
  testMatch: ["**/*.test.ts"],
  extensionsToTreatAsEsm: [".ts", ".tsx"],
  collectCoverageFrom: ["<rootDir>/src/**/*.ts", "!<rootDir>/src/**/__tests__/*"],
  transform: {
    "^.+\\.tsx?$": [
      "ts-jest",
      {
        tsconfig: "tsconfig.json",
        useESM: true,
      },
    ],
  },
  moduleNameMapper: {
    "^(\\.{1,2}/.*)\\.js$": "$1",
    // `light-my-request` (Fastify `inject`) requires the ESM-only `cookie` 2, which the Jest module
    // registry cannot load with `require`; the API used by it is the same in the CommonJS `cookie` 1.
    "^cookie$": "cookie-cjs",
  },
};

export default config;

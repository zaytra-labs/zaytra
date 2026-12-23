export default {
  preset: "ts-jest/presets/default-esm",
  testEnvironment: "jsdom",
  reporters: ["default", "<rootDir>/../../scripts/test-results/jest.mjs"],
  roots: ["<rootDir>/src"],
  extensionsToTreatAsEsm: [".ts"],
  transform: { "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.json", useESM: true }] },
  moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" },
};

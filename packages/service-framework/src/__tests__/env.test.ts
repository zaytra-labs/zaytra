import { describe, expect, it } from "@jest/globals";
import { EnvValidationError, env, resolveServiceEnv } from "../env.js";

describe("resolveServiceEnv", () => {
  it("reports every missing required variable at once", () => {
    expect(() =>
      resolveServiceEnv(
        "demo",
        { FIRST: env.secret({ required: true }), SECOND: env.string({ required: true }) },
        { environment: "production", roles: ["api"], source: {} },
      ),
    ).toThrow(new EnvValidationError("demo", ["FIRST is required", "SECOND is required"]));
  });

  it("uses devDefault only outside live environments", () => {
    const specs = { KEY: env.secret({ required: true, devDefault: "dev-key" }) };
    expect(
      resolveServiceEnv("demo", specs, { environment: "development", roles: [], source: {} }),
    ).toEqual({ KEY: "dev-key" });
    expect(() =>
      resolveServiceEnv("demo", specs, { environment: "production", roles: [], source: {} }),
    ).toThrow(EnvValidationError);
  });

  it("requires a variable only in the listed environments and roles", () => {
    const specs = {
      KEY: env.secret({ required: { environments: ["live"], roles: ["worker"] } }),
    };
    expect(
      resolveServiceEnv("demo", specs, { environment: "production", roles: ["api"], source: {} }),
    ).toEqual({ KEY: undefined });
    expect(() =>
      resolveServiceEnv("demo", specs, {
        environment: "production",
        roles: ["worker"],
        source: {},
      }),
    ).toThrow("KEY is required");
  });

  it("checks the minimum length of a set value", () => {
    expect(() =>
      resolveServiceEnv(
        "demo",
        { KEY: env.secret({ minLength: 8 }) },
        { environment: "development", roles: [], source: { KEY: "short" } },
      ),
    ).toThrow("KEY must contain at least 8 characters");
  });
});

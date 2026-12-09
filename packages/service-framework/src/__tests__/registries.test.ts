import { describe, expect, it, jest } from "@jest/globals";
import { z } from "zod";
import { registerPlatformContributions, type ContributionRegistry } from "../registries.js";

const declaration = (service: string, contributions: Record<string, unknown>) =>
  ({ service, roles: [], groups: [], workflows: [], queues: [], contributions }) as never;

describe("registerPlatformContributions", () => {
  it("passes every service contribution to its registry in declaration order", () => {
    const register = jest.fn();
    const registries = [
      { key: "auditedEvents", schema: z.array(z.string()), register },
    ] as ContributionRegistry[];
    registerPlatformContributions(
      [declaration("a", { auditedEvents: ["a.x"] }), declaration("b", { auditedEvents: ["b.y"] })],
      registries,
    );
    expect(register).toHaveBeenCalledWith([
      { service: "a", value: ["a.x"] },
      { service: "b", value: ["b.y"] },
    ]);
  });

  it("rejects an unknown registry", () => {
    expect(() =>
      registerPlatformContributions([declaration("a", { unknownThing: [] })], []),
    ).toThrow("Service a contributes to unknown registry unknownThing");
  });

  it("rejects a contribution of the wrong shape", () => {
    const registries = [
      { key: "auditedEvents", schema: z.array(z.string()) },
    ] as ContributionRegistry[];
    expect(() =>
      registerPlatformContributions([declaration("a", { auditedEvents: [1] })], registries),
    ).toThrow("Service a has an invalid auditedEvents contribution");
  });
});

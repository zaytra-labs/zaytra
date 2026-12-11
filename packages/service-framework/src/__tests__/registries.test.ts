import { describe, expect, it, jest } from "@jest/globals";
import { z } from "zod";
import { decodeGlobalIdByType, encodeGlobalIdByType } from "@zaytra/graphql-global-id";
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

  it("SC-a7n7: registers the Global ID types every service declares", () => {
    registerPlatformContributions([
      declaration("monitoring", { globalIdTypes: { Monitor: 1200 } }),
    ]);
    const id = "0192f6c4-7d1e-7a4b-9c3d-5e6f7a8b9c0d";
    const type = "Monitor" as never;
    expect(decodeGlobalIdByType(encodeGlobalIdByType(id, type), type)).toBe(id);
    expect(() =>
      registerPlatformContributions([
        declaration("monitoring", { globalIdTypes: { Monitor: "x" } }),
      ]),
    ).toThrow("Service monitoring has an invalid globalIdTypes contribution");
  });

  it("SC-a7p1: rejects a Global ID type declared twice and names the services", () => {
    expect(() =>
      registerPlatformContributions([
        declaration("monitoring", { globalIdTypes: { Monitor: 1200 } }),
        declaration("alerts", { globalIdTypes: { Monitor: 1200 } }),
      ]),
    ).toThrow("Services monitoring and alerts both declare Global ID type Monitor");
  });

  it("SC-a7p1: names the service whose Global ID code is reserved or taken", () => {
    expect(() =>
      registerPlatformContributions([declaration("billing", { globalIdTypes: { Invoice: 31 } })]),
    ).toThrow(
      "Service billing has an invalid globalIdTypes contribution: Global ID type code 31 is reserved for the platform",
    );
    expect(() =>
      registerPlatformContributions([declaration("billing", { globalIdTypes: { Invoice: 1200 } })]),
    ).toThrow(
      "Service billing has an invalid globalIdTypes contribution: Invalid or duplicate Global ID type code: 1200",
    );
  });
});

import { describe, expect, it } from "@jest/globals";
import { capabilityRouteRevision } from "./AppCapabilityRepository.js";

describe("capabilityRouteRevision", () => {
  const route = {
    capabilityRouteId: "route-1",
    appCode: "mailer",
    appVersion: "1.0.0",
    capability: "notifications",
    operation: "deliver",
    targetAction: "deliver",
  };

  it("is stable for an unchanged route contract", () => {
    expect(capabilityRouteRevision(route)).toBe(capabilityRouteRevision({ ...route }));
  });

  it("changes with the App version or target action", () => {
    expect(
      capabilityRouteRevision({
        ...route,
        appVersion: "1.1.0",
      }),
    ).not.toBe(capabilityRouteRevision(route));
    expect(
      capabilityRouteRevision({
        ...route,
        targetAction: "deliverV2",
      }),
    ).not.toBe(capabilityRouteRevision(route));
  });
});

import { describe, expect, it } from "@jest/globals";
import type { AppManifest } from "@zaytra/app-sdk";
import { assertAppOutboundContractAllowed } from "./AppManifestContracts.js";

describe("Exact outbound permissions of an App", () => {
  const manifest = {
    code: "mailer",
    permissions: ["notifications.reportDeliveryEvent"],
  } as AppManifest;
  it("allows only a contract that is both declared and granted", () => {
    expect(() =>
      assertAppOutboundContractAllowed(
        manifest,
        "notifications.reportDeliveryEvent",
        manifest.permissions,
      ),
    ).not.toThrow();
    expect(() =>
      assertAppOutboundContractAllowed(
        manifest,
        "notifications.deleteTemplate",
        manifest.permissions,
      ),
    ).toThrow();
    expect(() =>
      assertAppOutboundContractAllowed(manifest, "notifications.reportDeliveryEvent", [
        "notifications",
      ]),
    ).toThrow();
  });
  it("does not widen a service permission to all actions of the service", () => {
    expect(() =>
      assertAppOutboundContractAllowed(
        { ...manifest, permissions: ["notifications"] },
        "notifications.deleteTemplate",
        ["notifications"],
      ),
    ).toThrow();
  });
});

import { describe, expect, it } from "vitest";
import type { AdminExtensionDescriptor } from "zaytra/admin";
import { acceptDescriptors, versionedManifestUrl } from "./descriptors";

const descriptor: AdminExtensionDescriptor = {
  key: "service:billing",
  owner: { kind: "service", code: "billing" },
  module: "billing",
  installationId: null,
  displayName: "Billing",
  description: "",
  icon: null,
  version: "abcdef123456",
  sdkVersionRange: "^3.0.0",
  remote: {
    name: "zaytra_service_billing",
    manifestUrl: "/_zaytra/admin/modules/billing/mf-manifest.json",
    contentHash: "a".repeat(64),
  },
  page: { module: "./page", defaultPath: null },
  navigation: [],
  modals: [],
  slots: [
    {
      id: "tab",
      slot: "project.settings.tabs",
      module: "./tab",
      label: "Billing",
      order: 100,
      requiredScopes: [],
      providerCodes: [],
    },
  ],
  grantedScopes: [],
  locales: [],
};

describe("acceptDescriptors", () => {
  it("accepts a compatible descriptor", () => {
    expect(acceptDescriptors([descriptor])).toEqual({ accepted: [descriptor], rejected: [] });
  });

  it("rejects an unsupported SDK range", () => {
    const { accepted, rejected } = acceptDescriptors([
      { ...descriptor, sdkVersionRange: "^2.0.0" },
    ]);
    expect(accepted).toEqual([]);
    expect(rejected[0]?.reason).toContain("^2.0.0");
  });

  it("rejects an external remote with a malformed contentHash", () => {
    const { rejected } = acceptDescriptors([
      { ...descriptor, remote: { ...descriptor.remote, contentHash: "local" } },
    ]);
    expect(rejected[0]?.reason).toContain("contentHash");
  });

  it("keeps local remotes of built-in modules", () => {
    const local = {
      ...descriptor,
      remote: { name: "zaytra_app_smtp", manifestUrl: "local:smtp", contentHash: "local" },
    };
    expect(acceptDescriptors([local]).accepted).toEqual([local]);
  });

  it("rejects slots unknown to the shell and duplicate keys", () => {
    const { accepted, rejected } = acceptDescriptors([
      descriptor,
      descriptor,
      {
        ...descriptor,
        key: "service:other",
        slots: [{ ...descriptor.slots[0]!, slot: "order.details.tabs" }],
      },
    ]);
    expect(accepted).toEqual([descriptor]);
    expect(rejected.map(({ reason }) => reason)).toEqual([
      "duplicate key",
      "slot order.details.tabs is not declared by the shell",
    ]);
  });
});

describe("versionedManifestUrl", () => {
  it("adds contentHash to the manifest URL so a new build is not served from the cache", () => {
    const hash = "b".repeat(64);
    expect(
      versionedManifestUrl(
        { manifestUrl: "/_zaytra/admin/modules/billing/mf-manifest.json", contentHash: hash },
        "https://admin.example.com",
      ),
    ).toBe(`https://admin.example.com/_zaytra/admin/modules/billing/mf-manifest.json?v=${hash}`);
    expect(
      versionedManifestUrl(
        {
          manifestUrl: "https://cdn.example.com/billing/mf-manifest.json?v=old",
          contentHash: hash,
        },
        "https://admin.example.com",
      ),
    ).toBe(`https://cdn.example.com/billing/mf-manifest.json?v=${hash}`);
  });
});

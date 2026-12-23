import { describe, expect, it } from "vitest";
import type { AdminExtensionDescriptor } from "zaytra/admin";
import { acceptDescriptors, versionedManifestUrl } from "./descriptors";
import { localAdminRemote } from "@zaytra/admin-contract/descriptor";

const descriptor: AdminExtensionDescriptor = {
  scope: "project",
  key: "service:billing",
  owner: { kind: "service", code: "billing" },
  module: "billing",
  installationId: null,
  displayName: "Billing",
  description: "",
  icon: null,
  version: "abcdef123456",
  sdkVersionRange: "^4.0.0",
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

it("SC-x4sh isolates service surfaces even with the same remote and module key", () => {
  const forSlot = (scope: "organization" | "operator", slot: string): AdminExtensionDescriptor => ({
    ...descriptor,
    scope,
    page: null,
    slots: [{ ...descriptor.slots[0]!, slot }],
  });
  const workspace = forSlot("organization", "workspace.organization.tabs");
  const operator = forSlot("operator", "platform.navigation");
  expect(acceptDescriptors([workspace, operator])).toMatchObject({ accepted: [] });
  expect(acceptDescriptors([operator, workspace], "organization").accepted).toEqual([workspace]);
  expect(
    acceptDescriptors([{ ...workspace, owner: { kind: "app", code: "billing" } }], "organization")
      .accepted,
  ).toEqual([]);
  expect(
    acceptDescriptors([{ ...workspace, page: descriptor.page }], "organization").accepted,
  ).toEqual([]);
  expect(
    acceptDescriptors([forSlot("organization", "project.settings.tabs")], "organization").accepted,
  ).toEqual([]);
  expect(acceptDescriptors([], "organization")).toEqual({ accepted: [], rejected: [] });
});

it("SC-axo1 accepts on the Ops host only operator modules built into the shell", () => {
  const operator: AdminExtensionDescriptor = {
    ...descriptor,
    scope: "operator",
    owner: { kind: "service", code: "billing" },
    page: null,
    navigation: [],
    modals: [],
    installationId: null,
    slots: [{ ...descriptor.slots[0]!, slot: "platform.organization.tabs" }],
  };
  const local = { ...operator, remote: localAdminRemote(operator.owner, "billing") };
  expect(acceptDescriptors([operator], "operator").accepted).toEqual([]);
  expect(acceptDescriptors([local], "operator").accepted).toEqual([local]);
});

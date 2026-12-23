import { describe, expect, it, jest } from "@jest/globals";
import {
  AdminExtensionDefinitionSchema,
  type AdminExtensionDefinitionInput,
} from "@zaytra/admin-contract";
import {
  buildAdminExtensionCatalog,
  resolveAdminExtensions,
  type AdminExtensionAccess,
  type AdminExtensionSources,
  type BuiltAdminExtensionSource,
} from "./AdminExtensionCatalog.js";

const HASH = "ab".repeat(32);

const definition = (input: Partial<AdminExtensionDefinitionInput> = {}) =>
  AdminExtensionDefinitionSchema.parse({ displayName: "Module", ...input });

const built = (
  owner: BuiltAdminExtensionSource["owner"],
  module: string,
  input: Partial<AdminExtensionDefinitionInput> = {},
): BuiltAdminExtensionSource => ({
  module,
  owner,
  remote: { manifestUrl: `/_zaytra/admin/modules/${module}/mf-manifest.json`, contentHash: HASH },
  locales: ["en"],
  extension: definition(input),
});

function sources(overrides: Partial<AdminExtensionSources> = {}): AdminExtensionSources {
  return {
    contributions: [],
    apps: [],
    built: [],
    units: {
      services: new Map([
        ["project", { origin: "platform" }],
        ["billing", { origin: "project" }],
        ["analytics", { origin: "project" }],
      ]),
      apps: new Map([
        ["zaytra-smtp", { origin: "platform" }],
        ["crm", { origin: "project" }],
      ]),
    },
    configuredServices: new Set(["project", "billing", "analytics"]),
    isKnownPermission: ({ resource }) => resource.startsWith("project."),
    warn: jest.fn(),
    ...overrides,
  };
}

describe("buildAdminExtensionCatalog", () => {
  it("SC-aex1: a service module in both contributions.adminUi and extensions.json is a startup error", () => {
    expect(() =>
      buildAdminExtensionCatalog(
        sources({
          built: [built({ kind: "service", code: "billing" }, "billing")],
          contributions: [
            {
              service: "billing",
              value: [
                {
                  module: "billing",
                  extension: { displayName: "Billing" },
                  remote: { manifestUrl: "/billing/mf-manifest.json", contentHash: HASH },
                },
              ],
            },
          ],
        }),
      ),
    ).toThrow(/"billing" is defined both by .*extensions\.json.* and by contributions\.adminUi/);
  });

  it("SC-aex1: an App with an admin field and a built module is a startup error", () => {
    expect(() =>
      buildAdminExtensionCatalog(
        sources({
          apps: [{ code: "zaytra-smtp", version: "1.0.0", admin: definition() }],
          built: [built({ kind: "app", code: "zaytra-smtp" }, "zaytra-smtp")],
        }),
      ),
    ).toThrow(/defined both by/);
  });

  it("SC-aex1: a project App with an admin field and a built module is a startup error", () => {
    expect(() =>
      buildAdminExtensionCatalog(
        sources({
          apps: [{ code: "crm", version: "1.0.0", admin: definition() }],
          built: [built({ kind: "app", code: "crm" }, "crm")],
        }),
      ),
    ).toThrow(/"crm" is defined both by .*extensions\.json.* and by the manifest of App "crm"/);
  });

  it("SC-aex1: a service module named after an App is a startup error", () => {
    expect(() =>
      buildAdminExtensionCatalog(
        sources({
          apps: [{ code: "crm", version: "1.0.0" }],
          built: [
            built({ kind: "app", code: "crm" }, "crm"),
            built({ kind: "service", code: "billing" }, "crm"),
          ],
        }),
      ),
    ).toThrow(/Admin module "crm" is defined both by/);
  });

  it("SC-aex2: a built module of an unregistered owner is a startup error", () => {
    expect(() =>
      buildAdminExtensionCatalog(sources({ built: [built({ kind: "app", code: "erp" }, "erp")] })),
    ).toThrow(/App "erp" .*not registered/);
    expect(() =>
      buildAdminExtensionCatalog(
        sources({ built: [built({ kind: "service", code: "erp" }, "erp")] }),
      ),
    ).toThrow(/service "erp", which is not registered/);
  });

  it("skips modules of an unconfigured service and a disabled App", () => {
    const warn = jest.fn();
    const catalog = buildAdminExtensionCatalog(
      sources({
        warn,
        configuredServices: new Set(["project"]),
        built: [
          built({ kind: "service", code: "billing" }, "billing"),
          built({ kind: "app", code: "crm" }, "crm"),
        ],
      }),
    );
    expect(catalog).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("SC-aex3: embedded UI of a project unit is skipped with a warning", () => {
    const warn = jest.fn();
    const catalog = buildAdminExtensionCatalog(
      sources({
        warn,
        apps: [{ code: "crm", version: "1.0.0", admin: definition() }],
        contributions: [
          { service: "billing", value: [{ module: "billing", extension: { displayName: "B" } }] },
        ],
      }),
    );
    expect(catalog).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('App "crm"'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('service "billing"'));
  });

  it("SC-aex4: built-in platform modules get a local: remote", () => {
    const catalog = buildAdminExtensionCatalog(
      sources({
        apps: [
          {
            code: "zaytra-smtp",
            version: "1.0.0",
            icon: { url: "/app-icons/mailer.svg", alt: "Mailer" },
            admin: definition({ page: { module: "./Page", defaultPath: "connections" } }),
          },
        ],
        contributions: [
          {
            service: "project",
            value: [{ module: "project-tools", extension: { displayName: "Tools" } }],
          },
        ],
      }),
    );
    expect(
      catalog.map(({ key, remote, version, locales }) => ({ key, remote, version, locales })),
    ).toEqual([
      {
        key: "app:zaytra-smtp",
        remote: {
          name: "zaytra_app_zaytra_smtp",
          manifestUrl: "local:zaytra-smtp",
          contentHash: "local",
        },
        version: "1.0.0",
        locales: [],
      },
      {
        key: "service:project-tools",
        remote: {
          name: "zaytra_service_project_tools",
          manifestUrl: "local:project-tools",
          contentHash: "local",
        },
        version: "local",
        locales: [],
      },
    ]);
    expect(catalog[0]?.icon).toEqual({ url: "/app-icons/mailer.svg", alt: "Mailer" });
    expect(catalog[0]?.page).toEqual({ module: "./Page", defaultPath: "connections" });
  });

  it("a built service module gets its remote from extensions.json and a version from contentHash", () => {
    const [entry] = buildAdminExtensionCatalog(
      sources({ built: [built({ kind: "service", code: "billing" }, "invoices")] }),
    );
    expect(entry).toMatchObject({
      key: "service:invoices",
      owner: { kind: "service", code: "billing" },
      version: HASH.slice(0, 12),
      locales: ["en"],
      remote: {
        name: "zaytra_service_invoices",
        manifestUrl: "/_zaytra/admin/modules/invoices/mf-manifest.json",
        contentHash: HASH,
      },
    });
  });

  it("SC-aex5: an invalid description in contributions.adminUi is a startup error", () => {
    expect(() =>
      buildAdminExtensionCatalog(
        sources({
          contributions: [
            {
              service: "project",
              value: [
                {
                  module: "project-tools",
                  extension: {
                    displayName: "Tools",
                    slots: [{ id: "x", slot: "project.overview.unknown", module: "./x" }],
                  },
                },
              ],
            },
          ],
        }),
      ),
    ).toThrow(/contributions\.adminUi\[0\] of service "project".*project\.overview\.unknown/);
  });

  it("SC-aex5: an unknown RBAC permission is a startup error", () => {
    expect(() =>
      buildAdminExtensionCatalog(
        sources({
          built: [
            built({ kind: "service", code: "billing" }, "billing", {
              requiredPermissions: [{ resource: "org.unknown", action: "read" }],
            }),
          ],
        }),
      ),
    ).toThrow(/unknown RBAC permission org\.unknown:read/);
  });

  it("SC-aex9: the catalog is sorted by key", () => {
    const catalog = buildAdminExtensionCatalog(
      sources({
        apps: [{ code: "crm", version: "2.0.0" }],
        built: [
          built({ kind: "service", code: "billing" }, "billing"),
          built({ kind: "app", code: "crm" }, "crm"),
          built({ kind: "service", code: "analytics" }, "analytics"),
        ],
      }),
    );
    expect(catalog.map(({ key }) => key)).toEqual([
      "app:crm",
      "service:analytics",
      "service:billing",
    ]);
  });
});

describe("resolveAdminExtensions", () => {
  const catalog = buildAdminExtensionCatalog(
    sources({
      apps: [{ code: "crm", version: "2.0.0" }],
      built: [
        built({ kind: "service", code: "billing" }, "billing", {
          requiredPermissions: [
            { resource: "project.profile", action: "read" },
            { resource: "project.settings", action: "write" },
          ],
        }),
        built({ kind: "service", code: "analytics" }, "analytics"),
        built({ kind: "app", code: "crm" }, "crm", {
          requiredPermissions: [{ resource: "project.profile", action: "read" }],
        }),
      ],
    }),
  );

  const access = (overrides: Partial<AdminExtensionAccess> = {}): AdminExtensionAccess => ({
    authorize: async () => true,
    installation: async () => ({
      id: "installation-1",
      status: "ACTIVE",
      installedVersion: "2.1.0",
      grantedScopes: ["notifications.read", "contacts.read"],
    }),
    ...overrides,
  });

  it("SC-aex6: a service extension is hidden if a single permission is missing", async () => {
    const authorize = jest.fn(
      async ({ resource }: { resource: string }) => resource === "project.profile",
    );
    const result = await resolveAdminExtensions(catalog, access({ authorize }));
    expect(result.map(({ key }) => key)).toEqual(["app:crm", "service:analytics"]);
    // Each permission is checked once per request.
    expect(authorize).toHaveBeenCalledTimes(2);
  });

  it("SC-aex7: an App extension is hidden without an active installation", async () => {
    for (const installation of [
      null,
      { id: "i", status: "SUSPENDED", installedVersion: "2.1.0", grantedScopes: [] },
    ]) {
      const result = await resolveAdminExtensions(
        catalog,
        access({ installation: async () => installation }),
      );
      expect(result.map(({ key }) => key)).toEqual(["service:analytics", "service:billing"]);
    }
  });

  it("SC-aex8: an App descriptor carries the installation, version and sorted scopes", async () => {
    const [crm, analytics] = await resolveAdminExtensions(catalog, access());
    expect(crm).toMatchObject({
      key: "app:crm",
      installationId: "installation-1",
      version: "2.1.0",
      grantedScopes: ["contacts.read", "notifications.read"],
    });
    expect(crm).not.toHaveProperty("requiredPermissions");
    expect(analytics).toMatchObject({
      key: "service:analytics",
      installationId: null,
      grantedScopes: [],
      version: HASH.slice(0, 12),
    });
  });
});

describe("organization and operator surfaces", () => {
  const slots: AdminExtensionDefinitionInput["slots"] = [
    {
      id: "plan",
      slot: "workspace.organization.tabs",
      module: "./plan",
      label: "Plan",
      requiredPermissions: [{ resource: "org.billing", action: "read" }],
    },
    { id: "owner", slot: "workspace.organization.sections", module: "./owner", ownerOnly: true },
    {
      id: "overview",
      slot: "platform.overview.widgets",
      module: "./overview",
      requiredCapabilities: ["billing.accounts:read"],
    },
    {
      id: "sync",
      slot: "platform.organization.tabs",
      module: "./sync",
      label: "Sync",
      requiredCapabilities: ["billing.accounts:read", "billing.accounts:sync"],
    },
  ];
  const module = built({ kind: "service", code: "billing" }, "billing", { slots });
  const options = sources({
    built: [module],
    isKnownPermission: (p) => p.resource === "org.billing" && p.action === "read",
    ownsCapability: (service, key) => service === "billing" && key.startsWith("billing.accounts:"),
  });
  const catalog = buildAdminExtensionCatalog(options);
  const none: AdminExtensionAccess = {
    authorize: async () => false,
    installation: async () => {
      throw Error("Non-project discovery must not read installations");
    },
  };
  it("SC-x4ws exposes only authorized slots without a project and hides an absent module", async () => {
    expect(await resolveAdminExtensions(catalog, none)).toEqual([]);
    expect(await resolveAdminExtensions(catalog, { ...none, scope: "organization" })).toEqual([]);
    expect(
      await resolveAdminExtensions(catalog, { ...none, scope: "organization", isOwner: true }),
    ).toMatchObject([
      {
        scope: "organization",
        slots: [{ id: "owner" }],
        page: null,
        installationId: null,
        grantedScopes: [],
      },
    ]);
    const visible = await resolveAdminExtensions(catalog, {
      ...none,
      scope: "organization",
      authorize: async () => true,
    });
    expect(visible).toMatchObject([{ scope: "organization", slots: [{ id: "plan" }] }]);
    expect(visible[0]!.slots[0]).not.toHaveProperty("requiredPermissions");
    const empty = buildAdminExtensionCatalog({ ...options, configuredServices: new Set() });
    expect(
      await resolveAdminExtensions(empty, { ...none, scope: "organization", isOwner: true }),
    ).toEqual([]);
    expect(
      await resolveAdminExtensions(empty, {
        ...none,
        scope: "operator",
        capabilities: ["billing.accounts:read"],
      }),
    ).toEqual([]);
  });
  it("SC-x4op independently filters operator slots by all declared capabilities", async () => {
    const operator = {
      ...none,
      scope: "operator" as const,
      authorize: async () => {
        throw Error("Unexpected tenant lookup");
      },
    };
    expect(await resolveAdminExtensions(catalog, operator)).toEqual([]);
    const read = await resolveAdminExtensions(catalog, {
      ...operator,
      capabilities: ["billing.accounts:read"],
    });
    expect(read).toMatchObject([
      { scope: "operator", slots: [{ id: "overview" }], page: null, navigation: [], modals: [] },
    ]);
    expect(read[0]!.slots[0]).not.toHaveProperty("requiredCapabilities");
    expect(
      await resolveAdminExtensions(catalog, {
        ...operator,
        capabilities: ["billing.accounts:read", "billing.accounts:sync"],
      }),
    ).toMatchObject([{ scope: "operator", slots: [{ id: "overview" }, { id: "sync" }] }]);
    expect(() => buildAdminExtensionCatalog({ ...options, ownsCapability: () => false })).toThrow(
      /Unknown operator capability/,
    );
    expect(() =>
      buildAdminExtensionCatalog({ ...options, isKnownPermission: () => false }),
    ).toThrow(/unknown RBAC permission/);
  });
});

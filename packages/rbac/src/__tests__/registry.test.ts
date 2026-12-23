import { beforeAll, describe, expect, it } from "@jest/globals";
import {
  createRbacCatalog,
  snapshotRbacCatalog,
  findResource,
  getActionsForResource,
  registerRbacContribution,
  roleGrants,
  validateAuthorizeInput,
} from "../index.js";

describe("RBAC registry", () => {
  const projectId = "00000000-0000-4000-8000-000000000000";

  beforeAll(() => {
    registerRbacContribution("invoices", {
      resources: { "project.invoices": { displayName: "Invoices", description: "Invoices" } },
      roleGrants: { project: { viewer: [{ resource: "project.invoices", action: "read" }] } },
    });
  });

  it("adds contributed resources with the unified actions", () => {
    expect(findResource("project.invoices")?.displayName).toBe("Invoices");
    expect(getActionsForResource("project.invoices" as never)).toEqual(["read", "write", "admin"]);
    expect(
      validateAuthorizeInput({
        domain: `project:${projectId}`,
        resource: "project.invoices",
        action: "read",
      }).success,
    ).toBe(true);
  });

  it("adds contributed grants to built-in roles", () => {
    expect(roleGrants("project").get("viewer")).toContainEqual({
      resource: "project.invoices",
      action: "read",
    });
  });

  it("ignores a repeated contribution and rejects conflicts", () => {
    expect(() =>
      registerRbacContribution("invoices", {
        resources: { "project.invoices": { displayName: "", description: "" } },
      }),
    ).not.toThrow();
    expect(() =>
      registerRbacContribution("other", {
        resources: { "project.invoices": { displayName: "", description: "" } },
      }),
    ).toThrow(/already registered/);
    expect(() =>
      registerRbacContribution("bad", {
        resources: { invoices: { displayName: "", description: "" } },
      }),
    ).toThrow(/must start with/);
    expect(() =>
      registerRbacContribution("grant", { roleGrants: { project: { owner: [] } } }),
    ).toThrow(/does not exist/);
  });
});

it("SC-crb2 freezes role grants and resources, isolates catalogs and hashes canonical content", () => {
  const grants = [{ resource: "project.books", action: "admin" as const }];
  const books = {
    resources: { "project.books": { displayName: "Books", description: "Books" } },
    roleGrants: { organization: { admin: [...grants, ...grants] } },
  };
  const items = { resources: { "org.items": { displayName: "Items", description: "Items" } } };
  const full = createRbacCatalog([books, items]);
  const base = createRbacCatalog();
  const reordered = createRbacCatalog([items, books]);
  books.resources["project.books"].description = "changed";
  grants[0]!.resource = "project.data";
  expect(full.findResource("project.books")?.description).toBe("Books");
  expect(
    full.grants("organization", "admin")?.filter((g) => g.resource === "project.books"),
  ).toHaveLength(1);
  expect(base.findResource("project.books")).toBeUndefined();
  expect(full.fingerprint).toBe(reordered.fingerprint);
  expect(full.fingerprint).not.toBe(base.fingerprint);
  expect(Object.isFrozen(full.grants("organization", "admin")?.[0])).toBe(true);
  expect(Object.isFrozen(full.resources("project")[0]?.[1].actions)).toBe(true);
  expect(Object.isFrozen(full.resources("project")[0])).toBe(true);
  expect(Object.isFrozen(full.roleNames("organization"))).toBe(true);
  const before = snapshotRbacCatalog();
  expect(() =>
    registerRbacContribution("bad-pattern", {
      resources: { "project.test-*": { displayName: "", description: "" } },
    }),
  ).toThrow();
  expect(() =>
    registerRbacContribution("bad-action", {
      resources: { "project.exact": { displayName: "", description: "" } },
      roleGrants: {
        project: { admin: [{ resource: "project.exact", action: "manage" as never }] },
      },
    }),
  ).toThrow();
  expect(snapshotRbacCatalog()).toBe(before);
  expect(findResource("project.exact")).toBeUndefined();
  expect(() =>
    createRbacCatalog([
      { roleGrants: { project: { admin: [{ resource: "org.profile", action: "read" }] } } },
    ]),
  ).toThrow();
  expect(() =>
    createRbacCatalog([
      { roleGrants: { organization: { member: [{ resource: "project.data", action: "read" }] } } },
    ]),
  ).toThrow();
});

it("SC-op65 keeps operator capabilities exact and independent from tenant roles", () => {
  const tenant = createRbacCatalog();
  const catalog = createRbacCatalog([
    {
      operator: {
        capabilities: ["example.directory:write"],
        roleGrants: { Reviewer: ["example.directory:write"], Auditor: ["example.directory:write"] },
      },
    },
  ]);
  expect(catalog.fingerprint).toBe(tenant.fingerprint);
  expect(catalog.operatorCapabilities("Reviewer")).toEqual(["example.directory:write"]);
  expect(catalog.operatorCapabilities("Auditor")).not.toContain("example.directory:read");
  expect(catalog.operatorCapabilities("Admin")).not.toContain("operators:manage");
  expect(catalog.operatorCapabilities("Owner")).toContain("operators:manage");
  expect(catalog.operatorCapabilities("owner")).toBeUndefined();
  expect(() =>
    createRbacCatalog([
      {
        operator: { capabilities: [], roleGrants: { Support: ["operators:manage"] } },
      },
    ]),
  ).toThrow();
});

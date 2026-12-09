import { beforeAll, describe, expect, it } from "@jest/globals";
import {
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

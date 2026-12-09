import { assertWorkflowReadScope } from "../WorkflowReadAuthorization.js";
const authorization = {
  kind: "admin" as const,
  organizationId: "org-a",
  projectId: "project-a",
  subject: "user-a",
};
const scope = { operation: "media.import", sourceService: "documents", authorization };
const attributes = {
  zaytraOperation: scope.operation,
  zaytraSourceService: scope.sourceService,
  zaytraOrganizationId: "org-a",
  zaytraProjectId: "project-a",
  zaytraSubject: "user-a",
};
it("allows the initiating subject to retrieve a result from any API replica", () =>
  expect(() => assertWorkflowReadScope(attributes, scope)).not.toThrow());
it.each(["organizationId", "projectId", "subject"] as const)("rejects another %s", (key) => {
  expect(() =>
    assertWorkflowReadScope(attributes, {
      ...scope,
      authorization: { ...authorization, [key]: "other" },
    }),
  ).toThrow();
});
it("rejects another operation or source service", () => {
  expect(() =>
    assertWorkflowReadScope(attributes, { ...scope, operation: "media.delete" }),
  ).toThrow();
  expect(() => assertWorkflowReadScope(attributes, { ...scope, sourceService: "apps" })).toThrow();
});
it("does not expose a tenant result without its authorization scope", () =>
  expect(() =>
    assertWorkflowReadScope(attributes, {
      operation: scope.operation,
      sourceService: scope.sourceService,
    }),
  ).toThrow());

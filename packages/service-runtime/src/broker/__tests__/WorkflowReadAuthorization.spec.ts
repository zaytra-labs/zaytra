import { assertWorkflowReadScope } from "../WorkflowReadAuthorization.js";
import type { WorkflowReadScope } from "../WorkflowAuthorization.js";

const scope = {
  kind: "organization",
  instanceId: "test",
  organizationId: "org-a",
  projectId: "project-a",
} as const;
const authorization = { kind: "tenant", subject: "user-a" } as const;
const read = { operation: "media.import", sourceService: "documents", scope, authorization };
const attributes = {
  zaytraOperation: read.operation,
  zaytraSourceService: read.sourceService,
  zaytraScope: scope.kind,
  zaytraInstanceId: "test",
  zaytraOrganizationId: scope.organizationId,
  zaytraProjectId: scope.projectId,
  zaytraAuthorization: authorization.kind,
  zaytraSubject: authorization.subject,
};

it("SC-m0a3 permits reads across replicas of the same deployment", () => {
  expect(() => assertWorkflowReadScope(attributes, read, "test")).not.toThrow();
  expect(() => assertWorkflowReadScope(attributes, read, "other")).toThrow();
});
it("rejects a different service, operation, deployment, subject, or tenant", () => {
  const others: WorkflowReadScope[] = [
    { ...read, sourceService: "apps" },
    { ...read, operation: "media.delete" },
    { ...read, scope: { ...scope, instanceId: "other" } },
    { ...read, scope: { ...scope, organizationId: "other" } },
    { ...read, scope: { ...scope, projectId: "other" } },
    { ...read, authorization: { ...authorization, subject: "other" } },
    { ...read, authorization: undefined },
  ];
  for (const other of others) {
    expect(() => assertWorkflowReadScope(attributes, other, "test")).toThrow();
  }
});
it("SC-m0c1 never exposes a profile result to an unrelated account or a service alone", () => {
  const profile = {
    operation: "iam.userUpdateProfile",
    sourceService: "iam",
    scope: { kind: "instance", instanceId: "test" },
    authorization: { kind: "account", subject: "one" },
  } as const;
  const stored = {
    zaytraOperation: profile.operation,
    zaytraSourceService: "iam",
    zaytraScope: "instance",
    zaytraInstanceId: "test",
    zaytraAuthorization: "account",
    zaytraSubject: "one",
  };
  expect(() => assertWorkflowReadScope(stored, profile, "test")).not.toThrow();
  const mixed = { ...profile, scope: { ...profile.scope, organizationId: "org-a" } };
  expect(() => assertWorkflowReadScope(stored, mixed, "test")).toThrow();
  expect(() =>
    assertWorkflowReadScope(stored, { ...profile, authorization: undefined }, "test"),
  ).toThrow();
  expect(() =>
    assertWorkflowReadScope(
      stored,
      { ...profile, authorization: { kind: "account", subject: "two" } },
      "test",
    ),
  ).toThrow();
});

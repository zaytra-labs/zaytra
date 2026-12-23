import type { WorkflowPolicyDeclaration } from "@zaytra/service-config";

// The API owner and the IAM transaction must enforce the same policy.
export const mutationPolicies = {
  organizationDelete: {
    resource: "org.profile",
    action: "admin",
    organizationPath: "organizationId",
    subjectPath: "context.userId",
    domain: "org",
  },
  projectCreate: {
    resource: "org.projects",
    action: "write",
    organizationPath: "organizationId",
    subjectPath: "userId",
    domain: "org",
  },
  projectUpdate: {
    resource: "project.profile",
    action: "write",
    organizationPath: "organizationId",
    subjectPath: "userId",
    projectPath: "projectId",
  },
  projectDelete: {
    resource: "org.projects",
    action: "admin",
    organizationPath: "organizationId",
    subjectPath: "userId",
    domain: "org",
  },
} as const satisfies Record<string, WorkflowPolicyDeclaration>;

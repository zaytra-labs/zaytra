import { jest } from "@jest/globals";
import { authorizePolicies } from "../../decorators/Authorize.js";
import { createWorkflowAdmissionTarget } from "../WorkflowAdmissionPolicy.js";

it.each([
  ["RECEIVER_TOKEN_ROTATE", "admin"],
  ["RECEIVER_TOKEN_REVOKE", "admin"],
  ["SECRET_SET", "admin"],
  ["CONFIGURATION_UPDATE", "write"],
  ["VERSION_UPGRADE", "write"],
])("admits installation operation %s with %s permission", async (type, action) => {
  const authorize = jest.fn(async () => true);
  const target = Object.assign(
    createWorkflowAdmissionTarget([
      {
        resource: "project.apps",
        action: "write",
        actionRule: "installation-update",
        organizationPath: "context.organizationId",
        projectPath: "context.projectId",
      },
    ]),
    { authProvider: { subject: "user", authorize } },
  );
  await authorizePolicies(target, "run", {
    operations: [{ type }],
    context: { organizationId: "org", projectId: "project" },
  });
  expect(authorize).toHaveBeenCalledWith(
    expect.objectContaining({
      resource: "project.apps",
      action,
      domain: "project:project",
      organizationId: "org",
    }),
  );
});

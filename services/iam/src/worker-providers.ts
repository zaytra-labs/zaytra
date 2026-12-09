import type { Provider } from "@nestjs/common";
import { getConfig, getRuntimeAssignment, runtimeExecutesWorkflow } from "@zaytra/service-config";
import { runtimeDeclaration } from "./runtime-declaration.js";
export async function loadWorkerProviders(): Promise<Provider[]> {
  const assignment = getRuntimeAssignment(getConfig());
  const selected = new Set(
    runtimeDeclaration.workflows
      .filter((w) => runtimeExecutesWorkflow(assignment, runtimeDeclaration.service, w))
      .map((w) => w.name),
  );
  const providers: Provider[] = [];
  if (selected.has("iam.applicationUpdate"))
    providers.push(
      (await import("./workflows/application-update/ApplicationUpdateWorkflow.js"))
        .ApplicationUpdateWorkflow,
    );
  if (selected.has("iam.userUpdateProfile"))
    providers.push(
      (await import("./workflows/user-update-profile/UserUpdateProfileWorkflow.js"))
        .UserUpdateProfileWorkflow,
    );
  if (selected.has("iam.applicationRegistrationCompleted"))
    providers.push(
      (await import("./workflows/ApplicationRegistrationCompletedWorkflow.js"))
        .ApplicationRegistrationCompletedWorkflow,
    );
  if (selected.has("iam.organizationFieldsUpdate"))
    providers.push(
      (await import("./workflows/organization-update/OrganizationUpdateWorkflow.js"))
        .OrganizationFieldsUpdateWorkflow,
    );
  if (selected.has("iam.organizationUpdate"))
    providers.push(
      (await import("./workflows/organization-update/OrganizationAggregateUpdateWorkflow.js"))
        .OrganizationUpdateWorkflow,
    );
  if (selected.has("iam.organizationDelete"))
    providers.push(
      (await import("./workflows/organization-delete/OrganizationDeleteWorkflow.js"))
        .OrganizationDeleteWorkflow,
    );
  if (selected.has("iam.roleCreate"))
    providers.push(
      (await import("./workflows/role-create/RoleCreateWorkflow.js")).RoleCreateWorkflow,
    );
  if (selected.has("iam.createRoles"))
    providers.push(
      (await import("./workflows/OrganizationAccessWorkflows.js")).CreateRolesWorkflow,
    );
  if (selected.has("iam.assignRole"))
    providers.push((await import("./workflows/OrganizationAccessWorkflows.js")).AssignRoleWorkflow);
  if (selected.has("iam.memberInvite"))
    providers.push(
      (await import("./workflows/OrganizationAccessWorkflows.js")).MemberInviteWorkflow,
    );
  if (selected.has("iam.memberRemove"))
    providers.push(
      (await import("./workflows/OrganizationAccessWorkflows.js")).MemberRemoveWorkflow,
    );
  if (selected.has("iam.memberRoleChange"))
    providers.push(
      (await import("./workflows/OrganizationAccessWorkflows.js")).MemberRoleChangeWorkflow,
    );
  if (selected.has("iam.memberAccessRemove"))
    providers.push(
      (await import("./workflows/OrganizationAccessWorkflows.js")).MemberAccessRemoveWorkflow,
    );
  if (selected.has("iam.ownershipTransfer"))
    providers.push(
      (await import("./workflows/OrganizationAccessWorkflows.js")).OwnershipTransferWorkflow,
    );
  if (selected.has("iam.organizationCreate"))
    providers.push(
      (await import("./workflows/organization-create/OrganizationCreateWorkflow.js"))
        .OrganizationCreateWorkflow,
    );
  if (selected.has("iam.roleDelete"))
    providers.push(
      (await import("./workflows/role-delete/RoleDeleteWorkflow.js")).RoleDeleteWorkflow,
    );
  if (selected.has("iam.roleUpdate"))
    providers.push(
      (await import("./workflows/role-update/RoleUpdateWorkflow.js")).RoleUpdateWorkflow,
    );
  if (selected.has("iam.applicationUserCreatedEvent"))
    providers.push(
      (await import("./workflows/ApplicationUserCreatedEventWorkflow.js"))
        .ApplicationUserCreatedEventWorkflow,
    );
  if (selected.has("iam.applicationUserUpdatedEvent"))
    providers.push(
      (await import("./workflows/ApplicationUserCreatedEventWorkflow.js"))
        .ApplicationUserUpdatedEventWorkflow,
    );
  if (selected.has("iam.applicationUserStatusChangedEvent"))
    providers.push(
      (await import("./workflows/ApplicationUserCreatedEventWorkflow.js"))
        .ApplicationUserStatusChangedEventWorkflow,
    );
  if (selected.has("iam.applicationUserDeletedEvent"))
    providers.push(
      (await import("./workflows/ApplicationUserCreatedEventWorkflow.js"))
        .ApplicationUserDeletedEventWorkflow,
    );

  const cacheMutations = await import("./workflows/CacheMutationWorkflows.js");
  if (selected.has("iam.sessionRevoke")) providers.push(cacheMutations.SessionRevokeWorkflow);
  if (selected.has("iam.projectAccessProvision"))
    providers.push(cacheMutations.ProjectAccessProvisionWorkflow);
  if (selected.has("iam.projectAccessRemove"))
    providers.push(cacheMutations.ProjectAccessRemoveWorkflow);
  if (selected.has("iam.fileReferencesCleanup"))
    providers.push(cacheMutations.IAMFileReferencesCleanupWorkflow);
  if (selected.has("iam.userSetAdmin")) providers.push(cacheMutations.UserSetAdminWorkflow);
  return providers;
}

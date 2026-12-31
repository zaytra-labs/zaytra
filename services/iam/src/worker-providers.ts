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
  if (selected.has("iam.dispatchHoldGlobal")) {
    providers.push(
      (await import("./workflows/lifecycle/DispatchHoldGlobalWorkflow.js"))
        .DispatchHoldGlobalWorkflow,
    );
  }
  if (selected.has("iam.tenantLifecycle")) {
    providers.push(
      (await import("./workflows/lifecycle/LifecycleWorkflow.js")).TenantLifecycleWorkflow,
    );
  }
  if (selected.has("iam.recoverLifecycle")) {
    providers.push(
      (await import("./workflows/lifecycle/LifecycleWorkflow.js")).RecoverLifecycleWorkflow,
    );
  }
  if (selected.has("iam.purgeStep")) {
    providers.push(
      (await import("./workflows/lifecycle/PurgeTenantWorkflow.js")).PurgeStepWorkflow,
    );
  }
  if (selected.has("iam.purgeTenant")) {
    providers.push(
      (await import("./workflows/lifecycle/PurgeTenantWorkflow.js")).PurgeTenantWorkflow,
    );
  }
  if (selected.has("iam.ownershipProposal")) {
    providers.push(
      (await import("./workflows/ownership-proposal/OwnershipWorkflow.js")).OwnershipWorkflow,
    );
  }
  if (selected.has("iam.operatorBootstrap")) {
    providers.push(
      (await import("./workflows/OperatorCommandWorkflow.js")).OperatorBootstrapWorkflow,
    );
  }
  if (selected.has("iam.operatorInvitationAccept")) {
    providers.push(
      (await import("./workflows/OperatorCommandWorkflow.js")).OperatorInvitationAcceptWorkflow,
    );
  }
  if (selected.has("iam.operatorCommand")) {
    providers.push(
      (await import("./workflows/OperatorCommandWorkflow.js")).OperatorCommandWorkflow,
    );
  }
  if (selected.has("iam.authDelivery")) {
    providers.push(
      (await import("./workflows/auth-delivery/AuthDeliveryWorkflow.js")).AuthDeliveryWorkflow,
    );
  }
  if (selected.has("iam.applicationUpdate")) {
    providers.push(
      (await import("./workflows/application-update/ApplicationUpdateWorkflow.js"))
        .ApplicationUpdateWorkflow,
    );
  }
  if (selected.has("iam.userUpdateProfile")) {
    providers.push(
      (await import("./workflows/user-update-profile/UserUpdateProfileWorkflow.js"))
        .UserUpdateProfileWorkflow,
    );
  }
  if (selected.has("iam.applicationRegistrationCompleted")) {
    providers.push(
      (await import("./workflows/ApplicationRegistrationCompletedWorkflow.js"))
        .ApplicationRegistrationCompletedWorkflow,
    );
  }
  if (selected.has("iam.organizationUpdate")) {
    providers.push(
      (await import("./workflows/organization-update/OrganizationUpdateWorkflow.js"))
        .OrganizationUpdateWorkflow,
    );
  }
  if (selected.has("iam.organizationDelete")) {
    providers.push(
      (await import("./workflows/organization-delete/OrganizationDeleteWorkflow.js"))
        .OrganizationDeleteWorkflow,
    );
  }
  if (selected.has("iam.organizationCreate")) {
    providers.push(
      (await import("./workflows/organization-create/OrganizationCreateWorkflow.js"))
        .OrganizationCreateWorkflow,
    );
  }
  if (selected.has("iam.applicationUserCreatedEvent")) {
    providers.push(
      (await import("./workflows/ApplicationUserCreatedEventWorkflow.js"))
        .ApplicationUserCreatedEventWorkflow,
    );
  }
  if (selected.has("iam.applicationUserUpdatedEvent")) {
    providers.push(
      (await import("./workflows/ApplicationUserCreatedEventWorkflow.js"))
        .ApplicationUserUpdatedEventWorkflow,
    );
  }
  if (selected.has("iam.applicationUserStatusChangedEvent")) {
    providers.push(
      (await import("./workflows/ApplicationUserCreatedEventWorkflow.js"))
        .ApplicationUserStatusChangedEventWorkflow,
    );
  }
  if (selected.has("iam.applicationUserDelete")) {
    providers.push(
      (await import("./workflows/application-user-delete/ApplicationUserDeleteWorkflow.js"))
        .ApplicationUserDeleteWorkflow,
    );
  }

  if (selected.has("iam.projectCreate")) {
    providers.push(
      (await import("./workflows/project-create/ProjectCreateWorkflow.js")).ProjectCreateWorkflow,
    );
  }
  if (selected.has("iam.projectUpdate")) {
    providers.push(
      (await import("./workflows/project-update/ProjectUpdateWorkflow.js")).ProjectUpdateWorkflow,
    );
  }
  if (selected.has("iam.projectDelete")) {
    providers.push(
      (await import("./workflows/project-delete/ProjectDeleteWorkflow.js")).ProjectDeleteWorkflow,
    );
  }
  if (selected.has("iam.fileReferencesCleanup")) {
    const fileCleanup = await import("./workflows/FileReferencesCleanupWorkflow.js");
    providers.push(fileCleanup.IAMFileReferencesCleanupWorkflow);
  }
  return providers;
}

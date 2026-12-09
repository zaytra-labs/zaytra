import type { AppManifest } from "@zaytra/app-sdk";
import { AppOutboundAuthorizationError } from "./AppOutboundAuthorizationError.js";

export function getExternallyRoutableActions(manifest: AppManifest): ReadonlySet<string> {
  const actions = new Set<string>();
  for (const action of [
    manifest.lifecycle.suspendAction,
    manifest.lifecycle.resumeAction,
    manifest.lifecycle.healthAction,
    manifest.lifecycle.readinessAction,
    manifest.lifecycle.checkReadinessAction,
    manifest.lifecycle.endpointChangedAction,
  ]) {
    if (action) {
      actions.add(action);
    }
  }
  for (const capability of manifest.capabilities) {
    for (const action of Object.values(capability.operations)) {
      actions.add(action);
    }
  }
  return actions;
}

export function getExternallyRoutableWorkflows(manifest: AppManifest): ReadonlySet<string> {
  return new Set(
    [
      manifest.lifecycle.installWorkflow,
      manifest.lifecycle.updateWorkflow,
      manifest.lifecycle.uninstallWorkflow,
    ].filter((name): name is string => Boolean(name)),
  );
}

export function assertAppOutboundContractAllowed(
  manifest: AppManifest,
  qualifiedContract: string,
  grantedScopes: readonly string[],
): void {
  const contract = qualifiedContract.trim();
  if (!contract.includes(".")) {
    throw new Error(`App contract "${contract}" must be fully qualified`);
  }

  const ownPrefix = `apps.${manifest.code}.`;
  if (contract.startsWith(ownPrefix)) {
    return;
  }

  if (!manifest.permissions.includes(contract)) {
    throw new AppOutboundAuthorizationError(
      `App "${manifest.code}" has no declared permission for contract "${contract}"`,
    );
  }
  if (!grantedScopes.includes(contract)) {
    throw new AppOutboundAuthorizationError(
      `App installation has no granted permission for contract "${contract}"`,
    );
  }
}

export function restrictGrantedScopes(
  manifest: AppManifest,
  grantedScopes: readonly string[],
): readonly string[] {
  const declared = new Set(manifest.permissions);
  return Object.freeze([...new Set(grantedScopes)].filter((scope) => declared.has(scope)));
}

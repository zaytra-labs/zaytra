import type { AppInstallationRecord } from "./types.js";
export type AppInstallationContextRecord = Readonly<
  Pick<
    AppInstallationRecord,
    | "id"
    | "appCode"
    | "organizationId"
    | "projectId"
    | "status"
    | "installedVersion"
    | "targetVersion"
    | "configuration"
  > & { readonly grantedScopes: readonly string[] }
>;

export function toInstallationContextRecord(
  installation: AppInstallationRecord,
  grantedScopes: readonly string[],
): AppInstallationContextRecord {
  return Object.freeze({
    id: installation.id,
    appCode: installation.appCode,
    organizationId: installation.organizationId,
    projectId: installation.projectId,
    status: installation.status,
    installedVersion: installation.installedVersion,
    targetVersion: installation.targetVersion,
    configuration: Object.freeze({ ...installation.configuration }),
    grantedScopes: Object.freeze([...grantedScopes]),
  });
}

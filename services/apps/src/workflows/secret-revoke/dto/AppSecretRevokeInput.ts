export interface AppSecretRevokeInput {
  organizationId: string;
  userId?: string;
  projectId: string;
  installationId: string;
  appCode: string;
  name: string;
}

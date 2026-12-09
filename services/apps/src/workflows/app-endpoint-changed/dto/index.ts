export interface AppEndpointChangedWorkflowInput {
  installationId: string;
  appCode: string;
  tokenId: string;
  reason: "ISSUED" | "ROTATED" | "REVOKED";
  organizationId: string;
  projectId: string;
}

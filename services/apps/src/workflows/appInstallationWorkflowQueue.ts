export const APPS_AGGREGATE_MUTATIONS_QUEUE = "aggregate_mutations" as const;

export function buildAppInstallationQueuePartitionKey(input: {
  readonly projectId: string;
  readonly appInstallationId: string;
}): string {
  return [input.projectId, "app-installation", input.appInstallationId].join(":");
}

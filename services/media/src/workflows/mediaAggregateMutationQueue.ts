export const MEDIA_AGGREGATE_MUTATIONS_QUEUE = "aggregate_mutations" as const;

export function buildMediaAggregateQueuePartitionKey(input: {
  readonly projectId: string;
  readonly entityType: string;
  readonly entityId: string;
}): string {
  return [input.projectId, input.entityType, input.entityId].join(":");
}

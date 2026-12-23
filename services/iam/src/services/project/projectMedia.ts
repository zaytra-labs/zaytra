import type { Media } from "@zaytra/broker-contracts";
import { DBOS, RetryableError, type ServiceBroker } from "@zaytra/service-runtime";

export const cleanupRetry = { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } as const;

/** Each polling call is its own durable side effect. Do not retain a transaction while waiting. */
export async function waitForMedia(close: () => Promise<boolean>) {
  let delay = 2000;
  while (!(await close())) {
    await DBOS.sleep(delay);
    delay = Math.min(30000, delay * 2);
  }
}

export async function closeProjectMedia(broker: ServiceBroker, projectId: string) {
  const result = await broker.call<Media.DeleteAssetGroupResult, Media.DeleteAssetGroupParams>(
    "media.deleteAssetGroup",
    { ownerType: "project", ownerId: projectId },
  );
  if (result.userErrors[0]?.code === "MEDIA_CLOSING") {
    return false;
  }
  if (result.userErrors.length) {
    throw new RetryableError("Failed to close project media");
  }
  return true;
}

export async function unlinkProjectMedia(broker: ServiceBroker, projectId: string) {
  const result = await broker.call<Media.EntityDeletedResult, Media.EntityDeletedParams>(
    "media.entityDeleted",
    {
      entityRef: { service: "project", entityType: "project", entityId: projectId },
    },
  );
  requireUnlinkReceipt(result);
}

export function requireUnlinkReceipt(result: Media.EntityDeletedResult) {
  if (!Number.isSafeInteger(result?.unlinkedCount) || result.unlinkedCount < 0) {
    throw new RetryableError("Missing Media unlink receipt");
  }
}

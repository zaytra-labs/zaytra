import { pgInstant } from "@zaytra/drizzle-query";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { getServiceConfig, LimitsService, type Snapshot } from "@zaytra/service-config";
import { KernelError, PolicyStore, RetryableError } from "@zaytra/service-runtime";
import { defaultFileCeiling, mediaLimits, MiB } from "../limits.js";
import type { Database } from "../infrastructure/db/database.js";
import type { CreateAssetGroupInput } from "./AssetGroupRepository.js";

const limits = new LimitsService("media", mediaLimits);
const positive = z.number().int().positive();
export function fileCeiling(settings: unknown = getServiceConfig("operations").service.ceilings) {
  const ceilings = z.record(z.string(), z.number().int().nonnegative()).optional().parse(settings);
  return positive.parse(ceilings?.["media.maxFileBytes"] ?? defaultFileCeiling);
}

export function avatarCeiling() {
  const avatarBytes = getServiceConfig("media").service.avatarMaxBytes;
  return Math.min(fileCeiling(), positive.optional().parse(avatarBytes) ?? defaultFileCeiling);
}

export function generatedGrant(granted?: number) {
  return granted === 20 * MiB ? 20 * MiB : 16 * MiB;
}

export function storageOwner(owner: CreateAssetGroupInput) {
  if (owner.ownerType === "user_profile" && owner.organizationId == null) {
    return null;
  }
  if (
    owner.ownerType === "organization" &&
    (!owner.organizationId || owner.ownerId === owner.organizationId)
  ) {
    return owner.ownerId;
  }
  if (
    owner.ownerType === "project" &&
    owner.organizationId &&
    owner.ownerId !== owner.organizationId
  ) {
    return owner.organizationId;
  }
  throw Error("MEDIA_OWNER_MISMATCH");
}

// Files and attempts are the ledger. A single statement reads a consistent total while a
// registration moves bytes from one source to the other. Trash and uncertain writes stay in it.
export async function storageUsage(db: Database, organizationId: string) {
  const [usage] = (
    await db.execute<{ committed: number; reserved: number }>(sql`
    select (select coalesce(sum(f.size_bytes),0)::float8 from media.asset_groups g
      join media.files f on f.asset_group_id=g.id
      where g.organization_id=${organizationId} and f.provider='S3') committed,
      (select coalesce(sum(a.reserved_bytes),0)::float8 from media.asset_groups g
      join media.upload_attempt a on a.asset_group_id=g.id
      where g.organization_id=${organizationId}) reserved`)
  ).rows;
  return { value: usage.committed + usage.reserved, reserved: usage.reserved };
}

export async function installMediaPolicy(db: Database, next: Snapshot) {
  const target = z.uuid().parse(next.target);
  const installed = await new PolicyStore(db, limits).install(next, "organization", target);
  const usage = await storageUsage(db, target);
  const [stamp] = (
    await db.execute<{ revision: number; at: string }>(sql`
    select nextval('media.observation_revision')::float8 revision,clock_timestamp() as at`)
  ).rows;
  return {
    installed,
    unavailableKeys: limits.unavailable(installed),
    observations: [
      {
        key: "media.storageBytes",
        target,
        ...usage,
        revision: stamp.revision,
        observedAt: pgInstant(stamp.at),
      },
    ],
    completeRevision: stamp.revision,
  };
}

export function tooLarge(): never {
  throw new KernelError("File exceeds its size limit", "FILE_TOO_LARGE");
}

export async function lockUploadPolicy(db: Database, owner: CreateAssetGroupInput) {
  const organizationId = storageOwner(owner);
  const snapshot = organizationId
    ? await new PolicyStore(db, limits).lock("organization", organizationId)
    : undefined;
  // Defer evaluation until after the replay lookup, keeping the same policy lock.
  return (operationCap: number) => {
    let max = Math.min(fileCeiling(), operationCap);
    if (!organizationId) {
      max = Math.min(max, avatarCeiling());
    }
    if (owner.ownerType === "project") {
      const bound = limits.evaluate(snapshot, "media.maxFileBytes", owner.ownerId);
      if (bound?.kind !== "MAX") {
        throw new RetryableError("POLICY_UNAVAILABLE");
      }
      max = Math.min(max, bound.value);
    }
    return { max, organizationId, snapshot };
  };
}

/** Lock policy before the group, bucket and reservation. Reductions never depend on policy. */
export async function uploadPolicy(
  db: Database,
  owner: CreateAssetGroupInput,
  operationCap: number,
) {
  const evaluate = await lockUploadPolicy(db, owner);
  return evaluate(operationCap);
}

export async function reserveBytes(
  db: Database,
  policy: Awaited<ReturnType<typeof uploadPolicy>>,
  required: number,
  previous = 0,
  streaming = false,
) {
  const { max, organizationId } = policy;
  if (!Number.isSafeInteger(required) || required < 1 || required > max) {
    tooLarge();
  }
  if (!organizationId || required <= previous) {
    return streaming ? Math.max(previous, required) : required;
  }
  const snapshot = "snapshot" in policy ? policy.snapshot : undefined;
  const gauge = limits.evaluate(snapshot, "media.storageBytes");
  if (gauge?.kind !== "GAUGE") {
    throw new RetryableError("POLICY_UNAVAILABLE");
  }
  const { value } = await storageUsage(db, organizationId);
  const denial = limits.admission(snapshot, "media.storageBytes", value, required - previous);
  if (denial === "POLICY_UNAVAILABLE") {
    throw new RetryableError(denial);
  }
  if (denial) {
    throw new KernelError("Organization storage limit reached", denial);
  }
  // Reserve in bounded chunks without rejecting a small upload near the end of the budget.
  const remaining = gauge.value === null ? max : gauge.value - value + previous;
  return streaming ? Math.min(max, remaining, Math.ceil(required / MiB) * MiB) : required;
}

export function uploadFailure(error: unknown) {
  if (error instanceof RetryableError && error.message === "POLICY_UNAVAILABLE") {
    return { code: "POLICY_UNAVAILABLE", message: "Media policy is temporarily unavailable" };
  }
  if (
    error instanceof KernelError &&
    (error.code === "FILE_TOO_LARGE" || error.code === "LIMIT_EXCEEDED")
  ) {
    return { code: error.code, message: error.message };
  }
  return undefined;
}

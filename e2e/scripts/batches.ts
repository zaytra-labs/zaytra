/** One start of the platform: the files that share a stand, its databases and its services. */
export interface Batch {
  readonly mode: string;
  readonly files: readonly string[];
  /** Rough duration in seconds. It only balances the shards. */
  readonly cost: number;
}

export interface PlannedFile {
  readonly path: string;
  readonly mode: string;
  readonly tests: number;
}

const FILES_PER_STAND = 6;
const START_SECONDS = 30;
const TEST_SECONDS = 10;

/** Files that change the whole installation or measure it, so no other file may share their stand. */
const OWN_STAND = new Set([
  "e2e/tests/platform/billing-load.spec.ts",
  "e2e/tests/platform/capacity.spec.ts",
  "e2e/tests/platform/conductor.spec.ts",
  "e2e/tests/platform/contracts.spec.ts",
  // The runner turns the platform mail on for this file.
  "e2e/tests/platform/platform-mail.spec.ts",
  // These files change the gateway clock for every request on the stand.
  "e2e/tests/services/iam/graphql/mutations/organization-create.spec.ts",
  "e2e/tests/services/iam/graphql/mutations/organization-update.spec.ts",
  "e2e/tests/services/iam/graphql/mutations/project-create.spec.ts",
  "e2e/tests/services/iam/graphql/mutations/project-update.spec.ts",
  "e2e/tests/services/media/graphql/mutations/file-delete.spec.ts",
  "e2e/tests/services/media/graphql/mutations/file-update.spec.ts",
  "e2e/tests/services/media/workflows/file-recovery.spec.ts",
  // These files change installation settings, including the MFA requirement.
  "e2e/tests/services/operations/browser/ops-instance.spec.ts",
  "e2e/tests/services/iam/browser/installation.spec.ts",
  "e2e/tests/services/iam/browser/ops-operators.spec.ts",
  "e2e/tests/services/iam/browser/required-factor.spec.ts",
]);

/** Recovery kills the runtime, and a schedule fires once per start. */
const SHARED_MODES = new Set(["default", "cache"]);

function batch(mode: string, files: readonly PlannedFile[]): Batch {
  const tests = files.reduce((sum, file) => sum + file.tests, 0);
  return {
    mode,
    files: files.map(({ path }) => path),
    cost: START_SECONDS + tests * TEST_SECONDS,
  };
}

/** Browser files need the Admin next to the platform, so they do not mix with the others. */
export function planBatches(files: readonly PlannedFile[]): Batch[] {
  const batches: Batch[] = [];
  const groups = new Map<string, PlannedFile[]>();
  for (const file of files.toSorted((a, b) => a.path.localeCompare(b.path))) {
    if (OWN_STAND.has(file.path) || !SHARED_MODES.has(file.mode)) {
      batches.push(batch(file.mode, [file]));
      continue;
    }
    const key = `${file.mode} ${file.path.includes("/browser/")}`;
    groups.set(key, [...(groups.get(key) ?? []), file]);
  }
  for (const group of groups.values()) {
    for (let start = 0; start < group.length; start += FILES_PER_STAND) {
      batches.push(batch(group[0]!.mode, group.slice(start, start + FILES_PER_STAND)));
    }
  }
  return batches;
}

/** Estimate each stand's load, keeping longer batches first in each shard's shared queue. */
export function shardOf(
  batches: readonly Batch[],
  index: number,
  total: number,
  parallel = 1,
): Batch[] {
  const shards = Array.from({ length: total }, () => [] as Batch[]);
  const stands = Array.from({ length: total * parallel }, (_, i) => ({
    cost: 0,
    shard: shards[i % total]!,
  }));
  for (const next of batches.toSorted((a, b) => b.cost - a.cost)) {
    const lightest = stands.reduce((best, stand) => (stand.cost < best.cost ? stand : best));
    lightest.shard.push(next);
    lightest.cost += next.cost;
  }
  return shards[index - 1]!;
}

/** A stand is not reused until its child exits and evidence has been saved. */
export async function runQueue(
  batches: readonly Batch[],
  parallel: number,
  run: (batch: Batch, index: number, slot: number) => Promise<void>,
) {
  let next = 0;
  let stopped = false;
  async function consume(slot: number) {
    while (!stopped && next < batches.length) {
      const index = next++;
      try {
        await run(batches[index]!, index, slot);
      } catch (error) {
        stopped = true;
        throw error;
      }
    }
  }
  // An error stops scheduling, but other stands must finish their cleanup before returning.
  const results = await Promise.allSettled(
    Array.from({ length: parallel }, (_, slot) => consume(slot)),
  );
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
  }
}

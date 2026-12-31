import { instant, addMilliseconds, fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { canonicalJson } from "@zaytra/event-contracts";
import { z } from "zod";
import { version, type Period, type Version } from "./model.js";

export interface Archive {
  list(window: Period): AsyncIterable<{ value: unknown; receipt: Version }>;
  append(window: Period, value: unknown): Promise<Version>;
}

const execute = promisify(execFile);
const objectLimit = 128 * 1024 * 1024;
const objectVersion = z
  .string()
  .min(1)
  .max(1024)
  .refine((value) => value !== "null");
const listing = z.object({
  Versions: z
    .array(
      z.object({
        Key: z.string(),
        VersionId: objectVersion,
        Size: z.number().int().positive().max(objectLimit),
      }),
    )
    .default([]),
  DeleteMarkers: z.array(z.unknown()).max(0).optional(),
  IsTruncated: z.literal(false).optional(),
  NextToken: z.never().optional(),
});

function prefix(window: Period) {
  return `history/v1/${window.instance}/${window.from}/`;
}

export function confirmVersion(
  raw: unknown,
  hash: string,
  versionId: string,
  days: number,
  now: number,
) {
  const metadata = z
    .object({
      VersionId: objectVersion,
      ObjectLockMode: z.literal("COMPLIANCE"),
      LastModified: z.string(),
      ObjectLockRetainUntilDate: z.string(),
      ChecksumSHA256: z.string(),
    })
    .parse(raw);
  const created = instant(metadata.LastModified);
  const retained = instant(metadata.ObjectLockRetainUntilDate);
  if (
    versionId !== metadata.VersionId ||
    metadata.ChecksumSHA256 !== Buffer.from(hash, "hex").toString("base64") ||
    retained <= fromEpochMilliseconds(now) ||
    retained < addMilliseconds(created, days * 86_400_000)
  ) {
    throw Error("UNCONFIRMED_ARCHIVE_VERSION");
  }
  return version.parse({
    hash,
    versionId,
    archivedAt: created,
    retainUntil: retained,
  });
}

async function temporary<T>(work: (path: string) => Promise<T>) {
  const directory = await mkdtemp(join(tmpdir(), "audit-history-"));
  try {
    return await work(join(directory, "body.json"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** AWS CLI v2 uses the job's short-lived role. Bucket defaults set COMPLIANCE retention.
 * The job has no permission to set retention, hide versions or change the bucket policy. */
export class LockedBucket implements Archive {
  constructor(
    private readonly bucket: string,
    private readonly owner: string,
    private readonly days: number,
    private readonly writable: boolean,
  ) {}

  private async request(operation: string, args: string[], path?: string) {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => name.startsWith("AWS_") || ["HOME", "PATH", "LANG", "TMPDIR"].includes(name),
      ),
    );
    const { stdout } = await execute(
      "aws",
      [
        "s3api",
        operation,
        "--bucket",
        this.bucket,
        "--expected-bucket-owner",
        this.owner,
        "--output",
        "json",
        "--no-cli-pager",
        "--no-cli-auto-prompt",
        ...args,
        ...(path ? [path] : []),
      ],
      {
        env: { ...env, AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: "true" },
        timeout: 120_000,
        maxBuffer: 8 * 1024 * 1024,
      },
    );
    return JSON.parse(stdout) as unknown;
  }

  private async get(key: string, id: string, hash: string) {
    return temporary(async (path) => {
      const metadata = await this.request(
        "get-object",
        ["--key", key, "--version-id", id, "--checksum-mode", "ENABLED"],
        path,
      );
      const body = await readFile(path);
      if (createHash("sha256").update(body).digest("hex") !== hash) {
        throw Error("ARCHIVE_CORRUPT");
      }
      const receipt = confirmVersion(metadata, hash, id, this.days, Date.now());
      const value: unknown = JSON.parse(body.toString("utf8"));
      if (canonicalJson(value) !== body.toString("utf8")) {
        throw Error("NON_CANONICAL_ARCHIVE");
      }
      return { value, receipt };
    });
  }

  async *list(window: Period) {
    // CLI automatic pagination includes non-current versions. A delete marker must
    // fail the run even when all prior versions are still readable.
    const path = prefix(window);
    const items = listing.parse(await this.request("list-object-versions", ["--prefix", path]));
    for (const item of items.Versions) {
      const hash = item.Key.slice(path.length, -5);
      if (!/^[0-9a-f]{64}$/.test(hash) || item.Key !== path + hash + ".json") {
        throw Error("UNEXPECTED_ARCHIVE_OBJECT");
      }
      yield await this.get(item.Key, item.VersionId, hash);
    }
  }

  async append(window: Period, value: unknown) {
    if (!this.writable) {
      throw Error("READ_ONLY_ARCHIVE");
    }
    const bytes = Buffer.from(canonicalJson(value));
    if (bytes.length > objectLimit) {
      throw Error("OBJECT_CAPACITY_EXCEEDED");
    }
    const hash = createHash("sha256").update(bytes).digest("hex");
    const key = prefix(window) + hash + ".json";
    const result = await temporary(async (path) => {
      await writeFile(path, bytes, { mode: 0o600, flag: "wx" });
      return this.request("put-object", [
        "--key",
        key,
        "--body",
        path,
        "--if-none-match",
        "*",
        "--content-type",
        "application/json",
        "--checksum-sha256",
        Buffer.from(hash, "hex").toString("base64"),
      ]);
    });
    // A lost response is intentionally not an acknowledgement. The next run
    // lists the object by version before attempting any supplemental delivery.
    const id = z.object({ VersionId: objectVersion }).parse(result).VersionId;
    return (await this.get(key, id, hash)).receipt;
  }
}

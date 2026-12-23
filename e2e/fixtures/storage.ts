import { Client } from "minio";
import { expect, test } from "./api.js";
import { query } from "./database.js";
import { standPort } from "./stand.js";

/** A client of the local S3 stand, which starts without the public bucket of Media. */
export async function mediaStorage() {
  const s3 = new Client({
    endPoint: "127.0.0.1",
    port: standPort(19000),
    useSSL: false,
    accessKey: "minioadmin",
    secretKey: "minioadmin",
  });
  if (!(await s3.bucketExists("media"))) {
    await s3.makeBucket("media", "us-east-1");
  }
  const read = { Effect: "Allow", Principal: "*", Action: "s3:GetObject" };
  const Statement = [{ ...read, Resource: "arn:aws:s3:::media/*" }];
  await s3.setBucketPolicy("media", JSON.stringify({ Version: "2012-10-17", Statement }));
  return s3;
}

/**
 * Wait until Media accepts files of a new organization, given by its name or decoded ID: it refuses
 * them until Operations delivers the storage limit, which happens every 15 seconds. The wait does
 * not use the time of the test.
 */
export async function storageReady(database: string, organization: string) {
  const timeout = 45000;
  test.setTimeout(test.info().timeout + timeout);
  await expect
    .poll(
      () =>
        query(
          database,
          `select o.id from media.policy_snapshots p join iam.organization o on o.id::text=p.target
           where o.name=$1 or o.id::text=$1`,
          [organization],
        ),
      { timeout },
    )
    .toHaveLength(1);
}

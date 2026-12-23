import { getBucketName } from "../infrastructure/s3/index.js";

export class PrivateArtifactStorage {
  readonly bucket = `${getBucketName()}-private`;
  constructor(private readonly s3: import("minio").Client) {}

  async ensurePrivateBucket(): Promise<void> {
    if (!(await this.s3.bucketExists(this.bucket))) {
      try {
        await this.s3.makeBucket(this.bucket);
      } catch (error) {
        if ((error as { code?: string }).code !== "BucketAlreadyOwnedByYou") {
          throw error;
        }
      }
    }
    let policy = "";
    try {
      policy = await this.s3.getBucketPolicy(this.bucket);
    } catch (error) {
      if ((error as { code?: string }).code !== "NoSuchBucketPolicy") {
        throw error;
      }
    }
    // This dedicated bucket never has anonymous or CDN delivery. Credentials are used by Media only.
    if (
      policy &&
      JSON.parse(policy).Statement?.some(
        (statement: { Effect?: string }) => statement.Effect === "Allow",
      )
    ) {
      throw new Error("PRIVATE_ARTIFACT_BUCKET_MUST_BE_PRIVATE");
    }
  }
}

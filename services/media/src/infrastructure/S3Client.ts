import type { Client as MinioClient } from "minio";
import { deleteOnce } from "./s3/deleteOnce.js";
import { PrivateArtifactStorage } from "../artifacts/PrivateArtifactStorage.js";
import { createMinioClient, getBucketName } from "./s3/index.js";

export const S3_CLIENT = Symbol("S3_CLIENT");

export interface DeleteObjectParams {
  bucket: string;
  key: string;
}

export class S3Client {
  private instance?: MinioClient;
  private probe?: MinioClient;
  constructor(client?: MinioClient) {
    this.instance = client;
    this.probe = client;
  }
  private get client() {
    return (this.instance ??= createMinioClient());
  }
  async storageHealth() {
    return (this.probe ??= createMinioClient(2000)).bucketExists(getBucketName());
  }
  async preparePrivate() {
    const storage = new PrivateArtifactStorage(this.client);
    await storage.ensurePrivateBucket();
    return storage.bucket;
  }
  putObject(
    bucket: string,
    key: string,
    content: Buffer,
    metadata: Record<string, string>,
  ): Promise<{ etag: string }> {
    return this.client.putObject(bucket, key, content, content.length, metadata);
  }
  getObject(bucket: string, key: string) {
    return this.client.getObject(bucket, key);
  }
  sign(bucket: string, key: string, ttl: number) {
    return this.client.presignedGetObject(bucket, key, ttl, {
      "response-cache-control": "private, no-store",
    });
  }

  deleteObjectOnce(params: DeleteObjectParams, deadline: number): Promise<void> {
    return deleteOnce(this.client, params, deadline);
  }

  async deleteObject(params: DeleteObjectParams): Promise<void> {
    try {
      await this.client.removeObject(params.bucket, params.key);
    } catch (error) {
      if (isNotFoundError(error)) {
        return;
      }
      throw error;
    }
  }
}

function isNotFoundError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const code =
    (error as { Code?: string; code?: string; name?: string }).Code ??
    (error as { Code?: string; code?: string; name?: string }).code ??
    (error as { Code?: string; code?: string; name?: string }).name;

  return code === "NoSuchKey" || code === "NotFound" || code === "NoSuchObject";
}

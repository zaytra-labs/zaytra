import { Client as MinioClient } from "minio";
import * as http from "node:http";
import * as https from "node:https";
import { createObservedHttpTransport } from "@zaytra/service-runtime";
import { getServiceConfig, buildS3Config } from "@zaytra/service-config";

const { service } = getServiceConfig("media");
const storageConfig = service.s3 ? buildS3Config(service.s3) : null;

const storage = storageConfig
  ? {
      endpoint: storageConfig.endpoint,
      accessKey: storageConfig.credentials.accessKeyId,
      secretKey: storageConfig.credentials.secretAccessKey,
      bucket: storageConfig.bucket,
      region: storageConfig.region,
      pathStyle: storageConfig.forcePathStyle,
    }
  : null;

export function createMinioClient(timeoutMs = 60_000): MinioClient {
  if (!storage) {
    throw new Error("S3 storage configuration is not available");
  }
  const { endpoint, accessKey, secretKey, region, pathStyle } = storage;

  // Parse endpoint URL
  let endpointHost: string;
  let endpointPort: number | undefined;
  let useSSL: boolean;

  try {
    const url = new URL(endpoint);
    endpointHost = url.hostname;
    endpointPort = url.port ? parseInt(url.port, 10) : undefined;
    useSSL = url.protocol === "https:";
  } catch {
    // Fallback for non-URL format
    endpointHost = endpoint;
    useSSL = true;
  }

  const observed = createObservedHttpTransport(useSSL ? https : http, {
    service: "media",
    dependency: "s3",
  });
  const request = ((...args: Parameters<typeof http.request>) => {
    const pending = Reflect.apply(observed.request, observed, args) as http.ClientRequest;
    // Fires only after a minute without socket activity, so a long transfer that keeps
    // moving bytes is not cut off.
    pending.setTimeout(timeoutMs, () =>
      pending.destroy(new Error("Media storage deadline exceeded")),
    );
    return pending;
  }) as typeof http.request;
  return new MinioClient({
    transport: { request },
    endPoint: endpointHost,
    port: endpointPort,
    useSSL,
    accessKey,
    secretKey,
    region: region ?? "us-east-1",
    pathStyle: pathStyle ?? false,
  });
}

/**
 * Gets the configured bucket name
 */
export function getBucketName(): string {
  if (!storage) {
    throw new Error("S3 storage configuration is not available");
  }
  return storage.bucket;
}

/**
 * Builds the public URL for an S3 object
 */
export function buildPublicUrl(objectKey: string): string {
  if (!storage) {
    throw new Error("S3 storage configuration is not available");
  }
  const { endpoint, bucket, pathStyle } = storage;
  const baseEndpoint = endpoint.replace(/\/$/, "");

  if (pathStyle) {
    // Path-style: https://endpoint/bucket/key
    return `${baseEndpoint}/${bucket}/${objectKey}`;
  } else {
    // Virtual-hosted style: https://bucket.endpoint/key
    try {
      const url = new URL(baseEndpoint);
      return `${url.protocol}//${bucket}.${url.host}/${objectKey}`;
    } catch {
      // Fallback to path-style if URL parsing fails
      return `${baseEndpoint}/${bucket}/${objectKey}`;
    }
  }
}

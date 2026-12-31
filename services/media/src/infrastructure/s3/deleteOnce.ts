import * as http from "node:http";
import * as https from "node:https";
import type { Client } from "minio";
import { XMLParser } from "fast-xml-parser";
import { createObservedHttpTransport } from "@zaytra/service-runtime";
import type { DeleteObjectParams } from "../S3Client.js";

const maxErrorBytes = 16 * 1024;
const parser = new XMLParser({ processEntities: false, parseTagValue: false });

class DeleteFailure extends Error {
  constructor(readonly code: string) {
    super("MEDIA_STORAGE_DELETE_FAILED");
  }
}

function checkResponse(status: number, body: string) {
  if ((status === 204 || status === 200) && !body.trim()) {
    return;
  }
  let code: unknown;
  if (body && !body.includes("<!")) {
    try {
      code = parser.parse(body, true)?.Error?.Code;
    } catch {
      // Only a complete, recognized S3 error can establish the outcome.
    }
  }
  if (status === 404 && (code === "NoSuchKey" || code === "NotFound" || code === "NoSuchObject")) {
    return;
  }
  if (status === 404 && code === "NoSuchBucket") {
    throw new DeleteFailure(code);
  }
  if (
    status === 403 &&
    (code === "AccessDenied" || code === "InvalidAccessKeyId" || code === "SignatureDoesNotMatch")
  ) {
    throw new DeleteFailure(code);
  }
  if (
    (status === 503 || status === 429) &&
    (code === "SlowDown" || code === "Throttling" || code === "ServiceUnavailable")
  ) {
    throw new DeleteFailure(code);
  }
  throw new DeleteFailure(status === 503 ? "AmbiguousServiceUnavailable" : "UnknownOutcome");
}

/** MinIO signs locally with the configured region. Its removeObject transport
 * retries a 503 internally, which would reuse an expired authorization. */
export async function deleteOnce(
  client: Pick<Client, "presignedUrl">,
  object: DeleteObjectParams,
  deadline: number,
): Promise<void> {
  const remaining = deadline - performance.now();
  if (!Number.isFinite(remaining) || remaining <= 0) {
    throw new DeleteFailure("DeadlineExceeded");
  }
  const controller = new AbortController();
  const { signal } = controller;

  const issue = async () => {
    const signed = await client.presignedUrl(
      "DELETE",
      object.bucket,
      object.key,
      Math.ceil(remaining / 1000),
    );
    const url = new URL(signed);
    if (!["http:", "https:"].includes(url.protocol) || url.href !== signed) {
      throw new DeleteFailure("InvalidAddress");
    }
    const observed = createObservedHttpTransport(url.protocol === "https:" ? https : http, {
      service: "media",
      dependency: "s3",
      redactRequest: true,
    });
    if (signal.aborted || performance.now() >= deadline) {
      throw new DeleteFailure("DeadlineExceeded");
    }
    const response = await new Promise<http.IncomingMessage>((resolve, reject) => {
      const req = observed.request(url, { method: "DELETE", agent: false, signal }, resolve);
      req.once("error", reject);
      req.end();
    });
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > maxErrorBytes) {
        throw new DeleteFailure("UnknownOutcome");
      }
      chunks.push(chunk);
    }
    if (signal.aborted || performance.now() >= deadline) {
      throw new DeleteFailure("DeadlineExceeded");
    }
    if (!response.complete) {
      throw new DeleteFailure("UnknownOutcome");
    }
    checkResponse(response.statusCode ?? 0, Buffer.concat(chunks).toString("utf8"));
  };
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new DeleteFailure("DeadlineExceeded"));
    }, Math.ceil(remaining));
  });
  try {
    await Promise.race([issue(), timeout]);
  } catch (error) {
    if (signal.aborted) {
      throw new DeleteFailure("DeadlineExceeded");
    }
    // Discard provider text, credentials, addresses and native socket errors.
    throw error instanceof DeleteFailure ? error : new DeleteFailure("UnknownOutcome");
  } finally {
    clearTimeout(timer);
  }
}

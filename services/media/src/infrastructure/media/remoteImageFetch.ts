import { readManagedBytes } from "./readManagedBytes.js";
import type { StreamReservation } from "../../repositories/ManagedUpload.js";
import { KernelError, toOperationError } from "@zaytra/service-runtime";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { pinnedLookup } from "@zaytra/safe-http";
import { assertFetchAllowed } from "./urlFetchPolicy.js";

export const REMOTE_IMAGE_MAX_BYTES = 25 * 1024 * 1024;
const MAX_REDIRECTS = 5;

export interface RemoteImageBytes {
  readonly content: Buffer;
  readonly finalUrl: string;
  readonly declaredMimeType?: string;
  readonly originalName?: string;
}

export async function fetchRemoteImage(
  rawUrl: string,
  stream?: StreamReservation,
): Promise<RemoteImageBytes> {
  const deadline = AbortSignal.timeout(60_000);
  try {
    return await fetchRemoteImageAttempt(rawUrl, deadline, stream);
  } catch (error) {
    if (deadline.aborted) {
      throw new KernelError("Remote image download timed out", "REMOTE_IMAGE_TIMEOUT");
    }
    const failure = toOperationError(error);
    if (failure.code?.startsWith("REMOTE_IMAGE_")) {
      throw new KernelError("Failed to fetch the image from the source", failure.code!);
    }
    if (
      /^(ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EPIPE|ENOTFOUND|EAI_AGAIN|ERR_TLS_CERT_ALTNAME_INVALID|CERT_HAS_EXPIRED|DEPTH_ZERO_SELF_SIGNED_CERT)$/.test(
        failure.code ?? "",
      )
    ) {
      throw new KernelError("Image source is unavailable", "REMOTE_IMAGE_SOURCE_UNAVAILABLE");
    }
    throw error;
  }
}

async function fetchRemoteImageAttempt(
  rawUrl: string,
  deadline: AbortSignal,
  stream?: StreamReservation,
  redirects = 0,
): Promise<RemoteImageBytes> {
  if (redirects > MAX_REDIRECTS) {
    throw new Error("REMOTE_IMAGE_REDIRECT_LIMIT");
  }
  const target = await assertFetchAllowed(rawUrl);
  const response = await new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
    const request = (target.url.protocol === "https:" ? httpsRequest : httpRequest)(
      target.url,
      {
        headers: {
          accept: "image/*",
          "user-agent": "Zaytra-Media-Ingestion/1.0",
        },
        signal: deadline,
        lookup: pinnedLookup(target),
      },
      resolve,
    );
    request.setTimeout(15_000, () => request.destroy(new Error("REMOTE_IMAGE_TIMEOUT")));
    request.on("error", reject);
    request.end();
  });

  const status = response.statusCode ?? 0;
  if (status >= 300 && status < 400) {
    const location = response.headers.location;
    response.resume();
    if (!location) {
      throw new Error("REMOTE_IMAGE_REDIRECT_INVALID");
    }
    let redirectedUrl: string;
    try {
      redirectedUrl = new URL(location, target.url).toString();
    } catch {
      throw new KernelError("Invalid redirect", "REMOTE_IMAGE_REDIRECT_INVALID");
    }
    return fetchRemoteImageAttempt(redirectedUrl, deadline, stream, redirects + 1);
  }
  if (status !== 200) {
    response.resume();
    throw new Error("REMOTE_IMAGE_HTTP_STATUS");
  }
  const declaredLength = Number(response.headers["content-length"] ?? 0);
  let content: Buffer;
  try {
    content = await readManagedBytes(
      response,
      declaredLength,
      REMOTE_IMAGE_MAX_BYTES,
      () => {
        throw new KernelError("Remote image exceeds the file limit", "REMOTE_IMAGE_TOO_LARGE");
      },
      stream,
    );
  } catch (error) {
    response.destroy();
    throw error;
  }
  if (!content.length) {
    throw new Error("REMOTE_IMAGE_EMPTY");
  }
  const contentType = response.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase();
  const finalUrl = target.url.toString();
  const originalName = resolveRemoteImageFilename(
    response.headers["content-disposition"],
    finalUrl,
  );
  return {
    content,
    finalUrl,
    ...(contentType ? { declaredMimeType: contentType } : {}),
    ...(originalName ? { originalName } : {}),
  };
}

export function resolveRemoteImageFilename(
  contentDisposition: string | undefined,
  finalUrl: string,
): string | undefined {
  const dispositionName = filenameFromContentDisposition(contentDisposition);
  const sanitizedDispositionName = dispositionName ? sanitizeFilename(dispositionName) : undefined;
  if (sanitizedDispositionName) {
    return sanitizedDispositionName;
  }

  try {
    const pathname = new URL(finalUrl).pathname;
    const segment = pathname.split("/").filter(Boolean).at(-1);
    if (!segment) {
      return undefined;
    }
    return sanitizeFilename(decodeURIComponent(segment));
  } catch {
    return undefined;
  }
}

function filenameFromContentDisposition(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  const encoded = /(?:^|;)\s*filename\*\s*=\s*(?:"([^"]*)"|([^;]*))/i.exec(value);
  const encodedValue = (encoded?.[1] ?? encoded?.[2])?.trim();
  if (encodedValue) {
    const match = /^[^']*'[^']*'(.*)$/.exec(encodedValue);
    if (match) {
      try {
        return decodeURIComponent(match[1]);
      } catch {
        // Fall through to the regular filename parameter.
      }
    }
  }

  const quoted = /(?:^|;)\s*filename\s*=\s*"((?:\\.|[^"])*)"/i.exec(value)?.[1];
  if (quoted) {
    return quoted.replace(/\\([\\"])/g, "$1");
  }

  return /(?:^|;)\s*filename\s*=\s*([^;]*)/i.exec(value)?.[1]?.trim();
}

function sanitizeFilename(value: string): string | undefined {
  const filename = value
    .split(/[\\/]/)
    .at(-1)
    // eslint-disable-next-line no-control-regex -- Strip control characters from the source filename.
    ?.replace(/[\u0000-\u001f\u007f"\\/]/g, "_")
    .trim()
    .slice(0, 255);
  return filename || undefined;
}

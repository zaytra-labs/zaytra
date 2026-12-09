import { KernelError } from "@zaytra/service-runtime";
import { getServiceConfig, isSandbox } from "@zaytra/service-config";
import { resolveSafeTarget, SafeHttpError, type SafeTarget } from "@zaytra/safe-http";

export type FetchTarget = SafeTarget;

function allowedPrivateHosts(): ReadonlySet<string> {
  const configuredHosts = new Set(
    (process.env.MEDIA_REMOTE_IMAGE_ALLOWED_PRIVATE_HOSTS ?? "")
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean),
  );
  if (isSandbox(getServiceConfig("media").global)) {
    configuredHosts.add("localhost");
  }
  return configuredHosts;
}

/**
 * Validates the image URL and pins the connection to one resolved address. Remote images keep
 * HTTP and any port; private, loopback, link-local and reserved networks stay forbidden except
 * for the hosts allowed by `MEDIA_REMOTE_IMAGE_ALLOWED_PRIVATE_HOSTS` (and `localhost` in
 * sandbox).
 */
export async function assertFetchAllowed(rawUrl: string): Promise<FetchTarget> {
  try {
    return await resolveSafeTarget(rawUrl, {
      protocols: ["http:", "https:"],
      ports: "any",
      allowedPrivateHosts: allowedPrivateHosts(),
    });
  } catch (error) {
    if (!(error instanceof SafeHttpError)) {
      throw error;
    }
    if (error.code === "URL_INVALID" && !URL.canParse(rawUrl)) {
      throw new KernelError("Invalid image address", "REMOTE_IMAGE_URL_INVALID");
    }
    if (error.code !== "DNS") {
      throw new KernelError(
        "Image address is not allowed for upload",
        "REMOTE_IMAGE_URL_NOT_ALLOWED",
      );
    }
    // Keep the socket-level code so the caller reports the source as unavailable.
    throw Object.assign(new Error(error.message), {
      code: (error.cause as { code?: string } | undefined)?.code ?? "ENOTFOUND",
    });
  }
}

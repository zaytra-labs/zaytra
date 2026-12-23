import { CONTENT_HASH_PATTERN } from "@zaytra/admin-contract/descriptor";
import type { AdminExtensionDescriptor } from "zaytra/admin";
import { versionedManifestUrl } from "../descriptors";
import { getFederationRuntime } from "./runtime";
import { getAdminRuntimeConfig } from "@/runtime-config/client";

const registered = new Map<string, string>();
const verifiedManifests = new Set<string>();

/** Origins from which remotes may be loaded, besides the shell origin (`admin.asset_origins`). */
function allowedAssetOrigins(): readonly string[] {
  return getAdminRuntimeConfig().assetOrigins;
}

function assertAllowedManifestUrl(manifestUrl: string): void {
  const url = new URL(manifestUrl, window.location.origin);
  if (url.origin === window.location.origin) {
    return;
  }
  const allowedOrigins = new Set(allowedAssetOrigins());

  if (!allowedOrigins.has(url.origin)) {
    throw new Error(`Admin extension asset origin "${url.origin}" is not allowed`);
  }
}

/**
 * The SHA-256 of `mf-manifest.json` must match the descriptor's `contentHash`. Remote chunk names
 * contain their hash, so the manifest hash pins the whole remote. The MF runtime requests the manifest
 * itself, as a separate request to the same versioned URL: the check guarantees that a build with the
 * expected hash is published at this URL, but not the bytes the runtime will receive. Replacing files
 * on an allowed origin after the check is outside the threat model.
 */
async function assertManifestIntegrity(manifestUrl: string, expectedHash: string): Promise<void> {
  if (!CONTENT_HASH_PATTERN.test(expectedHash)) {
    throw new Error(`Admin extension contentHash "${expectedHash}" is not a SHA-256 hex digest`);
  }
  const cacheKey = `${manifestUrl}:${expectedHash}`;
  if (verifiedManifests.has(cacheKey)) {
    return;
  }

  const response = await fetch(manifestUrl, {
    credentials: "omit",
    cache: "force-cache",
  });
  if (!response.ok) {
    throw new Error(`Unable to verify admin extension manifest (${response.status})`);
  }
  const bytes = await response.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const actualHash = [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
  if (actualHash !== expectedHash) {
    throw new Error("Admin extension manifest integrity check failed");
  }
  verifiedManifests.add(cacheKey);
}

/**
 * Registers an extension remote in the MF runtime. `force` recreates the remote after a failed
 * load: the runtime caches a failed initialization, and without a reset a repeated load gets
 * a module without `default`.
 */
export async function registerExtensionRemote(
  descriptor: AdminExtensionDescriptor,
  { force = false }: { force?: boolean } = {},
): Promise<void> {
  const { remote } = descriptor;
  assertAllowedManifestUrl(remote.manifestUrl);
  const entry = versionedManifestUrl(remote, window.location.origin);
  await assertManifestIntegrity(entry, remote.contentHash);
  const current = registered.get(remote.name);
  if (current === entry && !force) {
    return;
  }

  // A new module build (a different `contentHash`) recreates the remote: otherwise the MF runtime would serve
  // the previous build's modules.
  const runtime = await getFederationRuntime();
  runtime.registerRemotes([{ name: remote.name, entry }], {
    force: Boolean(current) || force,
  });
  registered.set(remote.name, entry);
}

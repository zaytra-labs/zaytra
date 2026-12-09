import {
  ADMIN_SLOTS,
  CONTENT_HASH_PATTERN,
  LOCAL_REMOTE_PREFIX,
  satisfiesSdkVersion,
  type AdminRemote,
} from "@zaytra/admin-contract/descriptor";
import type { AdminExtensionDescriptor } from "zaytra/admin";

export function isLocalRemote(remote: Pick<AdminRemote, "manifestUrl">): boolean {
  return remote.manifestUrl.startsWith(LOCAL_REMOTE_PREFIX);
}

/**
 * Manifest URL with `contentHash` in the query. A module's `mf-manifest.json` path does not change between builds,
 * so without a version in the URL the browser HTTP cache and the MF runtime would serve the previous build's manifest. The MF
 * runtime with `publicPath: "auto"` drops the query when computing chunk addresses.
 */
export function versionedManifestUrl(
  remote: Pick<AdminRemote, "manifestUrl" | "contentHash">,
  origin: string,
): string {
  const url = new URL(remote.manifestUrl, origin);
  url.searchParams.set("v", remote.contentHash);
  return url.href;
}

export interface RejectedDescriptor {
  key: string;
  reason: string;
}

/**
 * Descriptors that the shell can activate. The backend has already validated the module description; the shell
 * discards what depends on the shell itself: an incompatible `sdkVersionRange`, an unknown slot
 * (shell older than the module), an invalid `contentHash` format on an external remote, a duplicate key.
 */
export function acceptDescriptors(descriptors: readonly AdminExtensionDescriptor[]): {
  accepted: AdminExtensionDescriptor[];
  rejected: RejectedDescriptor[];
} {
  const accepted: AdminExtensionDescriptor[] = [];
  const rejected: RejectedDescriptor[] = [];
  const keys = new Set<string>();
  for (const descriptor of descriptors) {
    const reject = (reason: string) => rejected.push({ key: descriptor.key, reason });
    if (keys.has(descriptor.key)) {
      reject("duplicate key");
      continue;
    }
    if (!satisfiesSdkVersion(descriptor.sdkVersionRange)) {
      reject(`SDK range ${descriptor.sdkVersionRange} is not supported`);
      continue;
    }
    if (
      !isLocalRemote(descriptor.remote) &&
      !CONTENT_HASH_PATTERN.test(descriptor.remote.contentHash)
    ) {
      reject("contentHash is not a SHA-256 hex digest");
      continue;
    }
    const unknownSlot = descriptor.slots.find(({ slot }) => !Object.hasOwn(ADMIN_SLOTS, slot));
    if (unknownSlot) {
      reject(`slot ${unknownSlot.slot} is not declared by the shell`);
      continue;
    }
    keys.add(descriptor.key);
    accepted.push(descriptor);
  }
  return { accepted, rejected };
}

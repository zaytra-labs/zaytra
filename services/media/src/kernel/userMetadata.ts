const reserved =
  /^(?:__proto__|prototype|constructor|id|organizationId|projectId|owner|ownerType|fileId|autoCollect|deletedAt|evidence|isProcessed|processedAt|access|privateEvidence|appPrivate|expiresAt|origin|privateOwner|generated|ownerId|provider|processingStatus|deletionState|assetGroupId|password|token|accessToken|refreshToken|authorization|cookie|secret|apiKey|credentials)$/i;
const unsafe =
  /^(?:__proto__|prototype|constructor)$|(?:password|passwd|secret|token|apikey|accesskey(?:id)?|privatekey|signingkey|authorization|cookie|credential)s?$/i;

/** Matches the key also without its separators, so `api_key` and `api-key` equal `apiKey`. */
function forbids(pattern: RegExp) {
  return (key: string) => pattern.test(key) || pattern.test(key.replace(/[-_]/g, ""));
}

/** A key that pollutes a prototype or names a credential. */
export const isUnsafeKey = forbids(unsafe);

/** Checks a plain JSON object of a limited size whose keys are all allowed. */
export function isBoundedObject(
  value: unknown,
  forbidden: (key: string) => boolean,
  limits = { depth: 8, keys: 256, bytes: 65536 },
): value is Record<string, unknown> {
  let keys = 0;
  function accept(item: unknown, depth: number): boolean {
    if (item === null || typeof item === "string" || typeof item === "boolean") {
      return true;
    }
    if (typeof item === "number") {
      return Number.isFinite(item);
    }
    if (typeof item !== "object" || depth > limits.depth) {
      return false;
    }
    if (Array.isArray(item)) {
      return item.every((child) => accept(child, depth + 1));
    }
    return Object.entries(item).every(
      ([key, child]) => ++keys <= limits.keys && !forbidden(key) && accept(child, depth + 1),
    );
  }
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    accept(value, 1) &&
    Buffer.byteLength(JSON.stringify(value)) <= limits.bytes
  );
}

const isReservedKey = forbids(reserved);
export function validUserMeta(value: unknown) {
  return isBoundedObject(value, isReservedKey);
}

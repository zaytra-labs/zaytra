import type { GlobalIdType } from "./entities";
import { GLOBAL_ID_REGISTERED_CODE_MIN, GLOBAL_ID_TYPE_CODES } from "./typeCodes";

export { GlobalIdEntity, type GlobalIdType, type GlobalIdTypeRegistry } from "./entities";
export const GLOBAL_ID_NAMESPACE = "zaytra" as const;
export const GLOBAL_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STRING_FLAG = 0x8000;
const TYPES_BY_CODE = new Map<number, GlobalIdType>();
const CODES_BY_TYPE = new Map<string, number>();
function addType(type: string, code: number): void {
  if (!Number.isInteger(code) || code <= 0 || code >= STRING_FLAG || TYPES_BY_CODE.has(code)) {
    throw new Error(`Invalid or duplicate Global ID type code: ${code}`);
  }
  if (!GLOBAL_ID_PATTERN.test(type) || CODES_BY_TYPE.has(type)) {
    throw new Error(`Invalid or duplicate Global ID type: ${type}`);
  }
  TYPES_BY_CODE.set(code, type as GlobalIdType);
  CODES_BY_TYPE.set(type, code);
}
for (const [type, code] of Object.entries(GLOBAL_ID_TYPE_CODES)) {
  addType(type, code);
}

/**
 * Registers Global ID types owned by a service or App. Codes are permanent wire values from the
 * registered range; registering the same type with the same code again is a no-op.
 */
export function registerGlobalIdTypes(types: Readonly<Record<string, number>>): void {
  for (const [type, code] of Object.entries(types)) {
    if (CODES_BY_TYPE.get(type) === code) {
      continue;
    }
    if (code < GLOBAL_ID_REGISTERED_CODE_MIN) {
      throw new Error(`Global ID type code ${code} is reserved for the platform`);
    }
    addType(type, code);
  }
}

/** Whether the type is a platform type or was registered in this process. */
export function isGlobalIdType(type: string): type is GlobalIdType {
  return CODES_BY_TYPE.has(type);
}

export interface GlobalId {
  namespace: string;
  typeName: string;
  id: string;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** UUIDs use 18 bytes; string identities use a flagged type followed by UTF-8. */
export function composeGlobalId(namespace: string, typeName: string, id: string): string {
  if (namespace !== GLOBAL_ID_NAMESPACE) {
    throw new Error(`Unexpected Global ID namespace: ${namespace}`);
  }
  const code = CODES_BY_TYPE.get(typeName);
  if (!code) {
    throw new Error(`Unknown Global ID type: ${typeName}`);
  }
  if (!id || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(id)) {
    throw new Error("Invalid Global ID payload");
  }
  const isUuid = UUID_PATTERN.test(id);
  const payload = isUuid
    ? Uint8Array.from(id.replace(/-/g, "").match(/../g)!, (hex) => parseInt(hex, 16))
    : new TextEncoder().encode(id);
  const bytes = new Uint8Array(2 + payload.length);
  new DataView(bytes.buffer).setUint16(0, code | (isUuid ? 0 : STRING_FLAG));
  bytes.set(payload, 2);
  return toBase64Url(bytes);
}

export const encodeGlobalId = composeGlobalId;

export function parseGlobalId(globalId: string): GlobalId {
  if (!GLOBAL_ID_PATTERN.test(globalId) || globalId.length % 4 === 1) {
    throw new Error("Invalid Global ID format");
  }
  const binary = atob(globalId.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  if (bytes.length < 3 || toBase64Url(bytes) !== globalId) {
    throw new Error("Invalid Global ID format");
  }
  const header = new DataView(bytes.buffer).getUint16(0);
  const typeName = TYPES_BY_CODE.get(header & ~STRING_FLAG);
  if (!typeName) {
    throw new Error("Unknown Global ID type code");
  }
  let id: string;
  if (header & STRING_FLAG) {
    id = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(2));
    if (UUID_PATTERN.test(id)) {
      throw new Error("Non-canonical Global ID payload");
    }
  } else {
    if (bytes.length !== 18) {
      throw new Error("Invalid Global ID UUID length");
    }
    const hex = Array.from(bytes.subarray(2), (byte) => byte.toString(16).padStart(2, "0")).join(
      "",
    );
    id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return { namespace: GLOBAL_ID_NAMESPACE, typeName, id };
}

export const decodeGlobalId = parseGlobalId;

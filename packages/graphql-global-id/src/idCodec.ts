import {
  decodeGlobalId,
  encodeGlobalId,
  type GlobalId,
  GLOBAL_ID_NAMESPACE,
  type GlobalIdType,
} from "./core";

interface DecodedGlobalId extends GlobalId {
  typeName: GlobalIdType | string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function decode(globalId: string): DecodedGlobalId {
  const parsed = decodeGlobalId(globalId);

  if (parsed.namespace !== GLOBAL_ID_NAMESPACE) {
    throw new Error(`Unexpected Global ID namespace: ${parsed.namespace}`);
  }

  return parsed as DecodedGlobalId;
}

function ensureType(
  decoded: DecodedGlobalId,
  expectedTypes: readonly GlobalIdType[],
): DecodedGlobalId {
  if (expectedTypes.length > 0) {
    const matchesType = expectedTypes.some((type) => decoded.typeName === type);

    if (!matchesType) {
      throw new Error(
        `Unexpected Global ID type: ${
          decoded.typeName
        }. Expected one of: ${expectedTypes.join(", ")}`,
      );
    }
  }

  return decoded;
}

function encode(type: GlobalIdType, id: string): string {
  return encodeGlobalId(GLOBAL_ID_NAMESPACE, type, id);
}

function decodeId(globalId: string, ...types: GlobalIdType[]): string {
  const decoded = ensureType(decode(globalId), types);
  return decoded.id;
}

/**
 * Universal function to encode any Global ID type
 *
 * @param id - The UUID to encode
 * @param type - The Global ID type from GlobalIdEntity
 *
 * @example
 * ```typescript
 * const projectGlobalId = encodeGlobalIdByType(projectUuid, GlobalIdEntity.Project);
 * const userGlobalId = encodeGlobalIdByType(userUuid, GlobalIdEntity.User);
 * ```
 */
export function encodeGlobalIdByType(id: string, type: GlobalIdType): string {
  return encode(type, id);
}

/**
 * Universal function to normalize either a Global ID or a raw UUID.
 *
 * @param globalId - The Base64URL Global ID to decode, or a raw UUID to return unchanged
 * @param expectedType - Optional expected type. If provided, validates the type matches.
 *
 * @example
 * ```typescript
 * const projectUuid = decodeGlobalIdByType(globalId, GlobalIdEntity.Project);
 * const sameProjectUuid = decodeGlobalIdByType(projectUuid, GlobalIdEntity.Project);
 * const anyUuid = decodeGlobalIdByType(globalId); // Any valid type
 * ```
 */
export function decodeGlobalIdByType(globalId: string, expectedType?: GlobalIdType): string {
  if (UUID_PATTERN.test(globalId)) {
    return globalId;
  }
  if (expectedType) {
    return decodeId(globalId, expectedType);
  } else {
    // Decode without type validation - any valid Global ID type
    const decoded = decode(globalId);
    return decoded.id;
  }
}

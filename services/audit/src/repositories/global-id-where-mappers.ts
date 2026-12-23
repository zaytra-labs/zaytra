import { InvalidFilterError } from "@zaytra/drizzle-query";
import {
  decodeGlobalId,
  encodeGlobalId,
  GLOBAL_ID_NAMESPACE,
  GlobalIdEntity,
  isGlobalIdType,
  type GlobalIdType,
} from "@zaytra/graphql-global-id";

export interface AuditIdentity {
  type: GlobalIdType;
  id: string;
}

export interface AuditActorIdentity {
  type: "USER" | "SERVICE" | "SYSTEM";
  id: string;
}

export function decodeAuditIdentity(globalId: string): AuditIdentity {
  const decoded = decodeGlobalId(globalId);
  if (decoded.namespace !== GLOBAL_ID_NAMESPACE) {
    throw new Error(`Unexpected Global ID namespace: ${decoded.namespace}`);
  }
  assertGlobalIdType(decoded.typeName);
  return { type: decoded.typeName, id: decoded.id };
}

export function decodeAuditActorIdentity(globalId: string): AuditActorIdentity {
  const decoded = decodeGlobalId(globalId);
  if (decoded.namespace !== GLOBAL_ID_NAMESPACE) {
    throw new Error(`Unexpected Global ID namespace: ${decoded.namespace}`);
  }
  switch (decoded.typeName) {
    case GlobalIdEntity.User:
      return { type: "USER", id: decoded.id };
    case GlobalIdEntity.AuditServiceActor:
      return { type: "SERVICE", id: decoded.id };
    case GlobalIdEntity.AuditSystemActor:
      return { type: "SYSTEM", id: decoded.id };
    default:
      throw new Error("Expected an audit actor Global ID");
  }
}

export function encodeAuditEntryId(eventId: string, scope: "PROJECT" | "ORGANIZATION"): string {
  return encodeGlobalId(GLOBAL_ID_NAMESPACE, GlobalIdEntity.AuditEntry, scope + ":" + eventId);
}

export function decodeAuditEntryId(globalId: string) {
  const decoded = decodeGlobalId(globalId);
  if (decoded.namespace !== GLOBAL_ID_NAMESPACE || decoded.typeName !== GlobalIdEntity.AuditEntry) {
    throw new Error("Expected an AuditEntry Global ID");
  }
  const delimiter = decoded.id.indexOf(":");
  const scope = decoded.id.slice(0, delimiter);
  const eventId = decoded.id.slice(delimiter + 1);
  if (delimiter < 1 || !eventId || (scope !== "PROJECT" && scope !== "ORGANIZATION")) {
    throw new Error("Expected a scoped AuditEntry Global ID");
  }
  return { scope, eventId };
}

export function encodeAuditCommentId(commentId: string): string {
  return encodeGlobalId(GLOBAL_ID_NAMESPACE, GlobalIdEntity.AuditComment, commentId);
}

export function decodeAuditCommentId(globalId: string): string {
  const decoded = decodeGlobalId(globalId);
  if (
    decoded.namespace !== GLOBAL_ID_NAMESPACE ||
    decoded.typeName !== GlobalIdEntity.AuditComment
  ) {
    throw new Error("Expected an AuditComment Global ID");
  }
  return decoded.id;
}

/**
 * Global ID of a stored identity. A type that is no longer registered in this runtime, for example
 * because its service was removed from the configuration, has no wire code: its raw ID is returned,
 * so the history that mentions it stays readable.
 */
export function encodeAuditIdentity(type: string, id: string): string {
  return isGlobalIdType(type) ? encodeGlobalId(GLOBAL_ID_NAMESPACE, type, id) : id;
}

export function encodeAuditActorId(type: "USER" | "SERVICE" | "SYSTEM", id: string): string {
  const types = {
    USER: GlobalIdEntity.User,
    SERVICE: GlobalIdEntity.AuditServiceActor,
    SYSTEM: GlobalIdEntity.AuditSystemActor,
  };
  return encodeGlobalId(GLOBAL_ID_NAMESPACE, types[type], id);
}

/** Platform types and types registered by services and Apps through `registerGlobalIdTypes`. */
function assertGlobalIdType(type: string): asserts type is GlobalIdType {
  if (!isGlobalIdType(type)) {
    throw new Error(`Unknown Global ID type: ${type}`);
  }
}

export function auditFilterId<T>(field: string, value: string, decode: (id: string) => T): T {
  try {
    return decode(value);
  } catch {
    throw new InvalidFilterError(field, "Expected a compatible global ID");
  }
}

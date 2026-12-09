import {
  decodeGlobalId,
  encodeGlobalId,
  GLOBAL_ID_NAMESPACE,
  GlobalIdEntity,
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

export function encodeAuditEntryId(eventId: string): string {
  return encodeGlobalId(GLOBAL_ID_NAMESPACE, GlobalIdEntity.AuditEntry, eventId);
}

export function decodeAuditEntryId(globalId: string): string {
  const decoded = decodeGlobalId(globalId);
  if (decoded.namespace !== GLOBAL_ID_NAMESPACE || decoded.typeName !== GlobalIdEntity.AuditEntry) {
    throw new Error("Expected an AuditEntry Global ID");
  }
  return decoded.id;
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

export function encodeAuditIdentity(type: string, id: string): string {
  assertGlobalIdType(type);
  return encodeGlobalId(GLOBAL_ID_NAMESPACE, type, id);
}

export function encodeAuditActorId(type: "USER" | "SERVICE" | "SYSTEM", id: string): string {
  const globalIdType =
    type === "USER"
      ? GlobalIdEntity.User
      : type === "SERVICE"
        ? GlobalIdEntity.AuditServiceActor
        : GlobalIdEntity.AuditSystemActor;
  return encodeGlobalId(GLOBAL_ID_NAMESPACE, globalIdType, id);
}

function assertGlobalIdType(type: string): asserts type is GlobalIdType {
  if (!Object.values(GlobalIdEntity).includes(type as GlobalIdEntity)) {
    throw new Error(`Unknown Global ID type: ${type}`);
  }
}

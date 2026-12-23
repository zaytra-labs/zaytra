import { createHash } from "node:crypto";
import { eventScope } from "./types.js";
import canonicalize from "canonicalize";

const sha256 = (input: string): string => createHash("sha256").update(input).digest("hex");

export function canonicalJson(value: unknown): string {
  const result = canonicalize(value);
  if (result === undefined) {
    throw new Error("Cannot canonicalize value: contains unsupported types");
  }
  return result;
}

/** Stable identity of one publication: the same parent, type and emitKey always name one event. */
export function makeEmitIdentity(params: {
  parentWorkflowId: string;
  eventType: string;
  emitKey: string;
}): string {
  const emitKeyHash = sha256(`emitKey:v1:${params.emitKey}`).slice(0, 32);
  return `${params.parentWorkflowId}:emit:v2:${params.eventType}:${emitKeyHash}`;
}

export function makeEventId(params: {
  organizationId?: string;
  instanceId?: string;
  emitIdentity: string;
}): string {
  return sha256(canonicalJson([eventScope(params), params.emitIdentity])).slice(0, 32);
}

export function makeDeterministicCorrelationId(parentWorkflowId: string): string {
  const hash = sha256(`correlationId:v1:${parentWorkflowId}`);
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    hash.slice(12, 16),
    hash.slice(16, 20),
    hash.slice(20, 32),
  ].join("-");
}

export function publicationIdentity(input: {
  parentWorkflowId: string;
  eventType: string;
  emitKey: string;
  organizationId?: string;
  instanceId?: string;
}) {
  const emitIdentity = makeEmitIdentity(input);
  return {
    emitIdentity,
    eventId: makeEventId({
      organizationId: input.organizationId,
      instanceId: input.instanceId,
      emitIdentity,
    }),
  };
}

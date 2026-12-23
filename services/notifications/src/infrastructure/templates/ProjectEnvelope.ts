import type { IAM } from "@zaytra/broker-contracts";
import { createDefinitionDataContract, type ContractVariable } from "./DefinitionDataSchema.js";

/** The only IAM fields allowed in templates and materialized notifications. */
export type ProjectEnvelope = Pick<IAM.ProjectIdentity, "id" | "displayName">;

export const PROJECT_ENVELOPE_VARIABLES: readonly ContractVariable[] = [
  {
    path: "project.id",
    type: "STRING",
    required: true,
    description: "Project identifier",
    example: "0192f6c4-7d1e-7a4b-9c3d-5e6f7a8b9c0d",
  },
  {
    path: "project.displayName",
    type: "STRING",
    required: true,
    description: "Project display name",
    example: "Northwind",
  },
];

const envelopeContract = createDefinitionDataContract(PROJECT_ENVELOPE_VARIABLES);

/** A project that cannot send notifications; repeating the request does not change the answer. */
export class NotificationProjectUnavailableError extends Error {}

export function toProjectEnvelope(project: ProjectEnvelope): ProjectEnvelope {
  const envelope = { id: project.id, displayName: project.displayName };
  if (
    !envelope.id?.trim() ||
    !envelope.displayName?.trim() ||
    !envelopeContract.schema.safeParse({ project: envelope }).success
  ) {
    throw new NotificationProjectUnavailableError("NOTIFICATION_PROJECT_IDENTITY_INVALID");
  }
  return envelope;
}

/** The data a template renders: validated domain data with the `project` envelope attached. */
export function withProjectEnvelope(
  data: Record<string, unknown>,
  project: ProjectEnvelope,
): Record<string, unknown> {
  return { ...data, project };
}

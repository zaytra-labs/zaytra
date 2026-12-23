import type {
  OpsQueryAuditedPayloadArgs,
  OpsQueryRunsArgs,
  OpsRedactedPayload,
  OpsRetainedRuns,
} from "@/graphql/ops-types";

export interface RunsQueryData {
  runs: OpsRetainedRuns;
}
export type RunsQueryVariables = OpsQueryRunsArgs;

export interface AuditedPayloadQueryData {
  auditedPayload: OpsRedactedPayload | null;
}
export type AuditedPayloadQueryVariables = OpsQueryAuditedPayloadArgs;

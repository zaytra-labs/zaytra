import type { OpsQueryProjectStatesArgs, OpsTenantStates } from "@/graphql/ops-types";

export interface ProjectStatesQueryData {
  projectStates: OpsTenantStates;
}
export type ProjectStatesQueryVariables = Pick<OpsQueryProjectStatesArgs, "cursor" | "limit">;

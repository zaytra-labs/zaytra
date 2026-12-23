import { type OrganizationUpdateOutcome } from "../../authorization/organizationUpdateOutcome.js";
import type {
  Lookup,
  OrganizationUpdateKey,
} from "../../repositories/organization/OrganizationUpdateResultRepository.js";
import { type DurableStepResult } from "@zaytra/service-runtime";
import type {
  OrganizationAggregateUpdateWorkflowInput,
  OrganizationUpdateChanges,
  OrganizationUpdateOperationResult,
} from "./dto/index.js";

export type Command = OrganizationAggregateUpdateWorkflowInput & { key: OrganizationUpdateKey };
export type Settlement = Pick<Command, "key" | "organizationId">;
export type Stored = Exclude<Lookup, { status: "conflict" }>;
export type Rejection = Extract<OrganizationUpdateOutcome, { kind: "rejected" }>;
export type OrganizationUpdateStepResult = DurableStepResult<
  OrganizationUpdateOperationResult,
  OrganizationUpdateChanges
>;

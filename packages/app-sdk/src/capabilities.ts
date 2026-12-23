import { z } from "zod";
import type { AppManifest, AppServingPurpose } from "./index.js";

const qualifiedActionPattern = /^[a-z][a-z0-9-]*\.[A-Za-z][A-Za-z0-9]*$/;
const operationList = z
  .array(z.string().min(1))
  .refine((items) => new Set(items).size === items.length, "Operations must be unique");

/**
 * Rules of one capability. The service that calls the capability owns them and publishes the
 * contract as plain data in its service declaration (`contributions.appCapabilities`); the SDK and
 * the Apps platform only enforce contracts and never name a concrete capability.
 */
export const AppCapabilityContractSchema = z
  .object({
    key: z.string().min(1),
    /** Required routing mode; any mode when omitted. */
    routingMode: z.enum(["single", "broadcast"]).optional(),
    /** Required assignment mode; any mode when omitted. */
    assignmentMode: z.enum(["project", "resource"]).optional(),
    /** Operations an App may declare; any operation when omitted. */
    operations: operationList.optional(),
    /** Operations callable for purposes other than ADMISSION; none when omitted. */
    serving: z
      .object({
        SERVICING: operationList.optional(),
        CONFIGURATION: operationList.optional(),
      })
      .strict()
      .optional(),
    /**
     * `structured`: a failed call reaches the owner only as a code, retryability and effect
     * (`AppCapabilityError`). `passthrough` (default): the App error is forwarded unchanged.
     */
    failures: z.enum(["structured", "passthrough"]).optional(),
    /**
     * Admission gate of the owner. Before SUSPEND, UNINSTALL, an UPDATE that removes a SERVICING
     * operation still bound, or a secret revocation, Apps closes new work with `closeAction` and
     * refuses the command while the owner reports open obligations; `reopenAction` releases the
     * gate held by a request. `reconcileAction` is told when receiver URLs were revoked.
     */
    admission: z
      .object({
        closeAction: z.string().regex(qualifiedActionPattern),
        reopenAction: z.string().regex(qualifiedActionPattern),
        reconcileAction: z.string().regex(qualifiedActionPattern).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((contract, context) => {
    if (!contract.operations) {
      return;
    }
    for (const purpose of ["SERVICING", "CONFIGURATION"] as const) {
      for (const operation of contract.serving?.[purpose] ?? []) {
        if (!contract.operations.includes(operation)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["serving", purpose],
            message: `Serving operation "${operation}" is not a contract operation`,
          });
        }
      }
    }
  });

export type AppCapabilityContract = z.infer<typeof AppCapabilityContractSchema>;

/** Why Apps closes the admission gate of a capability owner. */
export type AppCapabilityAdmissionReason = "SUSPEND" | "UNINSTALL" | "UPDATE" | "SECRET_REVOKE";

/** Input of the owner's `admission.closeAction`. */
export interface AppCapabilityAdmissionCloseParams {
  readonly organizationId: string;
  readonly projectId: string;
  readonly installationId: string;
  readonly capability: string;
  /** Idempotency key of the request that holds the gate. */
  readonly requestId: string;
  readonly reason: AppCapabilityAdmissionReason;
}

/** Result of the owner's `admission.closeAction`. */
export interface AppCapabilityAdmissionCloseResult {
  /** Whether this request holds the gate (false when another request already closed it). */
  readonly closedByRequest: boolean;
  /** Operations accepted obligations still need; an UPDATE may not remove them. */
  readonly requiredOperations: readonly string[];
  /** Open obligations as safe reasons and counts, never resource identifiers. */
  readonly blockers: readonly { readonly reason: string; readonly count: number }[];
}

/** Input of the owner's `admission.reopenAction`; a no-op unless the request holds the gate. */
export interface AppCapabilityAdmissionReopenParams {
  readonly organizationId: string;
  readonly projectId: string;
  readonly installationId: string;
  readonly capability: string;
  readonly requestId: string;
}

/** Input of the owner's `admission.reconcileAction`. */
export interface AppCapabilityReconcileParams {
  readonly organizationId: string;
  readonly projectId: string;
  readonly installationId: string;
  readonly capability: string;
  readonly reason: "RECEIVER_TOKEN_REVOKED";
  readonly requestedAt: string;
}

/**
 * Contracts known to one runtime. A capability without a contract follows the defaults: any
 * routing and assignment mode, any operation, ADMISSION only, errors passed through, no gate.
 */
export class AppCapabilityContractRegistry {
  private readonly contracts = new Map<string, AppCapabilityContract>();

  constructor(contracts: Iterable<unknown> = []) {
    for (const input of contracts) {
      const contract = Object.freeze(AppCapabilityContractSchema.parse(input));
      if (this.contracts.has(contract.key)) {
        throw new Error(`Capability contract "${contract.key}" is registered twice`);
      }
      this.contracts.set(contract.key, contract);
    }
  }

  get(capability: string): AppCapabilityContract | undefined {
    return this.contracts.get(capability);
  }

  /** Violations of registered contracts by the manifest's capability declarations. */
  violations(manifest: Pick<AppManifest, "capabilities">): string[] {
    const violations: string[] = [];
    for (const capability of manifest.capabilities) {
      const contract = this.contracts.get(capability.key);
      if (!contract) {
        continue;
      }
      if (contract.routingMode && capability.routingMode !== contract.routingMode) {
        violations.push(`${capability.key}: routingMode must be ${contract.routingMode}`);
      }
      if (
        contract.assignmentMode &&
        (capability.assignmentMode ?? "project") !== contract.assignmentMode
      ) {
        violations.push(`${capability.key}: assignmentMode must be ${contract.assignmentMode}`);
      }
      for (const operation of Object.keys(capability.operations)) {
        if (contract.operations && !contract.operations.includes(operation)) {
          violations.push(`${capability.key}: unknown operation "${operation}"`);
        }
      }
    }
    return violations;
  }

  /** Whether the capability operation may run for the purpose. */
  isServingOperation(capability: string, operation: string, purpose: AppServingPurpose): boolean {
    if (purpose === "ADMISSION") {
      return true;
    }
    return this.contracts.get(capability)?.serving?.[purpose]?.includes(operation) ?? false;
  }

  /** Operations accepted obligations of a capability depend on; removing them needs the gate. */
  servicingOperations(capability: string): readonly string[] {
    return this.contracts.get(capability)?.serving?.SERVICING ?? [];
  }

  structuredFailures(capability: string): boolean {
    return this.contracts.get(capability)?.failures === "structured";
  }

  admission(capability: string): AppCapabilityContract["admission"] {
    return this.contracts.get(capability)?.admission;
  }
}

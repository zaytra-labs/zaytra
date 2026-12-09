/** Immutable domain facts; these records never schedule delivery or retries. */
export interface CommandIdentity {
  readonly organizationId: string;
  readonly projectId: string;
  readonly workflowName: string;
  readonly workflowId: string;
}

export interface CommandGroupIdentity extends CommandIdentity {
  readonly groupId: string;
  readonly positions: readonly number[];
}

export interface CommandActor {
  readonly type: "user" | "service" | "system";
  readonly id?: string;
}

export interface ApplicationOrder {
  readonly subject: { readonly type: string; readonly id: string };
  readonly appliedAt: string;
  /** PostgreSQL bigint encoded without loss of precision. Never an expected-state token. */
  readonly applicationSequence: string;
}

export type CommandApplication<TResult, TChanges> =
  | {
      readonly outcome: "applied";
      readonly command: CommandGroupIdentity;
      readonly actor: CommandActor;
      readonly changed: true;
      readonly application: ApplicationOrder;
      readonly result: TResult;
      readonly changes: TChanges;
    }
  | {
      readonly outcome: "applied";
      readonly command: CommandGroupIdentity;
      readonly actor: CommandActor;
      readonly changed: false;
      readonly result: TResult;
    }
  | {
      readonly outcome: "not_applied";
      readonly command: CommandGroupIdentity;
      /** The owner has established rollback AND excluded a late commit. */
      readonly reason: "REJECTED_BEFORE_WRITE" | "ROLLED_BACK_AND_QUIESCENT";
    }
  | {
      readonly outcome: "unknown";
      readonly command: CommandGroupIdentity;
      readonly reason: "COMMAND_RUNNING" | "RESULT_UNAVAILABLE" | "QUIESCENCE_UNCONFIRMED";
    };

/** Trusted current initiator; never replaces the actor in the original application. */
export interface CommandRecoveryContext {
  readonly organizationId: string;
  readonly projectId: string;
  readonly userId: string;
}

export interface CommandRecoveryRequest {
  readonly command: CommandIdentity;
  readonly groupIds: readonly string[];
  readonly recoveryContext: CommandRecoveryContext;
}

export type CommandEffectsStatus =
  | { readonly status: "complete" }
  | { readonly status: "running" }
  | {
      readonly status: "recovery_required";
      readonly reason:
        "TERMINAL_EFFECT_FAILURE" | "RECOVERY_AUTHORIZATION_REQUIRED" | "OUTCOME_UNKNOWN";
    };

export interface CommandRecoveryResult {
  readonly command: CommandIdentity;
  readonly groups: readonly {
    readonly groupId: string;
    readonly effects: CommandEffectsStatus;
  }[];
}

/** Fail closed: a workflow ERROR or a missing receipt alone never proves rollback. */
export function getCommandContinuation<TResult, TChanges>(
  application: CommandApplication<TResult, TChanges>,
): "recover-effects" | "complete" | "retry-write" | "resolve-outcome" {
  switch (application.outcome) {
    case "applied":
      return application.changed ? "recover-effects" : "complete";
    case "not_applied":
      return "retry-write";
    case "unknown":
      return "resolve-outcome";
  }
}
